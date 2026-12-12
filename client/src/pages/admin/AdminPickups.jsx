import { useCallback, useEffect, useState } from 'react';
import { Truck, Eye, X } from 'lucide-react';
import Pagination from '../../components/Pagination';
import DataTable from '../../components/admin/DataTable';
import SearchFilter from '../../components/admin/SearchFilter';
import { adminApi } from '../../services/adminApi';
import { getApiErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { formatDateTime, statusMeta } from '../../utils/format';

const STATUS_OPTIONS = [
  ['', 'All pickup statuses'],
  ['OPEN', 'Waiting for assignment'],
  ['ASSIGNED', 'Assigned'],
  ['COLLECTED', 'Food collected'],
  ['DELIVERED', 'Delivered'],
  ['CONFIRMED', 'Confirmed'],
  ['CANCELLED', 'Cancelled'],
];

/** Pickup Management: assignment, schedule and progress for every task. */
export default function AdminPickups() {
  const toast = useToast();
  const [pickups, setPickups] = useState([]);
  const [statusCounts, setStatusCounts] = useState({});
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({ status: '', page: 1 });
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => setFilters((f) => ({ ...f, search, page: 1 })), 400);
    return () => clearTimeout(id);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query = { page: filters.page, limit: 15 };
      ['status', 'search'].forEach((key) => {
        if (filters[key]) query[key] = filters[key];
      });
      const res = await adminApi.pickups(query);
      setPickups(res.data.pickups);
      setStatusCounts(res.data.statusCounts || {});
      setPagination(res.data.pagination);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load pickups.'));
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  const update = (patch) => setFilters((f) => ({ ...f, ...patch, page: 'page' in patch ? patch.page : 1 }));

  const openDetail = async (pickup) => {
    setDetail({ pickup });
    setDetailLoading(true);
    try {
      const res = await adminApi.pickup(pickup._id);
      setDetail({ pickup: res.data.pickup });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not load the pickup details.'));
    } finally {
      setDetailLoading(false);
    }
  };

  const columns = [
    {
      key: 'donation',
      header: 'Donation',
      render: (p) => (
        <div>
          <p className="font-semibold text-slate-800 m-0">{p.donationId?.foodName || '—'}</p>
          <p className="text-xs text-slate-500 m-0">{p.donationId?.category} · {p.donationId?.quantity} {p.donationId?.unit}</p>
        </div>
      ),
    },
    {
      key: 'ngo',
      header: 'NGO',
      render: (p) => <span className="text-sm">{p.ngoId?.organizationName || p.ngoId?.name || '—'}</span>,
    },
    {
      key: 'volunteer',
      header: 'Volunteer',
      render: (p) => <span className="text-sm">{p.volunteerId?.name || 'Not assigned'}</span>,
    },
    {
      key: 'locations',
      header: 'Pickup → delivery',
      render: (p) => (
        <div className="text-xs text-slate-600">
          <p className="m-0">{p.pickupAddress}</p>
          <p className="m-0 text-slate-400">→ {p.deliveryAddress}</p>
        </div>
      ),
    },
    {
      key: 'schedule',
      header: 'Schedule',
      render: (p) => <span className="text-sm text-slate-500">{formatDateTime(p.scheduledPickupTime || p.assignmentDate)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (p) => <span className={`badge ${statusMeta(p.status, 'pickup').badge}`}>{statusMeta(p.status, 'pickup').label}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (p) => (
        <button type="button" className="btn btn-xs btn-outline" onClick={() => openDetail(p)}><Eye size={13} /> View</button>
      ),
    },
  ];

  const shown = detail?.pickup;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900 m-0">Pickup Management</h1>
        <p className="text-sm text-slate-500 m-0">Monitor every pickup request, the assigned volunteer and the delivery progress.</p>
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
        placeholder="Search by food name or city…"
        filters={[{ label: 'Status', value: filters.status, onChange: (v) => update({ status: v }), options: STATUS_OPTIONS }]}
        onClear={() => {
          setSearch('');
          update({ status: '' });
        }}
        hasActiveFilters={Boolean(search || filters.status)}
      />

      <DataTable
        columns={columns}
        rows={pickups}
        loading={loading}
        error={error}
        onRetry={load}
        emptyIcon={<Truck size={28} />}
        emptyTitle="No pickup tasks match these filters"
        loadingLabel="Loading pickup tasks…"
      />

      <Pagination pagination={pagination} onChange={(page) => update({ page })} />

      {detail ? (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true" aria-label="Pickup details">
          <div className="modal-card" style={{ maxWidth: 640 }}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900 m-0">{shown?.donationId?.foodName || 'Pickup task'}</h3>
                <p className="text-sm text-slate-500 m-0">{statusMeta(shown?.status, 'pickup').label}</p>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDetail(null)} aria-label="Close"><X size={16} /></button>
            </div>

            {detailLoading ? (
              <p className="text-sm text-slate-500 mt-4">Loading pickup details…</p>
            ) : (
              <dl className="grid gap-3 sm:grid-cols-2 mt-4 text-sm">
                <Field label="Donation" value={shown?.donationId?.foodName || '—'} />
                <Field label="Quantity" value={shown?.donationId ? `${shown.donationId.quantity} ${shown.donationId.unit}` : '—'} />
                <Field label="NGO" value={shown?.ngoId?.organizationName || shown?.ngoId?.name || '—'} />
                <Field label="NGO phone" value={shown?.ngoId?.phone || '—'} />
                <Field label="Volunteer" value={shown?.volunteerId?.name || 'Not assigned'} />
                <Field label="Volunteer phone" value={shown?.volunteerId?.phone || '—'} />
                <Field label="Pickup address" value={shown?.pickupAddress} />
                <Field label="Delivery address" value={shown?.deliveryAddress} />
                <Field label="Scheduled" value={formatDateTime(shown?.scheduledPickupTime)} />
                <Field label="Assigned" value={formatDateTime(shown?.assignmentDate)} />
                <Field label="Collected" value={formatDateTime(shown?.collectedAt)} />
                <Field label="Delivered" value={formatDateTime(shown?.deliveredAt)} />
                <Field label="Confirmed" value={formatDateTime(shown?.confirmedAt)} />
                <Field label="Notes" value={shown?.notes || '—'} />
                <Field label="Delivery notes" value={shown?.deliveryNotes || '—'} />
              </dl>
            )}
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
