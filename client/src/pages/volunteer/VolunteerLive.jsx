import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bike,
  MapPin,
  Navigation,
  Phone,
  PackageCheck,
  CheckCircle2,
  Wifi,
  WifiOff,
  ShieldCheck,
  Star,
  Clock,
  RefreshCw,
  LocateFixed,
  AlertTriangle,
  ArrowRight,
  X,
  KeyRound,
} from 'lucide-react';
import LiveMap from '../../components/map/LiveMap';
import StatusBadge from '../../components/StatusBadge';
import { LoadingBlock, ErrorNotice, EmptyState, Spinner } from '../../components/ui';
import { dispatchVolunteerAPI } from '../../services/dispatchApi';
import { getApiErrorMessage } from '../../services/api';
import { useRealtimeEvent, useRealtimeStatus } from '../../services/socket';
import {
  getCurrentCoordinates,
  isNativeApp,
  openNavigation,
  startBackgroundLocation,
  stopBackgroundLocation,
} from '../../services/native';
import { useToast } from '../../context/ToastContext';
import { formatDateTime, formatQuantity } from '../../utils/format';
import {
  toLatLng,
  roadDistanceKm,
  formatDistance,
  formatEta,
  assignmentStateLabel,
  assignmentStateTone,
} from '../../utils/geo';

const ACTIONS_FOR = {
  assigned: [
    { status: 'arriving_at_pickup', label: 'I reached the pickup', icon: LocateFixed },
    { status: 'picked_up', label: 'Food picked up', icon: PackageCheck, verify: 'pickup' },
  ],
  accepted: [
    { status: 'arriving_at_pickup', label: 'I reached the pickup', icon: LocateFixed },
    { status: 'picked_up', label: 'Food picked up', icon: PackageCheck, verify: 'pickup' },
  ],
  arriving_at_pickup: [
    { status: 'picked_up', label: 'Confirm food pickup', icon: KeyRound, verify: 'pickup' },
  ],
  picked_up: [
    { status: 'on_the_way', label: 'Start delivery', icon: Navigation },
    { status: 'delivered', label: 'Delivered to NGO', icon: KeyRound, verify: 'delivery' },
  ],
  on_the_way: [{ status: 'delivered', label: 'Confirm delivery', icon: KeyRound, verify: 'delivery' }],
};

function Countdown({ expiresAt, now }) {
  const seconds = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 1000));
  return (
    <span className={`offer-countdown ${seconds <= 5 ? 'urgent' : ''}`}>
      <Clock size={13} /> {seconds}s
    </span>
  );
}

