const AuditLog = require('../models/AuditLog');

/**
 * Records an administrative action. Never pass passwords or tokens here.
 * Failures are logged but never break the operation the admin asked for.
 */
const recordAudit = async ({ req, action, targetType = '', targetId = null, details = '' }) => {
  try {
    const admin = req?.user;
    if (!admin) return null;
    return await AuditLog.create({
      adminId: admin._id,
      adminName: admin.name || '',
      action,
      targetType,
      targetId: targetId || null,
      details: String(details || '').slice(0, 500),
      ip: (req.ip || req.headers?.['x-forwarded-for'] || '').toString().slice(0, 60),
    });
  } catch (err) {
    console.warn('[audit] could not record action:', err.message);
    return null;
  }
};

module.exports = { recordAudit };
