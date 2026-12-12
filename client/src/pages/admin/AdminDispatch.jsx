import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bike,
  Users,
  Wifi,
  WifiOff,
  Radio,
  Route,
  ShieldCheck,
  CheckCircle2,
  X,
  RefreshCw,
  Clock,
  MapPin,
  Send,
  AlertTriangle,
  Eye,
} from 'lucide-react';
import LiveMap from '../../components/map/LiveMap';
import DataTable from '../../components/admin/DataTable';
import Pagination from '../../components/Pagination';
import { getApiErrorMessage } from '../../services/api';
import { dispatchAdminAPI } from '../../services/dispatchApi';
import { useRealtimeEvent, useRealtimeStatus } from '../../services/socket';
import { useToast } from '../../context/ToastContext';
import { formatDateTime } from '../../utils/format';
import {
  assignmentStateLabel,
  assignmentStateTone,
  formatDistance,
  formatEta,
  toLatLng,
} from '../../utils/geo';

const ASSIGNABLE = ['pending', 'searching', 'offered', 'expired'];
const REASSIGNABLE = ['assigned', 'accepted', 'arriving_at_pickup'];

const emptyOverview = {
  stats: {},
  liveVolunteers: [],
  dispatchVolunteers: [],
  pendingOffers: [],
  pendingVerifications: [],
  recentAssignments: [],
};

function StatBox({ icon: Icon, label, value, tone = 'slate' }) {
  return (
    <div className="admin-kpi">
      <span className={`admin-kpi-icon ${tone}`}><Icon size={18} /></span>
      <div>
        <p className="admin-kpi-label">{label}</p>
        <p className="admin-kpi-value">{value ?? 0}</p>
      </div>
    </div>
  );
}

