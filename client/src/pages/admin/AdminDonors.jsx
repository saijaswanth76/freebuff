import { useCallback, useEffect, useState } from 'react';
import { HandHeart, UserCheck, UserX } from 'lucide-react';
import Pagination from '../../components/Pagination';
import ConfirmDialog from '../../components/ConfirmDialog';
import DataTable from '../../components/admin/DataTable';
import SearchFilter from '../../components/admin/SearchFilter';
import { adminApi } from '../../services/adminApi';
import { getApiErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { formatDate } from '../../utils/format';

/** Donor Management: profile, donation totals and account status per donor. */
export default function AdminDonors() {
  const toast = useToast();
  const [donors, setDonors] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({ city: '', isActive: '', page: 1 });
  const [action, setAction] = useState(null);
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
      ['city', 'isActive', 'search'].forEach((key) => {
        if (filters[key]) query[key] = filters[key];
      });
      const res = await adminApi.donors(query);
      setDonors(res.data.donors);
      setPagination(res.data.pagination);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load donors.'));
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  const update = (patch) => setFilters((f) => ({ ...f, ...patch, page: 'page' in patch ? patch.page : 1 }));

  const runAction = async () => {
    if (!action || busy) return;
    setBusy(true);
    try {
      await adminApi.setUserStatus(action.donor._id, action.value);
      toast.success(`${action.donor.name} ${action.value ? 'activated' : 'deactivated'}.`);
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
      key: 'donor',
      header: 'Donor',
      render: (d) => (
        <div>
          <p className="font-semibold text-slate-800 m-0">{d.name}</p>
          <p className="text-xs text-slate-500 m-0">{d.email}</p>
          {d.organizationName ? <p className="text-xs text-slate-400 m-0">{d.organizationName}</p> : null}
        </div>
      ),
    },
    { key: 'phone', header: 'Phone', render: (d) => <span className="text-sm">{d.phone}</span> },
    { key: 'address', header: 'Address', render: (d) => <span className="text-sm">{d.address || d.city || '—'}</span> },
    { key: 'donorCategory', header: 'Type', render: (d) => <span className="text-sm">{d.donorCategory || '—'}</span> },
    { key: 'createdAt', header: 'Registered', render: (d) => <span className="text-sm text-slate-500">{formatDate(d.createdAt)}</span> },
    {
      key: 'totals',
      header: 'Donations',
      render: (d) => (
        <div className="text-sm">
          <span className="font-semibold text-slate-800">{d.totalDonations}</span> total
          <span className="text-slate-500"> · {d.completedDonations} completed · {d.pendingDonations} open</span>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Account',
      render: (d) => (
        <span className={`badge ${d.isActive ? 'badge-success' : 'badge-cancelled'}`}>{d.isActive ? 'ACTIVE' : 'DEACTIVATED'}</span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (d) => (
        <button
          type="button"
          className={`btn btn-xs ${d.isActive ? 'btn-outline' : 'btn-primary'}`}
          onClick={() => setAction({ donor: d, value: !d.isActive })}
        >
          {d.isActive ? <UserX size={13} /> : <UserCheck size={13} />}
          {d.isActive ? 'Deactivate' : 'Activate'}
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900 m-0">Donor Management</h1>
        <p className="text-sm text-slate-500 m-0">Every food donor, with their donation history and account status.</p>
      </div>

      <SearchFilter
        search={search}
        onSearchChange={setSearch}
        placeholder="Search donors by name, email, phone or organisation…"
        filters={[
          { label: 'City', value: filters.city, onChange: (v) => update({ city: v }), options: [['', 'All cities'], ['Chennai', 'Chennai'], ['Coimbatore', 'Coimbatore'], ['Madurai', 'Madurai'], ['Salem', 'Salem'], ['Tiruchirappalli', 'Tiruchirappalli']] },
          { label: 'Account status', value: filters.isActive, onChange: (v) => update({ isActive: v }), options: [['', 'Any status'], ['true', 'Active'], ['false', 'Deactivated']] },
        ]}
        onClear={() => {
          setSearch('');
          update({ city: '', isActive: '' });
        }}
        hasActiveFilters={Boolean(search || filters.city || filters.isActive)}
      >
        <input
          className="input"
          placeholder="Filter by city (free text)"
          value={filters.city}
          onChange={(e) => update({ city: e.target.value })}
          aria-label="City filter"
        />
      </SearchFilter>

      <DataTable
        columns={columns}
        rows={donors}
        loading={loading}
        error={error}
        onRetry={load}
        emptyIcon={<HandHeart size={28} />}
        emptyTitle="No donors match these filters"
        loadingLabel="Loading donors…"
      />

      <Pagination pagination={pagination} onChange={(page) => update({ page })} />

      <ConfirmDialog
        open={Boolean(action)}
        title={action?.value ? 'Activate this donor?' : 'Deactivate this donor?'}
        message={`${action?.donor?.name || ''} ${action?.value ? 'will be able to log in and donate again.' : 'will be blocked from logging in. Their donation records are kept.'}`}
        confirmLabel="Confirm"
        danger={!action?.value}
        busy={busy}
        onConfirm={runAction}
        onCancel={() => setAction(null)}
      />
    </div>
  );
}
