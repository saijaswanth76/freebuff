const mongoose = require('mongoose');
const Assignment = require('../models/Assignment');
const AssignmentOffer = require('../models/AssignmentOffer');
const VolunteerProfile = require('../models/VolunteerProfile');
const VolunteerLocation = require('../models/VolunteerLocation');
const User = require('../models/User');
const Pickup = require('../models/Pickup');
const Donation = require('../models/Donation');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { ok } = require('../utils/respond');
const { toGeoPoint, toLatLng, roadDistanceKm } = require('../services/geoService');
const { emitToRole } = require('../realtime');
const { notify } = require('../services/notificationService');
const { recordAudit } = require('../services/auditService');
const dispatch = require('../services/dispatchService');
const { ASSIGNMENT_STATUS, ACTIVE_STATUSES } = require('../models/Assignment');

const shape = (assignment) => dispatch.toAssignmentJSON(assignment);

const assignmentPopulate = (query) =>
  query
    .populate('donationId', 'foodName category quantity unit imageUrl safeConsumptionDeadline pickupAddress city contactName contactPhone status')
    .populate('ngoId', 'name organizationName address city phone location')
    .populate('donorId', 'name phone address city')
    .populate('volunteerId', 'name phone city address');

const paginationOf = (query, total) => {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 10));
  return { page, limit, total, pages: Math.ceil(total / limit) || 1 };
};

/* ------------------------------------------------------------------ */
/* Volunteer profile + availability                                    */
/* ------------------------------------------------------------------ */

const getProfile = asyncHandler(async (req, res) => {
  const profile = await dispatch.ensureProfile(req.user._id);
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const [locationHistory, todayDeliveries, totalDeliveries] = await Promise.all([
    VolunteerLocation.find({ volunteerId: req.user._id }).sort({ recordedAt: -1 }).limit(20).lean(),
    Assignment.countDocuments({
      volunteerId: req.user._id,
      status: ASSIGNMENT_STATUS.DELIVERED,
      deliveredAt: { $gte: startOfDay },
    }),
    Assignment.countDocuments({ volunteerId: req.user._id, status: ASSIGNMENT_STATUS.DELIVERED }),
  ]);
  return ok(res, {
    profile,
    user: req.user.toJSON(),
    locationHistory,
    stats: { todayDeliveries, totalDeliveries },
    dispatchRadiiKm: dispatch.RADII_KM,
    offerTtlSeconds: Math.round(dispatch.OFFER_TTL_MS / 1000),
  });
});

const updateProfile = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const userPatch = {};
  ['name', 'phone', 'address', 'city'].forEach((field) => {
    if (typeof body[field] === 'string' && body[field].trim()) userPatch[field] = body[field].trim();
  });
  if (body.avatarUrl !== undefined) userPatch.avatarUrl = String(body.avatarUrl).slice(0, 500);

  const user = await User.findByIdAndUpdate(req.user._id, { $set: userPatch }, { new: true, runValidators: true });
  const profile = await dispatch.ensureProfile(req.user._id);
  if (typeof body.vehicleType === 'string') profile.vehicleType = body.vehicleType;
  if (body.maxConcurrentAssignments !== undefined) {
    profile.maxConcurrentAssignments = Math.min(3, Math.max(1, Number(body.maxConcurrentAssignments) || 1));
  }
  if (body.latitude !== undefined && body.longitude !== undefined) {
    const point = toGeoPoint({ lat: body.latitude, lng: body.longitude });
    if (!point) throw ApiError.badRequest('Invalid latitude or longitude');
    profile.currentLocation = point;
    profile.locationUpdatedAt = new Date();
    profile.locationSource = 'MANUAL';
  }
  await profile.save();
  return ok(res, { profile, user: user.toJSON() }, 'Profile updated');
});

