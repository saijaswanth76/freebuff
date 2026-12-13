import { api } from './api';

const q = (params = {}) => ({ params });

/** Volunteer-facing dispatch endpoints. */
export const dispatchVolunteerAPI = {
  profile: () => api.get('/api/volunteer/profile').then((r) => r.data),
  updateProfile: (payload) => api.patch('/api/volunteer/profile', payload).then((r) => r.data),
  submitVerification: (payload) => api.post('/api/volunteer/verification', payload).then((r) => r.data),
  setAvailability: (isOnline) => api.patch('/api/volunteer/availability', { isOnline }).then((r) => r.data),
  updateLocation: (payload) => api.post('/api/volunteer/location', payload).then((r) => r.data),
  offers: () => api.get('/api/volunteer/offers').then((r) => r.data),
  acceptOffer: (id, note = '') => api.post(`/api/volunteer/offers/${id}/accept`, { note }).then((r) => r.data),
  rejectOffer: (id, reason = '') => api.post(`/api/volunteer/offers/${id}/reject`, { reason }).then((r) => r.data),
  current: () => api.get('/api/volunteer/assignments/current').then((r) => r.data),
  assignments: (params) => api.get('/api/volunteer/assignments', q(params)).then((r) => r.data),
  assignment: (id) => api.get(`/api/volunteer/assignments/${id}`).then((r) => r.data),
  updateStatus: (id, status, note = '') =>
    api.patch(`/api/volunteer/assignments/${id}/status`, { status, note }).then((r) => r.data),
  verifyHandover: (id, stage, code, note = '', photoUrl = '') =>
    api.post(`/api/volunteer/assignments/${id}/verify`, { stage, code, note, photoUrl }).then((r) => r.data),
};

/** Handover codes: the donor reads the pickup code, the NGO reads the delivery code. */
export const handoverAPI = {
  codes: (donationId) => api.get(`/api/donations/${donationId}/handover-code`).then((r) => r.data),
};

/** NGO-facing dispatch endpoints. */
export const dispatchNgoAPI = {
  assignments: (params) => api.get('/api/ngo/assignments', q(params)).then((r) => r.data),
  start: (donationId, notes = '') =>
    api.post(`/api/ngo/donations/${donationId}/dispatch`, { notes }).then((r) => r.data),
  setLocation: (payload) => api.patch('/api/ngo/location', payload).then((r) => r.data),
};

/** Administrator dispatch endpoints. */
export const dispatchAdminAPI = {
  overview: () => api.get('/api/admin/dispatch/overview').then((r) => r.data),
  assignments: (params) => api.get('/api/admin/assignments', q(params)).then((r) => r.data),
  assignment: (id) => api.get(`/api/admin/assignments/${id}`).then((r) => r.data),
  assign: (id, volunteerId, reason = '') =>
    api.post(`/api/admin/assignments/${id}/assign`, { volunteerId, reason }).then((r) => r.data),
  reassign: (id, volunteerId, reason = '') =>
    api.post(`/api/admin/assignments/${id}/reassign`, { volunteerId, reason }).then((r) => r.data),
  cancel: (id, reason = '') => api.post(`/api/admin/assignments/${id}/cancel`, { reason }).then((r) => r.data),
  verifyVolunteer: (id, status, note = '') =>
    api.patch(`/api/admin/volunteers/${id}/verify`, { status, note }).then((r) => r.data),
  volunteerDispatch: (id) => api.get(`/api/admin/volunteers/${id}/dispatch`).then((r) => r.data),
  processExpired: () => api.get('/api/admin/dispatch/process-expired').then((r) => r.data),
};
