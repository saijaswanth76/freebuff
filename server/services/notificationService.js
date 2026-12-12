const Notification = require('../models/Notification');

/**
 * Fire-and-forget notification helper.
 * Failures are logged but never break the main workflow.
 */
const notify = async ({ recipientId, title, message, type = 'INFO', relatedDonationId = null }) => {
  try {
    if (!recipientId) return null;
    return await Notification.create({ recipientId, title, message, type, relatedDonationId });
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