const submitVerification = asyncHandler(async (req, res) => {
  const profile = await dispatch.ensureProfile(req.user._id);
  if (profile.identityStatus === 'VERIFIED') {
    return ok(res, { profile }, 'Your identity is already verified');
  }
  const documentType = String(req.body.documentType || '').trim();
  const documentLast4 = String(req.body.documentLast4 || '').trim();
  if (documentType.length < 2) throw ApiError.badRequest('Choose a document type');
  if (!/^[A-Za-z0-9]{4}$/.test(documentLast4)) {
    throw ApiError.badRequest('Enter the last 4 characters of the document number');
  }
  profile.documentType = documentType.slice(0, 40);
  profile.documentLast4 = documentLast4.toUpperCase();
  profile.identityStatus = 'PENDING';
  profile.verificationNote = String(req.body.note || '').slice(0, 500);
  profile.isOnline = false;
  profile.availability = 'OFFLINE';
  await profile.save();

  await notify({
    recipientId: req.user._id,
    title: 'Verification submitted',
    message: 'Your volunteer verification is pending administrator review.',
    type: 'ACCOUNT',
  });
  emitToRole('ADMIN', 'volunteer:verification', {
    volunteerId: String(req.user._id),
    name: req.user.name,
    status: 'PENDING',
  });
  return ok(res, { profile }, 'Verification submitted for review');
});

const setAvailability = asyncHandler(async (req, res) => {
  const profile = await dispatch.ensureProfile(req.user._id);
  if (profile.identityStatus !== 'VERIFIED') {
    throw ApiError.forbidden('Your identity must be verified before you can go online.');
  }
  const wantsOnline = Boolean(req.body.isOnline);
  const active = await Assignment.findOne({
    volunteerId: req.user._id,
    isActive: true,
    status: { $in: ACTIVE_STATUSES },
  });
  if (!wantsOnline && active) {
    throw ApiError.badRequest('Finish or hand over your active delivery before going offline.');
  }
  if (wantsOnline && !toLatLng(profile.currentLocation)) {
    throw new ApiError(
      400,
      'Share your current location before going online.',
      [{ field: 'location', message: 'Location is required to receive nearby deliveries.' }]
    );
  }

  profile.isOnline = wantsOnline;
  profile.availability = wantsOnline ? (active ? 'BUSY' : 'AVAILABLE') : 'OFFLINE';
  profile.lastSeenAt = new Date();
  await profile.save();

  emitToRole('ADMIN', 'volunteer:availability', {
    volunteerId: String(req.user._id),
    name: req.user.name,
    isOnline: profile.isOnline,
    availability: profile.availability,
  });
  return ok(res, { profile }, wantsOnline ? 'You are online' : 'You are offline');
});

const updateLocation = asyncHandler(async (req, res) => {
  const profile = await dispatch.ensureProfile(req.user._id);
  const MIN_INTERVAL_MS = Number(process.env.LOCATION_MIN_INTERVAL_MS || 3000);
  const last = profile.locationUpdatedAt ? new Date(profile.locationUpdatedAt).getTime() : 0;
  if (last && Date.now() - last < MIN_INTERVAL_MS && req.body.force !== true) {
    throw new ApiError(429, 'Location updates are throttled. Try again in a few seconds.');
  }
  const lat = Number(req.body.latitude);
  const lng = Number(req.body.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw ApiError.badRequest('Valid latitude and longitude are required');
  }
  const { profile: updated, payload } = await dispatch.recordLocation({
    volunteer: req.user,
    lat,
    lng,
    accuracy: req.body.accuracy,
    speed: req.body.speed,
    heading: req.body.heading,
    source: req.body.source === 'MANUAL' ? 'MANUAL' : 'GPS',
  });
  return ok(res, { profile: updated, location: payload }, 'Location updated');
});

/* ------------------------------------------------------------------ */
/* Offers                                                              */
/* ------------------------------------------------------------------ */

const listOffers = asyncHandler(async (req, res) => {
  const offers = await AssignmentOffer.find({
    volunteerId: req.user._id,
    status: 'pending',
    expiresAt: { $gt: new Date() },
  })
    .sort({ expiresAt: 1 })
    .populate({
      path: 'assignmentId',
      populate: [
        { path: 'donationId', select: 'foodName category quantity unit imageUrl safeConsumptionDeadline' },
        { path: 'ngoId', select: 'name organizationName address city' },
      ],
    })
    .lean();
  return ok(res, { offers, offerTtlSeconds: Math.round(dispatch.OFFER_TTL_MS / 1000) });
});

