import { NavLink } from 'react-router-dom';
import {
  Bike,
  HandHeart,
  Handshake,
  LayoutDashboard,
  ListChecks,
  Menu,
  MoreHorizontal,
  PackageCheck,
  PlusCircle,
  Radio,
  Search,
  ShieldCheck,
  UserRound,
  Users,
} from 'lucide-react';

/** Bottom navigation for the Android app and narrow mobile screens. */
const TABS = {
  DONOR: [
    { to: '/donor', label: 'Home', icon: LayoutDashboard, end: true },
    { to: '/donor/donations/new', label: 'Donate', icon: PlusCircle },
    { to: '/donor/donations', label: 'Listings', icon: PackageCheck },
    { to: '/donor/history', label: 'History', icon: ShieldCheck },
  ],
  NGO: [
    { to: '/ngo', label: 'Home', icon: LayoutDashboard, end: true },
    { to: '/ngo/browse', label: 'Find food', icon: Search },
    { to: '/ngo/accepted', label: 'Accepted', icon: Handshake },
    { to: '/ngo/history', label: 'History', icon: ShieldCheck },
  ],
  VOLUNTEER: [
    { to: '/volunteer', label: 'Deliver', icon: Bike, end: true },
    { to: '/volunteer/assignments', label: 'History', icon: ShieldCheck },
    { to: '/volunteer/tasks', label: 'Tasks', icon: ListChecks },
    { to: '/volunteer/profile', label: 'Profile', icon: UserRound },
  ],
  ADMIN: [
    { to: '/admin', label: 'Home', icon: LayoutDashboard, end: true },
    { to: '/admin/dispatch', label: 'Dispatch', icon: Radio },
    { to: '/admin/users', label: 'Users', icon: Users },
    { to: '/admin/volunteers', label: 'Volunteers', icon: Bike },
    { to: '#more', label: 'More', icon: Menu, more: true },
  ],
};

export default function MobileTabBar({ role, onMore }) {
  const tabs = TABS[role] || [
    { to: '/', label: 'Home', icon: HandHeart },
    { to: '/donations', label: 'Donations', icon: HandHeart },
    { to: '/about', label: 'About', icon: MoreHorizontal },
  ];

  return (
    <nav className="mobile-tabbar" aria-label="Main navigation">
      {tabs.map((tab) => {
        const Icon = tab.icon;
        if (tab.more) {
          return (
            <button key={tab.to} type="button" className="mobile-tab" onClick={onMore}>
              <Icon size={20} />
              <span>{tab.label}</span>
            </button>
          );
        }
        return (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            className={({ isActive }) => `mobile-tab ${isActive ? 'active' : ''}`}
            onClick={onMore ? () => onMore(false) : undefined}
          >
            <Icon size={20} />
            <span>{tab.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );
}
