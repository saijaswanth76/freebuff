import { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck, Trash2, Check } from 'lucide-react';
import Pagination from '../../components/Pagination';
import DataTable from '../../components/admin/DataTable';
import SearchFilter from '../../components/admin/SearchFilter';
import { adminApi } from '../../services/adminApi';
import { getApiErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { formatDateTime } from '../../utils/format';

const TYPE_OPTIONS = [
  ['', 'All notifications'],
  ['ACCOUNT', 'Account activity'],
  ['DONATION', 'Donations'],
  ['PICKUP', 'Pickups'],
  ['WARNING', 'Warnings'],
  ['SUCCESS', 'Success'],
  ['INFO', 'Information'],
];

/** Admin notifications: registrations, donations, verification requests, delays. */
export default function AdminNotifications() {
  const toast = useToast();
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({ unread: '', type: '', page: 1 });

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query = { page: filters.page, limit: 20 };
      if (filters.unread === 'true') query.unread = 'true';
      const res = await adminApi.notifications(query);
      const rows = res.data.notifications.filter((n) => !filters.type || n.type === filters.type);
      setItems(rows);
      setUnread(res.data.unreadCount);
      setPagination(res.data.pagination);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load notifications.'));
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  const update = (patch) => setFilters((f) => ({ ...f, ...patch, page: 'page' in patch ? patch.page : 1 }));

  const markRead = async (id) => {
    try {
      await adminApi.markNotificationRead(id);
      load();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const markAll = async () => {
    try {
      await adminApi.markAllNotificationsRead();
      toast.success('All notifications marked as read.');
      load();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const remove = async (id) => {
    try {
      await adminApi.deleteNotification(id);
      toast.success('Notification deleted.');
      load();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const columns = [
    {
      key: 'notification',
      header: 'Notification',
      render: (n) => (
        <div>
          <p className={`m-0 ${n.isRead ? 'font-medium text-slate-600' : 'font-bold text-slate-900'}`}>{n.title}</p>
          <p className="text-xs text-slate-500 m-0">{n.message}</p>
        </div>
      ),
    },
    { key: 'type', header: 'Type', render: (n) => <span className="badge badge-neutral">{n.type}</span> },
    { key: 'createdAt', header: 'Received', render: (n) => <span className="text-sm text-slate-500">{formatDateTime(n.createdAt)}</span> },
    {
      key: 'state',
      header: 'State',
      render: (n) => <span className={`badge ${n.isRead ? 'badge-neutral' : 'badge-warning'}`}>{n.isRead ? 'READ' : 'UNREAD'}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (n) => (
        <div className="flex gap-1.5">
          {!n.isRead ? (
            <button type="button" className="btn btn-xs btn-outline" onClick={() => markRead(n._id)} title="Mark as read">
              <Check size={13} /> Read
            </button>
          ) : null}
          <button type="button" className="btn btn-xs btn-danger" onClick={() => remove(n._id)} title="Delete notification">
            <Trash2 size={13} />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 m-0">Notifications</h1>
          <p className="text-sm text-slate-500 m-0">
            {unread > 0 ? `${unread} unread notification${unread === 1 ? '' : 's'}.` : 'You are up to date.'}
          </p>
        </div>
        <button type="button" className="btn btn-sm btn-primary" onClick={markAll} disabled={unread === 0}>
          <CheckCheck size={15} /> Mark all as read
        </button>
      </div>

      <SearchFilter
        search=""
        onSearchChange={() => {}}
        placeholder="Filter notifications with the options below"
        filters={[
          { label: 'State', value: filters.unread, onChange: (v) => update({ unread: v }), options: [['', 'All notifications'], ['true', 'Unread only']] },
          { label: 'Type', value: filters.type, onChange: (v) => update({ type: v }), options: TYPE_OPTIONS },
        ]}
        onClear={() => update({ unread: '', type: '' })}
        hasActiveFilters={Boolean(filters.unread || filters.type)}
      />

      <DataTable
        columns={columns}
        rows={items}
        loading={loading}
        error={error}
        onRetry={load}
        emptyIcon={<Bell size={28} />}
        emptyTitle="No notifications"
        emptyDescription="New registrations, donations and verification requests appear here."
        loadingLabel="Loading notifications…"
      />

      <Pagination pagination={pagination} onChange={(page) => update({ page })} />
    </div>
  );
}
