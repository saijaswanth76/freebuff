/**
 * Geometry helpers for nearby-volunteer search and ETA estimates.
 *
 * Ranking uses the great-circle distance multiplied by a road factor, because
 * a straight line is always shorter than the real street route. When a Google
 * Maps server key is configured the client still draws the real road route;
 * the server keeps this fast, deterministic estimate for dispatch decisions.
 */
const EARTH_RADIUS_KM = 6371;
const ROAD_FACTOR = Number(process.env.DISPATCH_ROAD_FACTOR || 1.3);
const AVERAGE_SPEED_KPH = Number(process.env.DISPATCH_AVERAGE_SPEED_KPH || 22);

const toRad = (value) => (Number(value) * Math.PI) / 180;

const isValidLatLng = (lat, lng) =>
  Number.isFinite(Number(lat)) &&
  Number.isFinite(Number(lng)) &&
  Math.abs(Number(lat)) <= 90 &&
  Math.abs(Number(lng)) <= 180;

/** Accepts { lat, lng }, { latitude, longitude } or GeoJSON Point. */
function toLatLng(value) {
  if (!value) return null;
  if (Array.isArray(value.coordinates) && value.coordinates.length === 2) {
    const [lng, lat] = value.coordinates.map(Number);
    return isValidLatLng(lat, lng) ? { lat, lng } : null;
  }
  if (Array.isArray(value) && value.length === 2) {
    const [lat, lng] = value.map(Number);
    return isValidLatLng(lat, lng) ? { lat, lng } : null;
  }
  const lat = value.lat ?? value.latitude;
  const lng = value.lng ?? value.lon ?? value.longitude;
  return isValidLatLng(lat, lng) ? { lat: Number(lat), lng: Number(lng) } : null;
}

/** GeoJSON Point for MongoDB, or undefined when coordinates are missing. */
function toGeoPoint(value) {
  const ll = toLatLng(value);
  if (!ll) return undefined;
  return { type: 'Point', coordinates: [ll.lng, ll.lat] };
}

/** Great-circle distance in kilometres. */
function haversineKm(a, b) {
  const from = toLatLng(a);
  const to = toLatLng(b);
  if (!from || !to) return null;
  const dLat = toRad(to.lat - from.lat);
  const dLng = toRad(to.lng - from.lng);
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

/** Estimated road distance in kilometres. */
const roadDistanceKm = (a, b) => {
  const straight = haversineKm(a, b);
  if (straight === null) return null;
  return Math.round(straight * ROAD_FACTOR * 100) / 100;
};

/** Estimated minutes for a road distance, including a short pickup buffer. */
const etaMinutes = (distanceKm) => {
  if (distanceKm === null || distanceKm === undefined) return null;
  return Math.max(1, Math.round((Number(distanceKm) / AVERAGE_SPEED_KPH) * 60 + 2));
};

/** Formats coordinates for logs and API responses. */
const formatCoords = (value) => {
  const ll = toLatLng(value);
  return ll ? `${ll.lat.toFixed(5)},${ll.lng.toFixed(5)}` : 'unknown';
};

module.exports = {
  EARTH_RADIUS_KM,
  ROAD_FACTOR,
  AVERAGE_SPEED_KPH,
  isValidLatLng,
  toLatLng,
  toGeoPoint,
  haversineKm,
  roadDistanceKm,
  etaMinutes,
  formatCoords,
};
