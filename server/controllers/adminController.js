const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Donation = require('../models/Donation');
const Pickup = require('../models/Pickup');
const DonationHistory = require('../models/DonationHistory');
const AuditLog = require('../models/AuditLog');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { ok } = require('../utils/respond');
const { buildDonationQuery, escapeRegex } = require('../utils/query');
const { DONATION_STATUS, PICKUP_STATUS, isDonationTransitionAllowed } = require('../utils/statusFlow');
const { notify } = require('../services/notificationService');
const { recordAudit } = require('../services/auditService');

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const monthKey = (date) => {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** Builds a continuous list of the last `count` YYYY-MM keys ending at now. */
const lastMonthKeys = (count) => {
  const keys = [];
  const now = new Date();
  for (let i = count - 1; i >= 0; i -= 1) {
    keys.push(monthKey(new Date(now.getFullYear(), now.getMonth() - i, 1)));
  }
  return keys;
};

const fillMonths = (rows, keys, valueField = 'count') => {
  const map = new Map(rows.map((r) => [r._id, r[valueField]]));
  return keys.map((k) => ({ month: k, value: Number(map.get(k) || 0) }));
};

const pageParams = (query, defaultLimit = 15, maxLimit = 100) => {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, parseInt(query.limit, 10) || defaultLimit));
  return { page, limit, skip: (page - 1) * limit };
};

/** Existing records created before admin verification was added count as pending. */
const PENDING_VERIFICATION = {
  $or: [{ verificationStatus: 'PENDING' }, { verificationStatus: { $exists: false } }],
};

const isObjectId = (id) => mongoose.isValidObjectId(id);

/** "YYYY-MM-DD" -> { $gte, $lte } for a whole-day range (validated). */
const dateRange = (from, to) => {
  const range = {};
  if (from) {
    const d = new Date(from);
    if (Number.isNaN(d.getTime())) throw ApiError.badRequest('Invalid "from" date');
    d.setHours(0, 0, 0, 0);
    range.$gte = d;
  }
  if (to) {
    const d = new Date(to);
    if (Number.isNaN(d.getTime())) throw ApiError.badRequest('Invalid "to" date');
    d.setHours(23, 59, 59, 999);
    range.$lte = d;
  }
  return range;
};

/* ------------------------------------------------------------------ */
/* Dashboard                                                           */
/* ------------------------------------------------------------------ */

/** GET /api/admin/dashboard */
const dashboard = asyncHandler(async (req, res) => {
  const [
    usersByRole,
    totalUsers,
    donationsByStatus,
    totalDonations,
    totalPickups,
    activePickups,
    pendingVerification,
    verifiedDonations,
    distributed,
    recentDonations,
    recentUsers,
    byCategory,
    donationsByMonthRaw,
    usersByMonthRaw,
    pickupsByMonthRaw,
    ngoActivity,
    volunteerActivity,
    pendingNgoCount,
  ] = await Promise.all([
    User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]),
    User.countDocuments(),
    Donation.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Donation.countDocuments(),
    Pickup.countDocuments(),
    Pickup.countDocuments({ status: { $in: [PICKUP_STATUS.OPEN, PICKUP_STATUS.ASSIGNED, PICKUP_STATUS.COLLECTED] } }),
    Donation.countDocuments(PENDING_VERIFICATION),
    Donation.countDocuments({ verificationStatus: 'VERIFIED' }),
    Donation.aggregate([
      { $match: { status: { $in: [DONATION_STATUS.DISTRIBUTED, DONATION_STATUS.COMPLETED] } } },
      { $group: { _id: null, quantity: { $sum: '$quantity' } } },
    ]),
    Donation.find().sort({ createdAt: -1 }).limit(8).populate('donorId', 'name role city').lean(),
    User.find().sort({ createdAt: -1 }).limit(6).select('name email role city verificationStatus isActive createdAt').lean(),
    Donation.aggregate([{ $group: { _id: '$category', count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
    Donation.aggregate([
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } }, count: { $sum: 1 } } },
    ]),
    User.aggregate([
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } }, count: { $sum: 1 } } },
    ]),
    Pickup.aggregate([
      { $match: { status: { $in: [PICKUP_STATUS.DELIVERED, PICKUP_STATUS.CONFIRMED] } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: { $ifNull: ['$distributedAt', '$deliveredAt'] } } },
          count: { $sum: 1 },
        },
      },
    ]),
    Donation.aggregate([
      { $match: { acceptedByNgoId: { $ne: null } } },
      { $group: { _id: '$acceptedByNgoId', accepted: { $sum: 1 }, completed: { $sum: { $cond: [{ $eq: ['$status', DONATION_STATUS.COMPLETED] }, 1, 0] } } } },
      { $sort: { accepted: -1 } },
      { $limit: 5 },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'ngo' } },
      { $unwind: { path: '$ngo', preserveNullAndEmptyArrays: true } },
      { $project: { _id: 0, name: { $ifNull: ['$ngo.organizationName', '$ngo.name'] }, accepted: 1, completed: 1 } },
    ]),
    Pickup.aggregate([
      { $match: { volunteerId: { $ne: null } } },
      { $group: { _id: '$volunteerId', picked: { $sum: 1 }, delivered: { $sum: { $cond: [{ $in: ['$status', [PICKUP_STATUS.DELIVERED, PICKUP_STATUS.CONFIRMED]] }, 1, 0] } } } },
      { $sort: { picked: -1 } },
      { $limit: 5 },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'volunteer' } },
      { $unwind: { path: '$volunteer', preserveNullAndEmptyArrays: true } },
      { $project: { _id: 0, name: '$volunteer.name', picked: 1, delivered: 1 } },
    ]),
    User.countDocuments({ role: 'NGO', verificationStatus: 'PENDING' }),
  ]);

  const roles = { donors: 0, ngos: 0, volunteers: 0, admins: 0 };
  usersByRole.forEach((row) => {
    if (row._id === 'DONOR') roles.donors = row.count;
    if (row._id === 'NGO') roles.ngos = row.count;
    if (row._id === 'VOLUNTEER') roles.volunteers = row.count;
    if (row._id === 'ADMIN') roles.admins = row.count;
  });

  const status = { pending: 0, completed: 0, cancelled: 0, byStatus: {} };
  donationsByStatus.forEach((row) => {
    status.byStatus[row._id] = row.count;
    if ([DONATION_STATUS.AVAILABLE, DONATION_STATUS.ACCEPTED, DONATION_STATUS.PICKUP_ASSIGNED].includes(row._id)) {
      status.pending += row.count;
    }
    if (row._id === DONATION_STATUS.COMPLETED) status.completed = row.count;
    if ([DONATION_STATUS.CANCELLED, DONATION_STATUS.REJECTED].includes(row._id)) status.cancelled += row.count;
  });

  const monthKeys = lastMonthKeys(6);
  const [activeNgos, activeVolunteers] = await Promise.all([
    User.countDocuments({ role: 'NGO', isActive: true, verificationStatus: 'VERIFIED' }),
    User.countDocuments({ role: 'VOLUNTEER', isActive: true }),
  ]);

  return ok(res, {
    stats: {
      totalUsers,
      ...roles,
      activeNgos,
      activeVolunteers,
      totalDonations,
      pendingDonations: status.pending,
      pendingVerifications: pendingVerification,
      verifiedDonations,
      completedDonations: status.completed,
      cancelledDonations: status.cancelled,
      rejectedDonations: status.byStatus[DONATION_STATUS.REJECTED] || 0,
      inProgressDonations: status.byStatus[DONATION_STATUS.COLLECTED] || 0,
      totalPickups,
      activePickups,
      totalFoodDistributed: distributed[0]?.quantity || 0,
      pendingNgoVerifications: pendingNgoCount,
      byStatus: status.byStatus,
    },
    charts: {
      donationsByStatus: donationsByStatus.map((r) => ({ status: r._id, count: r.count })),
      donationsByCategory: byCategory.map((r) => ({ category: r._id, count: r.count })),
      donationsByMonth: fillMonths(donationsByMonthRaw, monthKeys),
      usersByMonth: fillMonths(usersByMonthRaw, monthKeys),
      distributionsByMonth: fillMonths(pickupsByMonthRaw, monthKeys),
      ngoActivity: ngoActivity.map((r) => ({ name: r.name || 'NGO', accepted: r.accepted, completed: r.completed })),
      volunteerActivity: volunteerActivity.map((r) => ({ name: r.name || 'Volunteer', picked: r.picked, delivered: r.delivered })),
    },
    recentDonations,
    recentUsers,
  });
});

