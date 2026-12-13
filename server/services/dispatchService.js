/**
 * Real-time volunteer dispatch engine.
 *
 * Flow
 *   searching -> offered (20 seconds) -> accepted/assigned -> ... -> delivered
 *                 |  reject / timeout
 *                 v
 *              next candidate, then 3 km -> 5 km -> 10 km, then admin alert
 *
 * Safety
 *   - One active Assignment per donation (unique partial index).
 *   - One offer per volunteer per assignment (unique compound index).
 *   - Offer acceptance is a conditional update of both the offer and the
 *     assignment, so two simultaneous taps can never both win.
 *   - A short database lock stops two workers from offering the same job at
 *     the same moment.
 */
const crypto = require('crypto');
const Assignment = require('../models/Assignment');
const AssignmentOffer = require('../models/AssignmentOffer');
const VolunteerProfile = require('../models/VolunteerProfile');
const VolunteerLocation = require('../models/VolunteerLocation');
const Pickup = require('../models/Pickup');
const Donation = require('../models/Donation');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const { transitionDonation } = require('./donationStatusService');
const { notify, notifyAdmins } = require('./notificationService');
const { emitToUser, emitToRole, emitToAssignmentWatchers } = require('../realtime');
const {
  toLatLng,
  toGeoPoint,
  roadDistanceKm,
  etaMinutes,
} = require('./geoService');
const { PICKUP_STATUS, DONATION_STATUS } = require('../utils/statusFlow');
const {
  ASSIGNMENT_STATUS: S,
  ACTIVE_STATUSES,
  VOLUNTEER_TRANSITIONS,
} = require('../models/Assignment');

const OFFER_TTL_MS = Math.max(5, Number(process.env.ASSIGNMENT_OFFER_SECONDS || 20)) * 1000;
const RADII_KM = (process.env.DISPATCH_RADII_KM || '3,5,10')
  .split(',')
  .map((n) => Number(n))
  .filter((n) => Number.isFinite(n) && n > 0)
  .sort((a, b) => a - b);
const MAX_RADIUS_KM = RADII_KM[RADII_KM.length - 1] || 10;
const LOCK_MS = 8000;
const workerTimers = new Map();

const timeline = (status, by, role, note = '') => ({
  status,
  at: new Date(),
  by: by || null,
  byRole: role || '',
  note,
});

const toAssignmentJSON = (assignment) => {
  const plain = typeof assignment.toObject === 'function' ? assignment.toObject() : assignment;
  return plain;
};

/* ------------------------------------------------------------------ */
/* Handover codes                                                      */
/* ------------------------------------------------------------------ */

/** The two handover checkpoints and the status moves they unlock. */
const HANDOVER = Object.freeze({
  pickup: {
    field: 'pickupCode',
    verifiedAt: 'pickupVerifiedAt',
    attempts: 'pickupCodeAttempts',
    allowedFrom: [S.ASSIGNED, S.ACCEPTED, S.ARRIVING_AT_PICKUP],
    nextStatus: S.PICKED_UP,
    askedBy: 'donor',
  },
  delivery: {
    field: 'deliveryCode',
    verifiedAt: 'deliveryVerifiedAt',
    attempts: 'deliveryCodeAttempts',
    allowedFrom: [S.PICKED_UP, S.ON_THE_WAY],
    nextStatus: S.DELIVERED,
    askedBy: 'NGO',
  },
});

const MAX_CODE_ATTEMPTS = Math.max(3, Number(process.env.HANDOVER_MAX_ATTEMPTS || 5));
const newSixDigitCode = () => String(crypto.randomInt(100000, 1000000));

/**
 * Returns the code for one stage and creates it the first time it is needed.
 * Legacy assignments get their codes lazily, so no migration is required.
 */
async function issueHandoverCode(assignmentId, stage) {
  const cfg = HANDOVER[stage];
  if (!cfg) throw ApiError.badRequest('Unknown verification stage');

  const existing = await Assignment.findById(assignmentId).select(`+${cfg.field}`);
  if (!existing) throw ApiError.notFound('Assignment not found');
  if (existing[cfg.field]) return { code: existing[cfg.field], assignment: existing };

  const code = newSixDigitCode();
  const claimed = await Assignment.findOneAndUpdate(
    { _id: assignmentId, [cfg.field]: { $in: [null, ''] } },
    { $set: { [cfg.field]: code } },
    { new: true }
  ).select(`+${cfg.field}`);
  if (claimed?.[cfg.field]) return { code: claimed[cfg.field], assignment: claimed };

  const fresh = await Assignment.findById(assignmentId).select(`+${cfg.field}`);
  return { code: fresh?.[cfg.field] || null, assignment: fresh };
}

/**
 * Checks the 6-digit handover code and moves the delivery to the next step.
 * Only the assigned volunteer can verify, and only from a status where the
 * handover can really happen. Wrong codes are counted and rate limited.
 */
