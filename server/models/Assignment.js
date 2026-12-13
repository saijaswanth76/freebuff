const mongoose = require('mongoose');

/** Full dispatch lifecycle requested by the product specification. */
const ASSIGNMENT_STATUS = Object.freeze({
  PENDING: 'pending',
  SEARCHING: 'searching',
  OFFERED: 'offered',
  ASSIGNED: 'assigned',
  ACCEPTED: 'accepted',
  ARRIVING_AT_PICKUP: 'arriving_at_pickup',
  PICKED_UP: 'picked_up',
  ON_THE_WAY: 'on_the_way',
  DELIVERED: 'delivered',
  REJECTED: 'rejected',
  CANCELLED: 'cancelled',
  EXPIRED: 'expired',
});

/** Statuses in which a volunteer has an active delivery to complete. */
const ACTIVE_STATUSES = [
  ASSIGNMENT_STATUS.ASSIGNED,
  ASSIGNMENT_STATUS.ACCEPTED,
  ASSIGNMENT_STATUS.ARRIVING_AT_PICKUP,
  ASSIGNMENT_STATUS.PICKED_UP,
  ASSIGNMENT_STATUS.ON_THE_WAY,
];

/** Allowed forward moves for the volunteer-facing status endpoint. */
const VOLUNTEER_TRANSITIONS = Object.freeze({
  assigned: ['arriving_at_pickup', 'picked_up'],
  accepted: ['arriving_at_pickup', 'picked_up'],
  arriving_at_pickup: ['picked_up'],
  picked_up: ['on_the_way', 'delivered'],
  on_the_way: ['delivered'],
});

const point = {
  address: { type: String, trim: true, maxlength: 300, default: '' },
  location: {
    type: { type: String, enum: ['Point'] },
    coordinates: { type: [Number] },
  },
};

const timelineSchema = new mongoose.Schema(
  {
    status: { type: String, required: true },
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    byRole: { type: String, default: '' },
    note: { type: String, trim: true, maxlength: 500, default: '' },
  },
  { _id: false }
);

const assignmentSchema = new mongoose.Schema(
  {
    donationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Donation', required: true },
    pickupId: { type: mongoose.Schema.Types.ObjectId, ref: 'Pickup', default: null, index: true },
    ngoId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    donorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    volunteerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },

    pickup: point,
    dropoff: point,

    status: {
      type: String,
      enum: Object.values(ASSIGNMENT_STATUS),
      default: ASSIGNMENT_STATUS.PENDING,
      index: true,
    },

    // Search state
    searchRadiusKm: { type: Number, default: 3 },
    attemptCount: { type: Number, default: 0 },
    offeredVolunteerIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    currentOfferId: { type: mongoose.Schema.Types.ObjectId, ref: 'AssignmentOffer', default: null },
    offerExpiresAt: { type: Date, default: null },
    dispatchLockedUntil: { type: Date, default: null },
    noVolunteerNotifiedAt: { type: Date, default: null },

    // Snapshot used for ranking and ETA on every screen.
    distanceKm: { type: Number, default: null, min: 0 },
    etaMinutes: { type: Number, default: null, min: 0 },

    timeline: { type: [timelineSchema], default: [] },

    acceptedAt: { type: Date, default: null },
    arrivingAtPickupAt: { type: Date, default: null },
    pickedUpAt: { type: Date, default: null },
    onTheWayAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    expiredAt: { type: Date, default: null },
    cancellationReason: { type: String, trim: true, maxlength: 500, default: '' },

    // Handover verification. The codes are never sent to the volunteer;
    // the donor reads the pickup code and the NGO reads the delivery code.
    pickupCode: { type: String, default: null, select: false },
    deliveryCode: { type: String, default: null, select: false },
    pickupVerifiedAt: { type: Date, default: null },
    deliveryVerifiedAt: { type: Date, default: null },
    pickupCodeAttempts: { type: Number, default: 0, min: 0 },
    deliveryCodeAttempts: { type: Number, default: 0, min: 0 },
    proofPhotoUrl: { type: String, trim: true, maxlength: 500, default: '' },

    assignedBy: { type: String, enum: ['AUTO', 'NGO', 'ADMIN', 'VOLUNTEER'], default: 'AUTO' },
    notes: { type: String, trim: true, maxlength: 1000, default: '' },
    scheduledPickupTime: { type: Date, default: null },

    // One live assignment per donation. Closed/rejected records stay for history.
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

assignmentSchema.index(
  { donationId: 1 },
  {
    unique: true,
    partialFilterExpression: { isActive: true },
    name: 'one_active_assignment_per_donation',
  }
);
assignmentSchema.index({ donationId: 1 }, { name: 'assignment_donation_lookup' });
assignmentSchema.index({ volunteerId: 1, status: 1 });
assignmentSchema.index({ status: 1, isActive: 1 });
assignmentSchema.index({ 'pickup.location': '2dsphere' });
assignmentSchema.index({ 'dropoff.location': '2dsphere' });

assignmentSchema.methods.addTimeline = function addTimeline(status, by, role, note = '') {
  this.timeline.push({ status, at: new Date(), by: by || null, byRole: role || '', note });
};

module.exports = mongoose.model('Assignment', assignmentSchema);
module.exports.ASSIGNMENT_STATUS = ASSIGNMENT_STATUS;
module.exports.ACTIVE_STATUSES = ACTIVE_STATUSES;
module.exports.VOLUNTEER_TRANSITIONS = VOLUNTEER_TRANSITIONS;