/* ------------------------------------------------------------------ */
/* User management                                                     */
/* ------------------------------------------------------------------ */

/** GET /api/admin/users */
const listUsers = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.role && ['DONOR', 'NGO', 'VOLUNTEER', 'ADMIN'].includes(req.query.role)) filter.role = req.query.role;
  if (req.query.isActive === 'true' || req.query.isActive === 'false') filter.isActive = req.query.isActive === 'true';
  if (req.query.verificationStatus) filter.verificationStatus = req.query.verificationStatus;
  if (req.query.city) filter.city = new RegExp(escapeRegex(req.query.city), 'i');
  if (req.query.search) {
    const rx = new RegExp(escapeRegex(req.query.search), 'i');
    filter.$or = [{ name: rx }, { email: rx }, { organizationName: rx }, { city: rx }, { phone: rx }];
  }

  const { page, limit, skip } = pageParams(req.query);

  const [items, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    User.countDocuments(filter),
  ]);

  return ok(res, {
    users: items,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
  });
});

/** GET /api/admin/users/:id - profile plus activity summary. */
const getUser = asyncHandler(async (req, res) => {
  if (!isObjectId(req.params.id)) throw ApiError.notFound('User not found');
  const user = await User.findById(req.params.id);
  if (!user) throw ApiError.notFound('User not found');

  const [donations, accepted, pickups, history] = await Promise.all([
    Donation.countDocuments({ donorId: user._id }),
    Donation.countDocuments({ acceptedByNgoId: user._id }),
    Pickup.countDocuments(user.role === 'VOLUNTEER' ? { volunteerId: user._id } : { ngoId: user._id }),
    DonationHistory.find({ updatedBy: user._id }).sort({ timestamp: -1 }).limit(10).populate('donationId', 'foodName status').lean(),
  ]);

  return ok(res, { user, activity: { donations, accepted, pickups, recentActions: history } });
});

/** PATCH /api/admin/users/:id - correct basic profile fields. */
const updateUser = asyncHandler(async (req, res) => {
  if (!isObjectId(req.params.id)) throw ApiError.notFound('User not found');
  const allowed = ['name', 'email', 'phone', 'city', 'address', 'organizationName', 'organizationDescription', 'donorCategory', 'avatarUrl'];
  const patch = {};
  allowed.forEach((key) => {
    if (typeof req.body[key] === 'string') patch[key] = req.body[key].trim();
  });
  if (Object.keys(patch).length === 0) throw ApiError.badRequest('No editable fields were supplied');

  if (patch.email) {
    const exists = await User.findOne({ email: patch.email.toLowerCase(), _id: { $ne: req.params.id } });
    if (exists) throw ApiError.conflict('Another account already uses this email address');
  }

  const user = await User.findByIdAndUpdate(req.params.id, { $set: patch }, { new: true, runValidators: true });
  if (!user) throw ApiError.notFound('User not found');

  await recordAudit({ req, action: 'USER_UPDATED', targetType: 'User', targetId: user._id, details: `Updated fields: ${Object.keys(patch).join(', ')}` });
  return ok(res, { user }, 'User updated');
});

/** PATCH /api/admin/users/:id/status - activate / deactivate / block. */
const updateUserStatus = asyncHandler(async (req, res) => {
  const { isActive } = req.body;
  if (typeof isActive !== 'boolean') throw ApiError.badRequest('isActive must be a boolean');
  if (String(req.params.id) === String(req.user._id)) {
    throw ApiError.badRequest('You cannot deactivate your own administrator account');
  }
  if (!isObjectId(req.params.id)) throw ApiError.notFound('User not found');

  const user = await User.findByIdAndUpdate(req.params.id, { $set: { isActive } }, { new: true });
  if (!user) throw ApiError.notFound('User not found');

  await notify({
    recipientId: user._id,
    title: isActive ? 'Account activated' : 'Account deactivated',
    message: isActive
      ? 'Your account has been activated by the administrator.'
      : 'Your account has been deactivated by the administrator. Contact support for details.',
    type: 'ACCOUNT',
  });
  await recordAudit({
    req,
    action: isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
    targetType: 'User',
    targetId: user._id,
    details: `${user.name} (${user.email})`,
  });

  return ok(res, { user }, isActive ? 'User activated' : 'User deactivated');
});