async function verifyHandover({ assignmentId, volunteer, stage, code, note = '', photoUrl = '' }) {
  const cfg = HANDOVER[stage];
  if (!cfg) throw ApiError.badRequest('Choose pickup or delivery verification');

  const assignment = await Assignment.findOne({
    _id: assignmentId,
    volunteerId: volunteer._id,
    isActive: true,
  }).select('+pickupCode +deliveryCode');
  if (!assignment) throw ApiError.notFound('Assignment not found');
  if (!cfg.allowedFrom.includes(assignment.status)) {
    throw ApiError.badRequest(`This delivery is ${assignment.status}. Verification is not possible now.`);
  }
  if (assignment[cfg.verifiedAt]) {
    throw ApiError.conflict('This step is already verified.');
  }

  const entered = String(code || '').trim();
  if (!/^\d{6}$/.test(entered)) {
    throw ApiError.badRequest('Enter the 6-digit code shown to you at the handover.');
  }
  if (Number(assignment[cfg.attempts] || 0) >= MAX_CODE_ATTEMPTS) {
    throw new ApiError(429, 'Too many wrong codes. Ask an administrator to help with this delivery.');
  }

  const { code: expected } = await issueHandoverCode(assignment._id, stage);
  if (!expected || entered !== expected) {
    await Assignment.updateOne({ _id: assignment._id }, { $inc: { [cfg.attempts]: 1 } });
    throw ApiError.badRequest(`The ${stage} code is not correct. Ask the ${cfg.askedBy} to read it again.`);
  }

  const now = new Date();
  const verified = await Assignment.findOneAndUpdate(
    { _id: assignment._id, volunteerId: volunteer._id, isActive: true, status: assignment.status, [cfg.verifiedAt]: null },
    {
      $set: {
        [cfg.verifiedAt]: now,
        ...(stage === 'delivery' && photoUrl ? { proofPhotoUrl: String(photoUrl).slice(0, 500) } : {}),
      },
      $push: { timeline: timeline(stage === 'pickup' ? S.PICKED_UP : S.DELIVERED, volunteer._id, volunteer.role, note || `${stage} handover verified with the 6-digit code`) },
    },
    { new: true }
  );
  if (!verified) throw ApiError.conflict('The delivery changed. Please refresh and try again.');

  return updateDeliveryStatus({
    assignmentId: assignment._id,
    volunteer,
    nextStatus: cfg.nextStatus,
    note: note || `${stage} confirmed with the 6-digit handover code`,
  });
}

/** Loads or creates the dispatch profile for a volunteer account. */
async function ensureProfile(userId) {
  let profile = await VolunteerProfile.findOne({ userId });
  if (!profile) {
    profile = await VolunteerProfile.create({ userId });
  }
  return profile;
}

async function loadDonationAndNgo(assignment) {
  const [donation, ngo] = await Promise.all([
    Donation.findById(assignment.donationId).select('foodName quantity unit pickupAddress status acceptedByNgoId donorId').lean(),
    User.findById(assignment.ngoId).select('name organizationName address city phone location').lean(),
  ]);
  return { donation, ngo };
}

/** Offer payload that is safe to send before acceptance (no donor phone). */
async function offerPayload(offer, assignment) {
  const { donation, ngo } = await loadDonationAndNgo(assignment);
  return {
    offerId: String(offer._id),
    status: offer.status,
    expiresAt: offer.expiresAt,
    distanceKm: offer.distanceKm,
    etaMinutes: offer.etaMinutes,
    assignmentId: String(assignment._id),
    pickup: { address: assignment.pickup?.address || '', lat: toLatLng(assignment.pickup?.location)?.lat ?? null, lng: toLatLng(assignment.pickup?.location)?.lng ?? null },
    dropoff: { address: assignment.dropoff?.address || '', lat: toLatLng(assignment.dropoff?.location)?.lat ?? null, lng: toLatLng(assignment.dropoff?.location)?.lng ?? null },
    donation: donation
      ? {
          id: String(donation._id),
          foodName: donation.foodName,
          quantity: donation.quantity,
          unit: donation.unit,
        }
      : null,
    ngo: ngo ? { organizationName: ngo.organizationName || ngo.name, address: ngo.address || ngo.city } : null,
  };
}

async function broadcast(assignment, event = 'dispatch:updated', extra = {}) {
  const payload = {
    assignmentId: String(assignment._id),
    status: assignment.status,
    volunteerId: assignment.volunteerId ? String(assignment.volunteerId) : null,
    updatedAt: new Date().toISOString(),
    ...extra,
  };
  emitToAssignmentWatchers(assignment, event, payload);
  emitToRole('ADMIN', 'dispatch:updated', payload);
  return payload;
}

/**
 * Finds and ranks verified, online, free volunteers around the pickup point.
 * The query is evaluated by MongoDB with a 2dsphere index ($geoNear).
 */
async function findCandidates(assignment, radiusKm) {
  const pickup = toLatLng(assignment.pickup?.location);
  if (!pickup) return [];
  const offered = await AssignmentOffer.distinct('volunteerId', { assignmentId: assignment._id });

  const rows = await VolunteerProfile.aggregate([
    {
      $geoNear: {
        near: { type: 'Point', coordinates: [pickup.lng, pickup.lat] },
        key: 'currentLocation',
        distanceField: 'distanceMeters',
        maxDistance: radiusKm * 1000,
        spherical: true,
        query: {
          isOnline: true,
          availability: 'AVAILABLE',
          identityStatus: 'VERIFIED',
          userId: { $nin: offered },
        },
      },
    },
    { $limit: 40 },
    {
      $lookup: {
        from: 'users',
        localField: 'userId',
        foreignField: '_id',
        as: 'user',
      },
    },
    { $unwind: '$user' },
    { $match: { 'user.isActive': true, 'user.role': 'VOLUNTEER' } },
  ]);

  return rows
    .map((row) => {
      const distanceKm = Math.round((row.distanceMeters / 1000) * 100) / 100;
      const rating = Number(row.ratingAverage || 0);
      const load = row.activeAssignmentId ? 1 : 0;
      // Nearest first; a strong rating can break a close tie but never
      // overrides a clearly shorter distance.
      const score = distanceKm + (5 - rating) * 0.35 + load * 0.5;
      return {
        profileId: row._id,
        userId: row.userId,
        name: row.user.name,
        ratingAverage: rating,
        distanceKm,
        roadKm: Math.round(distanceKm * 1.3 * 100) / 100,
        etaMinutes: etaMinutes(Math.round(distanceKm * 1.3 * 100) / 100),
        score: Math.round(score * 100) / 100,
      };
    })
    .sort((a, b) => a.score - b.score);
}

/**
 * Creates the Pickup task and Assignment record for an accepted donation and
 * starts the search. Returns null when coordinates are missing, so the app
 * keeps the previous address-only workflow for older records.
 */