const acceptOffer = asyncHandler(async (req, res) => {
  const { assignment, offer } = await dispatch.acceptOffer(req.params.id, req.user, String(req.body.note || ''));
  return ok(res, { assignment: shape(assignment), offer }, 'Delivery accepted');
});

const rejectOffer = asyncHandler(async (req, res) => {
  const offer = await dispatch.rejectOffer(req.params.id, req.user, String(req.body.reason || ''));
  return ok(res, { offer }, 'Delivery request declined');
});

/* ------------------------------------------------------------------ */
/* Assignments                                                        */
/* ------------------------------------------------------------------ */

const currentAssignment = asyncHandler(async (req, res) => {
  const assignment = await dispatch.getCurrentForVolunteer(req.user._id);
  const profile = await dispatch.ensureProfile(req.user._id);
  return ok(res, { assignment: assignment ? shape(assignment) : null, profile });
});

const listMyAssignments = asyncHandler(async (req, res) => {
  const filter = { volunteerId: req.user._id };
  if (req.query.status) {
    const statuses = String(req.query.status).split(',').filter((s) => Object.values(ASSIGNMENT_STATUS).includes(s));
    if (statuses.length) filter.status = { $in: statuses };
  }
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
  const [items, total, stats] = await Promise.all([
    assignmentPopulate(Assignment.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)),
    Assignment.countDocuments(filter),
    Assignment.aggregate([
      { $match: { volunteerId: req.user._id } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
  ]);
  const byStatus = Object.fromEntries(stats.map((s) => [s._id, s.count]));
  return ok(res, {
    assignments: items.map(shape),
    byStatus,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
  });
});

const getMyAssignment = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw ApiError.notFound('Assignment not found');
  const assignment = await assignmentPopulate(
    Assignment.findOne({ _id: req.params.id, volunteerId: req.user._id })
  );
  if (!assignment) throw ApiError.notFound('Assignment not found');
  const locations = await VolunteerLocation.find({ volunteerId: req.user._id })
    .sort({ recordedAt: -1 })
    .limit(50)
    .lean();
  return ok(res, { assignment: shape(assignment), locations });
});

const updateDeliveryStatus = asyncHandler(async (req, res) => {
  const assignment = await dispatch.updateDeliveryStatus({
    assignmentId: req.params.id,
    volunteer: req.user,
    nextStatus: req.body.status,
    note: String(req.body.note || '').slice(0, 500),
  });
  const populated = await assignmentPopulate(Assignment.findById(assignment._id));
  return ok(res, { assignment: shape(populated) }, 'Delivery status updated');
});

/**
 * POST /api/volunteer/assignments/:id/verify
 * Confirms the pickup or delivery handover with the 6-digit code and moves the
 * delivery to the next status in one step.
 */
const verifyHandover = asyncHandler(async (req, res) => {
  const assignment = await dispatch.verifyHandover({
    assignmentId: req.params.id,
    volunteer: req.user,
    stage: req.body.stage,
    code: req.body.code,
    note: String(req.body.note || '').slice(0, 500),
    photoUrl: String(req.body.photoUrl || '').slice(0, 500),
  });
  const populated = await assignmentPopulate(Assignment.findById(assignment._id));
  return ok(
    res,
    { assignment: shape(populated) },
    req.body.stage === 'pickup' ? 'Pickup verified' : 'Delivery verified'
  );
});

/**
 * GET /api/donations/:id/handover-code
 * Gives the pickup code to the donor and the delivery code to the NGO.
 * The volunteer never receives either code.
 */