/** DELETE /api/admin/users/:id - only for accounts with no linked records. */
const deleteUser = asyncHandler(async (req, res) => {
  if (!isObjectId(req.params.id)) throw ApiError.notFound('User not found');
  if (String(req.params.id) === String(req.user._id)) throw ApiError.badRequest('You cannot delete your own account');

  const user = await User.findById(req.params.id);
  if (!user) throw ApiError.notFound('User not found');

  if (user.role === 'ADMIN') {
    const admins = await User.countDocuments({ role: 'ADMIN', isActive: true });
    if (admins <= 1) throw ApiError.badRequest('The last administrator account cannot be deleted');
  }

  const [donations, pickups] = await Promise.all([
    Donation.countDocuments({ $or: [{ donorId: user._id }, { acceptedByNgoId: user._id }, { assignedVolunteerId: user._id }] }),
    Pickup.countDocuments({ $or: [{ ngoId: user._id }, { volunteerId: user._id }] }),
  ]);
  if (donations > 0 || pickups > 0) {
    throw ApiError.badRequest('This account has donation or pickup records. Deactivate it instead of deleting it.');
  }

  await user.deleteOne();
  await recordAudit({ req, action: 'USER_DELETED', targetType: 'User', targetId: user._id, details: `${user.name} (${user.email})` });
  return ok(res, null, 'User deleted');
});

/* ------------------------------------------------------------------ */
/* Donors                                                              */
/* ------------------------------------------------------------------ */

/** GET /api/admin/donors */
const listDonors = asyncHandler(async (req, res) => {
  const match = { role: 'DONOR' };
  if (req.query.city) match.city = new RegExp(escapeRegex(req.query.city), 'i');
  if (req.query.isActive === 'true' || req.query.isActive === 'false') match.isActive = req.query.isActive === 'true';
  if (req.query.search) {
    const rx = new RegExp(escapeRegex(req.query.search), 'i');
    match.$or = [{ name: rx }, { email: rx }, { phone: rx }, { organizationName: rx }];
  }

  const { page, limit, skip } = pageParams(req.query);

  const pipeline = [
    { $match: match },
    { $sort: { createdAt: -1 } },
    { $skip: skip },
    { $limit: limit },
    {
      $lookup: {
        from: 'donations',
        let: { donorId: '$_id' },
        pipeline: [
          { $match: { $expr: { $eq: ['$donorId', '$$donorId'] } } },
          { $group: { _id: '$status', count: { $sum: 1 } } },
        ],
        as: 'donationStats',
      },
    },
  ];

  const [items, total] = await Promise.all([
    User.aggregate([...pipeline, { $project: { passwordHash: 0, __v: 0 } }]),
    User.countDocuments(match),
  ]);

  const donors = items.map((d) => {
    const byStatus = d.donationStats.reduce((acc, r) => ({ ...acc, [r._id]: r.count }), {});
    const totalDonations = d.donationStats.reduce((sum, r) => sum + r.count, 0);
    return { ...d, byStatus, totalDonations, completedDonations: byStatus.COMPLETED || 0, pendingDonations: byStatus.AVAILABLE || 0 };
  });

  return ok(res, { donors, pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 } });
});

/* ------------------------------------------------------------------ */
/* NGOs                                                                */
/* ------------------------------------------------------------------ */

/** GET /api/admin/ngos */
const listNgos = asyncHandler(async (req, res) => {
  const match = { role: 'NGO' };
  if (req.query.verificationStatus) match.verificationStatus = req.query.verificationStatus;
  if (req.query.city) match.city = new RegExp(escapeRegex(req.query.city), 'i');
  if (req.query.isActive === 'true' || req.query.isActive === 'false') match.isActive = req.query.isActive === 'true';
  if (req.query.search) {
    const rx = new RegExp(escapeRegex(req.query.search), 'i');
    match.$or = [{ name: rx }, { email: rx }, { organizationName: rx }, { phone: rx }, { city: rx }];
  }

  const { page, limit, skip } = pageParams(req.query);

  const [items, total, counts] = await Promise.all([
    User.aggregate([
      { $match: match },
      { $sort: { createdAt: -1 } },
      { $skip: skip },
      { $limit: limit },
      {
        $lookup: {
          from: 'donations',
          let: { ngoId: '$_id' },
          pipeline: [
            { $match: { $expr: { $eq: ['$acceptedByNgoId', '$$ngoId'] } } },
            { $group: { _id: '$status', count: { $sum: 1 } } },
          ],
          as: 'donationStats',
        },
      },
      { $project: { passwordHash: 0, __v: 0 } },
    ]),
    User.countDocuments(match),
    User.aggregate([
      { $match: { role: 'NGO' } },
      { $group: { _id: '$verificationStatus', count: { $sum: 1 } } },
    ]),
  ]);

  const ngos = items.map((n) => {
    const byStatus = n.donationStats.reduce((acc, r) => ({ ...acc, [r._id]: r.count }), {});
    return {
      ...n,
      byStatus,
      acceptedDonations: n.donationStats.reduce((sum, r) => sum + r.count, 0),
      completedDonations: byStatus.COMPLETED || 0,
    };
  });

  return ok(res, {
    ngos,
    statusCounts: counts.reduce((acc, r) => ({ ...acc, [r._id]: r.count }), {}),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
  });
});

/** GET /api/admin/ngos/:id */
const getNgo = asyncHandler(async (req, res) => {
  if (!isObjectId(req.params.id)) throw ApiError.notFound('NGO not found');
  const ngo = await User.findOne({ _id: req.params.id, role: 'NGO' });
  if (!ngo) throw ApiError.notFound('NGO not found');

  const [donations, pickups, distributions] = await Promise.all([
    Donation.find({ acceptedByNgoId: ngo._id }).sort({ createdAt: -1 }).limit(20).lean(),
    Pickup.find({ ngoId: ngo._id }).sort({ createdAt: -1 }).limit(20).populate('donationId', 'foodName status quantity unit').lean(),
    Pickup.countDocuments({ ngoId: ngo._id, status: PICKUP_STATUS.CONFIRMED }),
  ]);

  return ok(res, { ngo, donations, pickups, stats: { donations: donations.length, confirmedDistributions: distributions } });
});

