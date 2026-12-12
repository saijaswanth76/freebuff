import { NavLink, Link } from 'react-router-dom';
import { Leaf, LogOut, LayoutDashboard, Users, HandHeart, Handshake, Bike, Salad, ShieldCheck, Truck, PackageCheck, BarChart3, Bell, Settings, Radio } from 'lucide-react';

export const ADMIN_NAV = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/dispatch', label: 'Live Dispatch', icon: Radio },
  { to: '/admin/users', label: 'User Management', icon: Users },
  { to: '/admin/donors', label: 'Donor Management', icon: HandHeart },
  { to: '/admin/ngos', label: 'NGO Management', icon: Handshake },
  { to: '/admin/volunteers', label: 'Volunteer Management', icon: Bike },
  { to: '/admin/donations', label: 'Donation Management', icon: Salad },
  { to: '/admin/verification', label: 'Donation Verification', icon: ShieldCheck },
  { to: '/admin/pickups', label: 'Pickup Management', icon: Truck },
  { to: '/admin/distributions', label: 'Distribution Management', icon: PackageCheck },
  { to: '/admin/reports', label: 'Reports & Analytics', icon: BarChart3 },
  { to: '/admin/notifications', label: 'Notifications', icon: Bell },
  { to: '/admin/settings', label: 'Settings', icon: Settings },
];

/** Left navigation for the admin panel. `onNavigate` closes the mobile drawer. */
export default function AdminSidebar({ onNavigate = () => {}, onLogout, className = '' }) {
  return (
    <aside className={`admin-sidebar ${className}`}>
      <Link to="/admin" className="admin-brand no-underline" onClick={onNavigate}>
        <span className="admin-brand-mark">
          <Leaf size={20} />
        </span>
        <span className="leading-tight">
          <span className="block text-[15px] font-extrabold text-slate-900">FoodShare</span>
          <span className="block text-[11px] font-semibold text-emerald-700 -mt-0.5">Admin Panel</span>
        </span>
      </Link>

      <p className="admin-section-label">Overview</p>
      {ADMIN_NAV.slice(0, 2).map((item) => (
        <NavItem key={item.to} item={item} onNavigate={onNavigate} />
      ))}

      <p className="admin-section-label">People</p>
      {ADMIN_NAV.slice(2, 6).map((item) => (
        <NavItem key={item.to} item={item} onNavigate={onNavigate} />
      ))}

      <p className="admin-section-label">Operations</p>
      {ADMIN_NAV.slice(6, 11).map((item) => (
        <NavItem key={item.to} item={item} onNavigate={onNavigate} />
      ))}

      <p className="admin-section-label">System</p>
      {ADMIN_NAV.slice(11).map((item) => (
        <NavItem key={item.to} item={item} onNavigate={onNavigate} />
      ))}

      <div className="mt-auto pt-3">
        <button type="button" className="admin-link danger w-full text-left" onClick={onLogout}>
          <LogOut size={17} />
          Logout
        </button>
      </div>
    </aside>
  );
}

function NavItem({ item, onNavigate }) {
  const Icon = item.icon;
  return (
    <NavLink to={item.to} end={item.end} className={({ isActive }) => `admin-link ${isActive ? 'active' : ''}`} onClick={onNavigate}>
      <Icon size={17} />
      <span className="truncate">{item.label}</span>
    </NavLink>
  );
}