const handoverCodes = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw ApiError.notFound('Donation not found');
  const donation = await Donation.findById(req.params.id).select('donorId acceptedByNgoId');
  if (!donation) throw ApiError.notFound('Donation not found');

  const isDonor = String(donation.donorId || '') === String(req.user._id);
  const isNgo = String(donation.acceptedByNgoId || '') === String(req.user._id);
  const isAdmin = req.user.role === 'ADMIN';
  if (!isDonor && !isNgo && !isAdmin) {
    throw ApiError.forbidden('Only the donor and the NGO can see the handover code');
  }

  const assignment = await Assignment.findOne({ donationId: donation._id }).sort({ createdAt: -1 });
  if (!assignment) return ok(res, { codes: null });

  const codes = {};
  if (isDonor || isAdmin) codes.pickup = (await dispatch.issueHandoverCode(assignment._id, 'pickup')).code;
  if (isNgo || isAdmin) codes.delivery = (await dispatch.issueHandoverCode(assignment._id, 'delivery')).code;

  return ok(res, {
    assignmentId: String(assignment._id),
    status: assignment.status,
    codes,
    pickupVerified: Boolean(assignment.pickupVerifiedAt),
    deliveryVerified: Boolean(assignment.deliveryVerifiedAt),
  });
});

/* ------------------------------------------------------------------ */
/* Admin monitoring + control                                          */
/* ------------------------------------------------------------------ */

const adminOverview = asyncHandler(async (req, res) => {
  const [totalVolunteers, verified, pendingVerification, online, available, activeAssignments, pendingRequests, completedDeliveries] =
    await Promise.all([
      User.countDocuments({ role: 'VOLUNTEER', isActive: true }),
      VolunteerProfile.countDocuments({ identityStatus: 'VERIFIED' }),
      VolunteerProfile.countDocuments({ identityStatus: 'PENDING' }),
      VolunteerProfile.countDocuments({ isOnline: true }),
      VolunteerProfile.countDocuments({ isOnline: true, availability: 'AVAILABLE', identityStatus: 'VERIFIED' }),
      Assignment.countDocuments({ isActive: true, status: { $in: ACTIVE_STATUSES } }),
      Assignment.countDocuments({ isActive: true, status: { $in: [ASSIGNMENT_STATUS.SEARCHING, ASSIGNMENT_STATUS.OFFERED, ASSIGNMENT_STATUS.PENDING] } }),
      Assignment.countDocuments({ status: ASSIGNMENT_STATUS.DELIVERED }),
    ]);

  const profiles = await VolunteerProfile.find({ currentLocation: { $exists: true } })
    .sort({ locationUpdatedAt: -1 })
    .limit(200)
    .populate('userId', 'name phone city isActive')
    .lean();
  const activeByVolunteer = await Assignment.find({
    volunteerId: { $in: profiles.map((p) => p.userId?._id).filter(Boolean) },
    isActive: true,
    status: { $in: ACTIVE_STATUSES },
  })
    .populate('donationId', 'foodName')
    .lean();
  const assignmentMap = new Map(activeByVolunteer.map((a) => [String(a.volunteerId), a]));

  const liveVolunteers = profiles
    .filter((p) => p.userId)
    .map((p) => {
      const ll = toLatLng(p.currentLocation);
      const active = assignmentMap.get(String(p.userId._id));
      return {
        id: String(p.userId._id),
        name: p.userId.name,
        phone: p.userId.phone,
        city: p.userId.city,
        isActive: p.userId.isActive,
        isOnline: p.isOnline,
        availability: p.availability,
        identityStatus: p.identityStatus,
        ratingAverage: p.ratingAverage,
        completedDeliveries: p.completedDeliveries,
        lat: ll?.lat ?? null,
        lng: ll?.lng ?? null,
        locationUpdatedAt: p.locationUpdatedAt,
        activeAssignment: active
          ? { id: String(active._id), status: active.status, foodName: active.donationId?.foodName || '' }
          : null,
      };
    });

  const dispatchVolunteers = await VolunteerProfile.find({ identityStatus: 'VERIFIED' })
    .sort({ isOnline: -1, completedDeliveries: -1 })
    .limit(300)
    .populate('userId', 'name phone city isActive')
    .lean();
  const pendingVerifications = await VolunteerProfile.find({ identityStatus: 'PENDING' })
    .sort({ updatedAt: 1 })
    .limit(50)
    .populate('userId', 'name phone email city address createdAt')
    .lean();

  const [pendingOffers, recentAssignments] = await Promise.all([
    AssignmentOffer.find({ status: 'pending', expiresAt: { $gt: new Date() } })
      .sort({ expiresAt: 1 })
      .populate('volunteerId', 'name phone')
      .populate({ path: 'assignmentId', populate: { path: 'donationId', select: 'foodName city' } })
      .lean(),
    assignmentPopulate(Assignment.find().sort({ createdAt: -1 }).limit(20)),
  ]);

  return ok(res, {
    stats: {
      totalVolunteers,
      verifiedVolunteers: verified,
      pendingVerification,
      onlineVolunteers: online,
      availableVolunteers: available,
      activeAssignments,
      pendingRequests,
      completedDeliveries,
    },
    liveVolunteers,
    dispatchVolunteers: dispatchVolunteers
      .filter((p) => p.userId && p.userId.isActive)
      .map((p) => {
        const ll = toLatLng(p.currentLocation);
        return {
          id: String(p.userId._id),
          name: p.userId.name,
          phone: p.userId.phone,
          city: p.userId.city,
          isOnline: p.isOnline,
          availability: p.availability,
          ratingAverage: p.ratingAverage,
          completedDeliveries: p.completedDeliveries,
          lat: ll?.lat ?? null,
          lng: ll?.lng ?? null,
        };
      }),
    pendingVerifications: pendingVerifications
      .filter((p) => p.userId)
      .map((p) => ({
        id: String(p.userId._id),
        name: p.userId.name,
        email: p.userId.email,
        phone: p.userId.phone,
        city: p.userId.city,
        address: p.userId.address,
        documentType: p.documentType,
        documentLast4: p.documentLast4,
        submittedAt: p.updatedAt,
      })),
    pendingOffers,
    recentAssignments: recentAssignments.map(shape),
    radiiKm: dispatch.RADII_KM,
    offerTtlSeconds: Math.round(dispatch.OFFER_TTL_MS / 1000),
  });
});

