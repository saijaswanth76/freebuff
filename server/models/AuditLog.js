const mongoose = require('mongoose');

/**
 * Immutable audit trail of important administrator actions.
 * Secrets (passwords, JWT tokens) are never written here.
 */
const auditLogSchema = new mongoose.Schema(
  {
    adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    adminName: { type: String, default: '' },
    action: { type: String, required: true, trim: true, maxlength: 80, index: true },
    targetType: { type: String, default: '', trim: true, maxlength: 40 },
    targetId: { type: mongoose.Schema.Types.ObjectId, default: null },
    details: { type: String, default: '', trim: true, maxlength: 500 },
    ip: { type: String, default: '', trim: true, maxlength: 60 },
  },
  { timestamps: true }
);

auditLogSchema.index({ createdAt: -1 });

module.exports = mongoose.model('AuditLog', auditLogSchema);
