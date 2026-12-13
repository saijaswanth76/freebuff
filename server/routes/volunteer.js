const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const { protect, authorize } = require('../middleware/auth');
const dispatchController = require('../controllers/assignmentController');
const {
  listTasks,
  listMyTasks,
  getTask,
  acceptTask,
  collectTask,
  deliverTask,
  dashboard,
} = require('../controllers/volunteerController');

router.use(protect, authorize('VOLUNTEER'));

// Dispatch location updates are frequent by design; keep a dedicated bucket.
const locationLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: process.env.NODE_ENV === 'test' ? 10000 : Number(process.env.LOCATION_RATE_LIMIT || 60),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, message: 'Too many location updates. Please slow down.' },
});

router.get('/dashboard', dashboard);

/* Live dispatch profile */
router.get('/profile', dispatchController.getProfile);
router.patch(
  '/profile',
  [
    body('name').optional().trim().isLength({ min: 2, max: 100 }),
    body('phone').optional().matches(/^[0-9+\-\s()]{7,15}$/),
    body('vehicleType').optional().trim().isLength({ max: 30 }),
  ],
  validate,
  dispatchController.updateProfile
);
router.post(
  '/verification',
  [
    body('documentType').trim().notEmpty().isLength({ max: 40 }),
    body('documentLast4').trim().matches(/^[A-Za-z0-9]{4}$/).withMessage('Enter the last 4 characters of the document'),
    body('note').optional({ nullable: true }).trim().isLength({ max: 500 }),
  ],
  validate,
  dispatchController.submitVerification
);
router.patch('/availability', dispatchController.setAvailability);
router.post(
  '/location',
  locationLimiter,
  [
    body('latitude').isFloat({ min: -90, max: 90 }).withMessage('Valid latitude is required'),
    body('longitude').isFloat({ min: -180, max: 180 }).withMessage('Valid longitude is required'),
    body('accuracy').optional({ nullable: true }).isFloat({ min: 0 }),
    body('speed').optional({ nullable: true }).isFloat({ min: 0 }),
    body('heading').optional({ nullable: true }).isFloat({ min: 0, max: 360 }),
  ],
  validate,
  dispatchController.updateLocation
);

/* Offers and assignments */
router.get('/offers', dispatchController.listOffers);
router.post('/offers/:id/accept', dispatchController.acceptOffer);
router.post('/offers/:id/reject', dispatchController.rejectOffer);
router.get('/assignments', dispatchController.listMyAssignments);
router.get('/assignments/current', dispatchController.currentAssignment);
router.get('/assignments/:id', dispatchController.getMyAssignment);
router.patch(
  '/assignments/:id/status',
  [
    body('status')
      .isIn(['arriving_at_pickup', 'picked_up', 'on_the_way', 'delivered'])
      .withMessage('Invalid delivery status'),
    body('note').optional({ nullable: true }).trim().isLength({ max: 500 }),
  ],
  validate,
  dispatchController.updateDeliveryStatus
);

router.post(
  '/assignments/:id/verify',
  [
    body('stage').isIn(['pickup', 'delivery']).withMessage('Stage must be pickup or delivery'),
    body('code').matches(/^\d{6}$/).withMessage('Enter the 6-digit handover code'),
    body('note').optional({ nullable: true }).trim().isLength({ max: 500 }),
    body('photoUrl').optional({ nullable: true }).trim().isLength({ max: 500 }),
  ],
  validate,
  dispatchController.verifyHandover
);

router.get('/tasks', listTasks);
router.get('/tasks/my', listMyTasks);
router.get('/tasks/:id', getTask);

router.post('/tasks/:id/accept', acceptTask);

router.patch(
  '/tasks/:id/collect',
  [body('notes').optional({ nullable: true }).trim().isLength({ max: 1000 })],
  validate,
  collectTask
);

router.patch(
  '/tasks/:id/deliver',
  [body('deliveryNotes').optional({ nullable: true }).trim().isLength({ max: 1000 })],
  validate,
  deliverTask
);

module.exports = router;