const adminListAssignments = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.status) {
    const statuses = String(req.query.status).split(',').filter((s) => Object.values(ASSIGNMENT_STATUS).includes(s));
    if (statuses.length) filter.status = { $in: statuses };
  }
  if (req.query.volunteerId && mongoose.isValidObjectId(req.query.volunteerId)) filter.volunteerId = req.query.volunteerId;
  if (req.query.donationId && mongoose.isValidObjectId(req.query.donationId)) filter.donationId = req.query.donationId;
  if (req.query.active === 'true') filter.isActive = true;
  if (req.query.search) {
    const rx = new RegExp(String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const ids = await Donation.find({ foodName: rx }).distinct('_id');
    filter.donationId = { $in: ids };
  }
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 15));
  const [items, total] = await Promise.all([
    assignmentPopulate(Assignment.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)),
    Assignment.countDocuments(filter),
  ]);
  return ok(res, { assignments: items.map(shape), pagination: paginationOf({ page, limit }, total) });
});

const adminGetAssignment = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw ApiError.notFound('Assignment not found');
  const assignment = await assignmentPopulate(Assignment.findById(req.params.id));
  if (!assignment) throw ApiError.notFound('Assignment not found');
  const [offers, locations, pickup] = await Promise.all([
    AssignmentOffer.find({ assignmentId: assignment._id }).sort({ createdAt: 1 }).populate('volunteerId', 'name phone').lean(),
    VolunteerLocation.find({ assignmentId: assignment._id }).sort({ recordedAt: 1 }).limit(200).lean(),
    Pickup.findById(assignment.pickupId).lean(),
  ]);
  return ok(res, { assignment: shape(assignment), offers, locations, pickup });
});

const adminAssign = asyncHandler(async (req, res) => {
  const assignment = await dispatch.manualAssign({
    assignmentId: req.params.id,
    volunteerId: req.body.volunteerId,
    admin: req.user,
    reason: String(req.body.reason || '').slice(0, 300),
  });
  await recordAudit({
    req,
    action: 'ASSIGN_VOLUNTEER',
    targetType: 'Assignment',
    targetId: assignment._id,
    details: `Manual assignment to volunteer ${req.body.volunteerId}`,
  });
  const populated = await assignmentPopulate(Assignment.findById(assignment._id));
  return ok(res, { assignment: shape(populated) }, 'Volunteer assigned');
});