async function createDispatchForDonation({ donation, ngo, scheduledPickupTime = null, notes = '' }) {
  const pickupPoint = toGeoPoint(donation.pickupLocation);
  const dropPoint = toGeoPoint(ngo.location);
  if (!pickupPoint || !dropPoint) return null;

  const existingAssignment = await Assignment.findOne({ donationId: donation._id, isActive: true });
  if (existingAssignment) return existingAssignment;

  let pickup = await Pickup.findOne({ donationId: donation._id, isActive: true });
  if (!pickup) {
    pickup = await Pickup.create({
      donationId: donation._id,
      ngoId: ngo._id,
      volunteerId: null,
      pickupAddress: donation.pickupAddress,
      deliveryAddress: [ngo.organizationName, ngo.address, ngo.city].filter(Boolean).join(', ') || ngo.city,
      pickupLocation: pickupPoint,
      deliveryLocation: dropPoint,
      scheduledPickupTime: scheduledPickupTime ? new Date(scheduledPickupTime) : null,
      assignmentDate: new Date(),
      status: PICKUP_STATUS.OPEN,
      notes: notes || '',
      isActive: true,
    });
  }

  let assignment;
  try {
    assignment = await Assignment.create({
      donationId: donation._id,
      pickupId: pickup._id,
      ngoId: ngo._id,
      donorId: donation.donorId || null,
      pickup: { address: donation.pickupAddress || pickup.pickupAddress, location: pickupPoint },
      dropoff: {
        address: [ngo.organizationName, ngo.address, ngo.city].filter(Boolean).join(', ') || ngo.city,
        location: dropPoint,
      },
      status: S.SEARCHING,
      searchRadiusKm: RADII_KM[0] || 3,
      scheduledPickupTime: scheduledPickupTime ? new Date(scheduledPickupTime) : null,
      notes: notes || '',
      assignedBy: 'AUTO',
      timeline: [timeline(S.SEARCHING, null, 'SYSTEM', 'Automatic volunteer search started')],
    });
  } catch (err) {
    if (err.code === 11000) return Assignment.findOne({ donationId: donation._id, isActive: true });
    throw err;
  }

  pickup.assignmentId = assignment._id;
  await pickup.save();

  await broadcast(assignment, 'assignment:searching');
  emitToRole('ADMIN', 'dispatch:searching', {
    assignmentId: String(assignment._id),
    donationId: String(donation._id),
    city: donation.city,
  });

  // Do not keep the HTTP accept request open while the search runs.
  setTimeout(() => offerNext(assignment._id).catch((err) => console.warn('[dispatch] offerNext:', err.message)), 0);
  return assignment;
}

/** Starts dispatch for an existing OPEN pickup (NGO "request volunteer"). */
async function startDispatchForPickup({ pickup, donation, ngo, notes = '' }) {
  const pickupPoint = toGeoPoint(pickup.pickupLocation) || toGeoPoint(donation.pickupLocation);
  const dropPoint = toGeoPoint(pickup.deliveryLocation) || toGeoPoint(ngo.location);
  if (!pickupPoint || !dropPoint) return null;

  let assignment = await Assignment.findOne({ donationId: donation._id, isActive: true });
  if (assignment) return assignment;

  assignment = await Assignment.create({
    donationId: donation._id,
    pickupId: pickup._id,
    ngoId: ngo._id,
    donorId: donation.donorId || null,
    pickup: { address: pickup.pickupAddress, location: pickupPoint },
    dropoff: { address: pickup.deliveryAddress, location: dropPoint },
    status: S.SEARCHING,
    searchRadiusKm: RADII_KM[0] || 3,
    scheduledPickupTime: pickup.scheduledPickupTime || null,
    notes: notes || pickup.notes || '',
    timeline: [timeline(S.SEARCHING, null, 'SYSTEM', 'Volunteer search started')],
  });
  pickup.assignmentId = assignment._id;
  pickup.pickupLocation = pickupPoint;
  pickup.deliveryLocation = dropPoint;
  await pickup.save();

  await broadcast(assignment, 'assignment:searching');
  setTimeout(() => offerNext(assignment._id).catch((err) => console.warn('[dispatch] offerNext:', err.message)), 0);
  return assignment;
}

async function expireAssignment(assignment, reason) {
  const now = new Date();
  const updated = await Assignment.findOneAndUpdate(
    { _id: assignment._id, status: { $in: [S.SEARCHING, S.OFFERED, S.PENDING] } },
    {
      $set: {
        status: S.EXPIRED,
        expiredAt: now,
        offerExpiresAt: null,
        currentOfferId: null,
        noVolunteerNotifiedAt: now,
      },
      $push: { timeline: timeline(S.EXPIRED, null, 'SYSTEM', reason) },
    },
    { new: true }
  );
  if (!updated) return null;

  await Pickup.updateOne({ _id: updated.pickupId, status: PICKUP_STATUS.OPEN }, { $set: { status: PICKUP_STATUS.OPEN } }).catch(() => {});
  await notifyAdmins({
    title: 'No volunteer available',
    message: `No verified volunteer was found within ${MAX_RADIUS_KM} km for assignment ${updated._id}. Manual assignment is required.`,
    type: 'ASSIGNMENT',
    relatedDonationId: updated.donationId,
  });
  await notify({
    recipientId: updated.ngoId,
    title: 'No volunteer found yet',
    message: `The automatic search could not find a volunteer within ${MAX_RADIUS_KM} km. An administrator has been alerted.`,
    type: 'WARNING',
    relatedDonationId: updated.donationId,
  });
  await broadcast(updated, 'assignment:expired', { reason });
  return updated;
}

/**
 * Offers the job to the best remaining candidate. Safe to call repeatedly:
 * a live offer or a database lock makes the call return immediately.
 */
