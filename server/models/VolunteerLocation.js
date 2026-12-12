const mongoose = require('mongoose');

/**
 * Append-only GPS breadcrumbs. The current point lives on VolunteerProfile;
 * this collection keeps a short history for live tracking and audits.
 * Documents expire automatically after VOLUNTEER_LOCATION_TTL_DAYS (default 7).
 */
const volunteerLocationSchema = new mongoose.Schema(
  {
    volunteerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    assignmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Assignment', default: null, index: true },
    location: {
      type: { type: String, enum: ['Point'], default: 'Point' },
      coordinates: { type: [Number], required: true },
    },
    accuracyMeters: { type: Number, default: null, min: 0 },
    speedKph: { type: Number, default: null, min: 0 },
    heading: { type: Number, default: null },
    recordedAt: { type: Date, default: Date.now },
  },
  { timestamps: false }
);

volunteerLocationSchema.index({ location: '2dsphere' });
volunteerLocationSchema.index({ recordedAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 7 });

module.exports = mongoose.model('VolunteerLocation', volunteerLocationSchema);