/** PATCH /api/admin/ngos/:id/approve */
const approveNgo = asyncHandler(async (req, res) => {
  if (!isObjectId(req.params.id)) throw ApiError.notFound('NGO not found');
  const ngo = await User.findOneAndUpdate(
    { _id: req.params.id, role: 'NGO' },
    { $set: { verificationStatus: 'VERIFIED', verificationNote: req.body.note || '', isActive: true } },
    { new: true }
  );
  if (!ngo) throw ApiError.notFound('NGO not found');

  await notify({
    recipientId: ngo._id,
    title: 'NGO verified',
    message: 'Your organization has been verified by the administrator.',
    type: 'ACCOUNT',
  });
  await recordAudit({ req, action: 'NGO_APPROVED', targetType: 'User', targetId: ngo._id, details: ngo.organizationName || ngo.name });

  return ok(res, { user: ngo }, 'NGO approved');
});

/** PATCH /api/admin/ngos/:id/reject */
const rejectNgo = asyncHandler(async (req, res) => {
  if (!isObjectId(req.params.id)) throw ApiError.notFound('NGO not found');
  const reason = String(req.body.reason || req.body.note || '').trim();
  if (!reason) throw ApiError.badRequest('A rejection reason is required');

  const ngo = await User.findOneAndUpdate(
    { _id: req.params.id, role: 'NGO' },
    { $set: { verificationStatus: 'REJECTED', verificationNote: reason.slice(0, 500) } },
    { new: true }
  );
  if (!ngo) throw ApiError.notFound('NGO not found');

  await notify({
    recipientId: ngo._id,
    title: 'NGO registration rejected',
    message: `Your NGO registration was rejected. ${reason}`.slice(0, 500),
    type: 'ACCOUNT',
  });
  await recordAudit({ req, action: 'NGO_REJECTED', targetType: 'User', targetId: ngo._id, details: reason });

  return ok(res, { user: ngo }, 'NGO registration rejected');
});

/** PATCH /api/admin/ngos/:id/status - ACTIVE | SUSPENDED */
const setNgoStatus = asyncHandler(async (req, res) => {
  if (!isObjectId(req.params.id)) throw ApiError.notFound('NGO not found');
  const status = String(req.body.status || '').toUpperCase();
  if (!['ACTIVE', 'SUSPENDED'].includes(status)) throw ApiError.badRequest('status must be ACTIVE or SUSPENDED');

  const patch =
    status === 'SUSPENDED'
      ? { isActive: false, verificationStatus: 'SUSPENDED', verificationNote: String(req.body.note || '').slice(0, 500) }
      : { isActive: true, verificationStatus: 'VERIFIED' };

  const ngo = await User.findOneAndUpdate({ _id: req.params.id, role: 'NGO' }, { $set: patch }, { new: true });
  if (!ngo) throw ApiError.notFound('NGO not found');

  await notify({
    recipientId: ngo._id,
    title: status === 'SUSPENDED' ? 'NGO account suspended' : 'NGO account reactivated',
    message:
      status === 'SUSPENDED'
        ? `Your NGO account was suspended by the administrator. ${req.body.note || ''}`.trim().slice(0, 500)
        : 'Your NGO account has been reactivated by the administrator.',
    type: 'ACCOUNT',
  });
  await recordAudit({ req, action: `NGO_${status}`, targetType: 'User', targetId: ngo._id, details: ngo.organizationName || ngo.name });

  return ok(res, { user: ngo }, `NGO ${status.toLowerCase()}`);
});

/* ------------------------------------------------------------------ */
/* Volunteers                                                          */
/* ------------------------------------------------------------------ */

/** GET /api/admin/volunteers */
const listVolunteers = asyncHandler(async (req, res) => {
  const match = { role: 'VOLUNTEER' };
  if (req.query.isActive === 'true' || req.query.isActive === 'false') match.isActive = req.query.isActive === 'true';
  if (req.query.verificationStatus) match.verificationStatus = req.query.verificationStatus;
  if (req.query.city) match.city = new RegExp(escapeRegex(req.query.city), 'i');
  if (req.query.search) {
    const rx = new RegExp(escapeRegex(req.query.search), 'i');
    match.$or = [{ name: rx }, { email: rx }, { phone: rx }, { city: rx }];
  }

  const { page, limit, skip } = pageParams(req.query);

  const [items, total] = await Promise.all([
    User.aggregate([
      { $match: match },
      { $sort: { createdAt: -1 } },
      { $skip: skip },
      { $limit: limit },
      {
        $lookup: {
          from: 'pickups',
          let: { volunteerId: '$_id' },
          pipeline: [
            { $match: { $expr: { $eq: ['$volunteerId', '$$volunteerId'] } } },
            { $group: { _id: '$status', count: { $sum: 1 } } },
          ],
          as: 'taskStats',
        },
      },
      {
        $lookup: {
          from: 'volunteerprofiles',
          localField: '_id',
          foreignField: 'userId',
          as: 'dispatchProfile',
        },
      },
      { $unwind: { path: '$dispatchProfile', preserveNullAndEmptyArrays: true } },
      { $project: { passwordHash: 0, __v: 0 } },
    ]),
    User.countDocuments(match),
  ]);

  const volunteers = items.map((v) => {
    const byStatus = v.taskStats.reduce((acc, r) => ({ ...acc, [r._id]: r.count }), {});
    const assignedTasks = v.taskStats.reduce((sum, r) => sum + r.count, 0);
    const completedTasks = (byStatus.DELIVERED || 0) + (byStatus.CONFIRMED || 0);
    const p = v.dispatchProfile || {};
    return {
      ...v,
      byStatus,
      assignedTasks,
      completedTasks,
      dispatch: {
        identityStatus: p.identityStatus || 'UNVERIFIED',
        phoneVerified: Boolean(p.phoneVerified),
        isOnline: Boolean(p.isOnline),
        availability: p.availability || 'OFFLINE',
        ratingAverage: p.ratingAverage || 0,
        completedDeliveries: p.completedDeliveries || 0,
        currentLocation: p.currentLocation || null,
      },
    };
  });

  return ok(res, { volunteers, pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 } });
});

/** GET /api/admin/volunteers/:id */
const getVolunteer = asyncHandler(async (req, res) => {
  if (!isObjectId(req.params.id)) throw ApiError.notFound('Volunteer not found');
  const volunteer = await User.findOne({ _id: req.params.id, role: 'VOLUNTEER' });
  if (!volunteer) throw ApiError.notFound('Volunteer not found');

  const tasks = await Pickup.find({ volunteerId: volunteer._id })
    .sort({ assignmentDate: -1 })
    .limit(20)
    .populate('donationId', 'foodName quantity unit city status')
    .lean();

  return ok(res, { volunteer, tasks });
});

