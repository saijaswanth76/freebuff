/**
 * Dispatch engine tests: nearby discovery, offers, simultaneous acceptance,
 * timeout/reassignment, live GPS, delivery status and role permissions.
 *
 * Run with: npm test   (in-memory MongoDB, no external services)
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-key-for-automated-tests';
process.env.ASSIGNMENT_OFFER_SECONDS = '20';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const app = require('../app');
const User = require('../models/User');
const Donation = require('../models/Donation');
const Assignment = require('../models/Assignment');
const AssignmentOffer = require('../models/AssignmentOffer');
const VolunteerProfile = require('../models/VolunteerProfile');
const Pickup = require('../models/Pickup');
const dispatch = require('../services/dispatchService');
const { ASSIGNMENT_STATUS } = require('../models/Assignment');

let mongod;
let adminAgent;
let ngoAgent;
let donorAgent;
let volunteerAgent;
let volunteer2Agent;
let state = {};

const HOUR = 60 * 60 * 1000;
const futureDate = () => new Date(Date.now() + 6 * HOUR).toISOString();
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const register = (agent, payload) => agent.post('/api/auth/register').send(payload);

const baseUser = (role, n, extra = {}) => ({
  name: `Dispatch ${role} ${n}`,
  email: `dispatch-${role.toLowerCase()}${n}@test.local`,
  password: 'Secret123',
  phone: `98765${String(10000 + n).slice(-5)}`,
  role,
  address: '12 Test Street',
  city: 'Pune',
  terms: true,
  ...extra,
});

const createDonation = (overrides = {}) => ({
  foodName: `Dispatch Pulao ${Date.now()}`,
  category: 'Cooked Meals',
  description: 'Fresh surplus food for the dispatch test.',
  quantity: '20',
  unit: 'Servings',
  foodClassification: 'VEG',
  safeConsumptionDeadline: futureDate(),
  pickupAddress: '12 Green Park Society, Pune',
  city: 'Pune',
  contactName: 'Dispatch Donor',
  contactPhone: '9876543210',
  latitude: '18.5204',
  longitude: '73.8567',
  ...overrides,
});

async function makeVerifiedOnlineVolunteer(agent, n, lat, lng) {
  await register(agent, baseUser('VOLUNTEER', n)).expect(201);
  await agent.post('/api/volunteer/location').send({ latitude: lat, longitude: lng, force: true }).expect(200);
  const user = await User.findOne({ email: `dispatch-volunteer${n}@test.local` });
  await adminAgent.patch(`/api/admin/volunteers/${user._id}/verify`).send({ status: 'VERIFIED' }).expect(200);
  await agent.patch('/api/volunteer/availability').send({ isOnline: true }).expect(200);
  return user;
}

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'cfds-dispatch-test' });
  await Promise.all([
    VolunteerProfile.init(),
    Assignment.init(),
    AssignmentOffer.init(),
    Pickup.init(),
  ]);

  const passwordHash = await bcrypt.hash('Secret123', 4);
  await User.create({
    name: 'Dispatch Admin',
    email: 'dispatch-admin@test.local',
    passwordHash,
    phone: '9876500099',
    role: 'ADMIN',
    city: 'Pune',
    address: 'Admin office',
  });

  adminAgent = request.agent(app);
  ngoAgent = request.agent(app);
  donorAgent = request.agent(app);
  volunteerAgent = request.agent(app);
  volunteer2Agent = request.agent(app);

  await adminAgent.post('/api/auth/login').send({ email: 'dispatch-admin@test.local', password: 'Secret123' }).expect(200);
  await register(donorAgent, baseUser('DONOR', 1)).expect(201);
  await register(ngoAgent, baseUser('NGO', 1, { organizationName: 'Dispatch Hope NGO' })).expect(201);
  await ngoAgent.patch('/api/ngo/location').send({ latitude: 18.5308, longitude: 73.8478 }).expect(200);
});

after(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe('1. Volunteer profile, verification and availability', () => {
  it('creates a profile and blocks going online before verification', async () => {
    await register(volunteerAgent, baseUser('VOLUNTEER', 1)).expect(201);
    const profile = await volunteerAgent.get('/api/volunteer/profile').expect(200);
    assert.equal(profile.body.data.profile.identityStatus, 'UNVERIFIED');

    await volunteerAgent
      .post('/api/volunteer/location')
      .send({ latitude: 18.5236, longitude: 73.8478, force: true })
      .expect(200);
    const denied = await volunteerAgent.patch('/api/volunteer/availability').send({ isOnline: true }).expect(403);
    assert.match(denied.body.message, /verified/i);

    await volunteerAgent
      .post('/api/volunteer/verification')
      .send({ documentType: 'Aadhaar', documentLast4: '1234' })
      .expect(200);
    const pending = await VolunteerProfile.findOne({ userId: (await User.findOne({ email: 'dispatch-volunteer1@test.local' }))._id });
    assert.equal(pending.identityStatus, 'PENDING');
  });

  it('verifies the volunteer as admin and lets them go online', async () => {
    const user = await User.findOne({ email: 'dispatch-volunteer1@test.local' });
    await adminAgent
      .patch(`/api/admin/volunteers/${user._id}/verify`)
      .send({ status: 'VERIFIED', note: 'Document checked' })
      .expect(200);
    const online = await volunteerAgent.patch('/api/volunteer/availability').send({ isOnline: true }).expect(200);
    assert.equal(online.body.data.profile.isOnline, true);
    assert.equal(online.body.data.profile.availability, 'AVAILABLE');
    assert.equal(online.body.data.profile.phoneVerified, true);
  });

  it('blocks donors from the volunteer endpoints', async () => {
    await donorAgent.get('/api/volunteer/profile').expect(403);
  });
});

describe('2. Nearby discovery and automatic offer', () => {
  it('ranks the nearest available volunteer and sends a 20 second offer', async () => {
    // Second volunteer 2.5 km away, verified and online.
    await makeVerifiedOnlineVolunteer(volunteer2Agent, 2, 18.545, 73.8478);

    const created = await donorAgent.post('/api/donations').send(createDonation()).expect(201);
    state.donationId = created.body.data.donation._id;
    assert.deepEqual(created.body.data.donation.pickupLocation.coordinates, [73.8567, 18.5204]);

    await ngoAgent.post(`/api/ngo/donations/${state.donationId}/accept`).expect(200);
    await wait(500);

    const assignment = await Assignment.findOne({ donationId: state.donationId, isActive: true });
    assert.ok(assignment, 'assignment should be created automatically');
    assert.equal(assignment.status, ASSIGNMENT_STATUS.OFFERED);
    assert.equal(assignment.searchRadiusKm, 3);

    const offer = await AssignmentOffer.findOne({ assignmentId: assignment._id, status: 'pending' });
    assert.ok(offer);
    assert.ok(offer.expiresAt.getTime() > Date.now());
    assert.ok(offer.distanceKm > 0);

    const volunteer = await User.findById(offer.volunteerId);
    // Volunteer 1 is at 18.5236 / 73.8478, clearly closer than volunteer 2.
    assert.equal(volunteer.email, 'dispatch-volunteer1@test.local');
    state.offerId = offer._id;
    state.volunteerId = volunteer._id;
    state.assignmentId = assignment._id;
  });

  it('shows the offer only to the selected volunteer', async () => {
    const mine = await volunteerAgent.get('/api/volunteer/offers').expect(200);
    assert.equal(mine.body.data.offers.length, 1);
    const other = await volunteer2Agent.get('/api/volunteer/offers').expect(200);
    assert.equal(other.body.data.offers.length, 0);
  });

  it('accepts the offer atomically and makes the volunteer busy', async () => {
    const res = await volunteerAgent.post(`/api/volunteer/offers/${state.offerId}/accept`).expect(200);
    assert.equal(res.body.data.assignment.status, ASSIGNMENT_STATUS.ASSIGNED);
    assert.equal(String(res.body.data.assignment.volunteerId), String(state.volunteerId));

    const profile = await VolunteerProfile.findOne({ userId: state.volunteerId });
    assert.equal(profile.availability, 'BUSY');
    const donation = await Donation.findById(state.donationId);
    assert.equal(donation.status, 'PICKUP_ASSIGNED');
  });

  it('rejects a second acceptance of the same offer', async () => {
    const res = await volunteerAgent.post(`/api/volunteer/offers/${state.offerId}/accept`).expect(409);
    assert.match(res.body.message, /expired|handled/i);
  });
});

describe('3. Simultaneous acceptance and timeout reassignment', () => {
  it('lets only one volunteer win when two offers are accepted at once', async () => {
    const [v1, v2] = await Promise.all([
      User.findOne({ email: 'dispatch-volunteer1@test.local' }),
      User.findOne({ email: 'dispatch-volunteer2@test.local' }),
    ]);
    const ngo = await User.findOne({ role: 'NGO' });
    const donor = await User.findOne({ role: 'DONOR' });
    const donation = await Donation.create({
      foodName: 'Race Test Meal',
      category: 'Cooked Meals',
      quantity: 10,
      unit: 'Servings',
      safeConsumptionDeadline: new Date(Date.now() + 6 * HOUR),
      pickupAddress: 'A',
      city: 'Pune',
      contactName: 'Race Donor',
      contactPhone: '9876543210',
      donorId: donor._id,
      acceptedByNgoId: ngo._id,
      status: 'ACCEPTED',
    });
    const pickup = await Pickup.create({
      donationId: donation._id,
      ngoId: ngo._id,
      pickupAddress: 'A',
      deliveryAddress: 'B',
      status: 'OPEN',
    });
    const assignment = await Assignment.create({
      donationId: donation._id,
      pickupId: pickup._id,
      ngoId: ngo._id,
      donorId: donor._id,
      pickup: { address: 'A', location: { type: 'Point', coordinates: [73.8567, 18.5204] } },
      dropoff: { address: 'B', location: { type: 'Point', coordinates: [73.8478, 18.5308] } },
      status: ASSIGNMENT_STATUS.SEARCHING,
      isActive: false,
    });
    const exp = new Date(Date.now() + 20000);
    const [o1, o2] = await AssignmentOffer.create([
      { assignmentId: assignment._id, volunteerId: v1._id, status: 'pending', expiresAt: exp },
      { assignmentId: assignment._id, volunteerId: v2._id, status: 'pending', expiresAt: exp },
    ]);
    await Assignment.updateOne({ _id: assignment._id }, { $set: { status: ASSIGNMENT_STATUS.OFFERED, isActive: true, currentOfferId: o1._id } });

    const results = await Promise.allSettled([
      dispatch.acceptOffer(o1._id, v1),
      dispatch.acceptOffer(o2._id, v2),
    ]);
    const winners = results.filter((r) => r.status === 'fulfilled');
    assert.equal(winners.length, 1, 'exactly one acceptance must succeed');

    const fresh = await Assignment.findById(assignment._id);
    assert.equal(fresh.status, ASSIGNMENT_STATUS.ASSIGNED);
    assert.ok(fresh.volunteerId);
    const accepted = await AssignmentOffer.countDocuments({ assignmentId: assignment._id, status: 'accepted' });
    assert.equal(accepted, 1);
    await Assignment.updateOne({ _id: assignment._id }, { $set: { isActive: false } });
  });

  it('expires an offer and offers the job to the next candidate', async () => {
    const [v1, v2] = await Promise.all([
      User.findOne({ email: 'dispatch-volunteer1@test.local' }),
      User.findOne({ email: 'dispatch-volunteer2@test.local' }),
    ]);
    const donation = await Donation.findOne({ status: 'ACCEPTED' });
    const assignment = await Assignment.create({
      donationId: donation?._id || new mongoose.Types.ObjectId(),
      ngoId: (await User.findOne({ role: 'NGO' }))._id,
      pickup: { address: 'A', location: { type: 'Point', coordinates: [73.8567, 18.5204] } },
      dropoff: { address: 'B', location: { type: 'Point', coordinates: [73.8478, 18.5308] } },
      status: ASSIGNMENT_STATUS.OFFERED,
      searchRadiusKm: 10,
      isActive: false,
    });
    const oldOffer = await AssignmentOffer.create({
      assignmentId: assignment._id,
      volunteerId: v1._id,
      status: 'pending',
      expiresAt: new Date(Date.now() - 1000),
    });
    await Assignment.updateOne(
      { _id: assignment._id },
      { $set: { isActive: true, currentOfferId: oldOffer._id, offerExpiresAt: oldOffer.expiresAt } }
    );

    await dispatch.processExpiredOffers();
    await wait(300);

    const expired = await AssignmentOffer.findById(oldOffer._id);
    assert.equal(expired.status, 'expired');

    const fresh = await Assignment.findById(assignment._id);
    assert.equal(fresh.status, ASSIGNMENT_STATUS.OFFERED);
    const nextOffer = await AssignmentOffer.findOne({ assignmentId: assignment._id, status: 'pending' });
    assert.ok(nextOffer, 'a new offer should be sent to the next volunteer');
    assert.notEqual(String(nextOffer.volunteerId), String(v1._id));
    await Assignment.updateOne({ _id: assignment._id }, { $set: { isActive: false } });
    await AssignmentOffer.updateMany({ assignmentId: assignment._id, status: 'pending' }, { $set: { status: 'cancelled' } });
  });
});

describe('4. Live GPS and delivery progress', () => {
  it('records a throttled GPS update and rejects immediate duplicates', async () => {
    const res = await volunteerAgent
      .post('/api/volunteer/location')
      .send({ latitude: 18.524, longitude: 73.848, force: true })
      .expect(200);
    assert.equal(res.body.data.profile.currentLocation.type, 'Point');
    await volunteerAgent.post('/api/volunteer/location').send({ latitude: 18.5241, longitude: 73.8481 }).expect(429);
  });

  it('gives the pickup code to the donor only, never to the volunteer', async () => {
    const donor = await donorAgent.get(`/api/donations/${state.donationId}/handover-code`).expect(200);
    assert.match(String(donor.body.data.codes.pickup), /^\d{6}$/);
    assert.equal(donor.body.data.codes.delivery, undefined, 'the donor must not see the delivery code');
    state.pickupCode = donor.body.data.codes.pickup;

    await volunteerAgent.get(`/api/donations/${state.donationId}/handover-code`).expect(403);
  });

  it('blocks the pickup until the donor code is verified', async () => {
    const assignment = await Assignment.findById(state.assignmentId);
    assert.ok(assignment);

    const arriving = await volunteerAgent
      .patch(`/api/volunteer/assignments/${assignment._id}/status`)
      .send({ status: 'arriving_at_pickup' })
      .expect(200);
    assert.equal(arriving.body.data.assignment.status, 'arriving_at_pickup');

    const blocked = await volunteerAgent
      .patch(`/api/volunteer/assignments/${assignment._id}/status`)
      .send({ status: 'picked_up' })
      .expect(400);
    assert.match(blocked.body.message, /pickup code/i);

    const wrong = await volunteerAgent
      .post(`/api/volunteer/assignments/${assignment._id}/verify`)
      .send({ stage: 'pickup', code: '000000' })
      .expect(400);
    assert.match(wrong.body.message, /not correct/i);

    const verified = await volunteerAgent
      .post(`/api/volunteer/assignments/${assignment._id}/verify`)
      .send({ stage: 'pickup', code: state.pickupCode })
      .expect(200);
    assert.equal(verified.body.data.assignment.status, 'picked_up');
    assert.ok(verified.body.data.assignment.pickupVerifiedAt);
  });

  it('gives the delivery code to the NGO and completes the delivery once verified', async () => {
    const assignment = await Assignment.findById(state.assignmentId);
    const ngo = await ngoAgent.get(`/api/donations/${state.donationId}/handover-code`).expect(200);
    assert.match(String(ngo.body.data.codes.delivery), /^\d{6}$/);
    assert.equal(ngo.body.data.codes.pickup, undefined, 'the NGO must not see the pickup code');

    await volunteerAgent
      .patch(`/api/volunteer/assignments/${assignment._id}/status`)
      .send({ status: 'on_the_way' })
      .expect(200);

    const blocked = await volunteerAgent
      .patch(`/api/volunteer/assignments/${assignment._id}/status`)
      .send({ status: 'delivered' })
      .expect(400);
    assert.match(blocked.body.message, /delivery code/i);

    const verified = await volunteerAgent
      .post(`/api/volunteer/assignments/${assignment._id}/verify`)
      .send({ stage: 'delivery', code: ngo.body.data.codes.delivery })
      .expect(200);
    assert.equal(verified.body.data.assignment.status, 'delivered');

    const donation = await Donation.findById(state.donationId);
    assert.equal(donation.status, 'DISTRIBUTED');
    const profile = await VolunteerProfile.findOne({ userId: state.volunteerId });
    assert.equal(profile.availability, 'AVAILABLE');
    assert.ok(profile.completedDeliveries >= 1);
  });
});

describe('5. Admin monitoring and manual assignment', () => {
  it('returns requested live dispatch statistics from real records', async () => {
    const res = await adminAgent.get('/api/admin/dispatch/overview').expect(200);
    const s = res.body.data.stats;
    assert.ok(s.totalVolunteers >= 2);
    assert.ok(s.verifiedVolunteers >= 2);
    assert.ok(Array.isArray(res.body.data.liveVolunteers));
    assert.ok(res.body.data.liveVolunteers.every((v) => v.lat !== null));
  });

  it('blocks non-admins from the dispatch overview', async () => {
    await donorAgent.get('/api/admin/dispatch/overview').expect(403);
    await volunteerAgent.get('/api/admin/dispatch/overview').expect(403);
  });
});
