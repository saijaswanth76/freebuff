import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Users, Eye, Pencil, UserCheck, UserX, Trash2, X } from 'lucide-react';
import Pagination from '../../components/Pagination';
import ConfirmDialog from '../../components/ConfirmDialog';
import DataTable from '../../components/admin/DataTable';
import SearchFilter from '../../components/admin/SearchFilter';
import { adminApi } from '../../services/adminApi';
import { getApiErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { formatDate, ROLE_LABELS } from '../../utils/format';

const ROLE_OPTIONS = [
  ['', 'All roles'],
  ['DONOR', 'Food donors'],
  ['NGO', 'NGOs'],
  ['VOLUNTEER', 'Volunteers'],
  ['ADMIN', 'Administrators'],
];
const STATUS_OPTIONS = [
  ['', 'Any account status'],
  ['true', 'Active'],
  ['false', 'Deactivated'],
];
const VERIFY_OPTIONS = [
  ['', 'Any verification'],
  ['PENDING', 'Pending'],
  ['VERIFIED', 'Verified'],
  ['REJECTED', 'Rejected'],
  ['SUSPENDED', 'Suspended'],
];

const emptyEdit = { name: '', email: '', phone: '', city: '', address: '', organizationName: '' };

/** User Management: search, filter, inspect, edit, activate, deactivate, delete. */
export default function AdminUsers() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();

  const [users, setUsers] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState(params.get('search') || '');
  const [filters, setFilters] = useState({
    role: '',
    isActive: '',
    verificationStatus: params.get('status') || '',
    page: 1,
  });

  const [detail, setDetail] = useState(null); // { user, activity }
  const [detailLoading, setDetailLoading] = useState(false);
  const [edit, setEdit] = useState(null); // { user, form }
  const [action, setAction] = useState(null); // { type: 'status'|'delete', user, value }
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const term = params.get('search') || '';
    if (term) setSearch(term);
  }, [params]);

  useEffect(() => {
    const id = setTimeout(() => setFilters((f) => ({ ...f, search, page: 1 })), 400);
    return () => clearTimeout(id);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query = { page: filters.page, limit: 15 };
      ['role', 'isActive', 'verificationStatus', 'search'].forEach((key) => {
        if (filters[key]) query[key] = filters[key];
      });
      const res = await adminApi.users(query);
      setUsers(res.data.users);
      setPagination(res.data.pagination);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load users.'));
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  const update = (patch) => setFilters((f) => ({ ...f, ...patch, page: 'page' in patch ? patch.page : 1 }));

  const openDetail = async (user) => {
    setDetailLoading(true);
    setDetail({ user, activity: null });
    try {
      const res = await adminApi.user(user._id);
      setDetail({ user: res.data.user, activity: res.data.activity });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not load the user profile.'));
      setDetail({ user, activity: null });
    } finally {
      setDetailLoading(false);
    }
  };

  const saveEdit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await adminApi.updateUser(edit.user._id, edit.form);
      toast.success('User details updated.');
      setEdit(null);
      load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not update the user.'));
    } finally {
      setBusy(false);
    }
  };

  const runAction = async () => {
    if (!action || busy) return;
    setBusy(true);
    try {
      if (action.type === 'status') {
        await adminApi.setUserStatus(action.user._id, action.value);
        toast.success(`${action.user.name} ${action.value ? 'activated' : 'deactivated'}.`);
      } else {
        await adminApi.deleteUser(action.user._id);
        toast.success(`${action.user.name} deleted.`);
      }
      setAction(null);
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
      key: 'user',
      header: 'User',
      render: (u) => (
        <div>
          <p className="font-semibold text-slate-800 m-0">{u.name}</p>
          <p className="text-xs text-slate-500 m-0">{u.email}</p>
          <p className="text-xs text-slate-400 m-0">ID: {u._id.slice(-8)}</p>
        </div>
      ),
    },
    { key: 'phone', header: 'Phone', render: (u) => <span className="text-sm">{u.phone || '—'}</span> },
    { key: 'role', header: 'Role', render: (u) => <span className="text-sm">{ROLE_LABELS[u.role] || u.role}</span> },
    { key: 'city', header: 'City', render: (u) => <span className="text-sm">{u.city}</span> },
    { key: 'createdAt', header: 'Joined', render: (u) => <span className="text-sm text-slate-500">{formatDate(u.createdAt)}</span> },
    {
      key: 'verification',
      header: 'Verification',
      render: (u) => (
        <span
          className={`badge ${
            u.verificationStatus === 'VERIFIED'
              ? 'badge-success'
              : u.verificationStatus === 'REJECTED'
                ? 'badge-danger'
                : u.verificationStatus === 'PENDING'
                  ? 'badge-warning'
                  : 'badge-neutral'
          }`}
        >
          {u.verificationStatus}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Account',
      render: (u) => (
        <span className={`badge ${u.isActive ? 'badge-success' : 'badge-cancelled'}`}>{u.isActive ? 'ACTIVE' : 'DEACTIVATED'}</span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (u) => (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="btn btn-xs btn-outline" onClick={() => openDetail(u)} title="View profile">
            <Eye size={13} /> View
          </button>
          <button
            type="button"
            className="btn btn-xs btn-outline"
            onClick={() => {
              setEdit({ user: u, form: { ...emptyEdit, ...pickFields(u) } });
            }}
            title="Edit details"
          >
            <Pencil size={13} /> Edit
          </button>
          <button
            type="button"
            className={`btn btn-xs ${u.isActive ? 'btn-outline' : 'btn-primary'}`}
            onClick={() => setAction({ type: 'status', user: u, value: !u.isActive })}
            title={u.isActive ? 'Deactivate account' : 'Activate account'}
          >
            {u.isActive ? <UserX size={13} /> : <UserCheck size={13} />}
            {u.isActive ? 'Deactivate' : 'Activate'}
          </button>
          <button type="button" className="btn btn-xs btn-danger" onClick={() => setAction({ type: 'delete', user: u })} title="Delete user">
            <Trash2 size={13} />
          </button>
        </div>
      ),
    },
  ];

  const hasFilters = Boolean(search || filters.role || filters.isActive || filters.verificationStatus);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900 m-0">User Management</h1>
        <p className="text-sm text-slate-500 m-0">View, edit, activate, deactivate and remove platform accounts. Passwords are never shown.</p>
      </div>

      <SearchFilter
        search={search}
        onSearchChange={setSearch}
        placeholder="Search by name, email, phone, organisation or city…"
        filters={[
          { label: 'Role', value: filters.role, onChange: (v) => update({ role: v }), options: ROLE_OPTIONS },
          { label: 'Account status', value: filters.isActive, onChange: (v) => update({ isActive: v }), options: STATUS_OPTIONS },
          {
            label: 'Verification',
            value: filters.verificationStatus,
            onChange: (v) => {
              update({ verificationStatus: v });
              const next = new URLSearchParams(params);
              if (v) next.set('status', v);
              else next.delete('status');
              setParams(next, { replace: true });
            },
            options: VERIFY_OPTIONS,
          },
        ]}
        onClear={() => {
          setSearch('');
          update({ role: '', isActive: '', verificationStatus: '' });
        }}
        hasActiveFilters={hasFilters}
      />

      <DataTable
        columns={columns}
        rows={users}
        loading={loading}
        error={error}
        onRetry={load}
        emptyIcon={<Users size={28} />}
        emptyTitle="No users match these filters"
        emptyDescription="Clear the search or change the role filter."
        loadingLabel="Loading users…"
      />

      <Pagination pagination={pagination} onChange={(page) => update({ page })} />

      {/* View profile */}
      {detail ? (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true" aria-label="User profile">
          <div className="modal-card" style={{ maxWidth: 640 }}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900 m-0">{detail.user.name}</h3>
                <p className="text-sm text-slate-500 m-0">{ROLE_LABELS[detail.user.role] || detail.user.role}</p>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDetail(null)} aria-label="Close">
                <X size={16} />
              </button>
            </div>

            {detailLoading ? (
              <p className="text-sm text-slate-500 mt-4">Loading profile…</p>
            ) : (
              <>
                <dl className="grid gap-3 sm:grid-cols-2 mt-4 text-sm">
                  <Field label="Email" value={detail.user.email} />
                  <Field label="Phone" value={detail.user.phone} />
                  <Field label="City" value={detail.user.city} />
                  <Field label="Address" value={detail.user.address || '—'} />
                  <Field label="Organisation" value={detail.user.organizationName || '—'} />
                  <Field label="Registered" value={formatDate(detail.user.createdAt)} />
                  <Field label="Verification" value={detail.user.verificationStatus} />
                  <Field label="Account" value={detail.user.isActive ? 'Active' : 'Deactivated'} />
                </dl>

                <div className="grid gap-3 sm:grid-cols-3 mt-5">
                  <MiniStat label="Donations made" value={detail.activity?.donations ?? 0} />
                  <MiniStat label="Donations accepted" value={detail.activity?.accepted ?? 0} />
                  <MiniStat label="Pickup tasks" value={detail.activity?.pickups ?? 0} />
                </div>

                <h4 className="text-sm font-bold text-slate-800 mt-5 mb-2">Recent activity</h4>
                {detail.activity?.recentActions?.length ? (
                  <ul className="space-y-1.5 m-0 p-0 list-none">
                    {detail.activity.recentActions.map((h) => (
                      <li key={h._id} className="text-sm text-slate-600">
                        {h.donationId?.foodName || 'Donation'} · {h.previousStatus || '—'} → {h.newStatus}
                        <span className="text-slate-400"> · {formatDate(h.timestamp)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-slate-500 m-0">No recorded status changes by this user.</p>
                )}
              </>
            )}
          </div>
        </div>
      ) : null}

      {/* Edit */}
      {edit ? (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true" aria-label="Edit user">
          <form className="modal-card" style={{ maxWidth: 560 }} onSubmit={saveEdit}>
            <h3 className="text-lg font-bold text-slate-900 m-0">Edit {edit.user.name}</h3>
            <p className="text-sm text-slate-500 mt-1">Only contact details can be changed here. The email must stay unique.</p>
            <div className="grid gap-3 sm:grid-cols-2 mt-4">
              {[
                ['name', 'Full name'],
                ['email', 'Email address'],
                ['phone', 'Phone'],
                ['city', 'City'],
                ['address', 'Address'],
                ['organizationName', 'Organisation'],
              ].map(([field, label]) => (
                <div key={field}>
                  <label className="field-label" htmlFor={`edit-${field}`}>{label}</label>
                  <input
                    id={`edit-${field}`}
                    className="input"
                    value={edit.form[field] || ''}
                    onChange={(e) => setEdit({ ...edit, form: { ...edit.form, [field]: e.target.value } })}
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button type="button" className="btn btn-outline" onClick={() => setEdit(null)} disabled={busy}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
            </div>
          </form>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(action)}
        title={action?.type === 'delete' ? 'Delete this user?' : action?.value ? 'Activate this account?' : 'Deactivate this account?'}
        message={
          action?.type === 'delete'
            ? `${action.user.name} (${action.user.email}) will be removed permanently. Accounts with donations or pickups are protected and must be deactivated instead.`
            : `${action?.user?.name} (${action?.user?.email}) ${action?.value ? 'will be able to log in again.' : 'will be blocked from logging in immediately. Existing records are kept.'}`
        }
        confirmLabel={action?.type === 'delete' ? 'Delete user' : 'Confirm'}
        busy={busy}
        onConfirm={runAction}
        onCancel={() => setAction(null)}
      />
    </div>
  );
}

const pickFields = (u) => ({
  name: u.name || '',
  email: u.email || '',
  phone: u.phone || '',
  city: u.city || '',
  address: u.address || '',
  organizationName: u.organizationName || '',
});

function Field({ label, value }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className="m-0 text-slate-700 break-words">{value}</dd>
    </div>
  );
}

function MiniStat({ label, value }) {
  return (
    <div className="rounded-xl bg-emerald-50 border border-emerald-100 px-3 py-2">
      <p className="text-xs text-emerald-700 m-0">{label}</p>
      <p className="text-lg font-extrabold text-emerald-800 m-0">{value}</p>
    </div>
  );
}