export default function VolunteerLive() {
  const toast = useToast();
  const realtime = useRealtimeStatus();
  const [profile, setProfile] = useState(null);
  const [stats, setStats] = useState({ todayDeliveries: 0, totalDeliveries: 0 });
  const [user, setUser] = useState(null);
  const [offers, setOffers] = useState([]);
  const [current, setCurrent] = useState(null);
  const [history, setHistory] = useState([]);
  const [serverTtl, setServerTtl] = useState(20);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [now, setNow] = useState(Date.now());
  const [gps, setGps] = useState({ state: 'idle', message: '', point: null });
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [verifyForm, setVerifyForm] = useState({ documentType: 'Aadhaar', documentLast4: '', note: '' });
  const [codeModal, setCodeModal] = useState(null);
  const watchRef = useRef(null);
  const lastSentRef = useRef(0);

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      const [profileRes, currentRes, offersRes, historyRes] = await Promise.all([
        dispatchVolunteerAPI.profile(),
        dispatchVolunteerAPI.current(),
        dispatchVolunteerAPI.offers(),
        dispatchVolunteerAPI.assignments({ limit: 50 }),
      ]);
      setProfile(profileRes.data.profile);
      setStats(profileRes.data.stats || { todayDeliveries: 0, totalDeliveries: 0 });
      setUser(profileRes.data.user);
      setCurrent(currentRes.data.assignment);
      setOffers(offersRes.data.offers || []);
      setServerTtl(offersRes.data.offerTtlSeconds || 20);
      setHistory(historyRes.data.assignments || []);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load your live dispatch dashboard.'));
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useRealtimeEvent('assignment:offer', (payload) => {
    setNow(Date.now());
    const km = Number(payload?.distanceKm);
    toast.info(
      `New delivery request: ${payload?.donation?.foodName || 'food pickup'}${
        Number.isFinite(km) ? ` (${formatDistance(km)} away)` : ''
      }.`
    );
    load({ quiet: true });
  });
  useRealtimeEvent('assignment:offer-expired', () => load({ quiet: true }));
  useRealtimeEvent('assignment:accepted', () => load({ quiet: true }));
  useRealtimeEvent('assignment:assigned', () => load({ quiet: true }));
  useRealtimeEvent('assignment:updated', () => load({ quiet: true }));
  useRealtimeEvent('volunteer:location', (payload) => {
    if (String(payload.volunteerId) !== String(user?._id)) return;
    setGps((prev) => ({
      ...prev,
      point: { lat: payload.lat, lng: payload.lng },
      state: prev.state === 'idle' ? 'live' : prev.state,
    }));
  });

  useEffect(() => {
    const pending = offers.filter((o) => new Date(o.expiresAt).getTime() <= now);
    if (pending.length) load({ quiet: true });
  }, [now, offers, load]);

  const stopWatch = useCallback(() => {
    if (watchRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    }
    stopBackgroundLocation();
  }, []);

  const pushLocation = useCallback(
    async (coords) => {
      if (!coords) return null;
      const since = Date.now() - lastSentRef.current;
      if (since < 5000) return null;
      lastSentRef.current = Date.now();
      try {
        const res = await dispatchVolunteerAPI.updateLocation({
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy: coords.accuracy,
          speed: coords.speed,
          heading: coords.heading,
        });
        setProfile(res.data.profile);
        setGps({ state: 'live', message: 'GPS sharing is on', point: { lat: coords.latitude, lng: coords.longitude } });
        return res.data;
      } catch (err) {
        setGps((prev) => ({ ...prev, state: 'error', message: getApiErrorMessage(err) }));
        return null;
      }
    },
    []
  );

  const startWatch = useCallback(async () => {
    if (watchRef.current !== null) return;
    setGps((prev) => ({ ...prev, state: 'starting', message: 'Waiting for location permission…' }));

    if (isNativeApp()) {
      const started = await startBackgroundLocation(
        (coords) => {
          setGps({
            state: 'live',
            message: 'Background GPS sharing is on',
            point: { lat: coords.latitude, lng: coords.longitude },
          });
          pushLocation(coords);
        },
        (message) => setGps({ state: 'error', message, point: null })
      );
      if (started) {
        setGps((prev) => ({ ...prev, state: 'live', message: 'Background GPS sharing is on' }));
      }
      return;
    }

    if (!navigator.geolocation) {
      setGps({ state: 'error', message: 'This device does not support GPS.', point: null });
      return;
    }
    watchRef.current = navigator.geolocation.watchPosition(
      (position) => {
        setGps((prev) => ({
          ...prev,
          state: 'live',
          message: 'GPS sharing is on',
          point: { lat: position.coords.latitude, lng: position.coords.longitude },
        }));
        pushLocation(position.coords);
      },
      (err) => {
        setGps({
          state: 'error',
          message:
            err.code === err.PERMISSION_DENIED
              ? 'Location permission was denied. Enable it in the device settings to receive nearby requests.'
              : 'Could not read your location. Move to an open area and try again.',
          point: null,
        });
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
    );
  }, [pushLocation]);

  useEffect(() => {
    if (profile?.isOnline) startWatch();
    // Leaving this screen must not stop delivery tracking. Tracking stops when
    // the volunteer goes offline, logs out or the session expires.
    return () => {
      if (watchRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchRef.current);
        watchRef.current = null;
      }
    };
  }, [profile?.isOnline, startWatch]);

  const requestLocationOnce = async () => {
    try {
      return await getCurrentCoordinates();
    } catch {
      return null;
    }
  };

  const toggleOnline = async () => {
    if (!profile) return;
    setBusy('availability');
    try {
      if (profile.isOnline) {
        await dispatchVolunteerAPI.setAvailability(false);
        stopWatch();
        toast.success('You are offline. New delivery requests will not be sent.');
      } else {
        const coords = gps.point
          ? { latitude: gps.point.lat, longitude: gps.point.lng }
          : await requestLocationOnce();
        if (!coords) {
          toast.error('Allow location access before going online.');
          setBusy('');
          return;
        }
        lastSentRef.current = 0;
        await pushLocation(coords);
        await dispatchVolunteerAPI.setAvailability(true);
        await startWatch();
        toast.success('You are online. Background tracking runs while you deliver.');
      }
      await load({ quiet: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not change your availability.'));
    } finally {
      setBusy('');
    }
  };

  const acceptOffer = async (offer) => {
    setBusy(offer._id);
    try {
      await dispatchVolunteerAPI.acceptOffer(offer._id);
      toast.success('Delivery accepted. Follow the route to the pickup point.');
      await load({ quiet: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'This request is no longer available.'));
      await load({ quiet: true });
    } finally {
      setBusy('');
    }
  };

  const declineOffer = async (offer) => {
    setBusy(offer._id);
    try {
      await dispatchVolunteerAPI.rejectOffer(offer._id, 'Not available now');
      toast.info('Request declined. It will be offered to the next volunteer.');
      await load({ quiet: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setBusy('');
    }
  };

  const moveStatus = async (status, label) => {
    if (!current) return;
    setBusy(status);
    try {
      await dispatchVolunteerAPI.updateStatus(current._id, status);
      toast.success(`${label} recorded.`);
      await load({ quiet: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not update the delivery status.'));
    } finally {
      setBusy('');
    }
  };

  const submitCode = async (e) => {
    e.preventDefault();
    if (!current || !codeModal || codeModal.code.length !== 6) return;
    setBusy('verify');
    try {
      await dispatchVolunteerAPI.verifyHandover(current._id, codeModal.stage, codeModal.code);
      toast.success(
        codeModal.stage === 'pickup'
          ? 'Pickup verified. Take the food to the NGO now.'
          : 'Delivery verified. Thank you for completing the trip.'
      );
      if (codeModal.stage === 'delivery') stopWatch();
      setCodeModal(null);
      await load({ quiet: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'The handover code is not correct.'));
    } finally {
      setBusy('');
    }
  };

  const submitVerification = async (e) => {
    e.preventDefault();
    setBusy('verification');
    try {
      await dispatchVolunteerAPI.submitVerification(verifyForm);
      toast.success('Verification submitted. An administrator will review it.');
      setVerifyOpen(false);
      await load({ quiet: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not submit verification.'));
    } finally {
      setBusy('');
    }
  };

  const livePoint = gps.point || toLatLng(profile?.currentLocation);
  const activeTarget = useMemo(() => {
    if (!current) return null;
    const pickup = toLatLng(current.pickup?.location);
    const dropoff = toLatLng(current.dropoff?.location);
    const goingToDrop = ['picked_up', 'on_the_way', 'delivered'].includes(current.status);
    const target = goingToDrop ? dropoff : pickup;
    const distance = livePoint && target ? roadDistanceKm(livePoint, target) : null;
    return {
      target,
      targetLabel: goingToDrop ? 'delivery point' : 'pickup point',
      distance,
      eta: distance !== null ? Math.max(1, Math.round((distance / 22) * 60 + 2)) : null,
    };
  }, [current, livePoint]);

  const completed = history.filter((a) => a.status === 'delivered').length;
  const totalEarnedDistance = history.reduce((sum, a) => sum + Number(a.distanceKm || 0), 0);

  const markers = useMemo(() => {
    const out = [];
    if (livePoint) out.push({ id: 'me', type: 'volunteer', label: 'You', ...livePoint });
    const pickup = toLatLng(current?.pickup?.location);
    const dropoff = toLatLng(current?.dropoff?.location);
    if (pickup) out.push({ id: 'pickup', type: 'pickup', label: current?.pickup?.address || 'Pickup', ...pickup });
    if (dropoff) out.push({ id: 'dropoff', type: 'dropoff', label: current?.dropoff?.address || 'NGO', ...dropoff });
    return out;
  }, [current, livePoint]);

  if (loading) return <LoadingBlock label="Loading your live delivery dashboard…" />;
  if (error) return <ErrorNotice message={error} onRetry={() => load()} />;

  const verified = profile?.identityStatus === 'VERIFIED';

  return (
    <div className="space-y-5">
      {/* Header / availability */}
      <div className="card p-5 dispatch-header">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-extrabold text-slate-900 m-0">Live delivery dashboard</h1>
              <span className={`live-pill ${realtime === 'connected' ? 'on' : 'off'}`}>
                <i /> {realtime === 'connected' ? 'Live' : realtime}
              </span>
            </div>
            <p className="text-sm text-slate-500 m-0 mt-1">
              Go online to receive nearby food delivery requests. You have {serverTtl} seconds to accept each one.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right">
              <p className="text-[11px] uppercase tracking-wide text-slate-400 m-0">Availability</p>
              <p className="text-sm font-bold m-0" style={{ color: profile?.isOnline ? '#15803d' : '#64748b' }}>
                {profile?.isOnline ? `Online · ${profile.availability}` : 'Offline'}
              </p>
            </div>
            <button
              type="button"
              className={`online-switch ${profile?.isOnline ? 'on' : ''}`}
              onClick={toggleOnline}
              disabled={busy === 'availability'}
              aria-label={profile?.isOnline ? 'Go offline' : 'Go online'}
              aria-pressed={Boolean(profile?.isOnline)}
            >
              <span />
              {profile?.isOnline ? <Wifi size={15} /> : <WifiOff size={15} />}
            </button>
          </div>
        </div>

        {!verified ? (
          <div className="alert alert-warning mt-4 flex flex-wrap items-center gap-3">
            <ShieldCheck size={18} />
            <p className="m-0 flex-1 text-sm">
              {profile?.identityStatus === 'PENDING'
                ? 'Your identity verification is waiting for administrator review. You cannot go online yet.'
                : profile?.identityStatus === 'REJECTED'
                  ? `Your verification was rejected.${profile?.verificationNote ? ` ${profile.verificationNote}` : ''}`
                  : 'Verify your identity and phone number before you can go online and accept deliveries.'}
            </p>
            {profile?.identityStatus !== 'PENDING' ? (
              <button type="button" className="btn btn-sm btn-primary" onClick={() => setVerifyOpen(true)}>
                Submit verification
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="gps-row">
          <span className={`gps-dot ${gps.state === 'live' ? 'live' : gps.state === 'error' ? 'error' : ''}`} />
          <p className="text-xs m-0 flex-1">
            {gps.state === 'live'
              ? 'GPS sharing is active. Your location is visible only to assigned NGOs and administrators.'
              : gps.state === 'starting'
                ? gps.message
                : gps.state === 'error'
                  ? gps.message
                  : 'GPS is off. Turn it on to share your live position during a delivery.'}
          </p>
          <button type="button" className="btn btn-xs btn-outline" onClick={startWatch} disabled={gps.state === 'live'}>
            <LocateFixed size={13} /> {gps.state === 'live' ? 'GPS on' : 'Enable GPS'}
          </button>
        </div>
      </div>

      {/* Offers */}
      {offers.length > 0 ? (
        <div className="space-y-3">
          {offers.map((offer) => {
            const assignment = offer.assignmentId || {};
            const donation = assignment.donationId || {};
            const ngo = assignment.ngoId || {};
            return (
              <div key={offer._id} className="card offer-card p-5">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="badge badge-warning">New delivery request</span>
                      <Countdown expiresAt={offer.expiresAt} now={now} />
                    </div>
                    <h2 className="text-lg font-extrabold text-slate-900 m-0 mt-2">{donation.foodName || 'Food pickup'}</h2>
                    <p className="text-sm text-slate-500 m-0">
                      {donation.quantity ? `${formatQuantity(donation.quantity, donation.unit)} · ` : ''}
                      Pickup {formatDistance(offer.distanceKm)} away · about {formatEta(offer.etaMinutes)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] uppercase tracking-wide text-slate-400 m-0">You earn</p>
                    <p className="text-sm font-bold text-emerald-700 m-0">Community service</p>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3 mt-4 text-sm">
                  <p className="m-0 flex items-start gap-2">
                    <MapPin size={16} className="text-primary mt-0.5 shrink-0" />
                    <span><strong>Pickup:</strong> {assignment.pickup?.address || '—'}</span>
                  </p>
                  <p className="m-0 flex items-start gap-2">
                    <MapPin size={16} className="text-accent mt-0.5 shrink-0" />
                    <span><strong>Deliver to:</strong> {assignment.dropoff?.address || ngo.organizationName || '—'}</span>
                  </p>
                </div>

                <div className="flex gap-2 mt-4 flex-wrap">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => acceptOffer(offer)}
                    disabled={busy === offer._id}
                  >
                    {busy === offer._id ? <Spinner small label="" /> : <CheckCircle2 size={17} />} Accept delivery
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => declineOffer(offer)}
                    disabled={busy === offer._id}
                  >
                    Decline
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[1.55fr_1fr]">
        {/* Active delivery */}
        <div className="card p-5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="text-lg font-bold text-slate-900 m-0">Active delivery</h2>
            <button type="button" className="btn btn-xs btn-outline" onClick={() => load({ quiet: true })}>
              <RefreshCw size={13} /> Refresh
            </button>
          </div>

          {!current ? (
            <EmptyState
              icon={<Bike size={28} />}
              title="No active delivery"
              description={
                profile?.isOnline
                  ? 'Stay online. Nearby verified NGOs will send you a request when food is ready.'
                  : 'Go online to start receiving delivery requests from NGOs near you.'
              }
            />
          ) : (
            <>
              <div className="flex items-center gap-2 flex-wrap mt-3">
                <span className={`badge ${assignmentStateTone(current.status)}`}>{assignmentStateLabel(current.status)}</span>
                <span className="text-xs text-slate-400">Assignment #{String(current._id).slice(-6)}</span>
              </div>

              <div className="mt-3">
                <h3 className="text-base font-bold text-slate-900 m-0">{current.donationId?.foodName || 'Food pickup'}</h3>
                <p className="text-sm text-slate-500 m-0">
                  {current.donationId?.category || 'Food'}
                  {current.donationId?.quantity ? ` · ${formatQuantity(current.donationId.quantity, current.donationId.unit)}` : ''}
                  {current.donationId?.safeConsumptionDeadline ? ` · use before ${formatDateTime(current.donationId.safeConsumptionDeadline)}` : ''}
                </p>
              </div>

              <div className="dispatch-route mt-4">
                <div className="route-stop">
                  <span className="route-icon pickup"><MapPin size={14} /></span>
                  <div className="min-w-0">
                    <p className="text-[11px] uppercase tracking-wide text-slate-400 m-0">Pickup</p>
                    <p className="text-sm font-semibold text-slate-800 m-0">{current.pickup?.address || '—'}</p>
                    {current.donationId?.contactName || current.donationId?.contactPhone ? (
                      <p className="text-xs text-slate-500 m-0 flex items-center gap-1.5">
                        {current.donationId?.contactName} {current.donationId?.contactPhone ? <a className="link no-underline" href={`tel:${current.donationId.contactPhone}`}><Phone size={12} /> {current.donationId.contactPhone}</a> : null}
                      </p>
                    ) : null}
                  </div>
                </div>
                <div className="route-line" />
                <div className="route-stop">
                  <span className="route-icon dropoff"><MapPin size={14} /></span>
                  <div className="min-w-0">
                    <p className="text-[11px] uppercase tracking-wide text-slate-400 m-0">Deliver to</p>
                    <p className="text-sm font-semibold text-slate-800 m-0">{current.dropoff?.address || current.ngoId?.organizationName || '—'}</p>
                    {current.ngoId?.phone ? (
                      <a className="text-xs link no-underline flex items-center gap-1.5" href={`tel:${current.ngoId.phone}`}>
                        <Phone size={12} /> {current.ngoId.phone}
                      </a>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="mt-4">
                <LiveMap
                  markers={markers}
                  route={[
                    toLatLng(current.pickup?.location),
                    toLatLng(current.dropoff?.location),
                  ].filter(Boolean)}
                  directions
                  height={300}
                />
              </div>

              <div className="tracking-strip mt-3">
                <div>
                  <p className="m-0 text-[11px] uppercase tracking-wide text-slate-400">Distance to {activeTarget?.targetLabel}</p>
                  <p className="m-0 text-sm font-bold text-slate-800">{formatDistance(activeTarget?.distance)}</p>
                </div>
                <div>
                  <p className="m-0 text-[11px] uppercase tracking-wide text-slate-400">Estimated arrival</p>
                  <p className="m-0 text-sm font-bold text-slate-800">{formatEta(activeTarget?.eta)}</p>
                </div>
                <div>
                  <p className="m-0 text-[11px] uppercase tracking-wide text-slate-400">Last GPS update</p>
                  <p className="m-0 text-sm font-bold text-slate-800">
                    {profile?.locationUpdatedAt ? formatDateTime(profile.locationUpdatedAt) : 'Not shared'}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-primary"
                  disabled={!activeTarget?.target}
                  onClick={() =>
                    activeTarget?.target &&
                    openNavigation(
                      activeTarget.target.lat,
                      activeTarget.target.lng,
                      activeTarget.targetLabel
                    )
                  }
                >
                  <Navigation size={14} /> Navigate
                </button>
              </div>

              <div className="flex gap-2 flex-wrap mt-4">
                {(ACTIONS_FOR[current.status] || []).map((action) => {
                  const Icon = action.icon;
                  return (
                    <button
                      key={action.status}
                      type="button"
                      className={`btn ${action.status === 'delivered' ? 'btn-primary' : 'btn-outline-primary'}`}
                      onClick={() =>
                        action.verify
                          ? setCodeModal({ stage: action.verify, code: '' })
                          : moveStatus(action.status, action.label)
                      }
                      disabled={Boolean(busy)}
                    >
                      {busy === action.status ? <Spinner small label="" /> : <Icon size={16} />} {action.label}
                    </button>
                  );
                })}
                {current.status === 'delivered' ? (
                  <span className="badge badge-success">Delivery completed — waiting for NGO confirmation</span>
                ) : null}
              </div>
              <p className="text-xs text-slate-400 mt-2 m-0">
                Next stop: follow the route. The NGO and donor see your live position only during this delivery.
              </p>
            </>
          )}
        </div>

        {/* Right column */}
        <div className="space-y-5">
          <div className="card p-5">
            <h2 className="text-base font-bold text-slate-900 m-0">Volunteer profile</h2>
            <div className="flex items-center gap-3 mt-3">
              <span className="volunteer-avatar">{(user?.name || 'V').slice(0, 1).toUpperCase()}</span>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-800 m-0 truncate">{user?.name}</p>
                <p className="text-xs text-slate-500 m-0 truncate">{user?.email}</p>
                <p className="text-xs text-slate-500 m-0">{user?.phone} · {user?.city}</p>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-2 mt-4 text-center">
              <div className="mini-stat">
                <p className="text-lg font-extrabold m-0 text-emerald-700">{stats.todayDeliveries}</p>
                <p className="text-[11px] text-slate-500 m-0">Today</p>
              </div>
              <div className="mini-stat">
                <p className="text-lg font-extrabold m-0 text-emerald-700">{stats.totalDeliveries}</p>
                <p className="text-[11px] text-slate-500 m-0">All time</p>
              </div>
              <div className="mini-stat">
                <p className="text-lg font-extrabold m-0 text-amber-600 flex items-center justify-center gap-1">
                  <Star size={13} /> {Number(profile?.ratingAverage || 0).toFixed(1)}
                </p>
                <p className="text-[11px] text-slate-500 m-0">Rating</p>
              </div>
              <div className="mini-stat">
                <p className="text-lg font-extrabold m-0 text-slate-700">{totalEarnedDistance.toFixed(0)}</p>
                <p className="text-[11px] text-slate-500 m-0">km served</p>
              </div>
            </div>
            <div className="flex items-center justify-between mt-4 text-sm">
              <span className="text-slate-500">Verification</span>
              <span className={`badge ${verified ? 'badge-success' : profile?.identityStatus === 'PENDING' ? 'badge-warning' : 'badge-neutral'}`}>
                {profile?.identityStatus || 'UNVERIFIED'}
              </span>
            </div>
            <div className="flex items-center justify-between mt-2 text-sm">
              <span className="text-slate-500">Vehicle</span>
              <span className="font-semibold text-slate-700">{profile?.vehicleType || 'Not set'}</span>
            </div>
            <div className="flex gap-2 mt-4">
              <Link to="/volunteer/profile" className="btn btn-sm btn-outline no-underline flex-1">
                <ShieldCheck size={14} /> Edit profile
              </Link>
              <Link to="/volunteer/assignments" className="btn btn-sm btn-outline no-underline flex-1">
                <ArrowRight size={14} /> History
              </Link>
            </div>
          </div>

          <div className="card p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 m-0">Recent deliveries</h2>
              <span className="text-xs text-slate-400">{completed} completed</span>
            </div>
            {history.length === 0 ? (
              <p className="text-sm text-slate-500 mt-3 m-0">No deliveries yet. Your accepted jobs will be listed here.</p>
            ) : (
              <div className="space-y-2.5 mt-3">
                {history.slice(0, 5).map((a) => (
                  <div key={a._id} className="dispatch-mini-row">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-800 m-0 truncate">{a.donationId?.foodName || 'Food delivery'}</p>
                      <p className="text-[11px] text-slate-500 m-0">
                        {a.createdAt ? formatDateTime(a.createdAt) : ''} · {a.distanceKm != null ? formatDistance(a.distanceKm) : 'distance n/a'}
                      </p>
                    </div>
                    <span className={`badge ${assignmentStateTone(a.status)}`}>{assignmentStateLabel(a.status)}</span>
                  </div>
                ))}
              </div>
            )}
            <Link to="/volunteer/assignments" className="link text-sm no-underline inline-flex items-center gap-1 mt-3">
              Full delivery history <ArrowRight size={14} />
            </Link>
          </div>

          <div className="card p-5">
            <h2 className="text-base font-bold text-slate-900 m-0">How dispatch works</h2>
            <ol className="dispatch-steps mt-3">
              <li>Go online near the pickup point.</li>
              <li>Accept the best request within {serverTtl} seconds.</li>
              <li>Share GPS and follow the route.</li>
              <li>Confirm pickup, then confirm delivery.</li>
            </ol>
            <p className="text-xs text-slate-400 m-0 mt-2 flex items-start gap-1.5">
              <AlertTriangle size={13} className="shrink-0 mt-0.5" />
              Never accept food you cannot collect safely and on time.
            </p>
          </div>
        </div>
      </div>

      {codeModal ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Handover code">
          <div className="modal-card" style={{ maxWidth: 420 }}>
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900 m-0">
                  {codeModal.stage === 'pickup' ? 'Confirm food pickup' : 'Confirm delivery'}
                </h3>
                <p className="text-sm text-slate-500 m-0 mt-1">
                  {codeModal.stage === 'pickup'
                    ? 'Ask the donor for the 6-digit pickup code.'
                    : 'Ask the NGO staff for the 6-digit delivery code.'}
                </p>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setCodeModal(null)} aria-label="Close">
                <X size={16} />
              </button>
            </div>
            <form onSubmit={submitCode} className="mt-4 space-y-3">
              <div>
                <label className="field-label" htmlFor="handoverCode">Handover code</label>
                <input
                  id="handoverCode"
                  className="input text-center text-2xl font-extrabold tracking-[0.4em]"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={codeModal.code}
                  onChange={(e) =>
                    setCodeModal((m) => ({ ...m, code: e.target.value.replace(/\D/g, '').slice(0, 6) }))
                  }
                  placeholder="000000"
                  required
                />
                <p className="field-hint">
                  The donor and the NGO see this code on the donation page. It is never shown to you.
                </p>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" className="btn btn-outline" onClick={() => setCodeModal(null)} disabled={busy === 'verify'}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={codeModal.code.length !== 6 || busy === 'verify'}>
                  {busy === 'verify' ? <Spinner small label="" /> : <KeyRound size={16} />} Verify and continue
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {verifyOpen ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Submit verification">
          <div className="modal-card" style={{ maxWidth: 440 }}>
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900 m-0">Verify your identity</h3>
                <p className="text-sm text-slate-500 m-0 mt-1">An administrator checks this before you can go online.</p>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setVerifyOpen(false)} aria-label="Close"><X size={16} /></button>
            </div>
            <form onSubmit={submitVerification} className="mt-4 space-y-3">
              <div>
                <label className="field-label" htmlFor="documentType">Document type</label>
                <select id="documentType" className="select" value={verifyForm.documentType} onChange={(e) => setVerifyForm((f) => ({ ...f, documentType: e.target.value }))}>
                  <option>Aadhaar</option>
                  <option>Driving Licence</option>
                  <option>PAN</option>
                  <option>Student ID</option>
                  <option>Other government ID</option>
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="documentLast4">Last 4 characters of the document number</label>
                <input
                  id="documentLast4"
                  className="input"
                  maxLength={4}
                  value={verifyForm.documentLast4}
                  onChange={(e) => setVerifyForm((f) => ({ ...f, documentLast4: e.target.value }))}
                  placeholder="1234"
                  required
                />
                <p className="field-hint">Only the last four characters are stored. Do not upload the full number.</p>
              </div>
              <div>
                <label className="field-label" htmlFor="verificationNote">Note for the administrator (optional)</label>
                <textarea id="verificationNote" className="textarea" value={verifyForm.note} onChange={(e) => setVerifyForm((f) => ({ ...f, note: e.target.value }))} maxLength={500} />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" className="btn btn-outline" onClick={() => setVerifyOpen(false)} disabled={busy === 'verification'}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={busy === 'verification'}>
                  {busy === 'verification' ? 'Submitting…' : 'Submit for review'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
