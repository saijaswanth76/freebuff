import { useCallback, useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
  LineChart,
  Line,
  CartesianGrid,
} from 'recharts';
import { FileBarChart2, CalendarRange, Percent, PackageCheck, Download, Handshake, Bike } from 'lucide-react';
import StatCard from '../../components/StatCard';
import { LoadingBlock, ErrorNotice, Spinner } from '../../components/ui';
import { adminApi, toCsv, downloadCsv } from '../../services/adminApi';
import { getApiErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';

const STATUS_COLORS = {
  AVAILABLE: '#16a34a',
  ACCEPTED: '#0d6efd',
  PICKUP_ASSIGNED: '#f59f00',
  COLLECTED: '#0958d9',
  DISTRIBUTED: '#7048e8',
  COMPLETED: '#0f5132',
  CANCELLED: '#dc3545',
  REJECTED: '#6c757d',
};
const TOOLTIP = { contentStyle: { borderRadius: 10, border: '1px solid #e6ebf1', fontSize: 13 } };

/** Reports & Analytics: date-range summaries, charts and CSV export from MongoDB. */
export default function AdminReports() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState('');
  const [range, setRange] = useState({ from: '', to: '' });

  const load = useCallback(async (nextRange = range) => {
    setBusy(true);
    setError('');
    try {
      const params = {};
      if (nextRange.from) params.from = nextRange.from;
      if (nextRange.to) params.to = nextRange.to;
      const res = await adminApi.reports(params);
      setData(res.data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the report.'));
    } finally {
      setLoading(false);
      setBusy(false);
    }
  }, [range]);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const exportDonations = async () => {
    setExporting('donations');
    try {
      const params = {};
      if (range.from) params.from = range.from;
      if (range.to) params.to = range.to;
      const res = await adminApi.donationReport(params);
      if (!res.data.rows.length) {
        toast.info('There are no donations in this range to export.');
        return;
      }
      const csv = toCsv(res.data.rows, [
        { label: 'Donation ID', key: 'id' },
        { label: 'Food', key: 'foodName' },
        { label: 'Category', key: 'category' },
        { label: 'Quantity', key: 'quantity' },
        { label: 'Unit', key: 'unit' },
        { label: 'City', key: 'city' },
        { label: 'Status', key: 'status' },
        { label: 'Verification', key: 'verificationStatus' },
        { label: 'Donor', key: 'donor' },
        { label: 'NGO', key: 'ngo' },
        { label: 'Created', value: (r) => (r.createdAt ? new Date(r.createdAt).toISOString() : '') },
        { label: 'Safe until', value: (r) => (r.deadline ? new Date(r.deadline).toISOString() : '') },
      ]);
      downloadCsv(`donation-report-${range.from || 'all'}-${range.to || 'all'}.csv`, csv);
      toast.success('Donation report downloaded.');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not export the report.'));
    } finally {
      setExporting('');
    }
  };

  const exportDistributions = async () => {
    setExporting('distributions');
    try {
      const params = {};
      if (range.from) params.from = range.from;
      if (range.to) params.to = range.to;
      const res = await adminApi.distributionReport(params);
      if (!res.data.rows.length) {
        toast.info('There are no distribution records in this range to export.');
        return;
      }
      const csv = toCsv(res.data.rows, [
        { label: 'Record ID', key: 'id' },
        { label: 'Food', key: 'foodName' },
        { label: 'Quantity', key: 'quantity' },
        { label: 'Unit', key: 'unit' },
        { label: 'NGO', key: 'ngo' },
        { label: 'NGO city', key: 'city' },
        { label: 'Beneficiaries', key: 'beneficiaries' },
        { label: 'Status', key: 'status' },
        { label: 'Delivered', value: (r) => (r.deliveredAt ? new Date(r.deliveredAt).toISOString() : '') },
        { label: 'Note', key: 'note' },
      ]);
      downloadCsv(`distribution-report-${range.from || 'all'}-${range.to || 'all'}.csv`, csv);
      toast.success('Distribution report downloaded.');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not export the report.'));
    } finally {
      setExporting('');
    }
  };

  if (loading) return <LoadingBlock label="Calculating reports from the database…" />;
  if (error) return <ErrorNotice message={error} onRetry={() => load()} />;

  const summary = data.summary;
  const monthly = data.donationsByMonth.map((r) => ({ month: r.month, Donations: r.value }));
  const userMonth = data.usersByMonth.map((r) => ({ month: r.month, Registrations: r.value }));
  const daily = (data.dailyDonations || []).slice(-14).map((r) => ({ date: r.date.slice(5), Donations: r.count, Completed: r.completed }));
  const distributions = (data.distributionsByDay || []).slice(-14).map((r) => ({ date: r.date.slice(5), Deliveries: r.count }));
  const pieData = data.donationsByStatus
    .filter((r) => r.count > 0)
    .map((r) => ({ name: r.status, value: r.count, fill: STATUS_COLORS[r.status] || '#94a3b8' }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 m-0">Reports &amp; Analytics</h1>
          <p className="text-sm text-slate-500 m-0">All figures are aggregated from live MongoDB records.</p>
        </div>
        <span className="flex items-center gap-2">
          <FileBarChart2 size={18} className="text-emerald-700" />
          {busy ? <Spinner small label="Refreshing…" /> : <span className="badge badge-neutral">Live data</span>}
        </span>
      </div>

      {/* Range + exports */}
      <div className="admin-panel">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="field-label" htmlFor="repFrom"><span className="inline-flex items-center gap-1"><CalendarRange size={13} /> From</span></label>
            <input id="repFrom" type="date" className="input" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} />
          </div>
          <div>
            <label className="field-label" htmlFor="repTo">To</label>
            <input id="repTo" type="date" className="input" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} />
          </div>
          <button type="button" className="btn btn-primary" onClick={() => load(range)} disabled={busy}>Apply range</button>
          <button
            type="button"
            className="btn btn-outline"
            disabled={busy || (!range.from && !range.to)}
            onClick={() => {
              const cleared = { from: '', to: '' };
              setRange(cleared);
              load(cleared);
            }}
          >
            All time
          </button>
          <div className="flex flex-wrap gap-2 sm:ml-auto">
            <button type="button" className="btn btn-outline" onClick={exportDonations} disabled={exporting !== ''}>
              <Download size={15} /> {exporting === 'donations' ? 'Preparing…' : 'Donation report (CSV)'}
            </button>
            <button type="button" className="btn btn-outline" onClick={exportDistributions} disabled={exporting !== ''}>
              <Download size={15} /> {exporting === 'distributions' ? 'Preparing…' : 'Distribution report (CSV)'}
            </button>
          </div>
        </div>
        {data.filters.from || data.filters.to ? (
          <p className="text-xs text-slate-500 mt-2 mb-0">
            Showing records from {data.filters.from ? new Date(data.filters.from).toLocaleDateString() : 'the beginning'} to{' '}
            {data.filters.to ? new Date(data.filters.to).toLocaleDateString() : 'today'} — monthly charts always show the last six months.
          </p>
        ) : null}
        <p className="text-xs text-slate-400 mt-1 mb-0">Tip: use your browser print dialogue to save any report as PDF.</p>
      </div>

      {/* KPIs */}
      <div className="admin-kpi-grid">
        <StatCard icon={PackageCheck} label="Total donations" value={summary.totalDonations} tone="green" />
        <StatCard icon={PackageCheck} label="Completed donations" value={summary.completedDonations} tone="blue" />
        <StatCard icon={CalendarRange} label="Pending donations" value={summary.pendingDonations} tone="amber" />
        <StatCard icon={Percent} label="Completion rate" value={`${summary.completionRate}%`} tone="green" hint="Completed ÷ total" />
      </div>
      <div className="admin-kpi-grid">
        <StatCard icon={PackageCheck} label="Food distributed" value={summary.totalFoodDistributed} tone="green" hint="Quantity in delivered donations" />
        <StatCard icon={CalendarRange} label="Rejected donations" value={summary.rejectedDonations} tone="red" />
        <StatCard icon={Handshake} label="Active NGOs" value={summary.activeNgos} tone="amber" hint={`${summary.totalUsers} users in range`} />
        <StatCard icon={Bike} label="Active volunteers" value={summary.activeVolunteers} tone="slate" />
      </div>

      {/* Charts */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="admin-panel">
          <h3 className="text-base font-bold text-slate-900 m-0 mb-4">Daily donation report (last 14 days)</h3>
          <div style={{ height: 250 }}>
            {daily.length === 0 ? (
              <p className="text-sm text-slate-500 text-center">No donations in this range.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={daily}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#eef2f6" />
                  <XAxis dataKey="date" fontSize={11} tick={{ fill: '#6c757d' }} />
                  <YAxis allowDecimals={false} fontSize={11} tick={{ fill: '#6c757d' }} />
                  <Tooltip {...TOOLTIP} />
                  <Legend />
                  <Bar dataKey="Donations" fill="#16a34a" radius={[5, 5, 0, 0]} />
                  <Bar dataKey="Completed" fill="#0f5132" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="admin-panel">
          <h3 className="text-base font-bold text-slate-900 m-0 mb-4">Food distribution per day</h3>
          <div style={{ height: 250 }}>
            {distributions.length === 0 ? (
              <p className="text-sm text-slate-500 text-center">No distributions in this range.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={distributions}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#eef2f6" />
                  <XAxis dataKey="date" fontSize={11} tick={{ fill: '#6c757d' }} />
                  <YAxis allowDecimals={false} fontSize={11} tick={{ fill: '#6c757d' }} />
                  <Tooltip {...TOOLTIP} />
                  <Line type="monotone" dataKey="Deliveries" stroke="#7048e8" strokeWidth={2.5} dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="admin-panel">
          <h3 className="text-base font-bold text-slate-900 m-0 mb-4">Monthly donations (last 6 months)</h3>
          <div style={{ height: 250 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthly}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eef2f6" />
                <XAxis dataKey="month" fontSize={11} tick={{ fill: '#6c757d' }} />
                <YAxis allowDecimals={false} fontSize={11} tick={{ fill: '#6c757d' }} />
                <Tooltip {...TOOLTIP} />
                <Bar dataKey="Donations" fill="#0d6efd" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="admin-panel">
          <h3 className="text-base font-bold text-slate-900 m-0 mb-4">User registration statistics</h3>
          <div style={{ height: 250 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={userMonth}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eef2f6" />
                <XAxis dataKey="month" fontSize={11} tick={{ fill: '#6c757d' }} />
                <YAxis allowDecimals={false} fontSize={11} tick={{ fill: '#6c757d' }} />
                <Tooltip {...TOOLTIP} />
                <Line type="monotone" dataKey="Registrations" stroke="#f59f00" strokeWidth={2.5} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="admin-panel">
          <h3 className="text-base font-bold text-slate-900 m-0 mb-4">Donations by status</h3>
          <div style={{ height: 260 }}>
            {pieData.length === 0 ? (
              <p className="text-sm text-slate-500 text-center">No donations in this range.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={pieData} dataKey="value" nameKey="name" outerRadius={95}>
                    {pieData.map((entry) => (
                      <Cell key={entry.name} fill={entry.fill} />
                    ))}
                  </Pie>
                  <Legend />
                  <Tooltip {...TOOLTIP} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="admin-panel">
          <h3 className="text-base font-bold text-slate-900 m-0 mb-4">Donations by category</h3>
          <div className="table-shell" style={{ border: 'none' }}>
            <table className="data-table">
              <thead><tr><th>Category</th><th>Total</th><th>Completed</th></tr></thead>
              <tbody>
                {data.donationsByCategory.length === 0 ? (
                  <tr><td colSpan={3} className="text-center text-slate-500">No donations in this range.</td></tr>
                ) : (
                  data.donationsByCategory.map((row) => (
                    <tr key={row.category}>
                      <td>{row.category}</td>
                      <td className="font-semibold">{row.count}</td>
                      <td className="text-emerald-700 font-semibold">{row.completed}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* NGO and volunteer activity reports */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="admin-panel">
          <h3 className="text-base font-bold text-slate-900 m-0 mb-4">NGO activity report</h3>
          <div className="table-shell" style={{ border: 'none' }}>
            <table className="data-table">
              <thead><tr><th>NGO</th><th>City</th><th>Accepted</th><th>Completed</th></tr></thead>
              <tbody>
                {data.ngoActivity.length === 0 ? (
                  <tr><td colSpan={4} className="text-center text-slate-500">No NGO activity in this range.</td></tr>
                ) : (
                  data.ngoActivity.map((row) => (
                    <tr key={row.name}>
                      <td className="font-semibold text-slate-800">{row.name || '—'}</td>
                      <td className="text-sm">{row.city || '—'}</td>
                      <td>{row.total}</td>
                      <td className="text-emerald-700 font-semibold">{row.completed}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="admin-panel">
          <h3 className="text-base font-bold text-slate-900 m-0 mb-4">Volunteer activity report</h3>
          <div className="table-shell" style={{ border: 'none' }}>
            <table className="data-table">
              <thead><tr><th>Volunteer</th><th>City</th><th>Assigned</th><th>Completed</th></tr></thead>
              <tbody>
                {data.volunteerActivity.length === 0 ? (
                  <tr><td colSpan={4} className="text-center text-slate-500">No volunteer activity yet.</td></tr>
                ) : (
                  data.volunteerActivity.map((row) => (
                    <tr key={row.name}>
                      <td className="font-semibold text-slate-800">{row.name || '—'}</td>
                      <td className="text-sm">{row.city || '—'}</td>
                      <td>{row.assigned}</td>
                      <td className="text-emerald-700 font-semibold">{row.completed}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="admin-panel">
        <h3 className="text-base font-bold text-slate-900 m-0 mb-1">Donation status report</h3>
        <div className="flex flex-wrap gap-2 mt-3">
          {data.donationsByStatus.map((row) => (
            <span key={row.status} className="badge badge-neutral" style={{ fontSize: '0.8rem', padding: '0.4rem 0.8rem' }}>
              {row.status}: <strong className="ml-1">{row.count}</strong>
            </span>
          ))}
          {data.donationsByStatus.length === 0 ? <span className="text-sm text-slate-500">No donations in this range.</span> : null}
        </div>
      </div>
    </div>
  );
}