async function offerNext(assignmentId) {
  const now = new Date();
  let assignment;
  try {
    assignment = await Assignment.findOneAndUpdate(
      {
        _id: assignmentId,
        isActive: true,
        status: { $in: [S.SEARCHING, S.OFFERED, S.PENDING] },
        $or: [{ dispatchLockedUntil: null }, { dispatchLockedUntil: { $lt: now } }],
      },
      { $set: { dispatchLockedUntil: new Date(now.getTime() + LOCK_MS) } },
      { new: true }
    );
  } catch (err) {
    console.warn('[dispatch] lock failed:', err.message);
    return null;
  }
  if (!assignment) return null;

  try {
    // A valid live offer already exists: nothing to do.
    if (assignment.currentOfferId && assignment.offerExpiresAt && assignment.offerExpiresAt > now) {
      const live = await AssignmentOffer.findOne({
        _id: assignment.currentOfferId,
        status: 'pending',
        expiresAt: { $gt: now },
      });
      if (live) return live;
    }

    // Close an expired current offer before creating a new one.
    if (assignment.currentOfferId) {
      await AssignmentOffer.updateOne(
        { _id: assignment.currentOfferId, status: 'pending' },
        { $set: { status: 'expired', respondedAt: now } }
      );
      await Assignment.updateOne(
        { _id: assignment._id },
        { $set: { currentOfferId: null, offerExpiresAt: null, status: S.SEARCHING } }
      );
      assignment.status = S.SEARCHING;
      assignment.currentOfferId = null;
    }

    if (!toLatLng(assignment.pickup?.location) || !toLatLng(assignment.dropoff?.location)) {
      await expireAssignment(assignment, 'Pickup or destination coordinates are missing');
      return null;
    }

    let radiusIndex = RADII_KM.findIndex((r) => r >= (assignment.searchRadiusKm || RADII_KM[0]));
    if (radiusIndex < 0) radiusIndex = 0;

    for (let i = radiusIndex; i < RADII_KM.length; i += 1) {
      const radiusKm = RADII_KM[i];
      const candidates = await findCandidates(assignment, radiusKm);

      for (let index = 0; index < candidates.length; index += 1) {
        const candidate = candidates[index];
        let offer;
        try {
          offer = await AssignmentOffer.create({
            assignmentId: assignment._id,
            volunteerId: candidate.userId,
            status: 'pending',
            distanceKm: candidate.roadKm,
            etaMinutes: candidate.etaMinutes,
            rank: index + 1,
            score: candidate.score,
            expiresAt: new Date(Date.now() + OFFER_TTL_MS),
          });
        } catch (err) {
          if (err.code === 11000) continue; // already offered previously
          throw err;
        }

        const claimed = await Assignment.findOneAndUpdate(
          { _id: assignment._id, isActive: true, status: { $in: [S.SEARCHING, S.OFFERED, S.PENDING] } },
          {
            $set: {
              status: S.OFFERED,
              currentOfferId: offer._id,
              offerExpiresAt: offer.expiresAt,
              searchRadiusKm: radiusKm,
              distanceKm: candidate.roadKm,
              etaMinutes: candidate.etaMinutes,
            },
            $inc: { attemptCount: 1 },
            $addToSet: { offeredVolunteerIds: candidate.userId },
            $push: {
              timeline: timeline(S.OFFERED, null, 'SYSTEM', `Offer sent to ${candidate.name} at ${radiusKm} km`),
            },
          },
          { new: true }
        );

        if (!claimed) {
          await AssignmentOffer.updateOne({ _id: offer._id }, { $set: { status: 'cancelled', respondedAt: new Date() } });
          continue;
        }

        const payload = await offerPayload(offer, claimed);
        emitToUser(candidate.userId, 'assignment:offer', payload);
        emitToRole('ADMIN', 'assignment:offered', payload);
        await notify({
          recipientId: candidate.userId,
          title: 'New delivery request',
          message: `A food pickup is ${candidate.roadKm} km away (about ${candidate.etaMinutes} min). You have ${Math.round(OFFER_TTL_MS / 1000)} seconds to accept.`,
          type: 'ASSIGNMENT',
          relatedDonationId: claimed.donationId,
        });

        const timer = setTimeout(() => {
          expireOffer(offer._id).catch((err) => console.warn('[dispatch] expireOffer:', err.message));
        }, Math.max(0, offer.expiresAt.getTime() - Date.now()) + 250);
        if (timer.unref) timer.unref();
        workerTimers.set(String(offer._id), timer);
        return offer;
      }

      // Radius step: remember the next radius for the next candidate round.
      if (i < RADII_KM.length - 1) {
        await Assignment.updateOne(
          { _id: assignment._id, status: { $in: [S.SEARCHING, S.OFFERED] } },
          { $set: { searchRadiusKm: RADII_KM[i + 1] } }
        );
      }
    }

    await expireAssignment(assignment, `No verified online volunteer within ${MAX_RADIUS_KM} km`);
    return null;
  } finally {
    await Assignment.updateOne({ _id: assignmentId }, { $set: { dispatchLockedUntil: null } }).catch(() => {});
  }
}

/** Marks one expired offer and moves the job to the next candidate. */
async function expireOffer(offerId) {
  const now = new Date();
  const offer = await AssignmentOffer.findOneAndUpdate(
    { _id: offerId, status: 'pending', expiresAt: { $lte: now } },
    { $set: { status: 'expired', respondedAt: now } },
    { new: true }
  );
  if (!offer) {
    const pending = await AssignmentOffer.findById(offerId).lean();
    if (!pending || pending.status !== 'pending') return null;
    return null;
  }
  workerTimers.delete(String(offerId));

  const assignment = await Assignment.findOneAndUpdate(
    { _id: offer.assignmentId, currentOfferId: offer._id, status: S.OFFERED },
    {
      $set: { status: S.SEARCHING, currentOfferId: null, offerExpiresAt: null },
      $push: { timeline: timeline(S.SEARCHING, null, 'SYSTEM', 'Offer expired after 20 seconds') },
    },
    { new: true }
  );
  if (assignment) {
    emitToUser(offer.volunteerId, 'assignment:offer-expired', { offerId: String(offer._id), assignmentId: String(assignment._id) });
    await broadcast(assignment, 'assignment:offer-expired', { offerId: String(offer._id) });
    await offerNext(assignment._id);
  }
  return offer;
}

