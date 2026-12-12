import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Salad, Eye, BadgeCheck, XCircle, X } from 'lucide-react';
import StatusBadge from '../../components/StatusBadge';
import Pagination from '../../components/Pagination';
import DataTable from '../../components/admin/DataTable';
import SearchFilter from '../../components/admin/SearchFilter';
import { adminApi } from '../../services/adminApi';
import { statsAPI, getApiErrorMessage, resolveImageUrl } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { FALLBACK_FOOD_CATEGORIES, mergeMeta } from '../../utils/metaFallbacks';
import { formatDateTime, formatDate, formatQuantity } from '../../utils/format';

const STATUS_OPTIONS = [
  ['', 'All statuses'],
  ['AVAILABLE', 'Available'],
  ['ACCEPTED', 'Accepted'],
  ['PICKUP_ASSIGNED', 'Pickup assigned'],
  ['COLLECTED', 'Collected'],
  ['DISTRIBUTED', 'Distributed'],
  ['COMPLETED', 'Completed'],
  ['CANCELLED', 'Cancelled'],
  ['REJECTED', 'Rejected'],
];
const VERIFY_OPTIONS = [
  ['', 'Any verification'],
  ['PENDING', 'Pending review'],
  ['VERIFIED', 'Verified'],
  ['REJECTED', 'Rejected'],
];

