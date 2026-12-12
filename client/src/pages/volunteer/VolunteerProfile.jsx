import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, LocateFixed, Save, ShieldCheck, Star, Truck } from 'lucide-react';
import { LoadingBlock, ErrorNotice, Spinner } from '../../components/ui';
import { dispatchVolunteerAPI } from '../../services/dispatchApi';
import { getApiErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { formatDateTime } from '../../utils/format';
import { toLatLng } from '../../utils/geo';

/** Volunteer profile and verification management. */
export default function VolunteerProfile() {
  const toast = useToast();
  const [profile, setProfile] = useState(null);
  const [user, setUser] = useState(null);
  const [form, setForm] = useState({ name: '', phone: '', address: '', city: '', vehicleType: '', latitude: '', longitude: '' });
  const [verification, setVerification] = useState({ documentType: 'Aadhaar', documentLast4: '', note: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await dispatchVolunteerAPI.profile();
      setProfile(res.data.profile);
      setUser(res.data.user);
      const point = toLatLng(res.data.profile?.currentLocation);
      setForm({
        name: res.data.user?.name || '',
        phone: res.data.user?.phone || '',
        address: res.data.user?.address || '',
        city: res.data.user?.city || '',
        vehicleType: res.data.profile?.vehicleType || '',
        latitude: point?.lat ?? '',
        longitude: point?.lng ?? '',
      });
      setVerification((v) => ({ ...v, documentType: res.data.profile?.documentType || 'Aadhaar' }));
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load your profile.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const useCurrentLocation = () => {
    if (!navigator.geolocation) {
      toast.error('This browser does not support GPS.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setForm((f) => ({
          ...f,
          latitude: position.coords.latitude.toFixed(6),
          longitude: position.coords.longitude.toFixed(6),
        }));
        toast.success('Current location added to the form. Save to update it.');
      },
      () => toast.error('Location permission was denied. Enable it in the browser and try again.'),
      { enableHighAccuracy: true, timeout: 15000 }
    );
  };

  const saveProfile = async (e) => {
    e.preventDefault();
    setBusy('profile');
    try {
      const payload = {
        name: form.name,
        phone: form.phone,
        address: form.address,
        city: form.city,
        vehicleType: form.vehicleType,
      };
      if (form.latitude !== '' && form.longitude !== '') {
        payload.latitude = Number(form.latitude);
        payload.longitude = Number(form.longitude);
      }
      const res = await dispatchVolunteerAPI.updateProfile(payload);
      setProfile(res.data.profile);
      setUser(res.data.user);
      toast.success('Profile saved.');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not save your profile.'));
    } finally {
      setBusy('');
    }
  };

  const submitVerification = async (e) => {
    e.preventDefault();
    setBusy('verify');
    try {
      await dispatchVolunteerAPI.submitVerification(verification);
      toast.success('Verification submitted for administrator review.');
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not submit verification.'));
    } finally {
      setBusy('');
    }
  };

  if (loading) return <LoadingBlock label="Loading your profile…" />;
  if (error) return <ErrorNotice message={error} onRetry={load} />;

  return (
    <div className="max-w-4xl space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 m-0">Volunteer profile</h1>
          <p className="text-sm text-slate-500 m-0">Keep your contact details and base location current so dispatch can find you.</p>
        </div>
        <Link to="/volunteer/live" className="btn btn-sm btn-outline no-underline">
          <ArrowLeft size={15} /> Live dashboard
        </Link>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
        <form className="card p-5" onSubmit={saveProfile}>
          <h2 className="text-base font-bold text-slate-900 m-0">Contact and vehicle</h2>
          <div className="form-row form-row-2 mt-4">
            <div>
              <label className="field-label" htmlFor="vName">Full name</label>
              <input id="vName" className="input" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} required />
            </div>
            <div>
              <label className="field-label" htmlFor="vPhone">Phone</label>
              <input id="vPhone" className="input" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} required />
            </div>
          </div>
          <div className="form-row form-row-2 mt-4">
            <div>
              <label className="field-label" htmlFor="vCity">City</label>
              <input id="vCity" className="input" value={form.city} onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))} required />
            </div>
            <div>
              <label className="field-label" htmlFor="vVehicle">Vehicle</label>
              <select id="vVehicle" className="select" value={form.vehicleType} onChange={(e) => setForm((f) => ({ ...f, vehicleType: e.target.value }))}>
                <option value="">Not set</option>
                <option>Bicycle</option>
                <option>Motorcycle</option>
                <option>Scooter</option>
                <option>Car</option>
                <option>On foot</option>
                <option>Other</option>
              </select>
            </div>
          </div>
          <div className="mt-4">
            <label className="field-label" htmlFor="vAddress">Address</label>
            <input id="vAddress" className="input" value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} />
          </div>

          <hr className="divider" />
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-sm font-bold text-slate-800 m-0">Base coordinates</p>
              <p className="text-xs text-slate-500 m-0">Used when you are online without a live GPS fix.</p>
            </div>
            <button type="button" className="btn btn-sm btn-outline" onClick={useCurrentLocation}>
              <LocateFixed size={14} /> Use current
            </button>
          </div>
          <div className="form-row form-row-2 mt-3">
            <div>
              <label className="field-label" htmlFor="vLat">Latitude</label>
              <input id="vLat" className="input" type="number" step="any" value={form.latitude} onChange={(e) => setForm((f) => ({ ...f, latitude: e.target.value }))} placeholder="18.5204" />
            </div>
            <div>
              <label className="field-label" htmlFor="vLng">Longitude</label>
              <input id="vLng" className="input" type="number" step="any" value={form.longitude} onChange={(e) => setForm((f) => ({ ...f, longitude: e.target.value }))} placeholder="73.8567" />
            </div>
          </div>

          <button type="submit" className="btn btn-primary mt-4" disabled={busy === 'profile'}>
            {busy === 'profile' ? <Spinner small label="" /> : <Save size={16} />} Save profile
          </button>
        </form>

        <div className="space-y-5">
          <div className="card p-5">
            <h2 className="text-base font-bold text-slate-900 m-0 flex items-center gap-2">
              <ShieldCheck size={17} className="text-emerald-600" /> Verification
            </h2>
            <p className="text-sm text-slate-500 mt-1 m-0">
              Status: <strong>{profile?.identityStatus || 'UNVERIFIED'}</strong>
              {profile?.phoneVerified ? ' · phone verified' : ' · phone not verified'}
            </p>
            {profile?.verificationNote ? <p className="text-xs text-slate-500 mt-1 m-0">{profile.verificationNote}</p> : null}

            {profile?.identityStatus !== 'VERIFIED' ? (
              <form onSubmit={submitVerification} className="mt-3 space-y-3">
                <div>
                  <label className="field-label" htmlFor="pDoc">Document type</label>
                  <select id="pDoc" className="select" value={verification.documentType} onChange={(e) => setVerification((v) => ({ ...v, documentType: e.target.value }))}>
                    <option>Aadhaar</option>
                    <option>Driving Licence</option>
                    <option>PAN</option>
                    <option>Student ID</option>
                    <option>Other government ID</option>
                  </select>
                </div>
                <div>
                  <label className="field-label" htmlFor="pLast4">Last 4 characters</label>
                  <input id="pLast4" className="input" maxLength={4} value={verification.documentLast4} onChange={(e) => setVerification((v) => ({ ...v, documentLast4: e.target.value }))} placeholder="1234" required />
                </div>
                <button type="submit" className="btn btn-sm btn-primary btn-block" disabled={busy === 'verify'}>
                  {busy === 'verify' ? 'Submitting…' : profile?.identityStatus === 'PENDING' ? 'Update submission' : 'Submit verification'}
                </button>
              </form>
            ) : (
              <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-2 mt-3 m-0">
                Your identity was verified on {formatDateTime(profile.verifiedAt)}.
              </p>
            )}
          </div>

          <div className="card p-5">
            <h2 className="text-base font-bold text-slate-900 m-0">Performance</h2>
            <div className="space-y-2 mt-3 text-sm">
              <p className="flex items-center justify-between m-0"><span className="text-slate-500 flex items-center gap-1.5"><Truck size={14} /> Completed deliveries</span><strong>{profile?.completedDeliveries || 0}</strong></p>
              <p className="flex items-center justify-between m-0"><span className="text-slate-500 flex items-center gap-1.5"><Star size={14} /> Rating</span><strong>{Number(profile?.ratingAverage || 0).toFixed(1)} ({profile?.ratingCount || 0})</strong></p>
              <p className="flex items-center justify-between m-0"><span className="text-slate-500">Distance served</span><strong>{Number(profile?.totalDistanceKm || 0).toFixed(1)} km</strong></p>
              <p className="flex items-center justify-between m-0"><span className="text-slate-500">Cancelled assignments</span><strong>{profile?.cancelledAssignments || 0}</strong></p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
