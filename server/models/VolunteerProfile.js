const mongoose = require('mongoose');

/**
 * Dispatch profile for a VOLUNTEER account.
 *
 * The User collection still owns authentication and personal details. This
 * document only stores what the assignment engine needs: verification, live
 * availability, the last known GPS point, ratings and delivery counters.
 */
const VERIFICATION = ['UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED'];
const AVAILABILITY = ['AVAILABLE', 'BUSY', 'OFFLINE'];

const volunteerProfileSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    identityStatus: { type: String, enum: VERIFICATION, default: 'UNVERIFIED', index: true },
    documentType: { type: String, trim: true, maxlength: 40, default: '' },
    // Only the last four characters are kept. Full document numbers are never stored.
    documentLast4: { type: String, trim: true, maxlength: 4, default: '' },
    verificationNote: { type: String, trim: true, maxlength: 500, default: '' },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    verifiedAt: { type: Date, default: null },
    phoneVerified: { type: Boolean, default: false },

    isOnline: { type: Boolean, default: false, index: true },
    availability: { type: String, enum: AVAILABILITY, default: 'OFFLINE', index: true },
    lastSeenAt: { type: Date, default: null },

    // GeoJSON Point: [longitude, latitude]. The 2dsphere index powers $geoNear.
    currentLocation: {
      type: { type: String, enum: ['Point'] },
      coordinates: { type: [Number] },
    },
    locationUpdatedAt: { type: Date, default: null },
    locationAccuracyMeters: { type: Number, default: null, min: 0 },
    locationSource: { type: String, enum: ['GPS', 'MANUAL', 'ADMIN', ''], default: '' },

    vehicleType: {
      type: String,
      enum: ['Bicycle', 'Motorcycle', 'Scooter', 'Car', 'On foot', 'Other', ''],
      default: '',
    },
    maxConcurrentAssignments: { type: Number, default: 1, min: 1, max: 3 },
    activeAssignmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Assignment', default: null },

    ratingAverage: { type: Number, default: 0, min: 0, max: 5 },
    ratingCount: { type: Number, default: 0, min: 0 },
    completedDeliveries: { type: Number, default: 0, min: 0 },
    cancelledAssignments: { type: Number, default: 0, min: 0 },
    totalDistanceKm: { type: Number, default: 0, min: 0 },
  },
  {
    timestamps: true,
    toJSON: {
      transform(doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

volunteerProfileSchema.index({ currentLocation: '2dsphere' });
volunteerProfileSchema.index({ isOnline: 1, availability: 1, identityStatus: 1 });

module.exports = mongoose.model('VolunteerProfile', volunteerProfileSchema);
module.exports.VERIFICATION = VERIFICATION;
module.exports.AVAILABILITY = AVAILABILITY;
