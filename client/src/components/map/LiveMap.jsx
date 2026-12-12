import { useEffect, useMemo, useRef, useState } from 'react';
import { MapPin, Navigation } from 'lucide-react';
import { toLatLng } from '../../utils/geo';

/**
 * Live tracking map.
 *
 * With VITE_GOOGLE_MAPS_API_KEY the real Google Maps JavaScript API is used
 * (markers + road directions). Without a key the component draws a clear
 * schematic map from the same coordinates, so the app never shows a blank box
 * and local development needs no billing account.
 */
const COLORS = {
  volunteer: '#16a34a',
  pickup: '#ea580c',
  dropoff: '#2563eb',
  donor: '#9333ea',
  default: '#475569',
};

let mapsPromise = null;
function loadGoogleMaps(apiKey) {
  if (window.google?.maps) return Promise.resolve(window.google.maps);
  if (mapsPromise) return mapsPromise;
  mapsPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly`;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(window.google.maps);
    script.onerror = () => reject(new Error('Google Maps failed to load'));
    document.head.appendChild(script);
  });
  return mapsPromise;
}

const validMarkers = (markers) =>
  (markers || [])
    .map((m) => ({ ...m, point: toLatLng(m) }))
    .filter((m) => m.point);

function SchematicMap({ markers, route, height }) {
  const points = validMarkers(markers);
  const routePoints = (route || []).map(toLatLng).filter(Boolean);
  const all = [...points.map((p) => p.point), ...routePoints];

  if (all.length === 0) {
    return (
      <div className="map-empty" style={{ height }}>
        <MapPin size={26} />
        <p className="m-0 text-sm">No coordinates to show yet.</p>
        <p className="m-0 text-xs text-slate-500">A volunteer location or pickup point will appear here.</p>
      </div>
    );
  }

  const lats = all.map((p) => p.lat);
  const lngs = all.map((p) => p.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const pad = 0.15;
  const spanLat = Math.max(0.001, maxLat - minLat);
  const spanLng = Math.max(0.001, maxLng - minLng);

  const project = (point) => {
    const x = ((point.lng - (minLng - spanLng * pad)) / (spanLng * (1 + pad * 2))) * 100;
    const y = 100 - ((point.lat - (minLat - spanLat * pad)) / (spanLat * (1 + pad * 2))) * 100;
    return { x: Math.min(95, Math.max(5, x)), y: Math.min(95, Math.max(5, y)) };
  };

  const routePath = routePoints.map(project);

  return (
    <div className="map-schematic" style={{ height }}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full" role="img" aria-label="Schematic delivery map">
        <defs>
          <pattern id="mapGrid" width="10" height="10" patternUnits="userSpaceOnUse">
            <path d="M 10 0 L 0 0 0 10" fill="none" stroke="#dbe5ef" strokeWidth="0.35" />
          </pattern>
        </defs>
        <rect width="100" height="100" fill="url(#mapGrid)" />
        {routePath.length > 1 ? (
          <polyline
            points={routePath.map((p) => `${p.x},${p.y}`).join(' ')}
            fill="none"
            stroke="#94a3b8"
            strokeWidth="0.9"
            strokeDasharray="2.4 1.6"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
      </svg>

      {points.map((marker, index) => {
        const p = project(marker.point);
        const color = COLORS[marker.type] || COLORS.default;
        const label = (marker.label || '').slice(0, 22);
        return (
          <div
            key={marker.id || `${marker.type}-${index}`}
            className="map-pin"
            style={{ left: `${p.x}%`, top: `${p.y}%` }}
            title={marker.label || marker.type}
          >
            <span className="map-pin-dot" style={{ background: color }}>
              {marker.type === 'volunteer' ? <Navigation size={10} /> : <MapPin size={10} />}
            </span>
            {label ? <span className="map-pin-label">{label}</span> : null}
          </div>
        );
      })}

      <span className="map-attribution">Schematic map · add VITE_GOOGLE_MAPS_API_KEY for Google Maps</span>
    </div>
  );
}

export default function LiveMap({
  markers = [],
  route = [],
  directions = false,
  height = 360,
  center = null,
  className = '',
  showLegend = true,
}) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const overlaysRef = useRef([]);
  const polylineRef = useRef(null);
  const [maps, setMaps] = useState(() => window.google?.maps || null);
  const [loadError, setLoadError] = useState('');

  const points = useMemo(() => validMarkers(markers), [markers]);
  const routePoints = useMemo(() => (route || []).map(toLatLng).filter(Boolean), [route]);
  const pickupPoint = points.find((m) => m.type === 'pickup')?.point;
  const dropoffPoint = points.find((m) => m.type === 'dropoff')?.point;

  useEffect(() => {
    if (!apiKey || maps) return;
    loadGoogleMaps(apiKey)
      .then((loaded) => setMaps(loaded))
      .catch((err) => setLoadError(err.message));
  }, [apiKey, maps]);

  /* Create the map once. */
  useEffect(() => {
    if (!maps || !containerRef.current || mapRef.current) return;
    mapRef.current = new maps.Map(containerRef.current, {
      center: toLatLng(center) || points[0]?.point || { lat: 20.5937, lng: 78.9629 },
      zoom: 13,
      mapTypeControl: false,
      streetViewControl: false,
      fullscreenControl: true,
      gestureHandling: 'cooperative',
    });
  }, [maps, center, points]);

  /* Draw markers whenever their coordinates change (live GPS). */
  useEffect(() => {
    if (!maps || !mapRef.current) return;
    overlaysRef.current.forEach((overlay) => overlay.setMap(null));
    overlaysRef.current = [];

    points.forEach((marker) => {
      const color = COLORS[marker.type] || COLORS.default;
      const overlay = new maps.Marker({
        map: mapRef.current,
        position: marker.point,
        title: marker.label || marker.type,
        icon: {
          path: maps.SymbolPath.CIRCLE,
          scale: marker.type === 'volunteer' ? 9 : 10,
          fillColor: color,
          fillOpacity: 1,
          strokeColor: '#ffffff',
          strokeWeight: 3,
        },
        label: {
          text: marker.type === 'pickup' ? 'P' : marker.type === 'dropoff' ? 'N' : '',
          color: '#ffffff',
          fontSize: '10px',
          fontWeight: '700',
        },
      });
      overlaysRef.current.push(overlay);
    });

    if (points.length === 1) {
      mapRef.current.setCenter(points[0].point);
      mapRef.current.setZoom(15);
    } else if (points.length > 1) {
      const bounds = new maps.LatLngBounds();
      points.forEach((p) => bounds.extend(p.point));
      mapRef.current.fitBounds(bounds, 70);
    }
  }, [maps, points]);

  /* Road route + ETA line. Falls back to a straight line when Directions is
     unavailable (quota, missing API enablement or offline). */
  useEffect(() => {
    if (!maps || !mapRef.current) return;
    if (polylineRef.current) {
      polylineRef.current.setMap(null);
      polylineRef.current = null;
    }
    if (!pickupPoint || !dropoffPoint) return;

    const drawStraight = () => {
      polylineRef.current = new maps.Polyline({
        map: mapRef.current,
        path: [pickupPoint, dropoffPoint],
        strokeColor: '#16a34a',
        strokeOpacity: 0.85,
        strokeWeight: 4,
      });
    };

    if (!directions || !maps.DirectionsService) {
      drawStraight();
      return;
    }

    const service = new maps.DirectionsService();
    service.route(
      {
        origin: pickupPoint,
        destination: dropoffPoint,
        travelMode: maps.TravelMode.DRIVING,
      },
      (result, status) => {
        if (status === 'OK' && result?.routes?.[0]) {
          polylineRef.current = new maps.Polyline({
            map: mapRef.current,
            path: result.routes[0].overview_path,
            strokeColor: '#16a34a',
            strokeOpacity: 0.9,
            strokeWeight: 5,
          });
        } else {
          drawStraight();
        }
      }
    );
  }, [maps, pickupPoint, dropoffPoint, directions]);

  const fallback = !apiKey || loadError || !maps;

  return (
    <div className={`map-shell ${className}`}>
      {fallback ? (
        <SchematicMap markers={markers} route={routePoints} height={height} />
      ) : (
        <div ref={containerRef} style={{ height }} className="w-full" />
      )}

      {loadError ? (
        <p className="text-xs text-amber-700 bg-amber-50 border-t border-amber-200 px-3 py-1.5 m-0">
          Google Maps could not load ({loadError}). Showing a schematic map.
        </p>
      ) : null}

      {showLegend ? (
        <div className="map-legend">
          <span><i style={{ background: COLORS.volunteer }} /> Volunteer</span>
          <span><i style={{ background: COLORS.pickup }} /> Pickup</span>
          <span><i style={{ background: COLORS.dropoff }} /> NGO</span>
        </div>
      ) : null}
    </div>
  );
}
