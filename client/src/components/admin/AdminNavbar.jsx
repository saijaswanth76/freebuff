import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Menu, Search, Bell, CheckCheck, LogOut, Settings, User, Trash2, ChevronDown } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { adminApi } from '../../services/adminApi';
import { getApiErrorMessage } from '../../services/api';
import { useRealtimeEvent } from '../../services/socket';
import { formatDateTime } from '../../utils/format';

/** Top bar: global search, notification centre and profile dropdown. */
export default function AdminNavbar({ onToggleSidebar }) {
  const { user, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [search, setSearch] = useState('');
  const [panel, setPanel] = useState(''); // 'notifications' | 'profile' | ''
  const [notifications, setNotifications] = useState([]);
  const [unread, setUnread] = useState(0);
  const [busy, setBusy] = useState(false);
  const wrapRef = useRef(null);

  const loadNotifications = async () => {
    try {
      const res = await adminApi.notifications({ limit: 8 });
      setNotifications(res.data.notifications);
      setUnread(res.data.unreadCount);
    } catch (error) {
      console.warn('notifications failed', getApiErrorMessage(error));
    }
  };

  useEffect(() => {
    loadNotifications();
    const id = setInterval(loadNotifications, 60000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onClick = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setPanel('');
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  useRealtimeEvent('notification:new', (notification) => {
    if (!notification) return;
    setNotifications((prev) => [notification, ...prev].slice(0, 8));
    setUnread((count) => count + 1);
  });
  useRealtimeEvent('dispatch:updated', () => loadNotifications());

  const submitSearch = (e) => {
    e.preventDefault();
    const term = search.trim();
    if (!term) return;
    navigate(`/admin/users?search=${encodeURIComponent(term)}`);
    setPanel('');
  };

  const markAllRead = async () => {
    try {
      await adminApi.markAllNotificationsRead();
      await loadNotifications();
      toast.success('All notifications marked as read.');
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    }
  };

  const removeNotification = async (id) => {
    try {
      await adminApi.deleteNotification(id);
      await loadNotifications();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    }
  };

  const handleLogout = async () => {
    setBusy(true);
    await logout();
    toast.success('You have been logged out.');
    navigate('/login');
  };

  const initials = (user?.name || 'A')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

  return (
    <header className="admin-topbar">
      <button type="button" className="btn btn-sm btn-outline lg:hidden" onClick={onToggleSidebar} aria-label="Toggle menu">
        <Menu size={17} />
      </button>

      <form className="admin-search" onSubmit={submitSearch} role="search">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          placeholder="Search users, emails, cities…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search the platform"
        />
      </form>

      <div className="ml-auto flex items-center gap-2" ref={wrapRef}>
        {/* Notifications */}
        <div className="relative">
          <button
            type="button"
            className="btn btn-sm btn-outline relative"
            onClick={() => {
              setPanel((p) => (p === 'notifications' ? '' : 'notifications'));
              loadNotifications();
            }}
            aria-label="Notifications"
          >
            <Bell size={16} />
            {unread > 0 ? (
              <span className="absolute -top-1.5 -right-1.5 bg-red-600 text-white text-[10px] font-bold rounded-full min-w-[18px] h-[18px] flex items-center justify-center px-1">
                {unread > 9 ? '9+' : unread}
              </span>
            ) : null}
          </button>

          {panel === 'notifications' ? (
            <div className="admin-menu">
              <div className="flex items-center justify-between px-4 py-3 border-b border-line">
                <p className="text-sm font-bold m-0">Notifications</p>
                <button type="button" className="btn btn-xs btn-ghost" onClick={markAllRead} title="Mark all as read">
                  <CheckCheck size={15} />
                </button>
              </div>
              <div className="max-h-80 overflow-y-auto">
                {notifications.length === 0 ? (
                  <p className="text-sm text-slate-500 p-4 m-0">No notifications yet.</p>
                ) : (
                  notifications.map((n) => (
                    <div key={n._id} className={`px-4 py-3 border-b border-line last:border-0 ${n.isRead ? 'opacity-70' : ''}`}>
                      <div className="flex items-start gap-2">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-slate-800 m-0 truncate">{n.title}</p>
                          <p className="text-xs text-slate-600 m-0 mt-0.5">{n.message}</p>
                          <p className="text-[11px] text-slate-400 m-0 mt-1">{formatDateTime(n.createdAt)}</p>
                        </div>
                        <button
                          type="button"
                          className="text-slate-400 hover:text-red-600"
                          onClick={() => removeNotification(n._id)}
                          aria-label="Delete notification"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
              <Link to="/admin/notifications" className="block text-center text-sm font-semibold text-emerald-700 py-2.5 no-underline hover:bg-emerald-50" onClick={() => setPanel('')}>
                View all notifications
              </Link>
            </div>
          ) : null}
        </div>

        {/* Profile */}
        <div className="relative">
          <button
            type="button"
            className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-full hover:bg-slate-100"
            onClick={() => setPanel((p) => (p === 'profile' ? '' : 'profile'))}
            aria-label="Profile menu"
          >
            <span className="admin-avatar">
              {user?.avatarUrl ? <img src={user.avatarUrl} alt="" className="w-full h-full object-cover" /> : initials}
            </span>
            <span className="hidden sm:block text-left leading-tight">
              <span className="block text-[13px] font-bold text-slate-800">{user?.name}</span>
              <span className="block text-[11px] text-slate-500">Administrator</span>
            </span>
            <ChevronDown size={14} className="text-slate-400" />
          </button>

          {panel === 'profile' ? (
            <div className="admin-menu">
              <div className="px-4 py-3 border-b border-line">
                <p className="text-sm font-bold m-0 text-slate-800">{user?.name}</p>
                <p className="text-xs text-slate-500 m-0 break-all">{user?.email}</p>
              </div>
              <Link to="/admin/settings" className="admin-link rounded-none" onClick={() => setPanel('')}>
                <User size={16} /> My profile
              </Link>
              <Link to="/admin/settings" className="admin-link rounded-none" onClick={() => setPanel('')}>
                <Settings size={16} /> Settings
              </Link>
              <button type="button" className="admin-link danger rounded-none w-full text-left" onClick={handleLogout} disabled={busy}>
                <LogOut size={16} /> {busy ? 'Logging out…' : 'Logout'}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