/** PATCH /api/admin/volunteers/:id/status - ACTIVE | SUSPENDED */
const setVolunteerStatus = asyncHandler(async (req, res) => {
  if (!isObjectId(req.params.id)) throw ApiError.notFound('Volunteer not found');
  const status = String(req.body.status || '').toUpperCase();
  if (!['ACTIVE', 'SUSPENDED'].includes(status)) throw ApiError.badRequest('status must be ACTIVE or SUSPENDED');

  const volunteer = await User.findOneAndUpdate(
    { _id: req.params.id, role: 'VOLUNTEER' },
    { $set: { isActive: status === 'ACTIVE' } },
    { new: true }
  );
  if (!volunteer) throw ApiError.notFound('Volunteer not found');

  await recordAudit({
    req,
    action: status === 'ACTIVE' ? 'VOLUNTEER_ACTIVATED' : 'VOLUNTEER_SUSPENDED',
    targetType: 'User',
    targetId: volunteer._id,
    details: volunteer.name,
  });

  return ok(res, { volunteer }, `Volunteer ${status.toLowerCase()}`);
});

/* ------------------------------------------------------------------ */
/* Donations                                                           */
/* ------------------------------------------------------------------ */

/** GET /api/admin/donations - full list with filters. */
const listDonations = asyncHandler(async (req, res) => {
  const { filter, sort, page, limit, skip } = buildDonationQuery(req.query, { includeExpired: true });

  const verification = String(req.query.verificationStatus || '').toUpperCase();
  if (['PENDING', 'VERIFIED', 'REJECTED'].includes(verification)) {
    if (verification === 'PENDING') Object.assign(filter, PENDING_VERIFICATION);
    else filter.verificationStatus = verification;
  }

  const ngoId = req.query.ngoId;
  if (ngoId && isObjectId(ngoId)) filter.acceptedByNgoId = ngoId;

  const [items, total, statusCounts] = await Promise.all([
    Donation.find(filter)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .populate('donorId', 'name role city organizationName phone email')
      .populate('acceptedByNgoId', 'name organizationName city')
      .populate('assignedVolunteerId', 'name city')
      .lean(),
    Donation.countDocuments(filter),
    Donation.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);

  return ok(res, {
    donations: items,
    statusCounts: statusCounts.reduce((acc, row) => ({ ...acc, [row._id]: row.count }), {}),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
  });
});

/** GET /api/admin/donations/:id - full record, history and pickup. */
const getDonation = asyncHandler(async (req, res) => {
  if (!isObjectId(req.params.id)) throw ApiError.notFound('Donation not found');
  const donation = await Donation.findById(req.params.id)
    .populate('donorId', 'name email phone city address organizationName donorCategory')
    .populate('acceptedByNgoId', 'name organizationName city address phone email')
    .populate('assignedVolunteerId', 'name phone email city');
  if (!donation) throw ApiError.notFound('Donation not found');

  const [history, pickup] = await Promise.all([
    DonationHistory.find({ donationId: donation._id }).sort({ timestamp: -1 }).lean(),
    Pickup.findOne({ donationId: donation._id, isActive: true }).populate('volunteerId', 'name phone').lean(),
  ]);

  return ok(res, { donation, history, pickup });
});

/** PATCH /api/admin/donations/:id/verify */
const verifyDonation = asyncHandler(async (req, res) => {
  if (!isObjectId(req.params.id)) throw ApiError.notFound('Donation not found');
  const donation = await Donation.findById(req.params.id);
  if (!donation) throw ApiError.notFound('Donation not found');

  if ([DONATION_STATUS.CANCELLED, DONATION_STATUS.REJECTED, DONATION_STATUS.COMPLETED].includes(donation.status)) {
    throw ApiError.badRequest(`A ${donation.status.toLowerCase()} donation cannot be verified`);
  }

  donation.verificationStatus = 'VERIFIED';
  donation.verificationNote = String(req.body.note || '').slice(0, 500);
  donation.verifiedBy = req.user._id;
  donation.verifiedAt = new Date();
  await donation.save();

  await DonationHistory.create({
    donationId: donation._id,
    previousStatus: donation.status,
    newStatus: donation.status,
    updatedBy: req.user._id,
    updatedByRole: 'ADMIN',
    note: 'Listing verified by administrator',
  });

  await notify({
    recipientId: donation.donorId,
    title: 'Donation verified',
    message: `Your donation "${donation.foodName}" was verified by the administrator.`,
    type: 'DONATION',
    relatedDonationId: donation._id,
  });
  await recordAudit({ req, action: 'DONATION_VERIFIED', targetType: 'Donation', targetId: donation._id, details: donation.foodName });

  return ok(res, { donation }, 'Donation verified');
});

/** PATCH /api/admin/donations/:id/reject */
const rejectDonation = asyncHandler(async (req, res) => {
  if (!isObjectId(req.params.id)) throw ApiError.notFound('Donation not found');
  const reason = String(req.body.reason || '').trim();
  if (!reason) throw ApiError.badRequest('A rejection reason is required');

  const donation = await Donation.findById(req.params.id);
  if (!donation) throw ApiError.notFound('Donation not found');

  if (!isDonationTransitionAllowed(donation.status, DONATION_STATUS.REJECTED)) {
    throw ApiError.badRequest(`A ${donation.status.toLowerCase()} donation cannot be rejected`);
  }

  const previousStatus = donation.status;
  donation.status = DONATION_STATUS.REJECTED;
  donation.statusUpdatedAt = new Date();
  donation.statusUpdatedBy = req.user._id;
  donation.verificationStatus = 'REJECTED';
  donation.verificationNote = reason.slice(0, 500);
  donation.verifiedBy = req.user._id;
  donation.verifiedAt = new Date();
  await donation.save();

  await DonationHistory.create({
    donationId: donation._id,
    previousStatus,
    newStatus: DONATION_STATUS.REJECTED,
    updatedBy: req.user._id,
    updatedByRole: 'ADMIN',
    note: reason,
  });

  await Pickup.updateMany({ donationId: donation._id, isActive: true }, { $set: { isActive: false, status: PICKUP_STATUS.CANCELLED } });

  await notify({
    recipientId: donation.donorId,
    title: 'Donation rejected',
    message: `Your donation "${donation.foodName}" was rejected. ${reason}`.slice(0, 500),
    type: 'WARNING',
    relatedDonationId: donation._id,
  });
  await recordAudit({ req, action: 'DONATION_REJECTED', targetType: 'Donation', targetId: donation._id, details: reason });

  return ok(res, { donation }, 'Donation rejected');
});

/* ------------------------------------------------------------------ */
/* Pickups                                                             */
/* ------------------------------------------------------------------ */

/** GET /api/admin/pickups */
const listPickups = asyncHandler(async (req, res) => {
  const filter = {};
  const status = String(req.query.status || '');
  if (Object.values(PICKUP_STATUS).includes(status)) filter.status = status;
  if (req.query.active === 'true') filter.isActive = true;
  if (req.query.ngoId && isObjectId(req.query.ngoId)) filter.ngoId = req.query.ngoId;
  if (req.query.volunteerId && isObjectId(req.query.volunteerId)) filter.volunteerId = req.query.volunteerId;
  if (req.query.city) filter.pickupAddress = new RegExp(escapeRegex(req.query.city), 'i');

  const { page, limit, skip } = pageParams(req.query);

  let donationIds = null;
  if (req.query.search) {
    const rx = new RegExp(escapeRegex(req.query.search), 'i');
    const matches = await Donation.find({ $or: [{ foodName: rx }, { city: rx }] }).select('_id').limit(300).lean();
    donationIds = matches.map((d) => d._id);
    filter.donationId = { $in: donationIds };
  }

  const [items, total, counts] = await Promise.all([
    Pickup.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('donationId', 'foodName category quantity unit city status pickupAddress safeConsumptionDeadline')
      .populate('ngoId', 'name organizationName city phone')
      .populate('volunteerId', 'name phone city')
      .lean(),
    Pickup.countDocuments(filter),
    Pickup.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);

  return ok(res, {
    pickups: items,
    statusCounts: counts.reduce((acc, r) => ({ ...acc, [r._id]: r.count }), {}),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
  });
});

/** GET /api/admin/pickups/:id */
const getPickup = asyncHandler(async (req, res) => {
  if (!isObjectId(req.params.id)) throw ApiError.notFound('Pickup not found');
  const pickup = await Pickup.findById(req.params.id)
    .populate('donationId')
    .populate('ngoId', 'name organizationName city address phone email')
    .populate('volunteerId', 'name city phone email');
  if (!pickup) throw ApiError.notFound('Pickup not found');
  return ok(res, { pickup });
});

/* ------------------------------------------------------------------ */
/* Distributions                                                       */
/* ------------------------------------------------------------------ */

const distributionFilter = (query = {}) => {
  const filter = { status: { $in: [PICKUP_STATUS.DELIVERED, PICKUP_STATUS.CONFIRMED] } };
  if (query.status === PICKUP_STATUS.DELIVERED) filter.status = PICKUP_STATUS.DELIVERED;
  if (query.status === PICKUP_STATUS.CONFIRMED) filter.status = PICKUP_STATUS.CONFIRMED;
  if (query.ngoId && isObjectId(query.ngoId)) filter.ngoId = query.ngoId;
  if (query.from || query.to) filter.deliveredAt = dateRange(query.from, query.to);
  return filter;
};

/** GET /api/admin/distributions */
const listDistributions = asyncHandler(async (req, res) => {
  const filter = distributionFilter(req.query);
  const { page, limit, skip } = pageParams(req.query);

  const [items, total, totals] = await Promise.all([
    Pickup.find(filter)
      .sort({ deliveredAt: -1, updatedAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('donationId', 'foodName category quantity unit city status donorId')
      .populate('ngoId', 'name organizationName city')
      .populate('volunteerId', 'name')
      .lean(),
    Pickup.countDocuments(filter),
    Pickup.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          records: { $sum: 1 },
          beneficiaries: { $sum: { $ifNull: ['$beneficiariesServed', 0] } },
        },
      },
    ]),
  ]);

  const distributions = items.map((p) => ({
    ...p,
    // Beneficiary personal data is never stored; only the aggregate count is shown.
    quantityReceived: p.donationId?.quantity ?? null,
    quantityDistributed: p.distributedQuantity ?? p.donationId?.quantity ?? null,
    remainingQuantity:
      p.distributedQuantity != null && p.donationId?.quantity != null
        ? Math.max(0, p.donationId.quantity - p.distributedQuantity)
        : null,
  }));

  return ok(res, {
    distributions,
    summary: { totalRecords: total, beneficiaries: totals[0]?.beneficiaries || 0 },
    pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
  });
});

