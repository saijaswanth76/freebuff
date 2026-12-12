const Notification = require('../models/Notification');
const { emitToUser } = require('../realtime');
const { sendPushToUser } = require('./pushService');

/**
 * Fire-and-forget notification helper.
 * Failures are logged but never break the main workflow.
 */
const notify = async ({ recipientId, title, message, type = 'INFO', relatedDonationId = null }) => {
  try {
    if (!recipientId) return null;
    const record = await Notification.create({ recipientId, title, message, type, relatedDonationId });
    // Real-time in-app notification (no-op when Socket.IO is not running,
    // e.g. during REST-only tests).
    emitToUser(recipientId, 'notification:new', record.toJSON());
    // Android push. Fire and forget: a missing Firebase key never blocks
    // the main workflow.
    sendPushToUser(recipientId, {
      title,
      body: message,
      data: { type, notificationId: String(record._id), donationId: String(relatedDonationId || '') },
    }).catch(() => {});
    return record;
  } catch (err) {
    console.warn('[notification] could not create notification:', err.message);
    return null;
  }
};

const notifyMany = (recipientIds, payload) =>
  Promise.all(
    (recipientIds || [])
      .filter(Boolean)
      .map((id) => notify({ ...payload, recipientId: id }))
  );

/** Sends the same notification to every active administrator. */
const notifyAdmins = async (payload) => {
  try {
    const User = require('../models/User');
    const admins = await User.find({ role: 'ADMIN', isActive: true }).select('_id').lean();
    return await notifyMany(admins.map((a) => a._id), payload);
  } catch (err) {
    console.warn('[notification] could not notify admins:', err.message);
    return [];
  }
};

module.exports = { notify, notifyMany, notifyAdmins };
