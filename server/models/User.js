const mongoose = require('mongoose');

const ROLES = ['DONOR', 'NGO', 'VOLUNTEER', 'ADMIN'];
const DONOR_CATEGORIES = [
  'Household',
  'Restaurant',
  'Hotel',
  'Hostel',
  'College Canteen',
  'Event Organizer',
  'Catering Service',
  'Other',
];
const VERIFICATION_STATUSES = ['NOT_REQUIRED', 'PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED'];

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email address'],
    },
    // Never returned by the API and never stored in plain text.
    passwordHash: { type: String, required: true, select: false },
    phone: {
      type: String,
      required: [true, 'Phone number is required'],
      trim: true,
      match: [/^[0-9+\-\s()]{7,15}$/, 'Please provide a valid phone number'],
    },
    role: { type: String, enum: ROLES, required: true },
    address: { type: String, trim: true, maxlength: 200, default: '' },
    city: { type: String, required: [true, 'City is required'], trim: true, maxlength: 80 },
    organizationName: { type: String, trim: true, maxlength: 120, default: '' },
    organizationDescription: { type: String, trim: true, maxlength: 1000, default: '' },
    // Only meaningful for NGO accounts (NGO -> PENDING, others -> NOT_REQUIRED).
    verificationStatus: { type: String, enum: VERIFICATION_STATUSES, default: 'NOT_REQUIRED' },
    verificationNote: { type: String, trim: true, maxlength: 500, default: '' },
    // Donors choose what kind of food provider they are.
    donorCategory: { type: String, enum: [...DONOR_CATEGORIES, ''], default: '' },
    avatarUrl: { type: String, trim: true, maxlength: 500, default: '' },
    // Optional contact person for NGO accounts.
    contactPerson: { type: String, trim: true, maxlength: 100, default: '' },
    notificationPreferences: {
      emailUpdates: { type: Boolean, default: true },
      newRegistrations: { type: Boolean, default: true },
      donationAlerts: { type: Boolean, default: true },
      pickupDelays: { type: Boolean, default: true },
    },
    isActive: { type: Boolean, default: true },
    // Optional base location (GeoJSON Point) used as the NGO delivery point
    // and for showing donors / NGOs on the live dispatch map.
    location: {
      type: { type: String, enum: ['Point'] },
      coordinates: { type: [Number] },
    },
    // Firebase Cloud Messaging registration tokens for Android/web push.
    pushTokens: [
      {
        _id: false,
        token: { type: String, required: true, maxlength: 512 },
        platform: { type: String, enum: ['android', 'ios', 'web'], default: 'android' },
        updatedAt: { type: Date, default: Date.now },
      },
    ],
  },
  {
    timestamps: true,
    toJSON: {
      transform(doc, ret) {
        delete ret.passwordHash;
        delete ret.__v;
        return ret;
      },
    },
  }
);

userSchema.index({ city: 1, role: 1 });
userSchema.index({ role: 1, isActive: 1 });
userSchema.index({ location: '2dsphere' });

module.exports = mongoose.model('User', userSchema);
module.exports.ROLES = ROLES;
module.exports.DONOR_CATEGORIES = DONOR_CATEGORIES;
module.exports.VERIFICATION_STATUSES = VERIFICATION_STATUSES;
