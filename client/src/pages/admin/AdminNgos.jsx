import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Handshake, CheckCircle2, XCircle, ShieldOff, Eye, X } from 'lucide-react';
import Pagination from '../../components/Pagination';
import DataTable from '../../components/admin/DataTable';
import SearchFilter from '../../components/admin/SearchFilter';
import { adminApi } from '../../services/adminApi';
import { getApiErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { formatDate, formatDateTime } from '../../utils/format';

const STATUS_OPTIONS = [
  ['', 'All NGOs'],
  ['PENDING', 'Pending approval'],
  ['VERIFIED', 'Approved'],
  ['REJECTED', 'Rejected'],
  ['SUSPENDED', 'Suspended'],
];

const badgeFor = (status) =>
  status === 'VERIFIED' ? 'badge-success' : status === 'REJECTED' ? 'badge-danger' : status === 'SUSPENDED' ? 'badge-cancelled' : 'badge-warning';

/** NGO Management: verify registrations, suspend accounts, inspect activity. */
export default function AdminNgos() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();

  const [ngos, setNgos] = useState([]);
  const [statusCounts, setStatusCounts] = useState({});
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({ verificationStatus: params.get('status') || '', city: '', page: 1 });

  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [action, setAction] = useState(null); // { type, ngo }
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => setFilters((f) => ({ ...f, search, page: 1 })), 400);
    return () => clearTimeout(id);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query = { page: filters.page, limit: 15 };
      ['verificationStatus', 'city', 'search'].forEach((key) => {
        if (filters[key]) query[key] = filters[key];
      });
      const res = await adminApi.ngos(query);
      setNgos(res.data.ngos);
      setStatusCounts(res.data.statusCounts || {});
      setPagination(res.data.pagination);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load NGOs.'));
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  const update = (patch) => setFilters((f) => ({ ...f, ...patch, page: 'page' in patch ? patch.page : 1 }));

  const setStatusFilter = (value) => {
    update({ verificationStatus: value });
    const next = new URLSearchParams(params);
    if (value) next.set('status', value);
    else next.delete('status');
    setParams(next, { replace: true });
  };

  const openDetail = async (ngo) => {
    setDetail({ ngo });
    setDetailLoading(true);
    try {
      const res = await adminApi.ngo(ngo._id);
      setDetail({ ngo: res.data.ngo, donations: res.data.donations, pickups: res.data.pickups, stats: res.data.stats });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not load the NGO profile.'));
    } finally {
      setDetailLoading(false);
    }
  };

  const runAction = async () => {
    if (!action || busy) return;
    setBusy(true);
    try {
      if (action.type === 'approve') {
        await adminApi.approveNgo(action.ngo._id, reason);
        toast.success(`${action.ngo.organizationName || action.ngo.name} approved.`);
      } else if (action.type === 'reject') {
        await adminApi.rejectNgo(action.ngo._id, reason);
        toast.success('NGO registration rejected and the coordinator was notified.');
      } else if (action.type === 'suspend') {
        await adminApi.setNgoStatus(action.ngo._id, 'SUSPENDED', reason);
        toast.success('NGO suspended.');
      } else {
        await adminApi.setNgoStatus(action.ngo._id, 'ACTIVE');
        toast.success('NGO reactivated.');
      }
      setAction(null);
      setReason('');
      load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'The operation failed.'));
      setAction(null);
    } finally {
      setBusy(false);
    }
  };

  const columns = [
    {
      key: 'ngo',
      header: 'Organisation',
      render: (n) => (
        <div>
          <p className="font-semibold text-slate-800 m-0">{n.organizationName || n.name}</p>
          <p className="text-xs text-slate-500 m-0">{n.name} · {n.email}</p>
          <p className="text-xs text-slate-400 m-0">{n.city}</p>
        </div>
      ),
    },
    { key: 'phone', header: 'Phone', render: (n) => <span className="text-sm">{n.phone}</span> },
    { key: 'createdAt', header: 'Registered', render: (n) => <span className="text-sm text-slate-500">{formatDate(n.createdAt)}</span> },
    {
      key: 'activity',
      header: 'Accepted / completed',
      render: (n) => <span className="text-sm">{n.acceptedDonations} accepted · {n.completedDonations} completed</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (n) => <span className={`badge ${badgeFor(n.verificationStatus)}`}>{n.verificationStatus}</span>,
    },
    {
      key: 'account',
      header: 'Account',
      render: (n) => <span className={`badge ${n.isActive ? 'badge-success' : 'badge-cancelled'}`}>{n.isActive ? 'ACTIVE' : 'INACTIVE'}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (n) => (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="btn btn-xs btn-outline" onClick={() => openDetail(n)}><Eye size={13} /> View</button>
          {n.verificationStatus === 'PENDING' ? (
            <>
              <button type="button" className="btn btn-xs btn-primary" onClick={() => { setReason(''); setAction({ type: 'approve', ngo: n }); }}>
                <CheckCircle2 size={13} /> Approve
              </button>
              <button type="button" className="btn btn-xs btn-danger" onClick={() => { setReason(''); setAction({ type: 'reject', ngo: n }); }}>
                <XCircle size={13} /> Reject
              </button>
            </>
          ) : n.verificationStatus === 'SUSPENDED' ? (
            <button type="button" className="btn btn-xs btn-primary" onClick={() => setAction({ type: 'activate', ngo: n })}>Reactivate</button>
          ) : n.verificationStatus === 'VERIFIED' ? (
            <button type="button" className="btn btn-xs btn-danger" onClick={() => { setReason(''); setAction({ type: 'suspend', ngo: n }); }}>
              <ShieldOff size={13} /> Suspend
            </button>
          ) : (
            <button type="button" className="btn btn-xs btn-outline" onClick={() => { setReason(''); setAction({ type: 'approve', ngo: n }); }}>
              <CheckCircle2 size={13} /> Approve
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900 m-0">NGO Management</h1>
        <p className="text-sm text-slate-500 m-0">Approve, reject or suspend NGO accounts. Only approved NGOs should accept donations.</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {STATUS_OPTIONS.map(([value, label]) => (
          <button
            key={value || 'all'}
            type="button"
            className={`btn btn-sm ${filters.verificationStatus === value ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => setStatusFilter(value)}
          >
            {label}
            {value ? ` (${statusCounts[value] || 0})` : ''}
          </button>
        ))}
      </div>

      <SearchFilter
        search={search}
        onSearchChange={setSearch}
        placeholder="Search NGOs by organisation, contact, email or city…"
        onClear={() => setSearch('')}
        hasActiveFilters={Boolean(search)}
      />

      <DataTable
        columns={columns}
        rows={ngos}
        loading={loading}
        error={error}
        onRetry={load}
        emptyIcon={<Handshake size={28} />}
        emptyTitle="No NGOs match these filters"
        loadingLabel="Loading NGOs…"
      />

      <Pagination pagination={pagination} onChange={(page) => update({ page })} />

      {/* Detail */}
      {detail ? (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true" aria-label="NGO profile">
          <div className="modal-card" style={{ maxWidth: 660 }}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900 m-0">{detail.ngo.organizationName || detail.ngo.name}</h3>
                <p className="text-sm text-slate-500 m-0">{detail.ngo.name} · {detail.ngo.email}</p>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDetail(null)} aria-label="Close"><X size={16} /></button>
            </div>

            {detailLoading ? (
              <p className="text-sm text-slate-500 mt-4">Loading NGO details…</p>
            ) : (
              <>
                <dl className="grid gap-3 sm:grid-cols-2 mt-4 text-sm">
                  <Field label="Contact person" value={detail.ngo.name} />
                  <Field label="Phone" value={detail.ngo.phone} />
                  <Field label="City" value={detail.ngo.city} />
                  <Field label="Address" value={detail.ngo.address || '—'} />
                  <Field label="Verification" value={detail.ngo.verificationStatus} />
                  <Field label="Registered" value={formatDate(detail.ngo.createdAt)} />
                  <Field label="Description" value={detail.ngo.organizationDescription || '—'} />
                  <Field label="Admin note" value={detail.ngo.verificationNote || '—'} />
                </dl>

                <h4 className="text-sm font-bold text-slate-800 mt-5 mb-2">Recent accepted donations</h4>
                {detail.donations?.length ? (
                  <ul className="space-y-1.5 m-0 p-0 list-none">
                    {detail.donations.slice(0, 6).map((d) => (
                      <li key={d._id} className="text-sm text-slate-600">
                        {d.foodName} · {d.quantity} {d.unit} · {d.status}
                        <span className="text-slate-400"> · {formatDateTime(d.createdAt)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-slate-500 m-0">No donations accepted yet.</p>
                )}

                <div className="alert alert-warning mt-4">
                  <p className="text-xs m-0">
                    Verification confirms the organization details on file. It is not a guarantee of food safety. NGOs must
                    follow local food-handling rules.
                  </p>
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}

      {/* Action */}
      {action ? (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" style={{ maxWidth: 480 }}>
            <h3 className="text-lg font-bold text-slate-900 m-0">
              {action.type === 'approve' && 'Approve this NGO?'}
              {action.type === 'reject' && 'Reject this NGO registration?'}
              {action.type === 'suspend' && 'Suspend this NGO?'}
              {action.type === 'activate' && 'Reactivate this NGO?'}
            </h3>
            <p className="text-sm text-slate-600 mt-1">
              {action.ngo.organizationName || action.ngo.name} ({action.ngo.email}) will be notified.
            </p>

            {action.type !== 'activate' && action.type !== 'approve' ? (
              <div className="mt-4">
                <label className="field-label" htmlFor="ngoReason">
                  {action.type === 'reject' ? 'Rejection reason (required)' : 'Reason (optional)'}
                </label>
                <textarea id="ngoReason" className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} />
              </div>
            ) : null}

            <div className="flex justify-end gap-2 mt-5">
              <button type="button" className="btn btn-outline" onClick={() => { setAction(null); setReason(''); }} disabled={busy}>Cancel</button>
              <button
                type="button"
                className={`btn ${action.type === 'reject' || action.type === 'suspend' ? 'btn-danger' : 'btn-primary'}`}
                onClick={runAction}
                disabled={busy || (action.type === 'reject' && !reason.trim())}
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
