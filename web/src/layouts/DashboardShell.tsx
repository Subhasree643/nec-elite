import React from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  Award,
  Bell,
  BookOpen,
  Calendar,
  Code2,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
  Sparkles,
  Trophy,
  User,
  Users,
} from 'lucide-react';
import { ROLES } from '@nec-elite/constants';
import { useAuth } from '../app/AuthContext';

interface NavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
}

const NAV_BY_ROLE: Record<string, NavItem[]> = {
  [ROLES.ADMIN]: [
    { to: '/admin/dashboard', label: 'Dashboard', icon: <LayoutDashboard size={17} /> },
    { to: '/admin/batches', label: 'Batches & Depts', icon: <BookOpen size={17} /> },
    { to: '/admin/coordinators', label: 'Coordinators', icon: <Users size={17} /> },
    { to: '/admin/students', label: 'Students', icon: <Users size={17} /> },
    { to: '/admin/import', label: 'Excel Import', icon: <FileSpreadsheet size={17} /> },
    { to: '/admin/timetable', label: 'Timetable & Calendar', icon: <Calendar size={17} /> },
    { to: '/admin/questions', label: 'AI Questions', icon: <Sparkles size={17} /> },
    { to: '/admin/contests', label: 'Weekly Contests', icon: <Trophy size={17} /> },
    { to: '/admin/audit-logs', label: 'Audit Logs', icon: <ShieldCheck size={17} /> },
  ],
  [ROLES.COORDINATOR]: [
    { to: '/coordinator/dashboard', label: 'Dashboard', icon: <LayoutDashboard size={17} /> },
    { to: '/coordinator/students', label: 'Assigned Students', icon: <Users size={17} /> },
    { to: '/coordinator/import', label: 'Excel Import', icon: <FileSpreadsheet size={17} /> },
    { to: '/coordinator/timetable', label: 'Timetable & Calendar', icon: <Calendar size={17} /> },
    { to: '/coordinator/notifications', label: 'Batch Notifications', icon: <Bell size={17} /> },
  ],
  [ROLES.STUDENT]: [
    { to: '/student/dashboard', label: 'Dashboard', icon: <LayoutDashboard size={17} /> },
    { to: '/student/roadmap', label: 'Roadmap & Plan', icon: <Calendar size={17} /> },
    { to: '/student/contests', label: 'Weekly Contests', icon: <Code2 size={17} /> },
    { to: '/student/submissions', label: 'Submissions', icon: <History size={17} /> },
    { to: '/student/analytics', label: 'Analytics & AI Practice', icon: <Award size={17} /> },
    { to: '/student/notifications', label: 'Notifications', icon: <Bell size={17} /> },
    { to: '/student/profile', label: 'Profile', icon: <User size={17} /> },
  ],
};

export function DashboardShell() {
  const { user, logout } = useAuth();
  const navItems = user ? NAV_BY_ROLE[user.role] ?? [] : [];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <h1>NEC Elite Platform</h1>
          <span>National Engineering College</span>
        </div>
        <nav style={{ flex: 1 }}>
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
            >
              {item.icon}
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <button
          type="button"
          className="btn-secondary"
          style={{ width: '100%', justifyContent: 'center' }}
          onClick={() => void logout()}
        >
          <LogOut size={16} /> Sign Out
        </button>
      </aside>
      <div className="main-area">
        <header className="navbar">
          <div>
            <strong>{user?.fullName}</strong>{' '}
            <span className="badge badge-info" style={{ marginLeft: 8 }}>
              {user?.role}
            </span>
          </div>
          <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{user?.email}</span>
        </header>
        <main className="page-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
