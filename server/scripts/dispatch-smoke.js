#!/usr/bin/env node
/**
 * Live dispatch smoke test against a RUNNING server (not the in-memory test
 * suite). It logs in with the demo accounts, creates a donation, accepts it as
 * the NGO, waits for the real Socket.IO offer and walks the delivery through
 * every status. Run:
 *
 *   npm run start        (in another terminal; AUTO_SEED=true for demo data)
 *   npm run test:dispatch-live
 *
 * Override the target with API_URL=https://your-api.example.com
 */
const { io } = require('socket.io-client');

const BASE = (process.env.API_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PASSWORD = process.env.DEMO_PASSWORD || 'Demo@123';
const HOUR = 60 * 60 * 1000;
let passed = 0;

const check = (condition, label) => {
  if (!condition) throw new Error(`FAIL: ${label}`);
  passed += 1;
  console.log(`  ok  ${label}`);
};

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    payload = { message: text };
  }
  if (!res.ok) {
    const error = new Error(`${method} ${path} -> ${res.status}: ${payload.message}`);
    error.status = res.status;
    error.payload = payload;
    throw error;
  }
  return payload;
}

async function login(email) {
  const res = await api('/api/auth/login', { method: 'POST', body: { email, password: PASSWORD } });
  return { token: res.data.token, user: res.data.user };
}

function connect(token) {
  return new Promise((resolve, reject) => {
    const socket = io(BASE, {
      path: process.env.SOCKET_PATH || '/socket.io',
      auth: { token },
      transports: ['websocket', 'polling'],
      timeout: 8000,
    });
    const timer = setTimeout(() => {
      socket.disconnect();
      reject(new Error('Socket connection timed out'));
    }, 10000);
    socket.on('realtime:ready', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.on('connect_error', (err) => {
      clearTimeout(timer);
      socket.disconnect();
      reject(new Error(`Socket authentication failed: ${err.message}`));
    });
  });
}

function waitForOffer(socket, token, label) {
  return new Promise((resolve) => {
    socket.on('assignment:offer', (offer) => resolve({ socket, token, label, offer }));
  });
}

async function main() {
  console.log(`Dispatch smoke test -> ${BASE}\n`);

  const [donor, ngo, volunteer1, volunteer2, admin] = await Promise.all([
    login('donor@cfds.local'),
    login('ngo@cfds.local'),
    login('volunteer@cfds.local'),
    login('volunteer2@cfds.local'),
    login('admin@cfds.local'),
  ]);
  check(Boolean(donor.token && ngo.token && volunteer1.token && admin.token), 'demo accounts log in');

  const sockets = await Promise.all([connect(volunteer1.token), connect(volunteer2.token)]);
  check(sockets.length === 2, 'two authenticated Socket.IO connections are ready');

  const created = await api('/api/donations', {
    method: 'POST',
    token: donor.token,
    body: {
      foodName: `Live dispatch smoke ${Date.now()}`,
      category: 'Cooked Meals',
      description: 'Automated smoke test for the live dispatch pipeline.',
      quantity: '12',
      unit: 'Servings',
      foodClassification: 'VEG',
      safeConsumptionDeadline: new Date(Date.now() + 4 * HOUR).toISOString(),
      pickupAddress: '12 Green Park Society, Pune',
      city: 'Pune',
      latitude: '18.5204',
      longitude: '73.8567',
      contactName: 'Demo Donor',
      contactPhone: '9000000002',
    },
  });
  const donationId = created.data.donation._id;
  check(created.data.donation.pickupLocation.coordinates.length === 2, 'donation stored pickup coordinates');

  const accept = await api(`/api/ngo/donations/${donationId}/accept`, { method: 'POST', token: ngo.token });
  check(accept.data.donation.status === 'ACCEPTED', 'NGO accepted the donation');

  const offers = await Promise.race([
    waitForOffer(sockets[0], volunteer1.token, 'volunteer1'),
    waitForOffer(sockets[1], volunteer2.token, 'volunteer2'),
    new Promise((_, reject) => setTimeout(() => reject(new Error('No offer arrived within 12 seconds')), 12000)),
  ]);
  check(Boolean(offers.offer.offerId), `real-time offer reached ${offers.label} over Socket.IO`);
  check(offers.offer.expiresAt, 'offer has an expiry time');

  const accepted = await api(`/api/volunteer/offers/${offers.offer.offerId}/accept`, {
    method: 'POST',
    token: offers.token,
    body: {},
  });
  const assignmentId = accepted.data.assignment._id;
  check(accepted.data.assignment.status === 'assigned', 'volunteer accepted the offer atomically');
  check(String(accepted.data.assignment.volunteerId), 'assignment has a volunteer');

  const verify = await api(`/api/volunteer/assignments/${assignmentId}`, { token: offers.token });
  check(['assigned', 'accepted'].includes(verify.data.assignment.status), 'volunteer can read the active assignment');

  let last = null;
  for (const status of ['arriving_at_pickup', 'picked_up', 'on_the_way', 'delivered']) {
    // eslint-disable-next-line no-await-in-loop
    last = await api(`/api/volunteer/assignments/${assignmentId}/status`, {
      method: 'PATCH',
      token: offers.token,
      body: { status, note: `Smoke test: ${status}` },
    });
    // eslint-disable-next-line no-await-in-loop
    check(last.data.assignment.status === status, `delivery status -> ${status}`);
  }

  const donation = await api(`/api/donations/${donationId}`, { token: donor.token });
  check(donation.data.donation.status === 'DISTRIBUTED', 'donation reached DISTRIBUTED');

  const overview = await api('/api/admin/dispatch/overview', { token: admin.token });
  check(overview.data.stats.completedDeliveries >= 1, 'admin overview counts completed deliveries');
  check(Array.isArray(overview.data.liveVolunteers), 'admin live map data is available');

  sockets.forEach((socket) => socket.disconnect());
  console.log(`\nAll ${passed} live dispatch checks passed.`);
}

main().catch((err) => {
  console.error(`\n${err.message}`);
  process.exit(1);
});
