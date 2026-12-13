const router = require('express').Router();
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const upload = require('../middleware/upload');
const { protect, authorize, optionalAuth } = require('../middleware/auth');
const {
  listDonations,
  getDonation,
  getDonationHistory,
  createDonation,
  listMyDonations,
  updateDonation,
  cancelDonation,
} = require('../controllers/donationController');
const { FOOD_CATEGORIES, UNITS, CLASSIFICATIONS } = require('../models/Donation');
const dispatchController = require('../controllers/assignmentController');

const donationRules = [
  body('foodName').trim().notEmpty().withMessage('Food name is required').isLength({ max: 120 }),
  body('category').isIn(FOOD_CATEGORIES).withMessage('Please choose a valid food category'),
  body('description').optional({ nullable: true }).trim().isLength({ max: 2000 }),
  body('quantity').isFloat({ gt: 0, max: 100000 }).withMessage('Quantity must be a number greater than 0'),
  body('unit').isIn(UNITS).withMessage('Please choose a valid unit'),
  body('foodClassification').optional({ nullable: true }).isIn(CLASSIFICATIONS),
  body('safeConsumptionDeadline').isISO8601().withMessage('A valid safe-consumption deadline is required'),
  body('pickupAddress').trim().notEmpty().withMessage('Pickup address is required').isLength({ max: 300 }),
  body('city').trim().notEmpty().withMessage('City is required').isLength({ max: 80 }),
  body('contactName').trim().notEmpty().withMessage('Contact name is required'),
  body('contactPhone')
    .matches(/^[0-9+\-\s()]{7,15}$/)
    .withMessage('Please provide a valid contact phone number'),
  body('latitude').optional({ nullable: true, checkFalsy: true }).isFloat({ min: -90, max: 90 }),
  body('longitude').optional({ nullable: true, checkFalsy: true }).isFloat({ min: -180, max: 180 }),
  body('locationDescription').optional({ nullable: true }).trim().isLength({ max: 300 }),
  body('storageInformation').optional({ nullable: true }).trim().isLength({ max: 500 }),
  body('additionalNotes').optional({ nullable: true }).trim().isLength({ max: 1000 }),
];

// Order matters: /my and /history must be registered before /:id.
router.get('/', optionalAuth, listDonations);
router.get('/my', protect, authorize('DONOR'), listMyDonations);
router.get('/:id/history', protect, getDonationHistory);
// Pickup code for the donor, delivery code for the NGO. Never the volunteer.
router.get('/:id/handover-code', protect, dispatchController.handoverCodes);
router.get('/:id', optionalAuth, getDonation);

router.post('/', protect, authorize('DONOR'), upload.single('image'), donationRules, validate, createDonation);
router.put('/:id', protect, authorize('DONOR'), upload.single('image'), updateDonation);
router.patch('/:id/cancel', protect, authorize('DONOR'), cancelDonation);

module.exports = router;