/** Administrator live dispatch: map, offers, verification, manual assignment. */
export default function AdminDispatch() {
  const toast = useToast();
  const realtime = useRealtimeStatus();
  const [overview, setOverview] = useState(emptyOverview);
  const [assignments, setAssignments] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [filters, setFilters] = useState({ status: '', search: '', page: 1 });
  const [search, setSearch] = useState('');
  const [now, setNow] = useState(Date.now());

  const [mapAssignment, setMapAssignment] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [assignAction, setAssignAction] = useState(null);
  const [assignForm, setAssignForm] = useState({ volunteerId: '', reason: '' });
  const [assignBusy, setAssignBusy] = useState(false);
  const [verifyTarget, setVerifyTarget] = useState(null);
  const [verifyForm, setVerifyForm] = useState({ status: 'VERIFIED', note: '' });
  const [verifyBusy, setVerifyBusy] = useState(false);

  const loadOverview = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      const res = await dispatchAdminAPI.overview();
      setOverview(res.data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load live dispatch data.'));
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  const loadAssignments = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setListLoading(true);
    setListError('');
    try {
      const query = { page: filters.page, limit: 10 };
      if (filters.status) query.status = filters.status;
      if (filters.search) query.search = filters.search;
      const res = await dispatchAdminAPI.assignments(query);
      setAssignments(res.data.assignments);
      setPagination(res.data.pagination);
    } catch (err) {
      setListError(getApiErrorMessage(err, 'Could not load assignments.'));
    } finally {
      if (!quiet) setListLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    loadOverview();
    loadAssignments();
  }, [loadOverview, loadAssignments]);

  useEffect(() => {
    const poll = setInterval(() => {
      loadOverview({ quiet: true });
    }, 15000);
    return () => clearInterval(poll);
  }, [loadOverview]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const id = setTimeout(() => setFilters((f) => ({ ...f, search, page: 1 })), 400);
    return () => clearTimeout(id);
  }, [search]);

  useRealtimeEvent('volunteer:location', (payload) => {
    setOverview((prev) => {
      const exists = prev.liveVolunteers.some((v) => v.id === payload.volunteerId);
      const liveVolunteers = exists
        ? prev.liveVolunteers.map((v) =>
            v.id === payload.volunteerId
              ? { ...v, lat: payload.lat, lng: payload.lng, locationUpdatedAt: payload.at, isOnline: true, activeAssignment: payload.assignmentId ? v.activeAssignment : v.activeAssignment }
              : v
          )
        : prev.liveVolunteers;
      return { ...prev, liveVolunteers };
    });
  });
  useRealtimeEvent('dispatch:updated', () => {
    loadOverview({ quiet: true });
    loadAssignments({ quiet: true });
  });
  useRealtimeEvent('assignment:offered', () => loadOverview({ quiet: true }));
  useRealtimeEvent('assignment:searching', () => loadOverview({ quiet: true }));
  useRealtimeEvent('volunteer:verification', () => loadOverview({ quiet: true }));

  const markers = useMemo(() => {
    const out = overview.liveVolunteers
      .filter((v) => v.lat !== null && v.lng !== null)
      .map((v) => ({
        id: `vol-${v.id}`,
        type: 'volunteer',
        label: v.name,
        lat: v.lat,
        lng: v.lng,
      }));
    if (mapAssignment) {
      const pickup = toLatLng(mapAssignment.pickup?.location);
      const dropoff = toLatLng(mapAssignment.dropoff?.location);
      if (pickup) out.push({ id: 'pickup', type: 'pickup', label: mapAssignment.pickup?.address || 'Pickup', ...pickup });
      if (dropoff) out.push({ id: 'dropoff', type: 'dropoff', label: mapAssignment.dropoff?.address || 'NGO', ...dropoff });
    }
    return out;
  }, [overview.liveVolunteers, mapAssignment]);

  const openAssign = (assignment, type = 'assign') => {
    const verified = overview.dispatchVolunteers;
    setAssignAction({ assignment, type });
    setAssignForm({
      volunteerId: verified[0]?.id || '',
      reason: '',
    });
  };

  const submitAssign = async () => {
    if (!assignAction || !assignForm.volunteerId) return;
    setAssignBusy(true);
    try {
      if (assignAction.type === 'reassign') {
        await dispatchAdminAPI.reassign(assignAction.assignment._id, assignForm.volunteerId, assignForm.reason);
      } else {
        await dispatchAdminAPI.assign(assignAction.assignment._id, assignForm.volunteerId, assignForm.reason);
      }
      toast.success(assignAction.type === 'reassign' ? 'Delivery reassigned.' : 'Volunteer assigned.');
      setAssignAction(null);
      await Promise.all([loadOverview({ quiet: true }), loadAssignments({ quiet: true })]);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not assign the volunteer.'));
    } finally {
      setAssignBusy(false);
    }
  };

  const cancelAssignment = async (assignment) => {
    const reason = window.prompt('Reason for cancelling this assignment?', 'Cancelled by administrator');
    if (reason === null) return;
    try {
      await dispatchAdminAPI.cancel(assignment._id, reason);
      toast.success('Assignment cancelled.');
      await Promise.all([loadOverview({ quiet: true }), loadAssignments({ quiet: true })]);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not cancel the assignment.'));
    }
  };

  const openDetail = async (assignment) => {
    setDetailLoading(true);
    setDetail(assignment);
    try {
      const res = await dispatchAdminAPI.assignment(assignment._id);
      setDetail({
        ...res.data.assignment,
        offers: res.data.offers,
        locations: res.data.locations,
        pickupRecord: res.data.pickup,
        assignment: res.data.assignment,
      });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not load assignment details.'));
    } finally {
      setDetailLoading(false);
    }
  };

  const submitVerify = async () => {
    if (!verifyTarget) return;
    setVerifyBusy(true);
    try {
      await dispatchAdminAPI.verifyVolunteer(verifyTarget.id, verifyForm.status, verifyForm.note);
      toast.success(`Volunteer ${verifyForm.status.toLowerCase()}.`);
      setVerifyTarget(null);
      await loadOverview({ quiet: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not update verification.'));
    } finally {
      setVerifyBusy(false);
    }
  };

  const columns = [
    {
      key: 'donation',
      header: 'Delivery',
      render: (a) => (
        <div>
          <p className="font-semibold text-slate-800 m-0">{a.donationId?.foodName || 'Food delivery'}</p>
          <p className="text-xs text-slate-500 m-0">
            {a.donationId?.city || ''} · {a.distanceKm != null ? `${a.distanceKm} km` : 'distance n/a'}
          </p>
        </div>
      ),
    },
    {
      key: 'route',
      header: 'Pickup → destination',
      render: (a) => (
        <div className="text-xs text-slate-600 max-w-[260px]">
          <p className="m-0 truncate">{a.pickup?.address || '—'}</p>
          <p className="m-0 truncate text-slate-400">→ {a.dropoff?.address || a.ngoId?.organizationName || '—'}</p>
        </div>
      ),
    },
    {
      key: 'volunteer',
      header: 'Volunteer',
      render: (a) =>
        a.volunteerId ? (
          <div>
            <p className="text-sm font-semibold text-slate-800 m-0">{a.volunteerId.name}</p>
            <p className="text-xs text-slate-500 m-0">{a.volunteerId.phone}</p>
          </div>
        ) : (
          <span className="text-xs text-slate-400">Not assigned</span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (a) => <span className={`badge ${assignmentStateTone(a.status)}`}>{assignmentStateLabel(a.status)}</span>,
    },
    {
      key: 'createdAt',
      header: 'Started',
      render: (a) => <span className="text-xs text-slate-500">{formatDateTime(a.createdAt)}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (a) => (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="btn btn-xs btn-outline" onClick={() => openDetail(a)}><Eye size={12} /> View</button>
          <button type="button" className="btn btn-xs btn-outline" onClick={() => setMapAssignment(a)}><MapPin size={12} /> Map</button>
          {ASSIGNABLE.includes(a.status) ? (
            <button type="button" className="btn btn-xs btn-primary" onClick={() => openAssign(a, 'assign')}><Send size={12} /> Assign</button>
          ) : null}
          {REASSIGNABLE.includes(a.status) ? (
            <button type="button" className="btn btn-xs btn-outline-primary" onClick={() => openAssign(a, 'reassign')}><RefreshCw size={12} /> Reassign</button>
          ) : null}
          {!['delivered', 'cancelled'].includes(a.status) ? (
            <button type="button" className="btn btn-xs btn-danger" onClick={() => cancelAssignment(a)}>Cancel</button>
          ) : null}
        </div>
      ),
    },
  ];

  if (loading) {
    return <div className="admin-panel p-5 text-sm text-slate-500">Loading live dispatch…</div>;
  }

  const s = overview.stats || {};
  const verifiedVolunteers = overview.dispatchVolunteers || [];

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 m-0">Live Dispatch</h1>
          <p className="text-sm text-slate-500 m-0">Automatic volunteer matching, live GPS, manual assignment and verification.</p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`live-pill ${realtime === 'connected' ? 'on' : 'off'}`}>
            <i /> {realtime === 'connected' ? 'Live' : realtime}
          </span>
          <button type="button" className="btn btn-sm btn-outline" onClick={() => { loadOverview(); loadAssignments(); }}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {error ? (
        <div className="alert alert-danger flex items-center gap-2" role="alert">
          <AlertTriangle size={17} /> {error}
          <button type="button" className="btn btn-xs btn-outline ml-auto" onClick={loadOverview}>Retry</button>
        </div>
      ) : null}

      <div className="admin-kpi-grid">
        <StatBox icon={Users} label="Total volunteers" value={s.totalVolunteers} tone="blue" />
        <StatBox icon={ShieldCheck} label="Verified" value={s.verifiedVolunteers} tone="green" />
        <StatBox icon={Wifi} label="Online" value={s.onlineVolunteers} tone="green" />
        <StatBox icon={Bike} label="Available" value={s.availableVolunteers} tone="amber" />
        <StatBox icon={Route} label="Active assignments" value={s.activeAssignments} tone="blue" />
        <StatBox icon={Radio} label="Pending requests" value={s.pendingRequests} tone="amber" />
        <StatBox icon={CheckCircle2} label="Completed deliveries" value={s.completedDeliveries} tone="green" />
        <StatBox icon={ShieldCheck} label="Awaiting verification" value={s.pendingVerification} tone="red" />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.45fr_1fr]">
        <div className="admin-panel">
          <div className="admin-panel-head">
            <div>
              <h2 className="admin-panel-title">Live volunteer map</h2>
              <p className="admin-panel-subtitle">Green dots are online volunteers. Pick a route to see pickup and NGO points.</p>
            </div>
            {mapAssignment ? (
              <button type="button" className="btn btn-xs btn-outline" onClick={() => setMapAssignment(null)}>
                <X size={12} /> Clear route
              </button>
            ) : null}
          </div>
          <LiveMap markers={markers} directions={Boolean(mapAssignment)} height={390} />
          {mapAssignment ? (
            <div className="dispatch-route-map-note">
              <span className={`badge ${assignmentStateTone(mapAssignment.status)}`}>{assignmentStateLabel(mapAssignment.status)}</span>
              <span className="text-xs text-slate-500 truncate">{mapAssignment.donationId?.foodName || 'Delivery'}</span>
              <span className="text-xs text-slate-400 ml-auto">
                {mapAssignment.distanceKm ? `${formatDistance(mapAssignment.distanceKm)} · ${formatEta(mapAssignment.etaMinutes)}` : ''}
              </span>
            </div>
          ) : null}
        </div>

        <div className="admin-panel">
          <div className="admin-panel-head">
            <div>
              <h2 className="admin-panel-title">Volunteers</h2>
              <p className="admin-panel-subtitle">{overview.liveVolunteers.length} with a known location</p>
            </div>
          </div>
          <div className="dispatch-volunteer-list">
            {overview.liveVolunteers.length === 0 ? (
              <p className="text-sm text-slate-500 p-4 m-0">No volunteer has shared a location yet.</p>
            ) : (
              overview.liveVolunteers.map((v) => (
                <div key={v.id} className="dispatch-volunteer-row">
                  <span className={`online-dot ${v.isOnline ? 'on' : ''}`} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-slate-800 m-0 truncate">{v.name}</p>
                    <p className="text-[11px] text-slate-500 m-0 truncate">
                      {v.city} · {v.isOnline ? v.availability : 'offline'} · ★ {Number(v.ratingAverage || 0).toFixed(1)}
                    </p>
                  </div>
                  <div className="text-right">
                    {v.activeAssignment ? (
                      <span className="badge badge-assigned">{assignmentStateLabel(v.activeAssignment.status)}</span>
                    ) : (
                      <span className="text-[11px] text-slate-400">{v.locationUpdatedAt ? formatDateTime(v.locationUpdatedAt) : 'No GPS'}</span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <div className="admin-panel">
          <div className="admin-panel-head">
            <div>
              <h2 className="admin-panel-title">Open offers</h2>
              <p className="admin-panel-subtitle">Each request expires after {overview.offerTtlSeconds || 20} seconds.</p>
            </div>
            <span className="badge badge-warning">{overview.pendingOffers.length} live</span>
          </div>
          {overview.pendingOffers.length === 0 ? (
            <p className="text-sm text-slate-500 p-4 m-0">No offer is waiting for a reply.</p>
          ) : (
            <div className="dispatch-offer-list">
              {overview.pendingOffers.map((offer) => {
                const seconds = Math.max(0, Math.ceil((new Date(offer.expiresAt).getTime() - now) / 1000));
                return (
                  <div key={offer._id} className="dispatch-offer-row">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-800 m-0 truncate">
                        {offer.assignmentId?.donationId?.foodName || 'Delivery request'}
                      </p>
                      <p className="text-[11px] text-slate-500 m-0">
                        {offer.volunteerId?.name || 'Volunteer'} · {formatDistance(offer.distanceKm)} away · rank {offer.rank}
                      </p>
                    </div>
                    <span className={`offer-countdown ${seconds <= 5 ? 'urgent' : ''}`}><Clock size={12} /> {seconds}s</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="admin-panel">
          <div className="admin-panel-head">
            <div>
              <h2 className="admin-panel-title">Verification queue</h2>
              <p className="admin-panel-subtitle">Check identity documents before a volunteer can go online.</p>
            </div>
            <span className="badge badge-neutral">{overview.pendingVerifications.length}</span>
          </div>
          {overview.pendingVerifications.length === 0 ? (
            <p className="text-sm text-slate-500 p-4 m-0">No volunteer is waiting for verification.</p>
          ) : (
            <div className="dispatch-verify-list">
              {overview.pendingVerifications.map((v) => (
                <div key={v.id} className="dispatch-verify-row">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-800 m-0">{v.name}</p>
                    <p className="text-[11px] text-slate-500 m-0">{v.phone} · {v.city} · {v.documentType} ****{v.documentLast4}</p>
                    <p className="text-[11px] text-slate-400 m-0">Submitted {formatDateTime(v.submittedAt)}</p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-xs btn-primary"
                    onClick={() => {
                      setVerifyTarget(v);
                      setVerifyForm({ status: 'VERIFIED', note: '' });
                    }}
                  >
                    Review
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="admin-panel">
        <div className="admin-panel-head flex-wrap gap-3">
          <div>
            <h2 className="admin-panel-title">Assignments</h2>
            <p className="admin-panel-subtitle">Monitor every delivery, assign manually or reassign before pickup.</p>
          </div>
          <div className="flex gap-2 flex-wrap ml-auto">
            <input
              className="input"
              style={{ maxWidth: 240 }}
              placeholder="Search food name…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search assignments"
            />
            <select
              className="select"
              style={{ maxWidth: 190 }}
              value={filters.status}
              onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value, page: 1 }))}
              aria-label="Filter assignment status"
            >
              <option value="">All statuses</option>
              <option value="searching">Searching</option>
              <option value="offered">Offered</option>
              <option value="assigned">Assigned</option>
              <option value="picked_up">Picked up</option>
              <option value="on_the_way">On the way</option>
              <option value="delivered">Delivered</option>
              <option value="expired">No volunteer</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </div>

        <DataTable
          columns={columns}
          rows={assignments}
          loading={listLoading}
          error={listError}
          onRetry={loadAssignments}
          emptyIcon={<Route size={28} />}
          emptyTitle="No assignments match these filters"
          emptyDescription="When an NGO accepts a donation with coordinates, automatic dispatch starts here."
          loadingLabel="Loading assignments…"
        />
        <div className="mt-3">
          <Pagination pagination={pagination} onChange={(page) => setFilters((f) => ({ ...f, page }))} />
        </div>
      </div>

      {/* Manual assignment modal */}
      {assignAction ? (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true" aria-label="Assign volunteer">
          <div className="modal-card" style={{ maxWidth: 500 }}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900 m-0">
                  {assignAction.type === 'reassign' ? 'Reassign delivery' : 'Assign a volunteer'}
                </h3>
                <p className="text-sm text-slate-500 m-0 mt-1">
                  {assignAction.assignment.donationId?.foodName || 'Delivery'} · {assignAction.assignment.dropoff?.address || ''}
                </p>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAssignAction(null)} aria-label="Close"><X size={16} /></button>
            </div>

            {verifiedVolunteers.length === 0 ? (
              <p className="text-sm text-slate-500 mt-4">No verified volunteer exists yet. Verify a volunteer first.</p>
            ) : (
              <div className="space-y-3 mt-4">
                <div>
                  <label className="field-label" htmlFor="assignVolunteer">Verified volunteer</label>
                  <select id="assignVolunteer" className="select" value={assignForm.volunteerId} onChange={(e) => setAssignForm((f) => ({ ...f, volunteerId: e.target.value }))}>
                    <option value="">Choose a volunteer</option>
                    {verifiedVolunteers.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} — {v.city} {v.isOnline ? '(online)' : '(offline)'} ★ {Number(v.ratingAverage || 0).toFixed(1)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label" htmlFor="assignReason">Reason (optional)</label>
                  <input id="assignReason" className="input" value={assignForm.reason} onChange={(e) => setAssignForm((f) => ({ ...f, reason: e.target.value }))} placeholder="e.g. nearest volunteer declined" />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 mt-5">
              <button type="button" className="btn btn-outline" onClick={() => setAssignAction(null)} disabled={assignBusy}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={submitAssign} disabled={assignBusy || !assignForm.volunteerId}>
                {assignBusy ? 'Saving…' : assignAction.type === 'reassign' ? 'Reassign' : 'Assign volunteer'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Verification modal */}
      {verifyTarget ? (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true" aria-label="Review volunteer verification">
          <div className="modal-card" style={{ maxWidth: 480 }}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900 m-0">Review verification</h3>
                <p className="text-sm text-slate-500 m-0 mt-1">{verifyTarget.name} · {verifyTarget.phone}</p>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setVerifyTarget(null)} aria-label="Close"><X size={16} /></button>
            </div>
            <div className="text-sm text-slate-600 mt-3 space-y-1">
              <p className="m-0"><strong>City / address:</strong> {verifyTarget.city} · {verifyTarget.address}</p>
              <p className="m-0"><strong>Document:</strong> {verifyTarget.documentType} ending {verifyTarget.documentLast4}</p>
              <p className="m-0 text-xs text-slate-400">Submitted {formatDateTime(verifyTarget.submittedAt)}</p>
            </div>
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2 mt-3 m-0">
              Only the last four characters are stored. Ask the volunteer to show the original document before you approve.
            </p>
            <div className="space-y-3 mt-4">
              <div>
                <label className="field-label" htmlFor="verifyStatus">Decision</label>
                <select id="verifyStatus" className="select" value={verifyForm.status} onChange={(e) => setVerifyForm((f) => ({ ...f, status: e.target.value }))}>
                  <option value="VERIFIED">Verify identity and phone</option>
                  <option value="REJECTED">Reject verification</option>
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="verifyNote">Note (required for rejection)</label>
                <textarea id="verifyNote" className="textarea" value={verifyForm.note} onChange={(e) => setVerifyForm((f) => ({ ...f, note: e.target.value }))} maxLength={500} />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button type="button" className="btn btn-outline" onClick={() => setVerifyTarget(null)} disabled={verifyBusy}>Cancel</button>
              <button
                type="button"
                className={`btn ${verifyForm.status === 'VERIFIED' ? 'btn-primary' : 'btn-danger'}`}
                onClick={submitVerify}
                disabled={verifyBusy || (verifyForm.status === 'REJECTED' && !verifyForm.note.trim())}
              >
                {verifyBusy ? 'Saving…' : verifyForm.status === 'VERIFIED' ? 'Approve verification' : 'Reject verification'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Assignment detail modal */}
      {detail ? (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true" aria-label="Assignment details">
          <div className="modal-card" style={{ maxWidth: 720, maxHeight: '90vh', overflowY: 'auto' }}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900 m-0">{detail.donationId?.foodName || 'Delivery'}</h3>
                <p className="text-sm text-slate-500 m-0">
                  {detail.pickup?.address} → {detail.dropoff?.address}
                </p>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDetail(null)} aria-label="Close"><X size={16} /></button>
            </div>

            {detailLoading ? (
              <p className="text-sm text-slate-500 mt-4">Loading details…</p>
            ) : (
              <>
                <div className="flex items-center gap-2 flex-wrap mt-3">
                  <span className={`badge ${assignmentStateTone(detail.assignment?.status || detail.status)}`}>
                    {assignmentStateLabel(detail.assignment?.status || detail.status)}
                  </span>
                  <span className="text-xs text-slate-500">Volunteer: {detail.volunteerId?.name || 'none'}</span>
                  <span className="text-xs text-slate-500">NGO: {detail.ngoId?.organizationName || detail.ngoId?.name || '—'}</span>
                </div>

                <h4 className="text-sm font-bold text-slate-800 mt-5 mb-2">Timeline</h4>
                <div className="dispatch-timeline">
                  {(detail.assignment?.timeline || detail.timeline || []).map((t, idx) => (
                    <div key={`${t.status}-${idx}`} className="dispatch-timeline-row">
                      <span className="dispatch-timeline-dot" />
                      <div>
                        <p className="text-sm font-semibold text-slate-800 m-0">{assignmentStateLabel(t.status)}</p>
                        <p className="text-[11px] text-slate-500 m-0">{formatDateTime(t.at)} · {t.byRole || 'system'} {t.note ? `· ${t.note}` : ''}</p>
                      </div>
                    </div>
                  ))}
                </div>

                <h4 className="text-sm font-bold text-slate-800 mt-5 mb-2">Offer history</h4>
                {detail.offers?.length ? (
                  <div className="table-shell">
                    <table className="data-table">
                      <thead><tr><th>Volunteer</th><th>Status</th><th>Distance</th><th>Sent</th></tr></thead>
                      <tbody>
                        {detail.offers.map((o) => (
                          <tr key={o._id}>
                            <td className="text-sm">{o.volunteerId?.name || '—'}</td>
                            <td><span className={`badge ${o.status === 'accepted' ? 'badge-success' : o.status === 'pending' ? 'badge-warning' : 'badge-neutral'}`}>{o.status}</span></td>
                            <td className="text-sm">{formatDistance(o.distanceKm)}</td>
                            <td className="text-xs text-slate-500">{formatDateTime(o.createdAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-sm text-slate-500 m-0">No offers were sent.</p>
                )}

                <h4 className="text-sm font-bold text-slate-800 mt-5 mb-2">GPS trail</h4>
                {detail.locations?.length ? (
                  <p className="text-sm text-slate-600 m-0">
                    {detail.locations.length} points recorded · latest {formatDateTime(detail.locations[detail.locations.length - 1].recordedAt)}
                  </p>
                ) : (
                  <p className="text-sm text-slate-500 m-0">No GPS points were recorded for this assignment.</p>
                )}

                <div className="flex gap-2 justify-end mt-5">
                  <button type="button" className="btn btn-outline" onClick={() => setDetail(null)}>Close</button>
                  {detail.assignment && !['delivered', 'cancelled'].includes(detail.assignment.status) ? (
                    <button
                      type="button"
                      className="btn btn-outline-primary"
                      onClick={() => {
                        setMapAssignment(detail.assignment);
                        setDetail(null);
                      }}
                    >
                      <MapPin size={15} /> Show on map
                    </button>
                  ) : null}
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