/** GET /api/admin/distributions/:id */
const getDistribution = asyncHandler(async (req, res) => {
  if (!isObjectId(req.params.id)) throw ApiError.notFound('Distribution not found');
  const pickup = await Pickup.findById(req.params.id)
    .populate('donationId')
    .populate('ngoId', 'name organizationName city address phone email')
    .populate('volunteerId', 'name city phone');
  if (!pickup) throw ApiError.notFound('Distribution record not found');
  return ok(res, { distribution: pickup });
});

/* ------------------------------------------------------------------ */
/* Reports                                                             */
/* ------------------------------------------------------------------ */

/** GET /api/admin/reports?from=YYYY-MM-DD&to=YYYY-MM-DD */
const reports = asyncHandler(async (req, res) => {
  const range = dateRange(req.query.from, req.query.to);
  const hasRange = Object.keys(range).length > 0;

  const donationMatch = hasRange ? { createdAt: range } : {};
  const userMatch = hasRange ? { createdAt: range } : {};

  const [
    totals,
    byStatus,
    byCategory,
    donationsByMonthRaw,
    usersByMonthRaw,
    dailyRaw,
    totalUsers,
    usersByRole,
    distributionRaw,
    ngoActivity,
    volunteerActivity,
  ] = await Promise.all([
    Donation.aggregate([
      { $match: donationMatch },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ['$status', DONATION_STATUS.COMPLETED] }, 1, 0] } },
          available: { $sum: { $cond: [{ $eq: ['$status', DONATION_STATUS.AVAILABLE] }, 1, 0] } },
          rejected: { $sum: { $cond: [{ $eq: ['$status', DONATION_STATUS.REJECTED] }, 1, 0] } },
          inProgress: {
            $sum: {
              $cond: [
                {
                  $in: [
                    '$status',
                    [DONATION_STATUS.ACCEPTED, DONATION_STATUS.PICKUP_ASSIGNED, DONATION_STATUS.COLLECTED, DONATION_STATUS.DISTRIBUTED],
                  ],
                },
                1,
                0,
              ],
            },
          },
          cancelled: { $sum: { $cond: [{ $in: ['$status', [DONATION_STATUS.CANCELLED, DONATION_STATUS.REJECTED]] }, 1, 0] } },
          totalQuantity: { $sum: '$quantity' },
          distributedQuantity: {
            $sum: {
              $cond: [
                { $in: ['$status', [DONATION_STATUS.DISTRIBUTED, DONATION_STATUS.COMPLETED]] },
                '$quantity',
                0,
              ],
            },
          },
        },
      },
    ]),
    Donation.aggregate([{ $match: donationMatch }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Donation.aggregate([
      { $match: donationMatch },
      { $group: { _id: '$category', count: { $sum: 1 }, completed: { $sum: { $cond: [{ $eq: ['$status', DONATION_STATUS.COMPLETED] }, 1, 0] } } } },
      { $sort: { count: -1 } },
    ]),
    Donation.aggregate([
      { $match: donationMatch },
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } }, count: { $sum: 1 } } },
    ]),
    User.aggregate([
      { $match: userMatch },
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } }, count: { $sum: 1 } } },
    ]),
    Donation.aggregate([
      { $match: donationMatch },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          count: { $sum: 1 },
          quantity: { $sum: '$quantity' },
          completed: { $sum: { $cond: [{ $eq: ['$status', DONATION_STATUS.COMPLETED] }, 1, 0] } },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    User.countDocuments(userMatch),
    User.aggregate([{ $match: userMatch }, { $group: { _id: '$role', count: { $sum: 1 } } }]),
    Pickup.aggregate([
      { $match: { status: { $in: [PICKUP_STATUS.DELIVERED, PICKUP_STATUS.CONFIRMED] } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: { $ifNull: ['$distributedAt', '$deliveredAt'] } } },
          count: { $sum: 1 },
          beneficiaries: { $sum: { $ifNull: ['$beneficiariesServed', 0] } },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Donation.aggregate([
      { $match: { ...donationMatch, acceptedByNgoId: { $ne: null } } },
      { $group: { _id: '$acceptedByNgoId', total: { $sum: 1 }, completed: { $sum: { $cond: [{ $eq: ['$status', DONATION_STATUS.COMPLETED] }, 1, 0] } } } },
      { $sort: { total: -1 } },
      { $limit: 10 },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'ngo' } },
      { $unwind: { path: '$ngo', preserveNullAndEmptyArrays: true } },
      { $project: { _id: 0, name: { $ifNull: ['$ngo.organizationName', '$ngo.name'] }, city: '$ngo.city', total: 1, completed: 1 } },
    ]),
    Pickup.aggregate([
      { $match: { volunteerId: { $ne: null } } },
      { $group: { _id: '$volunteerId', assigned: { $sum: 1 }, completed: { $sum: { $cond: [{ $in: ['$status', [PICKUP_STATUS.DELIVERED, PICKUP_STATUS.CONFIRMED]] }, 1, 0] } } } },
      { $sort: { assigned: -1 } },
      { $limit: 10 },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'volunteer' } },
      { $unwind: { path: '$volunteer', preserveNullAndEmptyArrays: true } },
      { $project: { _id: 0, name: '$volunteer.name', city: '$volunteer.city', assigned: 1, completed: 1 } },
    ]),
  ]);

  const t = totals[0] || {
    total: 0,
    completed: 0,
    available: 0,
    rejected: 0,
    inProgress: 0,
    cancelled: 0,
    totalQuantity: 0,
    distributedQuantity: 0,
  };
  const monthKeys = lastMonthKeys(6);

  const [activeNgos, activeVolunteers] = await Promise.all([
    User.countDocuments({ role: 'NGO', isActive: true, verificationStatus: 'VERIFIED' }),
    User.countDocuments({ role: 'VOLUNTEER', isActive: true }),
  ]);

  return ok(res, {
    filters: {
      from: range.$gte ? range.$gte.toISOString() : null,
      to: range.$lte ? range.$lte.toISOString() : null,
    },
    summary: {
      totalDonations: t.total,
      completedDonations: t.completed,
      pendingDonations: t.available + t.inProgress,
      rejectedDonations: t.rejected,
      cancelledDonations: t.cancelled,
      availableDonations: t.available,
      inProgressDonations: t.inProgress,
      totalQuantityListed: t.totalQuantity,
      totalFoodDistributed: t.distributedQuantity,
      totalUsers,
      activeNgos,
      activeVolunteers,
      completionRate: t.total ? Math.round((t.completed / t.total) * 100) : 0,
    },
    donationsByStatus: byStatus.map((r) => ({ status: r._id, count: r.count })),
    donationsByCategory: byCategory.map((r) => ({ category: r._id, count: r.count, completed: r.completed })),
    donationsByMonth: fillMonths(donationsByMonthRaw, monthKeys),
    usersByMonth: fillMonths(usersByMonthRaw, monthKeys),
    dailyDonations: dailyRaw.map((r) => ({ date: r._id, count: r.count, quantity: r.quantity, completed: r.completed })),
    distributionsByDay: distributionRaw.map((r) => ({ date: r._id, count: r.count, beneficiaries: r.beneficiaries })),
    usersByRole: usersByRole.reduce((acc, r) => ({ ...acc, [r._id]: r.count }), {}),
    ngoActivity,
    volunteerActivity,
    totalDonationsInRange: t.total,
  });
});