/** Sweeper used by the server and by tests. */
async function processExpiredOffers(limit = 50) {
  const stale = await AssignmentOffer.find({ status: 'pending', expiresAt: { $lte: new Date() } })
    .sort({ expiresAt: 1 })
    .limit(limit)
    .select('_id');
  const results = [];
  for (const row of stale) {
    // Sequential processing keeps reassignment order deterministic.
    // eslint-disable-next-line no-await-in-loop
    results.push(await expireOffer(row._id));
  }
  return results.filter(Boolean);
}

/** Starts the in-process timeout sweeper (a safety net for missed timers). */
function startDispatchWorker() {
  const id = setInterval(() => {
    processExpiredOffers().catch((err) => console.warn('[dispatch] sweeper:', err.message));
  }, 1000);
  if (id.unref) id.unref();
  return id;
}

/** Volunteer accepts an offer. Atomic: only one accept can win. */
async function acceptOffer(offerId, volunteer, note = '') {
  const now = new Date();
  const offer = await AssignmentOffer.findOneAndUpdate(
    { _id: offerId, volunteerId: volunteer._id, status: 'pending', expiresAt: { $gt: now } },
    { $set: { status: 'accepted', respondedAt: now } },
    { new: true }
  );
  if (!offer) {
    throw ApiError.conflict('This delivery request has expired or was already handled.');
  }

  let assignment = await Assignment.findOneAndUpdate(
    {
      _id: offer.assignmentId,
      isActive: true,
      status: { $in: [S.SEARCHING, S.OFFERED, S.PENDING] },
    },
    {
      $set: {
        status: S.ASSIGNED,
        volunteerId: volunteer._id,
        acceptedAt: now,
        currentOfferId: null,
        offerExpiresAt: null,
        distanceKm: offer.distanceKm,
        etaMinutes: offer.etaMinutes,
        assignedBy: 'VOLUNTEER',
      },
      $push: { timeline: timeline(S.ACCEPTED, volunteer._id, volunteer.role, note || 'Delivery request accepted') },
    },
    { new: true }
  );

  if (!assignment) {
    await AssignmentOffer.updateOne({ _id: offer._id, status: 'accepted' }, { $set: { status: 'cancelled', respondedAt: now } });
    throw ApiError.conflict('This delivery was already assigned to another volunteer.');
  }

  // All other outstanding offers for this job are no longer valid.
  await AssignmentOffer.updateMany(
    { assignmentId: assignment._id, _id: { $ne: offer._id }, status: 'pending' },
    { $set: { status: 'cancelled', respondedAt: now } }
  );

  const pickupClaim = await Pickup.findOneAndUpdate(
    { _id: assignment.pickupId, status: PICKUP_STATUS.OPEN, volunteerId: null },
    { $set: { status: PICKUP_STATUS.ASSIGNED, volunteerId: volunteer._id, assignmentDate: now } },
    { new: true }
  );

  try {
    await transitionDonation({
      donationId: assignment.donationId,
      fromStatus: DONATION_STATUS.ACCEPTED,
      toStatus: DONATION_STATUS.PICKUP_ASSIGNED,
      user: volunteer,
      note: `Pickup accepted by volunteer ${volunteer.name}`,
      extraUpdate: { assignedVolunteerId: volunteer._id },
    });
  } catch (err) {
    // Compensating updates: the job is searchable again and the offer is dead.
    await Assignment.updateOne(
      { _id: assignment._id, status: S.ASSIGNED, volunteerId: volunteer._id },
      {
        $set: { status: S.SEARCHING, volunteerId: null, acceptedAt: null },
        $push: { timeline: timeline(S.SEARCHING, null, 'SYSTEM', 'Acceptance rolled back: donation is no longer awaiting pickup') },
      }
    );
    if (pickupClaim) {
      await Pickup.updateOne(
        { _id: pickupClaim._id, status: PICKUP_STATUS.ASSIGNED, volunteerId: volunteer._id },
        { $set: { status: PICKUP_STATUS.OPEN, volunteerId: null } }
      );
    }
    await AssignmentOffer.updateOne({ _id: offer._id }, { $set: { status: 'cancelled', respondedAt: new Date() } });
    if (err.statusCode === 409) throw ApiError.conflict('This delivery is no longer available.');
    throw err;
  }

  await VolunteerProfile.updateOne(
    { userId: volunteer._id },
    { $set: { availability: 'BUSY', activeAssignmentId: assignment._id, isOnline: true } }
  );

  const { donation, ngo } = await loadDonationAndNgo(assignment);
  await notify({
    recipientId: assignment.ngoId,
    title: 'Volunteer accepted the delivery',
    message: `${volunteer.name} accepted the pickup for "${donation?.foodName || 'your donation'}" (ETA ${offer.etaMinutes} min).`,
    type: 'ASSIGNMENT',
    relatedDonationId: assignment.donationId,
  });
  if (assignment.donorId) {
    await notify({
      recipientId: assignment.donorId,
      title: 'Volunteer assigned',
      message: `${volunteer.name} will collect "${donation?.foodName || 'your donation'}" and deliver it to ${ngo?.organizationName || 'the NGO'}.`,
      type: 'ASSIGNMENT',
      relatedDonationId: assignment.donationId,
    });
  }

  const payload = {
    ...toAssignmentJSON(assignment),
    offer,
    donor: undefined,
    donation: donation || null,
    ngo: ngo || null,
  };
  emitToUser(volunteer._id, 'assignment:accepted', payload);
  emitToAssignmentWatchers(assignment, 'assignment:accepted', payload);
  emitToRole('ADMIN', 'dispatch:updated', { assignmentId: String(assignment._id), status: S.ASSIGNED });
  return { assignment, offer };
}

