import { useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import AdminSidebar from '../components/admin/AdminSidebar';
import AdminNavbar from '../components/admin/AdminNavbar';
import MobileTabBar from '../components/MobileTabBar';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

/**
 * Shell for every /admin page. Access control itself is done twice:
 * ProtectedRoute stops the render in React, and every /api/admin route
 * re-checks the ADMIN role from the signed-in user record on the server.
 */
export default function AdminLayout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    toast.success('You have been logged out.');
    navigate('/login');
  };

  return (
    <div className="admin-shell admin-shell-mobile">
      <AdminSidebar onNavigate={() => setMenuOpen(false)} onLogout={handleLogout} className={menuOpen ? 'open' : ''} />
      {menuOpen ? <div className="fixed inset-0 bg-slate-900/40 z-[65] lg:hidden" onClick={() => setMenuOpen(false)} /> : null}

      <div className="admin-main">
        <AdminNavbar onToggleSidebar={() => setMenuOpen((v) => !v)} />
        <main className="admin-content">
          <Outlet />
        </main>
      </div>

      <MobileTabBar
        role="ADMIN"
        onMore={(open) => setMenuOpen(open === false ? false : true)}
      />
    </div>
  );
}