const adminReassign = asyncHandler(async (req, res) => {
  const assignment = await dispatch.manualAssign({
    assignmentId: req.params.id,
    volunteerId: req.body.volunteerId,
    admin: req.user,
    reason: String(req.body.reason || '').slice(0, 300),
    allowReassign: true,
  });
  await recordAudit({
    req,
    action: 'REASSIGN_VOLUNTEER',
    targetType: 'Assignment',
    targetId: assignment._id,
    details: `Reassigned to volunteer ${req.body.volunteerId}`,
  });
  const populated = await assignmentPopulate(Assignment.findById(assignment._id));
  return ok(res, { assignment: shape(populated) }, 'Assignment updated');
});

const adminCancel = asyncHandler(async (req, res) => {
  const assignment = await dispatch.cancelAssignment({
    assignmentId: req.params.id,
    by: req.user,
    reason: String(req.body.reason || '').slice(0, 500),
    byRole: 'ADMIN',
  });
  await recordAudit({
    req,
    action: 'CANCEL_ASSIGNMENT',
    targetType: 'Assignment',
    targetId: assignment._id,
    details: String(req.body.reason || 'Cancelled by administrator'),
  });
  return ok(res, { assignment: shape(assignment) }, 'Assignment cancelled');
});

const adminVerifyVolunteer = asyncHandler(async (req, res) => {
  const user = await User.findOne({ _id: req.params.id, role: 'VOLUNTEER' });
  if (!user) throw ApiError.notFound('Volunteer not found');
  const profile = await dispatch.ensureProfile(user._id);
  const status = req.body.status;
  if (!['VERIFIED', 'REJECTED'].includes(status)) {
    throw ApiError.badRequest('status must be VERIFIED or REJECTED');
  }
  profile.identityStatus = status;
  profile.verificationNote = String(req.body.note || '').slice(0, 500);
  profile.verifiedBy = req.user._id;
  profile.verifiedAt = new Date();
  profile.phoneVerified = status === 'VERIFIED';
  if (status === 'REJECTED') {
    profile.isOnline = false;
    profile.availability = 'OFFLINE';
  }
  await profile.save();

  await notify({
    recipientId: user._id,
    title: status === 'VERIFIED' ? 'Volunteer verification approved' : 'Volunteer verification rejected',
    message:
      status === 'VERIFIED'
        ? 'Your identity and phone are verified. Toggle online to receive delivery requests.'
        : `Your verification was rejected.${profile.verificationNote ? ` Reason: ${profile.verificationNote}` : ''}`,
    type: status === 'VERIFIED' ? 'SUCCESS' : 'WARNING',
  });
  emitToRole('ADMIN', 'volunteer:verification', { volunteerId: String(user._id), name: user.name, status });

  await recordAudit({
    req,
    action: status === 'VERIFIED' ? 'VERIFY_VOLUNTEER' : 'REJECT_VOLUNTEER',
    targetType: 'User',
    targetId: user._id,
    details: profile.verificationNote,
  });
  return ok(res, { profile }, `Volunteer ${status.toLowerCase()}`);
});

const adminVolunteerDispatch = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw ApiError.notFound('Volunteer not found');
  const user = await User.findOne({ _id: req.params.id, role: 'VOLUNTEER' });
  if (!user) throw ApiError.notFound('Volunteer not found');
  const profile = await dispatch.ensureProfile(user._id);
  const [assignments, locations, offers] = await Promise.all([
    assignmentPopulate(Assignment.find({ volunteerId: user._id }).sort({ createdAt: -1 }).limit(30)),
    VolunteerLocation.find({ volunteerId: user._id }).sort({ recordedAt: -1 }).limit(100).lean(),
    AssignmentOffer.find({ volunteerId: user._id, status: 'pending', expiresAt: { $gt: new Date() } })
      .populate('assignmentId')
      .lean(),
  ]);
  return ok(res, {
    volunteer: user.toJSON(),
    profile,
    assignments: assignments.map(shape),
    locations,
    offers,
  });
});