async function rejectOffer(offerId, volunteer, reason = '') {
  const now = new Date();
  const offer = await AssignmentOffer.findOneAndUpdate(
    { _id: offerId, volunteerId: volunteer._id, status: 'pending' },
    { $set: { status: 'rejected', respondedAt: now, rejectReason: String(reason).slice(0, 300) } },
    { new: true }
  );
  if (!offer) throw ApiError.conflict('This delivery request is no longer open.');

  if (workerTimers.has(String(offer._id))) {
    clearTimeout(workerTimers.get(String(offer._id)));
    workerTimers.delete(String(offer._id));
  }

  const assignment = await Assignment.findOneAndUpdate(
    { _id: offer.assignmentId, currentOfferId: offer._id, status: S.OFFERED },
    {
      $set: { status: S.SEARCHING, currentOfferId: null, offerExpiresAt: null },
      $push: { timeline: timeline(S.SEARCHING, volunteer._id, volunteer.role, 'Offer declined by volunteer') },
    },
    { new: true }
  );
  if (assignment) {
    await broadcast(assignment, 'assignment:declined', { offerId: String(offer._id) });
    await offerNext(assignment._id);
  }
  return offer;
}

/** Volunteer moves the delivery forward. */
async function updateDeliveryStatus({ assignmentId, volunteer, nextStatus, note = '' }) {
  const assignment = await Assignment.findOne({ _id: assignmentId, volunteerId: volunteer._id, isActive: true });
  if (!assignment) throw ApiError.notFound('Assignment not found');
  const allowed = VOLUNTEER_TRANSITIONS[assignment.status] || [];
  if (!allowed.includes(nextStatus)) {
    throw ApiError.badRequest(`Cannot move this delivery from ${assignment.status} to ${nextStatus}`);
  }
  if (nextStatus === S.PICKED_UP && !assignment.pickupVerifiedAt) {
    throw ApiError.badRequest('Enter the pickup code given by the donor to confirm the collection.');
  }
  if (nextStatus === S.DELIVERED && !assignment.deliveryVerifiedAt) {
    throw ApiError.badRequest('Enter the delivery code given by the NGO to confirm the handover.');
  }

  const now = new Date();
  const timeField = {
    [S.ARRIVING_AT_PICKUP]: 'arrivingAtPickupAt',
    [S.PICKED_UP]: 'pickedUpAt',
    [S.ON_THE_WAY]: 'onTheWayAt',
    [S.DELIVERED]: 'deliveredAt',
  }[nextStatus];

  const updated = await Assignment.findOneAndUpdate(
    { _id: assignment._id, volunteerId: volunteer._id, status: assignment.status, isActive: true },
    {
      $set: { status: nextStatus, ...(timeField ? { [timeField]: now } : {}) },
      $push: { timeline: timeline(nextStatus, volunteer._id, volunteer.role, note) },
    },
    { new: true }
  );
  if (!updated) throw ApiError.conflict('The delivery status changed. Please refresh.');

  try {
    if (nextStatus === S.PICKED_UP) {
      await Pickup.updateOne(
        { _id: updated.pickupId, status: PICKUP_STATUS.ASSIGNED },
        { $set: { status: PICKUP_STATUS.COLLECTED, collectedAt: now } }
      );
      await transitionDonation({
        donationId: updated.donationId,
        fromStatus: DONATION_STATUS.PICKUP_ASSIGNED,
        toStatus: DONATION_STATUS.COLLECTED,
        user: volunteer,
        note: note || 'Food collected by the volunteer',
      });
    } else if (nextStatus === S.DELIVERED) {
      await Pickup.updateOne(
        { _id: updated.pickupId, status: PICKUP_STATUS.COLLECTED },
        { $set: { status: PICKUP_STATUS.DELIVERED, deliveredAt: now } }
      );
      await transitionDonation({
        donationId: updated.donationId,
        fromStatus: DONATION_STATUS.COLLECTED,
        toStatus: DONATION_STATUS.DISTRIBUTED,
        user: volunteer,
        note: note || 'Food delivered to the NGO / distribution point',
      });
      await VolunteerProfile.updateOne(
        { userId: volunteer._id },
        {
          $set: { availability: 'AVAILABLE', activeAssignmentId: null },
          $inc: {
            completedDeliveries: 1,
            totalDistanceKm: Number(updated.distanceKm || 0),
          },
        }
      );
      await Assignment.updateOne({ _id: updated._id }, { $set: { isActive: false } });
    }
  } catch (err) {
    // Restore the previous step so the volunteer can see the real state.
    await Assignment.updateOne(
      { _id: updated._id },
      {
        $set: { status: assignment.status, ...(timeField ? { [timeField]: null } : {}) },
        $push: { timeline: timeline(assignment.status, null, 'SYSTEM', 'Status rollback: donation state changed') },
      }
    );
    throw err;
  }

  const { donation, ngo } = await loadDonationAndNgo(updated);
  if (nextStatus === S.PICKED_UP) {
    await notify({
      recipientId: updated.donorId,
      title: 'Food collected',
      message: `Your donation "${donation?.foodName || ''}" was collected by ${volunteer.name}.`,
      type: 'ASSIGNMENT',
      relatedDonationId: updated.donationId,
    });
    await notify({
      recipientId: updated.ngoId,
      title: 'Volunteer is on the way',
      message: `${volunteer.name} collected the food and is on the way to ${ngo?.organizationName || 'your NGO'}.`,
      type: 'ASSIGNMENT',
      relatedDonationId: updated.donationId,
    });
  }
  if (nextStatus === S.DELIVERED) {
    await notify({
      recipientId: updated.ngoId,
      title: 'Food delivered',
      message: `${volunteer.name} delivered "${donation?.foodName || 'the food'}". Please confirm the distribution.`,
      type: 'ASSIGNMENT',
      relatedDonationId: updated.donationId,
    });
    await notify({
      recipientId: updated.donorId,
      title: 'Delivery completed',
      message: `"${donation?.foodName || 'Your donation'}" reached ${ngo?.organizationName || 'the NGO'}.`,
      type: 'SUCCESS',
      relatedDonationId: updated.donationId,
    });
  }

  const payload = { ...toAssignmentJSON(updated), donation: donation || null, ngo: ngo || null };
  emitToUser(volunteer._id, 'assignment:updated', payload);
  emitToAssignmentWatchers(updated, 'assignment:updated', payload);
  return updated;
}

