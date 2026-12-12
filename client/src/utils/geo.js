/** Client-side distance helpers used by the tracking screens. */
const R = 6371;
const rad = (v) => (Number(v) * Math.PI) / 180;

export const toLatLng = (value) => {
  if (!value) return null;
  const lat = value.lat ?? value.latitude;
  const lng = value.lng ?? value.longitude;
  if (Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))) {
    return { lat: Number(lat), lng: Number(lng) };
  }
  if (Array.isArray(value.coordinates) && value.coordinates.length === 2) {
    return { lat: Number(value.coordinates[1]), lng: Number(value.coordinates[0]) };
  }
  return null;
};

export const haversineKm = (a, b) => {
  const from = toLatLng(a);
  const to = toLatLng(b);
  if (!from || !to) return null;
  const dLat = rad(to.lat - from.lat);
  const dLng = rad(to.lng - from.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

export const roadDistanceKm = (a, b) => {
  const straight = haversineKm(a, b);
  return straight === null ? null : Math.round(straight * 1.3 * 100) / 100;
};

export const etaMinutes = (km, speedKph = 22) =>
  km === null || km === undefined ? null : Math.max(1, Math.round((Number(km) / speedKph) * 60 + 2));

export const formatDistance = (km) => {
  if (km === null || km === undefined || Number.isNaN(Number(km))) return '—';
  const value = Number(km);
  return value < 1 ? `${Math.round(value * 1000)} m` : `${value.toFixed(1)} km`;
};

export const formatEta = (minutes) => {
  if (minutes === null || minutes === undefined || Number.isNaN(Number(minutes))) return '—';
  return `${Math.round(Number(minutes))} min`;
};

export const assignmentStateLabel = (status) => {
  const labels = {
    pending: 'Pending',
    searching: 'Searching for volunteer',
    offered: 'Offer sent',
    assigned: 'Assigned',
    accepted: 'Accepted',
    arriving_at_pickup: 'Arriving at pickup',
    picked_up: 'Picked up',
    on_the_way: 'On the way',
    delivered: 'Delivered',
    rejected: 'Rejected',
    cancelled: 'Cancelled',
    expired: 'No volunteer found',
  };
  return labels[status] || status || 'Unknown';
};

export const assignmentStateTone = (status) => {
  if (['delivered'].includes(status)) return 'badge-success';
  if (['cancelled', 'rejected', 'expired'].includes(status)) return 'badge-danger';
  if (['assigned', 'accepted', 'arriving_at_pickup', 'picked_up', 'on_the_way'].includes(status)) return 'badge-assigned';
  if (['offered', 'searching', 'pending'].includes(status)) return 'badge-warning';
  return 'badge-neutral';
};