/** GET /api/admin/reports/donations - row-level donation report for export. */
const donationReport = asyncHandler(async (req, res) => {
  const range = dateRange(req.query.from, req.query.to);
  const filter = Object.keys(range).length ? { createdAt: range } : {};
  if (req.query.status) filter.status = req.query.status;

  const rows = await Donation.find(filter)
    .sort({ createdAt: -1 })
    .limit(2000)
    .populate('donorId', 'name city')
    .populate('acceptedByNgoId', 'organizationName name')
    .select('foodName category quantity unit city status verificationStatus createdAt safeConsumptionDeadline')
    .lean();

  return ok(res, {
    rows: rows.map((d) => ({
      id: d._id,
      foodName: d.foodName,
      category: d.category,
      quantity: d.quantity,
      unit: d.unit,
      city: d.city,
      status: d.status,
      verificationStatus: d.verificationStatus || 'PENDING',
      donor: d.donorId?.name || '',
      ngo: d.acceptedByNgoId?.organizationName || d.acceptedByNgoId?.name || '',
      createdAt: d.createdAt,
      deadline: d.safeConsumptionDeadline,
    })),
    count: rows.length,
  });
});

/** GET /api/admin/reports/distributions - row-level distribution report for export. */
const distributionReport = asyncHandler(async (req, res) => {
  const filter = distributionFilter(req.query);
  const rows = await Pickup.find(filter)
    .sort({ deliveredAt: -1 })
    .limit(2000)
    .populate('donationId', 'foodName quantity unit city category')
    .populate('ngoId', 'organizationName name city')
    .select('status deliveredAt distributedAt distributedQuantity distributedUnit beneficiariesServed distributionNote')
    .lean();

  return ok(res, {
    rows: rows.map((p) => ({
      id: p._id,
      foodName: p.donationId?.foodName || '',
      quantity: p.distributedQuantity ?? p.donationId?.quantity ?? '',
      unit: p.distributedUnit || p.donationId?.unit || '',
      ngo: p.ngoId?.organizationName || p.ngoId?.name || '',
      city: p.ngoId?.city || '',
      beneficiaries: p.beneficiariesServed ?? '',
      status: p.status,
      deliveredAt: p.deliveredAt,
      distributedAt: p.distributedAt,
      note: p.distributionNote || '',
    })),
    count: rows.length,
  });
});

