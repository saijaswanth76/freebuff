const mongoose = require('mongoose');

const OFFER_STATUS = Object.freeze({
  PENDING: 'pending',
  ACCEPTED: 'accepted',
  REJECTED: 'rejected',
  EXPIRED: 'expired',
  CANCELLED: 'cancelled',
});

/**
 * One offer to one volunteer. The unique index on (assignmentId, volunteerId)
 * guarantees that the same volunteer is never offered the same job twice,
 * even when two dispatch workers race each other.
 */
const assignmentOfferSchema = new mongoose.Schema(
  {
    assignmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Assignment', required: true, index: true },
    volunteerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    status: { type: String, enum: Object.values(OFFER_STATUS), default: OFFER_STATUS.PENDING, index: true },
    distanceKm: { type: Number, default: null, min: 0 },
    etaMinutes: { type: Number, default: null, min: 0 },
    rank: { type: Number, default: 0, min: 0 },
    score: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true, index: true },
    respondedAt: { type: Date, default: null },
    rejectReason: { type: String, trim: true, maxlength: 300, default: '' },
    manual: { type: Boolean, default: false },
  },
  { timestamps: true }
);

assignmentOfferSchema.index({ assignmentId: 1, volunteerId: 1 }, { unique: true });
assignmentOfferSchema.index({ status: 1, expiresAt: 1 });

module.exports = mongoose.model('AssignmentOffer', assignmentOfferSchema);
module.exports.OFFER_STATUS = OFFER_STATUS;