/**
 * Admin manual assignment and reassignment.
 * Reassignment is allowed only before the food is physically collected.
 */
async function manualAssign({ assignmentId, volunteerId, admin, reason = '', allowReassign = false }) {
  const assignment = await Assignment.findById(assignmentId);
  if (!assignment || !assignment.isActive) throw ApiError.notFound('Assignment not found');

  const allowedFrom = allowReassign
    ? [S.PENDING, S.SEARCHING, S.OFFERED, S.EXPIRED, S.ASSIGNED, S.ACCEPTED, S.ARRIVING_AT_PICKUP]
    : [S.PENDING, S.SEARCHING, S.OFFERED, S.EXPIRED];
  if (!allowedFrom.includes(assignment.status)) {
    throw ApiError.badRequest(`A volunteer cannot be assigned while the delivery is ${assignment.status}`);
  }

  const volunteer = await User.findOne({ _id: volunteerId, role: 'VOLUNTEER', isActive: true });
  if (!volunteer) throw ApiError.badRequest('Volunteer not found or inactive');
  const profile = await ensureProfile(volunteer._id);
  if (profile.identityStatus !== 'VERIFIED') {
    throw ApiError.badRequest('This volunteer is not verified yet. Verify the identity first.');
  }

  const pickupPoint = toLatLng(assignment.pickup.location);
  const volunteerPoint = toLatLng(profile.currentLocation);
  const distance = pickupPoint && volunteerPoint ? roadDistanceKm(volunteerPoint, pickupPoint) : null;

  const oldVolunteerId = assignment.volunteerId;
  const retry = await Assignment.findOneAndUpdate(
    {
      _id: assignment._id,
      isActive: true,
      status: assignment.status,
      ...(oldVolunteerId ? { volunteerId: oldVolunteerId } : {}),
    },
    {
      $set: {
        status: S.ASSIGNED,
        volunteerId: volunteer._id,
        acceptedAt: new Date(),
        currentOfferId: null,
        offerExpiresAt: null,
        distanceKm: distance,
        etaMinutes: etaMinutes(distance),
        assignedBy: 'ADMIN',
        dispatchLockedUntil: null,
      },
      $push: {
        timeline: timeline(
          S.ASSIGNED,
          admin._id,
          admin.role,
          reason ? `Administrator assigned ${volunteer.name}: ${reason}` : `Administrator assigned ${volunteer.name}`
        ),
      },
    },
    { new: true }
  );
  if (!retry) throw ApiError.conflict('The assignment changed. Please refresh and try again.');

  await AssignmentOffer.updateMany(
    { assignmentId: assignment._id, status: 'pending' },
    { $set: { status: 'cancelled', respondedAt: new Date() } }
  );
  const manualOffer = await AssignmentOffer.create({
    assignmentId: assignment._id,
    volunteerId: volunteer._id,
    status: 'accepted',
    respondedAt: new Date(),
    expiresAt: new Date(),
    distanceKm: distance,
    etaMinutes: etaMinutes(distance),
    manual: true,
  }).catch(() => null);

  await Pickup.updateOne(
    { _id: assignment.pickupId, status: { $in: [PICKUP_STATUS.OPEN, PICKUP_STATUS.ASSIGNED] } },
    { $set: { status: PICKUP_STATUS.ASSIGNED, volunteerId: volunteer._id, assignmentDate: new Date() } }
  );

  const donation = await Donation.findById(assignment.donationId);
  if (donation && donation.status === DONATION_STATUS.ACCEPTED) {
    await transitionDonation({
      donationId: donation._id,
      fromStatus: DONATION_STATUS.ACCEPTED,
      toStatus: DONATION_STATUS.PICKUP_ASSIGNED,
      user: admin,
      note: `Manual volunteer assignment by administrator`,
      extraUpdate: { assignedVolunteerId: volunteer._id },
    });
  } else if (donation && donation.status === DONATION_STATUS.PICKUP_ASSIGNED) {
    await Donation.updateOne({ _id: donation._id }, { $set: { assignedVolunteerId: volunteer._id } });
  }

  await VolunteerProfile.updateOne(
    { userId: volunteer._id },
    { $set: { availability: 'BUSY', activeAssignmentId: assignment._id } }
  );
  if (oldVolunteerId && String(oldVolunteerId) !== String(volunteer._id)) {
    await VolunteerProfile.updateOne(
      { userId: oldVolunteerId, activeAssignmentId: assignment._id },
      { $set: { availability: 'AVAILABLE', activeAssignmentId: null } }
    );
    await notify({
      recipientId: oldVolunteerId,
      title: 'Delivery reassigned',
      message: 'This delivery was reassigned by an administrator.',
      type: 'WARNING',
      relatedDonationId: assignment.donationId,
    });
  }

  await notify({
    recipientId: volunteer._id,
    title: 'Delivery assigned to you',
    message: `An administrator assigned you the pickup for "${donation?.foodName || 'a donation'}". Open your live dashboard for the route.`,
    type: 'ASSIGNMENT',
    relatedDonationId: assignment.donationId,
  });
  await notify({
    recipientId: retry.ngoId,
    title: 'Volunteer assigned',
    message: `${volunteer.name} was assigned by an administrator.`,
    type: 'ASSIGNMENT',
    relatedDonationId: assignment.donationId,
  });

  const payload = { ...toAssignmentJSON(retry), volunteer: { id: volunteer._id, name: volunteer.name, phone: volunteer.phone }, manualOffer };
  emitToUser(volunteer._id, 'assignment:assigned', payload);
  emitToAssignmentWatchers(retry, 'assignment:assigned', payload);
  return retry;
}

