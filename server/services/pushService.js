/**
 * Firebase Cloud Messaging (HTTP v1) without the firebase-admin dependency.
 *
 * Set FIREBASE_SERVICE_ACCOUNT to the service-account JSON (raw or base64).
 * When it is missing every call is a no-op, so local development and CI work
 * without Firebase credentials. Android/web clients register their token with
 * POST /api/notifications/device-token.
 */
const jwt = require('jsonwebtoken');
const User = require('../models/User');

let cachedAccount = null;
let cachedToken = null;
let cachedTokenExpiresAt = 0;

function readServiceAccount() {
  if (cachedAccount !== null) return cachedAccount;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) {
    cachedAccount = false;
    return false;
  }
  try {
    const text = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const parsed = JSON.parse(text);
    if (!parsed.client_email || !parsed.private_key || !parsed.project_id) {
      throw new Error('client_email, private_key and project_id are required');
    }
    parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
    cachedAccount = parsed;
    return parsed;
  } catch (err) {
    console.warn('[push] FIREBASE_SERVICE_ACCOUNT is not valid:', err.message);
    cachedAccount = false;
    return false;
  }
}

async function getAccessToken() {
  const account = readServiceAccount();
  if (!account) return null;
  if (cachedToken && Date.now() < cachedTokenExpiresAt) return cachedToken;

  const assertion = jwt.sign(
    {
      iss: account.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
    },
    account.private_key,
    { algorithm: 'RS256', expiresIn: '1h' }
  );

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`OAuth token request failed (${res.status}): ${text.slice(0, 200)}`);
  }
  const data = await res.json();
  cachedToken = data.access_token;
  cachedTokenExpiresAt = Date.now() + Math.max(60, (data.expires_in || 3600) - 120) * 1000;
  return cachedToken;
}

async function sendToTokens(tokens, { title, body, data = {} }) {
  const account = readServiceAccount();
  if (!account || !tokens.length) return { sent: 0, skipped: true };
  let accessToken;
  try {
    accessToken = await getAccessToken();
  } catch (err) {
    console.warn('[push] could not get an access token:', err.message);
    return { sent: 0, error: err.message };
  }
  if (!accessToken) return { sent: 0, skipped: true };

  let sent = 0;
  const invalid = [];
  await Promise.all(
    tokens.map(async (token) => {
      try {
        const res = await fetch(
          `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              message: {
                token,
                notification: { title, body },
                data: Object.fromEntries(
                  Object.entries(data || {}).map(([key, value]) => [key, String(value ?? '')])
                ),
                android: { priority: 'HIGH' },
              },
            }),
          }
        );
        if (res.ok) {
          sent += 1;
        } else if (res.status === 404 || res.status === 400) {
          invalid.push(token);
        }
      } catch (err) {
        console.warn('[push] send failed:', err.message);
      }
    })
  );

  if (invalid.length) {
    await User.updateMany(
      { 'pushTokens.token': { $in: invalid } },
      { $pull: { pushTokens: { token: { $in: invalid } } } }
    ).catch(() => {});
  }
  return { sent, invalid: invalid.length };
}

/** Sends a push notification to every registered device of one user. */
async function sendPushToUser(userId, payload) {
  try {
    if (!readServiceAccount()) return { sent: 0, skipped: true };
    const user = await User.findById(userId).select('pushTokens').lean();
    const tokens = (user?.pushTokens || []).map((t) => t.token).filter(Boolean);
    if (!tokens.length) return { sent: 0, skipped: true };
    return await sendToTokens(tokens, payload);
  } catch (err) {
    console.warn('[push] sendPushToUser failed:', err.message);
    return { sent: 0, error: err.message };
  }
}

module.exports = { sendPushToUser, sendToTokens, isConfigured: () => Boolean(readServiceAccount()) };
