const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const { protect, authorize } = require('../middleware/auth');
const {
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
} = require('../controllers/adminController');
const dispatchController = require('../controllers/assignmentController');

// The whole router is restricted to ADMIN accounts. The role comes from the
// fresh user record loaded by `protect`, never from the request body.
router.use(protect, authorize('ADMIN'));

// Slows down repeated destructive actions (delete / password change).
const sensitiveLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, message: 'Too many sensitive actions. Please wait a few minutes.' },
});

/* Dashboard */
router.get('/dashboard', dashboard);

/* Live dispatch */
router.get('/dispatch/overview', dispatchController.adminOverview);
router.get('/dispatch/process-expired', dispatchController.adminCancelStale);
router.get('/assignments', dispatchController.adminListAssignments);
router.get('/assignments/:id', dispatchController.adminGetAssignment);
router.post(
  '/assignments/:id/assign',
  [body('volunteerId').isMongoId().withMessage('A valid volunteer is required')],
  validate,
  dispatchController.adminAssign
);
router.post(
  '/assignments/:id/reassign',
  [body('volunteerId').isMongoId().withMessage('A valid volunteer is required')],
  validate,
  dispatchController.adminReassign
);
router.post('/assignments/:id/cancel', dispatchController.adminCancel);
router.patch(
  '/volunteers/:id/verify',
  [
    body('status').isIn(['VERIFIED', 'REJECTED']).withMessage('status must be VERIFIED or REJECTED'),
    body('note').optional({ nullable: true }).trim().isLength({ max: 500 }),
  ],
  validate,
  dispatchController.adminVerifyVolunteer
);
router.get('/volunteers/:id/dispatch', dispatchController.adminVolunteerDispatch);

/* Users */
router.get('/users', listUsers);
router.get('/users/:id', getUser);
router.patch('/users/:id', updateUser);
router.patch(
  '/users/:id/status',
  [body('isActive').isBoolean().withMessage('isActive must be a boolean')],
  validate,
  updateUserStatus
);
router.delete('/users/:id', sensitiveLimiter, deleteUser);

/* Donors */
router.get('/donors', listDonors);

/* NGOs */
router.get('/ngos', listNgos);
router.get('/ngos/:id', getNgo);
router.patch('/ngos/:id/approve', [body('note').optional({ nullable: true }).trim().isLength({ max: 500 })], validate, approveNgo);
router.patch(
  '/ngos/:id/reject',
  [body('reason').trim().notEmpty().withMessage('A rejection reason is required').isLength({ max: 500 })],
  validate,
  rejectNgo
);
router.patch(
  '/ngos/:id/status',
  [body('status').isIn(['ACTIVE', 'SUSPENDED', 'active', 'suspended']).withMessage('status must be ACTIVE or SUSPENDED')],
  validate,
  setNgoStatus
);
router.patch(
  '/ngos/:id/verify',
  [
    body('verificationStatus').isIn(['VERIFIED', 'REJECTED']).withMessage('verificationStatus must be VERIFIED or REJECTED'),
    body('note').optional({ nullable: true }).trim().isLength({ max: 500 }),
  ],
  validate,
  verifyNgo
);

/* Volunteers */
router.get('/volunteers', listVolunteers);
router.get('/volunteers/:id', getVolunteer);
router.patch(
  '/volunteers/:id/status',
  [body('status').isIn(['ACTIVE', 'SUSPENDED', 'active', 'suspended']).withMessage('status must be ACTIVE or SUSPENDED')],
  validate,
  setVolunteerStatus
);

/* Donations */
router.get('/donations', listDonations);
router.get('/donations/:id', getDonation);
router.patch('/donations/:id/verify', [body('note').optional({ nullable: true }).trim().isLength({ max: 500 })], validate, verifyDonation);
router.patch(
  '/donations/:id/reject',
  [body('reason').trim().notEmpty().withMessage('A rejection reason is required').isLength({ max: 500 })],
  validate,
  rejectDonation
);

/* Pickups */
router.get('/pickups', listPickups);
router.get('/pickups/:id', getPickup);

/* Distributions */
router.get('/distributions', listDistributions);
router.get('/distributions/:id', getDistribution);

/* Reports */
router.get('/reports', reports);
router.get('/reports/donations', donationReport);
router.get('/reports/distributions', distributionReport);

/* Audit log */
router.get('/audit-logs', listAuditLogs);

/* Settings */
router.get('/settings', getSettings);
router.patch(
  '/settings/profile',
  [
    body('name').optional().trim().isLength({ min: 2, max: 100 }).withMessage('Name must be 2-100 characters'),
    body('email').optional().isEmail().withMessage('Please provide a valid email address'),
    body('phone').optional().trim().isLength({ max: 20 }),
  ],
  validate,
  updateProfile
);
router.patch(
  '/settings/password',
  [
    body('currentPassword').notEmpty().withMessage('Current password is required'),
    body('newPassword').isLength({ min: 8 }).withMessage('The new password must be at least 8 characters long'),
  ],
  validate,
  changePassword
);

module.exports = router;
