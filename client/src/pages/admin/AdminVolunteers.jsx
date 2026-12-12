import { useCallback, useEffect, useState } from 'react';
import { Bike, Eye, ShieldCheck, ShieldOff, UserCheck, X } from 'lucide-react';
import Pagination from '../../components/Pagination';
import DataTable from '../../components/admin/DataTable';
import SearchFilter from '../../components/admin/SearchFilter';
import { adminApi } from '../../services/adminApi';
import { getApiErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { formatDate, formatDateTime } from '../../utils/format';

/** Volunteer Management: tasks, contact details and account status. */
export default function AdminVolunteers() {
  const toast = useToast();
  const [volunteers, setVolunteers] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({ isActive: '', city: '', page: 1 });

  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [action, setAction] = useState(null);
  const [busy, setBusy] = useState(false);
  const [verifyTarget, setVerifyTarget] = useState(null);
  const [verifyForm, setVerifyForm] = useState({ status: 'VERIFIED', note: '' });
  const [verifyBusy, setVerifyBusy] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => setFilters((f) => ({ ...f, search, page: 1 })), 400);
    return () => clearTimeout(id);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query = { page: filters.page, limit: 15 };
      ['isActive', 'city', 'search'].forEach((key) => {
        if (filters[key]) query[key] = filters[key];
      });
      const res = await adminApi.volunteers(query);
      setVolunteers(res.data.volunteers);
      setPagination(res.data.pagination);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load volunteers.'));
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  const update = (patch) => setFilters((f) => ({ ...f, ...patch, page: 'page' in patch ? patch.page : 1 }));

  const openDetail = async (volunteer) => {
    setDetail({ volunteer });
    setDetailLoading(true);
    try {
      const res = await adminApi.volunteer(volunteer._id);
      setDetail({ volunteer: res.data.volunteer, tasks: res.data.tasks });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not load the volunteer profile.'));
    } finally {
      setDetailLoading(false);
    }
  };

  const runAction = async () => {
    if (!action || busy) return;
    setBusy(true);
    try {
      await adminApi.setVolunteerStatus(action.volunteer._id, action.value ? 'ACTIVE' : 'SUSPENDED');
      toast.success(`${action.volunteer.name} ${action.value ? 'reactivated' : 'suspended'}.`);
      setAction(null);
      load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'The operation failed.'));
      setAction(null);
    } finally {
      setBusy(false);
    }
  };

  const submitVerify = async () => {
    if (!verifyTarget) return;
    setVerifyBusy(true);
    try {
      await adminApi.verifyVolunteer(verifyTarget._id, verifyForm.status, verifyForm.note);
      toast.success(`Volunteer ${verifyForm.status.toLowerCase()}.`);
      setVerifyTarget(null);
      load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not update verification.'));
    } finally {
      setVerifyBusy(false);
    }
  };

  const columns = [
    {
      key: 'volunteer',
      header: 'Volunteer',
      render: (v) => (
        <div>
          <p className="font-semibold text-slate-800 m-0">{v.name}</p>
          <p className="text-xs text-slate-500 m-0">{v.email}</p>
        </div>
      ),
    },
    { key: 'phone', header: 'Phone', render: (v) => <span className="text-sm">{v.phone}</span> },
    { key: 'city', header: 'City', render: (v) => <span className="text-sm">{v.city}</span> },
    { key: 'assignedTasks', header: 'Assigned tasks', render: (v) => <span className="text-sm font-semibold">{v.assignedTasks}</span> },
    { key: 'completedTasks', header: 'Completed tasks', render: (v) => <span className="text-sm font-semibold text-emerald-700">{v.completedTasks}</span> },
    {
      key: 'dispatch',
      header: 'Dispatch',
      render: (v) => (
        <div className="text-xs">
          <span className={`badge ${v.dispatch?.identityStatus === 'VERIFIED' ? 'badge-success' : v.dispatch?.identityStatus === 'PENDING' ? 'badge-warning' : 'badge-neutral'}`}>
            {v.dispatch?.identityStatus || 'UNVERIFIED'}
          </span>
          <p className="m-0 mt-1 text-slate-500">
            {v.dispatch?.isOnline ? `${v.dispatch.availability} · online` : 'offline'} · ★ {Number(v.dispatch?.ratingAverage || 0).toFixed(1)}
          </p>
        </div>
      ),
    },
    { key: 'createdAt', header: 'Joined', render: (v) => <span className="text-sm text-slate-500">{formatDate(v.createdAt)}</span> },
    {
      key: 'status',
      header: 'Status',
      render: (v) => <span className={`badge ${v.isActive ? 'badge-success' : 'badge-cancelled'}`}>{v.isActive ? 'ACTIVE' : 'SUSPENDED'}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (v) => (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="btn btn-xs btn-outline" onClick={() => openDetail(v)}><Eye size={13} /> View</button>
          <button
            type="button"
            className="btn btn-xs btn-outline-primary"
            onClick={() => {
              setVerifyTarget(v);
              setVerifyForm({ status: 'VERIFIED', note: '' });
            }}
          >
            <ShieldCheck size={13} /> {v.dispatch?.identityStatus === 'VERIFIED' ? 'Review ID' : 'Verify'}
          </button>
          <button
            type="button"
            className={`btn btn-xs ${v.isActive ? 'btn-danger' : 'btn-primary'}`}
            onClick={() => setAction({ volunteer: v, value: !v.isActive })}
          >
            {v.isActive ? <ShieldOff size={13} /> : <UserCheck size={13} />}
            {v.isActive ? 'Suspend' : 'Activate'}
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900 m-0">Volunteer Management</h1>
        <p className="text-sm text-slate-500 m-0">Track pickup tasks, deliveries and account status for every volunteer.</p>
      </div>

      <SearchFilter
        search={search}
        onSearchChange={setSearch}
        placeholder="Search volunteers by name, email, phone or city…"
        filters={[
          { label: 'Account status', value: filters.isActive, onChange: (v) => update({ isActive: v }), options: [['', 'Any status'], ['true', 'Active'], ['false', 'Suspended']] },
        ]}
        onClear={() => {
          setSearch('');
          update({ isActive: '', city: '' });
        }}
        hasActiveFilters={Boolean(search || filters.isActive || filters.city)}
      >
        <input className="input" placeholder="Filter by city (free text)" value={filters.city} onChange={(e) => update({ city: e.target.value })} aria-label="City filter" />
      </SearchFilter>

      <DataTable
        columns={columns}
        rows={volunteers}
        loading={loading}
        error={error}
        onRetry={load}
        emptyIcon={<Bike size={28} />}
        emptyTitle="No volunteers match these filters"
        loadingLabel="Loading volunteers…"
      />

      <Pagination pagination={pagination} onChange={(page) => update({ page })} />

      {detail ? (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true" aria-label="Volunteer profile">
          <div className="modal-card" style={{ maxWidth: 620 }}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900 m-0">{detail.volunteer.name}</h3>
                <p className="text-sm text-slate-500 m-0">{detail.volunteer.email} · {detail.volunteer.phone}</p>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDetail(null)} aria-label="Close"><X size={16} /></button>
            </div>

            {detailLoading ? (
              <p className="text-sm text-slate-500 mt-4">Loading tasks…</p>
            ) : (
              <>
                <p className="text-sm text-slate-600 mt-3 mb-0">
                  {detail.volunteer.city} · joined {formatDate(detail.volunteer.createdAt)} ·{' '}
                  <span className={`badge ${detail.volunteer.isActive ? 'badge-success' : 'badge-cancelled'}`}>
                    {detail.volunteer.isActive ? 'ACTIVE' : 'SUSPENDED'}
                  </span>
                </p>
                <p className="text-xs text-slate-500 mt-1 mb-0">
                  Dispatch: {detail.volunteer.dispatch?.identityStatus || 'UNVERIFIED'} ·{' '}
                  {detail.volunteer.dispatch?.isOnline ? 'online' : 'offline'} · {detail.volunteer.dispatch?.completedDeliveries || 0} completed
                </p>

                <h4 className="text-sm font-bold text-slate-800 mt-5 mb-2">Pickup tasks</h4>
                {detail.tasks?.length ? (
                  <div className="table-shell">
                    <table className="data-table">
                      <thead><tr><th>Donation</th><th>Pickup</th><th>Status</th><th>Assigned</th></tr></thead>
                      <tbody>
                        {detail.tasks.slice(0, 8).map((t) => (
                          <tr key={t._id}>
                            <td className="text-sm">{t.donationId?.foodName || '—'}</td>
                            <td className="text-sm">{t.pickupAddress}</td>
                            <td><span className="badge badge-neutral">{t.status}</span></td>
                            <td className="text-sm text-slate-500">{formatDateTime(t.assignmentDate)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-sm text-slate-500 m-0">No pickup tasks yet.</p>
                )}
              </>
            )}
          </div>
        </div>
      ) : null}

      {verifyTarget ? (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true" aria-label="Review volunteer verification">
          <div className="modal-card" style={{ maxWidth: 460 }}>
            <h3 className="text-lg font-bold text-slate-900 m-0">Review identity verification</h3>
            <p className="text-sm text-slate-500 mt-1">{verifyTarget.name} · {verifyTarget.phone}</p>
            <p className="text-xs text-slate-500 m-0">
              {verifyTarget.dispatch?.identityStatus === 'PENDING'
                ? 'This volunteer submitted identity details and is waiting for a decision.'
                : 'Changing the decision immediately affects whether this volunteer can go online.'}
            </p>
            <div className="space-y-3 mt-4">
              <div>
                <label className="field-label" htmlFor="adminVerifyStatus">Decision</label>
                <select id="adminVerifyStatus" className="select" value={verifyForm.status} onChange={(e) => setVerifyForm((f) => ({ ...f, status: e.target.value }))}>
                  <option value="VERIFIED">Verify identity and phone</option>
                  <option value="REJECTED">Reject verification</option>
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="adminVerifyNote">Note (required for rejection)</label>
                <textarea id="adminVerifyNote" className="textarea" value={verifyForm.note} onChange={(e) => setVerifyForm((f) => ({ ...f, note: e.target.value }))} maxLength={500} />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-4">
              <button type="button" className="btn btn-outline" onClick={() => setVerifyTarget(null)} disabled={verifyBusy}>Cancel</button>
              <button
                type="button"
                className={`btn ${verifyForm.status === 'VERIFIED' ? 'btn-primary' : 'btn-danger'}`}
                onClick={submitVerify}
                disabled={verifyBusy || (verifyForm.status === 'REJECTED' && !verifyForm.note.trim())}
              >
                {verifyBusy ? 'Saving…' : 'Save decision'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {action ? (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" style={{ maxWidth: 440 }}>
            <h3 className="text-lg font-bold text-slate-900 m-0">{action.value ? 'Activate this volunteer?' : 'Suspend this volunteer?'}</h3>
            <p className="text-sm text-slate-600 mt-1">
              {action.volunteer.name} {action.value ? 'will be able to accept pickup tasks again.' : 'cannot log in or accept new tasks while suspended.'}
            </p>
            <div className="flex justify-end gap-2 mt-5">
              <button type="button" className="btn btn-outline" onClick={() => setAction(null)} disabled={busy}>Cancel</button>
              <button type="button" className={`btn ${action.value ? 'btn-primary' : 'btn-danger'}`} onClick={runAction} disabled={busy}>
                {busy ? 'Working…' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