/** Donation Management: every listing with filters, details and admin review. */
export default function AdminDonations() {
  const toast = useToast();
  const [params] = useSearchParams();

  const [donations, setDonations] = useState([]);
  const [statusCounts, setStatusCounts] = useState({});
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [meta, setMeta] = useState({ foodCategories: FALLBACK_FOOD_CATEGORIES });

  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({
    status: '',
    verificationStatus: '',
    category: '',
    city: '',
    fromDate: '',
    toDate: '',
    page: 1,
  });

  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [action, setAction] = useState(null); // { type: 'verify'|'reject', donation }
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    statsAPI
      .meta()
      .then((res) => setMeta((prev) => mergeMeta(prev, res.data)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const id = setTimeout(() => setFilters((f) => ({ ...f, search, page: 1 })), 400);
    return () => clearTimeout(id);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query = { page: filters.page, limit: 15, sort: 'newest', includeExpired: 'true' };
      ['status', 'verificationStatus', 'category', 'city', 'fromDate', 'toDate', 'search'].forEach((key) => {
        if (filters[key]) query[key] = filters[key];
      });
      const res = await adminApi.donations(query);
      setDonations(res.data.donations);
      setStatusCounts(res.data.statusCounts || {});
      setPagination(res.data.pagination);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load donations.'));
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  // Open a record directly from the dashboard (?focus=<id>).
  useEffect(() => {
    const focus = params.get('focus');
    if (!focus) return;
    adminApi
      .donation(focus)
      .then((res) => setDetail(res.data))
      .catch(() => {});
  }, [params]);

  const update = (patch) => setFilters((f) => ({ ...f, ...patch, page: 'page' in patch ? patch.page : 1 }));

  const openDetail = async (donation) => {
    setDetail({ donation });
    setDetailLoading(true);
    try {
      const res = await adminApi.donation(donation._id);
      setDetail(res.data);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not load the donation details.'));
      setDetail({ donation });
    } finally {
      setDetailLoading(false);
    }
  };

  const runAction = async () => {
    if (!action || busy) return;
    setBusy(true);
    try {
      if (action.type === 'verify') {
        await adminApi.verifyDonation(action.donation._id, note);
        toast.success('Donation verified.');
      } else {
        await adminApi.rejectDonation(action.donation._id, note);
        toast.success('Donation rejected and the donor was notified.');
      }
      setAction(null);
      setNote('');
      load();
      if (detail?.donation?._id === action.donation._id) openDetail(action.donation);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'The operation failed.'));
      setAction(null);
    } finally {
      setBusy(false);
    }
  };

  const columns = [
    {
      key: 'food',
      header: 'Food',
      render: (d) => (
        <div>
          <p className="font-semibold text-slate-800 m-0">{d.foodName}</p>
          <p className="text-xs text-slate-500 m-0">{d.category} · {formatQuantity(d.quantity, d.unit)}</p>
          <p className="text-xs text-slate-400 m-0">{d.foodClassification}</p>
        </div>
      ),
    },
    {
      key: 'donor',
      header: 'Donor',
      render: (d) => (
        <div className="text-sm">
          <p className="m-0">{d.donorId?.name || '—'}</p>
          <p className="text-xs text-slate-500 m-0">{d.donorId?.city || ''}</p>
        </div>
      ),
    },
    {
      key: 'ngo',
      header: 'NGO / volunteer',
      render: (d) => (
        <div className="text-sm">
          <p className="m-0">{d.acceptedByNgoId?.organizationName || d.acceptedByNgoId?.name || '—'}</p>
          <p className="text-xs text-slate-500 m-0">{d.assignedVolunteerId?.name || 'No volunteer'}</p>
        </div>
      ),
    },
    { key: 'pickup', header: 'Pickup', render: (d) => <span className="text-sm">{d.pickupAddress}</span> },
    { key: 'deadline', header: 'Safe until', render: (d) => <span className="text-sm text-slate-500">{formatDate(d.safeConsumptionDeadline)}</span> },
    {
      key: 'verification',
      header: 'Verification',
      render: (d) => {
        const status = d.verificationStatus || 'PENDING';
        return (
          <span className={`badge ${status === 'VERIFIED' ? 'badge-success' : status === 'REJECTED' ? 'badge-danger' : 'badge-warning'}`}>
            {status}
          </span>
        );
      },
    },
    { key: 'status', header: 'Status', render: (d) => <StatusBadge status={d.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      render: (d) => (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="btn btn-xs btn-outline" onClick={() => openDetail(d)}><Eye size={13} /> View</button>
          {d.verificationStatus !== 'VERIFIED' && !['REJECTED', 'CANCELLED', 'COMPLETED'].includes(d.status) ? (
            <button type="button" className="btn btn-xs btn-primary" onClick={() => { setNote(''); setAction({ type: 'verify', donation: d }); }}>
              <BadgeCheck size={13} /> Verify
            </button>
          ) : null}
          {!['REJECTED', 'CANCELLED', 'COMPLETED'].includes(d.status) ? (
            <button type="button" className="btn btn-xs btn-danger" onClick={() => { setNote(''); setAction({ type: 'reject', donation: d }); }}>
              <XCircle size={13} /> Reject
            </button>
          ) : null}
        </div>
      ),
    },
  ];

  const hasFilters = Boolean(search || filters.status || filters.verificationStatus || filters.category || filters.city || filters.fromDate || filters.toDate);
  const shown = detail?.donation || null;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900 m-0">Donation Management</h1>
        <p className="text-sm text-slate-500 m-0">Monitor every listing, including expired, cancelled and rejected records.</p>
      </div>

      {Object.keys(statusCounts).length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {STATUS_OPTIONS.filter(([value]) => value).map(([value, label]) => (
            <span key={value} className="badge badge-neutral">{label}: {statusCounts[value] || 0}</span>
          ))}
        </div>
      ) : null}

      <SearchFilter
        search={search}
        onSearchChange={setSearch}
        placeholder="Search food name, description or city…"
        filters={[
          { label: 'Status', value: filters.status, onChange: (v) => update({ status: v }), options: STATUS_OPTIONS },
          { label: 'Verification', value: filters.verificationStatus, onChange: (v) => update({ verificationStatus: v }), options: VERIFY_OPTIONS },
          {
            label: 'Category',
            value: filters.category,
            onChange: (v) => update({ category: v }),
            options: [['', 'All categories'], ...meta.foodCategories.map((c) => [c, c])],
          },
          {
            label: 'City',
            value: filters.city,
            onChange: (v) => update({ city: v }),
            options: [['', 'All cities'], ['Chennai', 'Chennai'], ['Coimbatore', 'Coimbatore'], ['Madurai', 'Madurai'], ['Salem', 'Salem'], ['Tiruchirappalli', 'Tiruchirappalli']],
          },
        ]}
        onClear={() => {
          setSearch('');
          update({ status: '', verificationStatus: '', category: '', city: '', fromDate: '', toDate: '' });
        }}
        hasActiveFilters={hasFilters}
      >
        <div className="grid gap-3 sm:grid-cols-3 items-end">
          <div>
            <label className="field-label" htmlFor="fromDate">From date</label>
            <input id="fromDate" type="date" className="input" value={filters.fromDate} onChange={(e) => update({ fromDate: e.target.value })} />
          </div>
          <div>
            <label className="field-label" htmlFor="toDate">To date</label>
            <input id="toDate" type="date" className="input" value={filters.toDate} onChange={(e) => update({ toDate: e.target.value })} />
          </div>
          <p className="text-sm text-slate-500 self-center m-0">{loading ? '' : `${pagination.total} record${pagination.total === 1 ? '' : 's'}`}</p>
        </div>
      </SearchFilter>

      <DataTable
        columns={columns}
        rows={donations}
        loading={loading}
        error={error}
        onRetry={load}
        emptyIcon={<Salad size={28} />}
        emptyTitle="No donations match these filters"
        loadingLabel="Loading donations…"
      />

      <Pagination pagination={pagination} onChange={(page) => update({ page })} />

      {/* Detail */}
      {detail ? (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true" aria-label="Donation details">
          <div className="modal-card" style={{ maxWidth: 720, maxHeight: '90vh', overflowY: 'auto' }}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900 m-0">{shown?.foodName}</h3>
                <p className="text-sm text-slate-500 m-0">
                  {shown?.category} · {formatQuantity(shown?.quantity, shown?.unit)} · {shown?.foodClassification}
                </p>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDetail(null)} aria-label="Close"><X size={16} /></button>
            </div>

            {detailLoading ? (
              <p className="text-sm text-slate-500 mt-4">Loading details…</p>
            ) : (
              <>
                <div className="flex flex-wrap gap-2 mt-3">
                  <StatusBadge status={shown?.status} />
                  <span className={`badge ${shown?.verificationStatus === 'VERIFIED' ? 'badge-success' : shown?.verificationStatus === 'REJECTED' ? 'badge-danger' : 'badge-warning'}`}>
                    {shown?.verificationStatus || 'PENDING'}
                  </span>
                  {shown?.isExpired ? <span className="badge badge-danger">Deadline passed</span> : null}
                </div>

                {shown?.imageUrl ? (
                  <img src={resolveImageUrl(shown.imageUrl)} alt={shown.foodName} className="rounded-xl mt-4 w-full max-h-56 object-cover" />
                ) : null}

                <dl className="grid gap-3 sm:grid-cols-2 mt-4 text-sm">
                  <Field label="Donor" value={`${shown?.donorId?.name || '—'} ${shown?.donorId?.phone ? `· ${shown.donorId.phone}` : ''}`} />
                  <Field label="Donor email" value={shown?.donorId?.email || '—'} />
                  <Field label="Pickup address" value={shown?.pickupAddress} />
                  <Field label="City" value={shown?.city} />
                  <Field label="Contact" value={`${shown?.contactName} · ${shown?.contactPhone}`} />
                  <Field label="Preparation" value={formatDateTime(shown?.preparationDate)} />
                  <Field label="Available from" value={formatDateTime(shown?.availableFrom)} />
                  <Field label="Safe until" value={formatDateTime(shown?.safeConsumptionDeadline)} />
                  <Field label="NGO" value={shown?.acceptedByNgoId?.organizationName || shown?.acceptedByNgoId?.name || 'Not accepted'} />
                  <Field label="Volunteer" value={shown?.assignedVolunteerId?.name || 'Not assigned'} />
                  <Field label="Storage" value={shown?.storageInformation || '—'} />
                  <Field label="Description" value={shown?.description || '—'} />
                  <Field label="Admin note" value={shown?.verificationNote || '—'} />
                </dl>

                <h4 className="text-sm font-bold text-slate-800 mt-5 mb-2">Status history</h4>
                {detail.history?.length ? (
                  <ul className="space-y-1.5 m-0 p-0 list-none">
                    {detail.history.map((h) => (
                      <li key={h._id} className="text-sm text-slate-600">
                        {h.previousStatus || '—'} → <strong>{h.newStatus}</strong> · {h.updatedByRole || 'system'}
                        <span className="text-slate-400"> · {formatDateTime(h.timestamp)}</span>
                        {h.note ? <span className="text-slate-500"> · {h.note}</span> : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-slate-500 m-0">No status changes recorded.</p>
                )}

                <div className="alert alert-info mt-4">
                  <p className="text-xs m-0">
                    Verification checks the listing details only. It is not a guarantee that the food is safe. The donor and
                    the receiving NGO must follow local food-handling rules.
                  </p>
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}

      {/* Verify / reject */}
      {action ? (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" style={{ maxWidth: 460 }}>
            <h3 className="text-lg font-bold text-slate-900 m-0">
              {action.type === 'verify' ? 'Verify this donation?' : 'Reject this donation?'}
            </h3>
            <p className="text-sm text-slate-600 mt-1">
              {action.donation.foodName} — {action.donation.donorId?.name || 'donor'} ({formatQuantity(action.donation.quantity, action.donation.unit)}).
              The donor is notified of the result.
            </p>
            <div className="mt-4">
              <label className="field-label" htmlFor="donationNote">
                {action.type === 'reject' ? 'Rejection reason (required)' : 'Note (optional)'}
              </label>
              <textarea id="donationNote" className="textarea" value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button type="button" className="btn btn-outline" onClick={() => { setAction(null); setNote(''); }} disabled={busy}>Cancel</button>
              <button
                type="button"
                className={`btn ${action.type === 'reject' ? 'btn-danger' : 'btn-primary'}`}
                onClick={runAction}
                disabled={busy || (action.type === 'reject' && !note.trim())}
              >
                {busy ? 'Working…' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Field({ label, value }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className="m-0 text-slate-700 break-words">{value}</dd>
    </div>
  );
}
