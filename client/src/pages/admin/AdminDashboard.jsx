import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  HandHeart,
  Handshake,
  Bike,
  Clock,
  PackageCheck,
  XCircle,
  BadgeCheck,
  Truck,
  Salad,
} from 'lucide-react';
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
import StatCard from '../../components/StatCard';
import StatusBadge from '../../components/StatusBadge';
import { LoadingBlock, ErrorNotice } from '../../components/ui';
import { adminApi } from '../../services/adminApi';
import { getApiErrorMessage } from '../../services/api';
import { ROLE_LABELS, formatDateTime } from '../../utils/format';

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

/** Admin overview: 10 live KPIs, five charts and recent activity. */
export default function AdminDashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminApi.dashboard();
      setData(res.data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the admin dashboard.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <LoadingBlock label="Loading platform statistics…" />;
  if (error) return <ErrorNotice message={error} onRetry={load} />;

  const s = data.stats;
  const charts = data.charts;

  const pieData = charts.donationsByStatus
    .filter((row) => row.count > 0)
    .map((row) => ({ name: row.status, value: row.count, fill: STATUS_COLORS[row.status] || '#94a3b8' }));
  const monthData = charts.donationsByMonth.map((row) => ({ month: row.month, Donations: row.value }));
  const userMonthData = charts.usersByMonth.map((row) => ({ month: row.month, Registrations: row.value }));
  const distributionData = (charts.distributionsByMonth || []).map((row) => ({ month: row.month, Deliveries: row.value }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 m-0">Dashboard Overview</h1>
          <p className="text-sm text-slate-500 m-0">Every number comes from the MongoDB collections in real time.</p>
        </div>
        <Link to="/admin/reports" className="btn btn-sm btn-primary no-underline">
          <BadgeCheck size={15} /> Reports &amp; analytics
        </Link>
      </div>

      {/* User KPIs */}
      <div className="admin-kpi-grid">
        <StatCard icon={Users} label="Total users" value={s.totalUsers} tone="blue" />
        <StatCard icon={HandHeart} label="Total donors" value={s.donors} tone="green" />
        <StatCard icon={Handshake} label="Total NGOs" value={s.ngos} tone="amber" hint={`${s.activeNgos} verified & active`} />
        <StatCard icon={Bike} label="Total volunteers" value={s.volunteers} tone="slate" hint={`${s.activeVolunteers} active`} />
      </div>

      {/* Donation KPIs */}
      <div className="admin-kpi-grid">
        <StatCard icon={Salad} label="Total donations" value={s.totalDonations} tone="green" />
        <StatCard icon={Clock} label="Pending donations" value={s.pendingDonations} tone="amber" hint="Available / accepted / in pickup" />
        <StatCard icon={BadgeCheck} label="Verified donations" value={s.verifiedDonations} tone="blue" hint={`${s.pendingVerifications} awaiting review`} />
        <StatCard icon={PackageCheck} label="Completed donations" value={s.completedDonations} tone="green" />
      </div>

      {/* Operations KPIs */}
      <div className="admin-kpi-grid">
        <StatCard icon={Truck} label="Active pickups" value={s.activePickups} tone="amber" hint={`${s.totalPickups} tasks in total`} />
        <StatCard icon={PackageCheck} label="Total food distributed" value={s.totalFoodDistributed} tone="green" hint="Sum of quantities delivered" />
        <StatCard icon={XCircle} label="Rejected donations" value={s.rejectedDonations} tone="red" />
      </div>

      {s.pendingVerifications > 0 || s.pendingNgoVerifications > 0 ? (
        <div className="alert alert-warning flex flex-wrap items-center justify-between gap-3" role="status">
          <p className="m-0">
            <strong>{s.pendingVerifications}</strong> donation{s.pendingVerifications === 1 ? '' : 's'} waiting for verification ·{' '}
            <strong>{s.pendingNgoVerifications}</strong> NGO registration{s.pendingNgoVerifications === 1 ? '' : 's'} waiting for approval.
          </p>
          <div className="flex gap-2">
            <Link to="/admin/verification" className="btn btn-sm btn-outline no-underline">Verify donations</Link>
            <Link to="/admin/ngos?status=PENDING" className="btn btn-sm btn-primary no-underline">Review NGOs</Link>
          </div>
        </div>
      ) : null}

      {/* Charts */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="admin-panel">
          <h2 className="text-base font-bold text-slate-900 m-0 mb-4">Monthly food donations (last 6 months)</h2>
          <div style={{ height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eef2f6" />
                <XAxis dataKey="month" fontSize={11} tick={{ fill: '#6c757d' }} />
                <YAxis allowDecimals={false} fontSize={11} tick={{ fill: '#6c757d' }} />
                <Tooltip {...TOOLTIP} />
                <Bar dataKey="Donations" fill="#16a34a" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="admin-panel">
          <h2 className="text-base font-bold text-slate-900 m-0 mb-4">Donation status distribution</h2>
          <div style={{ height: 260 }}>
            {pieData.length === 0 ? (
              <p className="text-sm text-slate-500 text-center">No donations yet.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={pieData} dataKey="value" nameKey="name" innerRadius={52} outerRadius={92} paddingAngle={2}>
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
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="admin-panel">
          <h2 className="text-base font-bold text-slate-900 m-0 mb-4">User registration statistics</h2>
          <div style={{ height: 250 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={userMonthData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eef2f6" />
                <XAxis dataKey="month" fontSize={11} tick={{ fill: '#6c757d' }} />
                <YAxis allowDecimals={false} fontSize={11} tick={{ fill: '#6c757d' }} />
                <Tooltip {...TOOLTIP} />
                <Line type="monotone" dataKey="Registrations" stroke="#0d6efd" strokeWidth={2.5} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="admin-panel">
          <h2 className="text-base font-bold text-slate-900 m-0 mb-4">Food distribution statistics</h2>
          <div style={{ height: 250 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={distributionData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eef2f6" />
                <XAxis dataKey="month" fontSize={11} tick={{ fill: '#6c757d' }} />
                <YAxis allowDecimals={false} fontSize={11} tick={{ fill: '#6c757d' }} />
                <Tooltip {...TOOLTIP} />
                <Bar dataKey="Deliveries" fill="#7048e8" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="admin-panel">
          <h2 className="text-base font-bold text-slate-900 m-0 mb-4">NGO activity (accepted vs completed)</h2>
          <div style={{ height: 250 }}>
            {charts.ngoActivity.length === 0 ? (
              <p className="text-sm text-slate-500 text-center">No NGO activity recorded yet.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={charts.ngoActivity} layout="vertical" margin={{ left: 8, right: 12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#eef2f6" />
                  <XAxis type="number" allowDecimals={false} fontSize={11} tick={{ fill: '#6c757d' }} />
                  <YAxis type="category" dataKey="name" width={120} fontSize={11} tick={{ fill: '#6c757d' }} />
                  <Tooltip {...TOOLTIP} />
                  <Legend />
                  <Bar dataKey="accepted" name="Accepted" fill="#f59f00" radius={[0, 5, 5, 0]} />
                  <Bar dataKey="completed" name="Completed" fill="#16a34a" radius={[0, 5, 5, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="admin-panel">
          <h2 className="text-base font-bold text-slate-900 m-0 mb-4">Volunteer activity (picked vs delivered)</h2>
          <div style={{ height: 250 }}>
            {charts.volunteerActivity.length === 0 ? (
              <p className="text-sm text-slate-500 text-center">No volunteer activity recorded yet.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={charts.volunteerActivity} layout="vertical" margin={{ left: 8, right: 12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#eef2f6" />
                  <XAxis type="number" allowDecimals={false} fontSize={11} tick={{ fill: '#6c757d' }} />
                  <YAxis type="category" dataKey="name" width={120} fontSize={11} tick={{ fill: '#6c757d' }} />
                  <Tooltip {...TOOLTIP} />
                  <Legend />
                  <Bar dataKey="picked" name="Assigned" fill="#0d6efd" radius={[0, 5, 5, 0]} />
                  <Bar dataKey="delivered" name="Delivered" fill="#16a34a" radius={[0, 5, 5, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Recent activity */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="admin-panel">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="text-base font-bold text-slate-900 m-0">Recent donations</h2>
            <Link to="/admin/donations" className="text-sm font-semibold text-emerald-700 no-underline">Manage donations</Link>
          </div>
          <div className="table-shell mt-4">
            <table className="data-table">
              <thead>
                <tr><th>Food</th><th>Donor</th><th>Status</th><th>Created</th></tr>
              </thead>
              <tbody>
                {data.recentDonations.length === 0 ? (
                  <tr><td colSpan={4} className="text-center text-slate-500">No donations yet.</td></tr>
                ) : (
                  data.recentDonations.map((d) => (
                    <tr key={d._id}>
                      <td className="font-semibold text-slate-800">
                        <Link to={`/admin/donations?focus=${d._id}`} className="text-emerald-700 no-underline">{d.foodName}</Link>
                      </td>
                      <td className="text-sm">{d.donorId?.name || '—'}<span className="text-slate-400"> · {d.donorId?.city || ''}</span></td>
                      <td><StatusBadge status={d.status} /></td>
                      <td className="text-sm text-slate-500">{formatDateTime(d.createdAt)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="admin-panel">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="text-base font-bold text-slate-900 m-0">Recent registrations</h2>
            <Link to="/admin/users" className="text-sm font-semibold text-emerald-700 no-underline">Manage users</Link>
          </div>
          <div className="table-shell mt-4">
            <table className="data-table">
              <thead>
                <tr><th>Name</th><th>Role</th><th>City</th><th>Account</th></tr>
              </thead>
              <tbody>
                {data.recentUsers.length === 0 ? (
                  <tr><td colSpan={4} className="text-center text-slate-500">No users yet.</td></tr>
                ) : (
                  data.recentUsers.map((u) => (
                    <tr key={u._id}>
                      <td className="font-semibold text-slate-800">{u.name}</td>
                      <td className="text-sm">{ROLE_LABELS[u.role] || u.role}</td>
                      <td className="text-sm">{u.city}</td>
                      <td>
                        <span className={`badge ${u.isActive ? 'badge-success' : 'badge-cancelled'}`}>
                          {u.isActive ? 'ACTIVE' : 'DEACTIVATED'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