async function cancelAssignment({ assignmentId, by, reason = '', byRole = 'ADMIN' }) {
  const assignment = await Assignment.findById(assignmentId);
  if (!assignment || !assignment.isActive) throw ApiError.notFound('Assignment not found');
  if ([S.DELIVERED, S.CANCELLED].includes(assignment.status)) {
    throw ApiError.badRequest(`This assignment is already ${assignment.status}`);
  }

  const updated = await Assignment.findOneAndUpdate(
    { _id: assignment._id, status: assignment.status },
    {
      $set: {
        status: S.CANCELLED,
        cancelledAt: new Date(),
        cancellationReason: String(reason).slice(0, 500),
        isActive: false,
        currentOfferId: null,
        offerExpiresAt: null,
      },
      $push: { timeline: timeline(S.CANCELLED, by?._id || null, byRole, reason) },
    },
    { new: true }
  );
  if (!updated) throw ApiError.conflict('The assignment changed. Please refresh.');

  await AssignmentOffer.updateMany(
    { assignmentId: updated._id, status: 'pending' },
    { $set: { status: 'cancelled', respondedAt: new Date() } }
  );
  await Pickup.updateOne(
    { _id: updated.pickupId },
    { $set: { status: PICKUP_STATUS.CANCELLED, isActive: false } }
  );
  if (updated.volunteerId) {
    await VolunteerProfile.updateOne(
      { userId: updated.volunteerId },
      { $set: { availability: 'AVAILABLE', activeAssignmentId: null }, $inc: { cancelledAssignments: 1 } }
    );
    await notify({
      recipientId: updated.volunteerId,
      title: 'Delivery cancelled',
      message: reason ? `The delivery was cancelled: ${reason}` : 'The delivery was cancelled.',
      type: 'WARNING',
      relatedDonationId: updated.donationId,
    });
  }
  await notify({
    recipientId: updated.ngoId,
    title: 'Delivery cancelled',
    message: reason ? `The assignment was cancelled: ${reason}` : 'The assignment was cancelled.',
    type: 'WARNING',
    relatedDonationId: updated.donationId,
  });
  await broadcast(updated, 'assignment:cancelled', { reason });
  return updated;
}

/** Called when a donor/NGO cancels the donation or withdraws the task. */
async function cancelAssignmentsForDonation(donationId, reason, by, byRole = 'SYSTEM') {
  const active = await Assignment.find({ donationId, isActive: true });
  for (const assignment of active) {
    // eslint-disable-next-line no-await-in-loop
    await cancelAssignment({ assignmentId: assignment._id, by, reason, byRole }).catch(() => {});
  }
}

/** Records a GPS update; throttling is enforced by the controller. */
async function recordLocation({ volunteer, lat, lng, accuracy, speed, heading, source = 'GPS' }) {
  const point = toGeoPoint({ lat, lng });
  if (!point) throw ApiError.badRequest('Valid latitude and longitude are required');
  const now = new Date();
  const profile = await VolunteerProfile.findOneAndUpdate(
    { userId: volunteer._id },
    {
      $set: {
        currentLocation: point,
        locationUpdatedAt: now,
        locationAccuracyMeters: accuracy ?? null,
        locationSource: source,
        lastSeenAt: now,
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );

  const active = await Assignment.findOne({
    volunteerId: volunteer._id,
    isActive: true,
    status: { $in: ACTIVE_STATUSES },
  }).lean();

  await VolunteerLocation.create({
    volunteerId: volunteer._id,
    assignmentId: active?._id || null,
    location: point,
    accuracyMeters: accuracy ?? null,
    speedKph: speed ?? null,
    heading: heading ?? null,
    recordedAt: now,
  }).catch(() => {});

  const payload = {
    volunteerId: String(volunteer._id),
    name: volunteer.name,
    lat,
    lng,
    accuracy: accuracy ?? null,
    speed: speed ?? null,
    heading: heading ?? null,
    at: now.toISOString(),
    assignmentId: active?._id ? String(active._id) : null,
    status: active?.status || null,
  };

  emitToRole('ADMIN', 'volunteer:location', payload);
  if (active) {
    emitToUser(active.ngoId, 'volunteer:location', payload);
    if (active.donorId) emitToUser(active.donorId, 'volunteer:location', payload);
    emitToUser(volunteer._id, 'volunteer:location', payload);
  }
  return { profile, active, payload };
}

async function getCurrentForVolunteer(volunteerId) {
  return Assignment.findOne({
    volunteerId,
    isActive: true,
    status: { $in: ACTIVE_STATUSES },
  })
    .populate('donationId', 'foodName category quantity unit imageUrl safeConsumptionDeadline pickupAddress city contactName contactPhone')
    .populate('ngoId', 'name organizationName address city phone location')
    .populate('donorId', 'name phone address city');
}

module.exports = {
  OFFER_TTL_MS,
  RADII_KM,
  MAX_RADIUS_KM,
  ensureProfile,
  findCandidates,
  createDispatchForDonation,
  startDispatchForPickup,
  offerNext,
  expireOffer,
  processExpiredOffers,
  startDispatchWorker,
  acceptOffer,
  rejectOffer,
  updateDeliveryStatus,
  manualAssign,
  cancelAssignment,
  cancelAssignmentsForDonation,
  recordLocation,
  getCurrentForVolunteer,
  toAssignmentJSON,
  HANDOVER,
  MAX_CODE_ATTEMPTS,
  issueHandoverCode,
  verifyHandover,
};
