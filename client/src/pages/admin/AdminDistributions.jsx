import { useCallback, useEffect, useState } from 'react';
import { PackageCheck, Eye, X } from 'lucide-react';
import Pagination from '../../components/Pagination';
import StatCard from '../../components/StatCard';
import DataTable from '../../components/admin/DataTable';
import SearchFilter from '../../components/admin/SearchFilter';
import { adminApi } from '../../services/adminApi';
import { getApiErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { formatDateTime, statusMeta } from '../../utils/format';

const STATUS_OPTIONS = [
  ['', 'All distribution records'],
  ['DELIVERED', 'Delivered (awaiting NGO confirmation)'],
  ['CONFIRMED', 'Distribution confirmed'],
];

/**
 * Distribution Management: food delivered to NGOs and confirmed distributions.
 * Beneficiary personal data is never shown; only aggregate counts appear.
 */
export default function AdminDistributions() {
  const toast = useToast();
  const [distributions, setDistributions] = useState([]);
  const [summary, setSummary] = useState({ totalRecords: 0, beneficiaries: 0 });
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({ status: '', from: '', to: '', page: 1 });
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query = { page: filters.page, limit: 15 };
      ['status', 'from', 'to'].forEach((key) => {
        if (filters[key]) query[key] = filters[key];
      });
      const res = await adminApi.distributions(query);
      setDistributions(res.data.distributions);
      setSummary(res.data.summary);
      setPagination(res.data.pagination);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load distribution records.'));
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  const update = (patch) => setFilters((f) => ({ ...f, ...patch, page: 'page' in patch ? patch.page : 1 }));

  const openDetail = async (row) => {
    setDetail({ distribution: row });
    setDetailLoading(true);
    try {
      const res = await adminApi.distribution(row._id);
      setDetail({ distribution: res.data.distribution });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not load the distribution details.'));
    } finally {
      setDetailLoading(false);
    }
  };

  const columns = [
    {
      key: 'donation',
      header: 'Food',
      render: (d) => (
        <div>
          <p className="font-semibold text-slate-800 m-0">{d.donationId?.foodName || '—'}</p>
          <p className="text-xs text-slate-500 m-0">{d.donationId?.category} · {d.donationId?.city}</p>
        </div>
      ),
    },
    {
      key: 'ngo',
      header: 'NGO',
      render: (d) => <span className="text-sm">{d.ngoId?.organizationName || d.ngoId?.name || '—'}</span>,
    },
    {
      key: 'quantities',
      header: 'Received / distributed',
      render: (d) => (
        <span className="text-sm">
          {d.quantityReceived ?? '—'} / <strong>{d.quantityDistributed ?? '—'}</strong>
          <span className="text-slate-400"> {d.donationId?.unit || d.distributedUnit || ''}</span>
          {d.remainingQuantity != null ? <span className="text-slate-500"> · {d.remainingQuantity} left</span> : null}
        </span>
      ),
    },
    {
      key: 'beneficiaries',
      header: 'Beneficiaries',
      render: (d) => <span className="text-sm">{d.beneficiariesServed ?? '—'}</span>,
    },
    {
      key: 'deliveredAt',
      header: 'Delivered',
      render: (d) => <span className="text-sm text-slate-500">{formatDateTime(d.deliveredAt)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (d) => <span className={`badge ${statusMeta(d.status, 'pickup').badge}`}>{statusMeta(d.status, 'pickup').label}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (d) => <button type="button" className="btn btn-xs btn-outline" onClick={() => openDetail(d)}><Eye size={13} /> View</button>,
    },
  ];

  const shown = detail?.distribution;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900 m-0">Distribution Management</h1>
        <p className="text-sm text-slate-500 m-0">Food delivered to NGOs and confirmed distributions. NGOs record the details.</p>
      </div>

      <div className="admin-kpi-grid">
        <StatCard icon={PackageCheck} label="Distribution records" value={summary.totalRecords} tone="green" />
        <StatCard icon={PackageCheck} label="Beneficiaries served" value={summary.beneficiaries} tone="blue" hint="From NGO-reported counts" />
      </div>

      <SearchFilter
        search={filters.from}
        onSearchChange={(v) => update({ from: v })}
        placeholder="From date (YYYY-MM-DD) — use the picker below for accuracy"
        filters={[{ label: 'Status', value: filters.status, onChange: (v) => update({ status: v }), options: STATUS_OPTIONS }]}
        onClear={() => update({ status: '', from: '', to: '' })}
        hasActiveFilters={Boolean(filters.status || filters.from || filters.to)}
      >
        <div className="grid gap-3 sm:grid-cols-3 items-end">
          <div>
            <label className="field-label" htmlFor="distFrom">Delivered from</label>
            <input id="distFrom" type="date" className="input" value={filters.from} onChange={(e) => update({ from: e.target.value })} />
          </div>
          <div>
            <label className="field-label" htmlFor="distTo">Delivered to</label>
            <input id="distTo" type="date" className="input" value={filters.to} onChange={(e) => update({ to: e.target.value })} />
          </div>
        </div>
      </SearchFilter>

      <DataTable
        columns={columns}
        rows={distributions}
        loading={loading}
        error={error}
        onRetry={load}
        emptyIcon={<PackageCheck size={28} />}
        emptyTitle="No distribution records yet"
        emptyDescription="Records appear after a volunteer delivers food and the NGO confirms the distribution."
        loadingLabel="Loading distribution records…"
      />

      <Pagination pagination={pagination} onChange={(page) => update({ page })} />

      <div className="alert alert-info">
        <p className="text-sm m-0">
          Beneficiary names and contact details are not stored or shown. Only the aggregate number served is displayed.
        </p>
      </div>

      {detail ? (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true" aria-label="Distribution details">
          <div className="modal-card" style={{ maxWidth: 620 }}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900 m-0">{shown?.donationId?.foodName || 'Distribution record'}</h3>
                <p className="text-sm text-slate-500 m-0">{statusMeta(shown?.status, 'pickup').label}</p>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDetail(null)} aria-label="Close"><X size={16} /></button>
            </div>

            {detailLoading ? (
              <p className="text-sm text-slate-500 mt-4">Loading distribution details…</p>
            ) : (
              <dl className="grid gap-3 sm:grid-cols-2 mt-4 text-sm">
                <Field label="Food" value={shown?.donationId?.foodName || '—'} />
                <Field label="Listed quantity" value={shown?.donationId ? `${shown.donationId.quantity} ${shown.donationId.unit}` : '—'} />
                <Field label="Quantity received" value={shown?.distributedQuantity != null ? `${shown.distributedQuantity} ${shown.distributedUnit || ''}` : 'Not recorded'} />
                <Field label="Beneficiaries served" value={shown?.beneficiariesServed ?? 'Not recorded'} />
                <Field label="NGO" value={shown?.ngoId?.organizationName || shown?.ngoId?.name || '—'} />
                <Field label="NGO city" value={shown?.ngoId?.city || '—'} />
                <Field label="Volunteer" value={shown?.volunteerId?.name || '—'} />
                <Field label="Delivered at" value={formatDateTime(shown?.deliveredAt)} />
                <Field label="Distribution confirmed" value={formatDateTime(shown?.distributedAt || shown?.confirmedAt)} />
                <Field label="Distribution note" value={shown?.distributionNote || '—'} />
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
