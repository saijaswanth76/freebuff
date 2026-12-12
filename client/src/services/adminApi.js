import { api } from './api';

/** Every admin request goes through the shared axios instance (cookie + token). */
const q = (params = {}) => ({ params });
const body = (data) => ({ data });

export const adminApi = {
  /* Dashboard */
  dashboard: () => api.get('/api/admin/dashboard').then((r) => r.data),

  /* Users */
  users: (params) => api.get('/api/admin/users', q(params)).then((r) => r.data),
  user: (id) => api.get(`/api/admin/users/${id}`).then((r) => r.data),
  updateUser: (id, payload) => api.patch(`/api/admin/users/${id}`, payload).then((r) => r.data),
  setUserStatus: (id, isActive) => api.patch(`/api/admin/users/${id}/status`, { isActive }).then((r) => r.data),
  deleteUser: (id) => api.delete(`/api/admin/users/${id}`).then((r) => r.data),

  /* Donors */
  donors: (params) => api.get('/api/admin/donors', q(params)).then((r) => r.data),

  /* NGOs */
  ngos: (params) => api.get('/api/admin/ngos', q(params)).then((r) => r.data),
  ngo: (id) => api.get(`/api/admin/ngos/${id}`).then((r) => r.data),
  approveNgo: (id, note = '') => api.patch(`/api/admin/ngos/${id}/approve`, body({ note })).then((r) => r.data),
  rejectNgo: (id, reason) => api.patch(`/api/admin/ngos/${id}/reject`, body({ reason })).then((r) => r.data),
  setNgoStatus: (id, status, note = '') => api.patch(`/api/admin/ngos/${id}/status`, body({ status, note })).then((r) => r.data),
  verifyNgo: (id, payload) => api.patch(`/api/admin/ngos/${id}/verify`, payload).then((r) => r.data),

  /* Volunteers */
  volunteers: (params) => api.get('/api/admin/volunteers', q(params)).then((r) => r.data),
  volunteer: (id) => api.get(`/api/admin/volunteers/${id}`).then((r) => r.data),
  setVolunteerStatus: (id, status) => api.patch(`/api/admin/volunteers/${id}/status`, body({ status })).then((r) => r.data),
  verifyVolunteer: (id, status, note = '') =>
    api.patch(`/api/admin/volunteers/${id}/verify`, body({ status, note })).then((r) => r.data),
  volunteerDispatch: (id) => api.get(`/api/admin/volunteers/${id}/dispatch`).then((r) => r.data),

  /* Donations */
  donations: (params) => api.get('/api/admin/donations', q(params)).then((r) => r.data),
  donation: (id) => api.get(`/api/admin/donations/${id}`).then((r) => r.data),
  verifyDonation: (id, note = '') => api.patch(`/api/admin/donations/${id}/verify`, body({ note })).then((r) => r.data),
  rejectDonation: (id, reason) => api.patch(`/api/admin/donations/${id}/reject`, body({ reason })).then((r) => r.data),

  /* Pickups */
  pickups: (params) => api.get('/api/admin/pickups', q(params)).then((r) => r.data),
  pickup: (id) => api.get(`/api/admin/pickups/${id}`).then((r) => r.data),

  /* Distributions */
  distributions: (params) => api.get('/api/admin/distributions', q(params)).then((r) => r.data),
  distribution: (id) => api.get(`/api/admin/distributions/${id}`).then((r) => r.data),

  /* Reports */
  reports: (params) => api.get('/api/admin/reports', q(params)).then((r) => r.data),
  donationReport: (params) => api.get('/api/admin/reports/donations', q(params)).then((r) => r.data),
  distributionReport: (params) => api.get('/api/admin/reports/distributions', q(params)).then((r) => r.data),

  /* Audit log */
  auditLogs: (params) => api.get('/api/admin/audit-logs', q(params)).then((r) => r.data),

  /* Settings */
  settings: () => api.get('/api/admin/settings').then((r) => r.data),
  updateProfile: (payload) => api.patch('/api/admin/settings/profile', payload).then((r) => r.data),
  changePassword: (payload) => api.patch('/api/admin/settings/password', payload).then((r) => r.data),

  /* Admin notifications (own inbox) */
  notifications: (params) => api.get('/api/notifications', q(params)).then((r) => r.data),
  markNotificationRead: (id) => api.patch(`/api/notifications/${id}/read`).then((r) => r.data),
  markAllNotificationsRead: () => api.patch('/api/notifications/read-all').then((r) => r.data),
  deleteNotification: (id) => api.delete(`/api/notifications/${id}`).then((r) => r.data),
};

/** Converts an array of objects to CSV text (quote-safe). */
export const toCsv = (rows, columns) => {
  const escape = (value) => {
    const text = value === null || value === undefined ? '' : String(value);
    return `"${text.replace(/"/g, '""')}"`;
  };
  const header = columns.map((c) => escape(c.label)).join(',');
  const lines = rows.map((row) => columns.map((c) => escape(typeof c.value === 'function' ? c.value(row) : row[c.key])).join(','));
  return [header, ...lines].join('\r\n');
};

/** Triggers a browser download without leaving the page. */
export const downloadCsv = (filename, csv) => {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