const adminCancelStale = asyncHandler(async (req, res) => {
  const expired = await dispatch.processExpiredOffers(200);
  return ok(res, { processed: expired.length }, 'Expired offers processed');
});

/* ------------------------------------------------------------------ */
/* NGO                                                                 */
/* ------------------------------------------------------------------ */

const ngoAssignments = asyncHandler(async (req, res) => {
  const filter = { ngoId: req.user._id };
  if (req.query.status) filter.status = req.query.status;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
  const [items, total] = await Promise.all([
    assignmentPopulate(Assignment.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)),
    Assignment.countDocuments(filter),
  ]);
  return ok(res, { assignments: items.map(shape), pagination: paginationOf({ page, limit }, total) });
});

const ngoStartDispatch = asyncHandler(async (req, res) => {
  const donation = await Donation.findById(req.params.id);
  if (!donation) throw ApiError.notFound('Donation not found');
  if (String(donation.acceptedByNgoId || '') !== String(req.user._id)) {
    throw ApiError.forbidden('You can only dispatch donations your NGO accepted');
  }
  if (donation.status !== 'ACCEPTED') {
    throw ApiError.badRequest(`Dispatch is only possible while the donation is ACCEPTED (current: ${donation.status})`);
  }
  let pickup = await Pickup.findOne({ donationId: donation._id, isActive: true });
  if (!pickup) {
    pickup = await Pickup.create({
      donationId: donation._id,
      ngoId: req.user._id,
      volunteerId: null,
      pickupAddress: donation.pickupAddress,
      deliveryAddress: [req.user.organizationName, req.user.address, req.user.city].filter(Boolean).join(', ') || req.user.city,
      pickupLocation: toGeoPoint(donation.pickupLocation),
      deliveryLocation: toGeoPoint(req.user.location),
      status: 'OPEN',
      isActive: true,
    });
  }
  const assignment = await dispatch.startDispatchForPickup({
    pickup,
    donation,
    ngo: req.user,
    notes: String(req.body.notes || ''),
  });
  if (!assignment) {
    throw ApiError.badRequest('Add coordinates to the pickup and your NGO base location before starting automatic dispatch.');
  }
  const populated = await assignmentPopulate(Assignment.findById(assignment._id));
  return ok(res, { assignment: shape(populated), pickup }, 'Volunteer search started', 201);
});

const ngoSetLocation = asyncHandler(async (req, res) => {
  const point = toGeoPoint({ lat: req.body.latitude, lng: req.body.longitude });
  if (!point) throw ApiError.badRequest('Valid latitude and longitude are required');
  const patch = { location: point };
  if (req.body.address) patch.address = String(req.body.address).slice(0, 200);
  const user = await User.findByIdAndUpdate(req.user._id, { $set: patch }, { new: true });
  return ok(res, { user: user.toJSON() }, 'NGO base location saved');
});

/** Distance preview used by the NGO confirmation dialog and the admin UI. */
const distancePreview = asyncHandler(async (req, res) => {
  const from = toLatLng({ lat: req.query.fromLat, lng: req.query.fromLng });
  const to = toLatLng({ lat: req.query.toLat, lng: req.query.toLng });
  if (!from || !to) throw ApiError.badRequest('Valid from/to coordinates are required');
  return ok(res, { distanceKm: roadDistanceKm(from, to), straightKm: require('../services/geoService').haversineKm(from, to) });
});

module.exports = {
  getProfile,
  updateProfile,
  submitVerification,
  setAvailability,
  updateLocation,
  listOffers,
  acceptOffer,
  rejectOffer,
  currentAssignment,
  listMyAssignments,
  getMyAssignment,
  updateDeliveryStatus,
  verifyHandover,
  handoverCodes,
  adminOverview,
  adminListAssignments,
  adminGetAssignment,
  adminAssign,
  adminReassign,
  adminCancel,
  adminVerifyVolunteer,
  adminVolunteerDispatch,
  adminCancelStale,
  ngoAssignments,
  ngoStartDispatch,
  ngoSetLocation,
  distancePreview,
};
