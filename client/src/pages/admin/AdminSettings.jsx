import { useCallback, useEffect, useState } from 'react';
import { Settings, KeyRound, ShieldCheck, Activity } from 'lucide-react';
import { LoadingBlock, ErrorNotice } from '../../components/ui';
import DataTable from '../../components/admin/DataTable';
import { adminApi } from '../../services/adminApi';
import { getApiErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { formatDateTime } from '../../utils/format';

const emptyProfile = { name: '', email: '', phone: '', city: '', address: '', avatarUrl: '' };
const emptyPrefs = { emailUpdates: true, newRegistrations: true, donationAlerts: true, pickupDelays: true };

/** Admin settings: profile, password, notification preferences and audit log. */
export default function AdminSettings() {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [profile, setProfile] = useState(emptyProfile);
  const [prefs, setPrefs] = useState(emptyPrefs);
  const [savingProfile, setSavingProfile] = useState(false);
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [savingPassword, setSavingPassword] = useState(false);
  const [logs, setLogs] = useState([]);
  const [logsLoading, setLogsLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminApi.settings();
      const admin = res.data.admin;
      setProfile({
        name: admin.name || '',
        email: admin.email || '',
        phone: admin.phone || '',
        city: admin.city || '',
        address: admin.address || '',
        avatarUrl: admin.avatarUrl || '',
      });
      setPrefs({ ...emptyPrefs, ...(admin.notificationPreferences || {}) });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load your settings.'));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadLogs = useCallback(async () => {
    setLogsLoading(true);
    try {
      const res = await adminApi.auditLogs({ limit: 10 });
      setLogs(res.data.logs);
    } catch {
      setLogs([]);
    } finally {
      setLogsLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    loadLogs();
  }, [load, loadLogs]);

  const saveProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await adminApi.updateProfile({ ...profile, notificationPreferences: prefs });
      toast.success('Profile updated.');
      loadLogs();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not update your profile.'));
    } finally {
      setSavingProfile(false);
    }
  };

  const savePassword = async (e) => {
    e.preventDefault();
    if (passwords.newPassword !== passwords.confirmPassword) {
      toast.error('The new passwords do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      await adminApi.changePassword({ currentPassword: passwords.currentPassword, newPassword: passwords.newPassword });
      toast.success('Password changed.');
      setPasswords({ currentPassword: '', newPassword: '', confirmPassword: '' });
      loadLogs();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not change the password.'));
    } finally {
      setSavingPassword(false);
    }
  };

  if (loading) return <LoadingBlock label="Loading your administrator settings…" />;
  if (error) return <ErrorNotice message={error} onRetry={load} />;

  const logColumns = [
    { key: 'action', header: 'Action', render: (l) => <span className="font-semibold text-slate-800">{l.action.replaceAll('_', ' ')}</span> },
    { key: 'targetType', header: 'Record', render: (l) => <span className="text-sm">{l.targetType || '—'}</span> },
    { key: 'details', header: 'Details', render: (l) => <span className="text-sm text-slate-600">{l.details || '—'}</span> },
    { key: 'adminName', header: 'Admin', render: (l) => <span className="text-sm">{l.adminName || '—'}</span> },
    { key: 'createdAt', header: 'When', render: (l) => <span className="text-sm text-slate-500">{formatDateTime(l.createdAt)}</span> },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900 m-0">Settings</h1>
        <p className="text-sm text-slate-500 m-0">Manage your administrator profile, password and alerts. Tokens and secrets are never shown.</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Profile */}
        <form className="admin-panel" onSubmit={saveProfile}>
          <h2 className="text-base font-bold text-slate-900 m-0 flex items-center gap-2"><Settings size={17} /> Profile information</h2>
          <p className="text-xs text-slate-500 mt-1">This name appears on audit records for your actions.</p>

          <div className="grid gap-3 sm:grid-cols-2 mt-4">
            {[
              ['name', 'Full name'],
              ['email', 'Email address'],
              ['phone', 'Phone'],
              ['city', 'City'],
              ['address', 'Address'],
              ['avatarUrl', 'Profile picture URL'],
            ].map(([field, label]) => (
              <div key={field} className={field === 'address' || field === 'avatarUrl' ? 'sm:col-span-2' : ''}>
                <label className="field-label" htmlFor={`profile-${field}`}>{label}</label>
                <input
                  id={`profile-${field}`}
                  className="input"
                  value={profile[field]}
                  onChange={(e) => setProfile({ ...profile, [field]: e.target.value })}
                  required={field === 'name' || field === 'email'}
                />
              </div>
            ))}
          </div>

          <h3 className="text-sm font-bold text-slate-800 mt-5 mb-2">Notification preferences</h3>
          <div className="grid gap-2">
            {[
              ['emailUpdates', 'Email updates about the platform'],
              ['newRegistrations', 'New donor, NGO and volunteer registrations'],
              ['donationAlerts', 'New donations and verification requests'],
              ['pickupDelays', 'Pickup delays and distribution updates'],
            ].map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 text-sm text-slate-600">
                <input
                  type="checkbox"
                  checked={Boolean(prefs[key])}
                  onChange={(e) => setPrefs({ ...prefs, [key]: e.target.checked })}
                />
                {label}
              </label>
            ))}
          </div>

          <button type="submit" className="btn btn-primary mt-4" disabled={savingProfile}>
            {savingProfile ? 'Saving…' : 'Save profile'}
          </button>
        </form>

        {/* Password */}
        <form className="admin-panel self-start" onSubmit={savePassword}>
          <h2 className="text-base font-bold text-slate-900 m-0 flex items-center gap-2"><KeyRound size={17} /> Change password</h2>
          <p className="text-xs text-slate-500 mt-1">Use at least 8 characters. The password is hashed with bcrypt on the server.</p>

          <div className="grid gap-3 mt-4">
            <div>
              <label className="field-label" htmlFor="currentPassword">Current password</label>
              <input id="currentPassword" type="password" className="input" autoComplete="current-password" value={passwords.currentPassword} onChange={(e) => setPasswords({ ...passwords, currentPassword: e.target.value })} required />
            </div>
            <div>
              <label className="field-label" htmlFor="newPassword">New password</label>
              <input id="newPassword" type="password" className="input" autoComplete="new-password" value={passwords.newPassword} onChange={(e) => setPasswords({ ...passwords, newPassword: e.target.value })} required minLength={8} />
            </div>
            <div>
              <label className="field-label" htmlFor="confirmPassword">Confirm new password</label>
              <input id="confirmPassword" type="password" className="input" autoComplete="new-password" value={passwords.confirmPassword} onChange={(e) => setPasswords({ ...passwords, confirmPassword: e.target.value })} required minLength={8} />
            </div>
          </div>

          <button type="submit" className="btn btn-primary mt-4" disabled={savingPassword}>
            {savingPassword ? 'Updating…' : 'Change password'}
          </button>

          <div className="alert alert-info mt-4">
            <p className="text-xs m-0 flex items-start gap-2">
              <ShieldCheck size={15} className="mt-0.5 shrink-0" />
              Admin pages are protected on the server. Every admin API call re-checks your role from the database. Sessions expire automatically; you must log in again after that.
            </p>
          </div>
        </form>
      </div>

      {/* Audit log */}
      <div className="admin-panel">
        <h2 className="text-base font-bold text-slate-900 m-0 flex items-center gap-2"><Activity size={17} /> Recent administrator activity</h2>
        <p className="text-xs text-slate-500 mt-1">Newest first. Passwords and tokens are never written to this log.</p>
        <div className="mt-4">
          <DataTable
            columns={logColumns}
            rows={logs}
            loading={logsLoading}
            loadingLabel="Loading activity log…"
            emptyTitle="No administrator actions yet"
            emptyDescription="Approvals, verifications and account changes appear here."
          />
        </div>
      </div>
    </div>
  );
}