/* ------------------------------------------------------------------ */
/* Audit log / settings                                                */
/* ------------------------------------------------------------------ */

/** GET /api/admin/audit-logs */
const listAuditLogs = asyncHandler(async (req, res) => {
  const { page, limit, skip } = pageParams(req.query, 25);
  const filter = {};
  if (req.query.action) filter.action = req.query.action;
  if (req.query.adminId && isObjectId(req.query.adminId)) filter.adminId = req.query.adminId;

  const [logs, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    AuditLog.countDocuments(filter),
  ]);

  return ok(res, { logs, pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 } });
});

/** GET /api/admin/settings */
const getSettings = asyncHandler(async (req, res) => ok(res, { admin: req.user }));

/** PATCH /api/admin/settings/profile */
const updateProfile = asyncHandler(async (req, res) => {
  const allowed = ['name', 'email', 'phone', 'city', 'address', 'avatarUrl'];
  const patch = {};
  allowed.forEach((key) => {
    if (typeof req.body[key] === 'string') patch[key] = req.body[key].trim();
  });
  if (typeof req.body.notificationPreferences === 'object' && req.body.notificationPreferences) {
    patch.notificationPreferences = {
      ...(req.user.notificationPreferences || {}).toObject?.() || req.user.notificationPreferences || {},
      ...req.body.notificationPreferences,
    };
  }
  if (Object.keys(patch).length === 0) throw ApiError.badRequest('No changes were supplied');

  if (patch.email) {
    const exists = await User.findOne({ email: patch.email.toLowerCase(), _id: { $ne: req.user._id } });
    if (exists) throw ApiError.conflict('Another account already uses this email address');
  }

  const user = await User.findByIdAndUpdate(req.user._id, { $set: patch }, { new: true, runValidators: true });
  await recordAudit({ req, action: 'PROFILE_UPDATED', targetType: 'User', targetId: req.user._id, details: Object.keys(patch).join(', ') });

  return ok(res, { admin: user }, 'Profile updated');
});

/** PATCH /api/admin/settings/password */
const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) throw ApiError.badRequest('Current and new password are required');
  if (String(newPassword).length < 8) throw ApiError.badRequest('The new password must be at least 8 characters long');

  const admin = await User.findById(req.user._id).select('+passwordHash');
  if (!admin) throw ApiError.unauthorized('Your account no longer exists');

  const matches = await bcrypt.compare(currentPassword, admin.passwordHash);
  if (!matches) throw ApiError.badRequest('The current password is incorrect');

  admin.passwordHash = await bcrypt.hash(newPassword, 10);
  await admin.save();
  await recordAudit({ req, action: 'PASSWORD_CHANGED', targetType: 'User', targetId: admin._id });

  return ok(res, null, 'Password changed successfully');
});

/* ------------------------------------------------------------------ */
/* Legacy NGO verification endpoint (kept for compatibility)           */
/* ------------------------------------------------------------------ */

/** PATCH /api/admin/ngos/:id/verify */
const verifyNgo = asyncHandler(async (req, res) => {
  const { verificationStatus, note } = req.body;
  if (!['VERIFIED', 'REJECTED'].includes(verificationStatus)) {
    throw ApiError.badRequest('verificationStatus must be VERIFIED or REJECTED');
  }
  if (!isObjectId(req.params.id)) throw ApiError.notFound('NGO not found');

  const ngo = await User.findOneAndUpdate(
    { _id: req.params.id, role: 'NGO' },
    { $set: { verificationStatus, verificationNote: note ? String(note).slice(0, 500) : '' } },
    { new: true }
  );
  if (!ngo) throw ApiError.notFound('NGO not found');

  await notify({
    recipientId: ngo._id,
    title: verificationStatus === 'VERIFIED' ? 'NGO verified' : 'NGO registration rejected',
    message:
      verificationStatus === 'VERIFIED'
        ? 'Your organization has been verified by the administrator.'
        : `Your NGO registration was rejected. ${note || 'Contact the administrator for details.'}`,
    type: 'ACCOUNT',
  });
  await recordAudit({
    req,
    action: verificationStatus === 'VERIFIED' ? 'NGO_APPROVED' : 'NGO_REJECTED',
    targetType: 'User',
    targetId: ngo._id,
    details: ngo.organizationName || ngo.name,
  });

  return ok(res, { user: ngo }, verificationStatus === 'VERIFIED' ? 'NGO verified' : 'NGO rejected');
});

module.exports = {
  dashboard,
  listUsers,
  getUser,
  updateUser,
  updateUserStatus,
  deleteUser,
  listDonors,
  listNgos,
  getNgo,
  approveNgo,
  rejectNgo,
  setNgoStatus,
  verifyNgo,
  listVolunteers,
  getVolunteer,
  setVolunteerStatus,
  listDonations,
  getDonation,
  verifyDonation,
  rejectDonation,
  listPickups,
  getPickup,
  listDistributions,
  getDistribution,
  reports,
  donationReport,
  distributionReport,
  listAuditLogs,
  getSettings,
  updateProfile,
  changePassword,
};
