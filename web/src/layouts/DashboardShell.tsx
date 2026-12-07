import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Activity,
  Award,
  Bell,
  BookOpen,
  Calendar,
  Camera,
  Code2,
  FileSpreadsheet,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Sparkles,
  Trophy,
  User,
  Users,
} from 'lucide-react';
import { ROLES } from '@nec-elite/constants';
import { useAuth } from '../app/AuthContext';
import { apiClient } from '../services/api';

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
    { to: '/admin/timetable', label: 'Schedule Management', icon: <Calendar size={17} /> },
    { to: '/admin/contests', label: 'Weekly Contests', icon: <Trophy size={17} /> },
    { to: '/admin/invigilation', label: 'Invigilator Monitor', icon: <Camera size={17} /> },
    { to: '/admin/login-activity', label: 'Student Login Activity', icon: <Activity size={17} /> },
    { to: '/admin/profile', label: 'Profile', icon: <User size={17} /> },
  ],
  [ROLES.COORDINATOR]: [
    { to: '/coordinator/dashboard', label: 'Dashboard', icon: <LayoutDashboard size={17} /> },
    { to: '/coordinator/students', label: 'Assigned Students', icon: <Users size={17} /> },
    { to: '/coordinator/import', label: 'Excel Import', icon: <FileSpreadsheet size={17} /> },
    { to: '/coordinator/timetable', label: 'Schedule Management', icon: <Calendar size={17} /> },
    { to: '/coordinator/contests', label: 'Weekly Contests', icon: <Trophy size={17} /> },
    { to: '/coordinator/invigilation', label: 'Invigilator Monitor', icon: <Camera size={17} /> },
    { to: '/coordinator/notifications', label: 'Batch Notifications', icon: <Bell size={17} /> },
  ],
  [ROLES.STUDENT]: [
    { to: '/student/dashboard', label: 'Dashboard', icon: <LayoutDashboard size={17} /> },
    { to: '/student/roadmap', label: 'Schedule & Home Plan', icon: <Calendar size={17} /> },
    { to: '/student/assessments', label: 'Assessments & Aptitude', icon: <Sparkles size={17} /> },
    { to: '/student/contests', label: 'Weekly Contests', icon: <Code2 size={17} /> },
    { to: '/student/submissions', label: 'Submissions', icon: <History size={17} /> },
    { to: '/student/analytics', label: 'Analytics & AI Practice', icon: <Award size={17} /> },
    { to: '/student/notifications', label: 'Notifications', icon: <Bell size={17} /> },
    { to: '/student/profile', label: 'Profile', icon: <User size={17} /> },
  ],
};

export function DashboardShell() {
  const { user, logout, markPasswordChanged } = useAuth();
  const location = useLocation();
  const navItems = user ? NAV_BY_ROLE[user.role] ?? [] : [];
  const [dismissPrompt, setDismissPrompt] = useState(false);
  const [showPwdModal, setShowPwdModal] = useState(false);
  const [pwdForm, setPwdForm] = useState({ current: '', next: '', confirm: '' });
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdSuccess, setPwdSuccess] = useState<string | null>(null);

  // Student activity & active usage telemetry (respecting idle/disconnect & 48h server purge)
  useEffect(() => {
    if (!user || user.role !== ROLES.STUDENT) return;

    const sendPing = (eventType: 'PAGE_VIEW' | 'HEARTBEAT' | 'SESSION_CLOSE', isClosing = false) => {
      if (!isClosing && typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      void apiClient
        .recordStudentHeartbeat({
          pagePath: location.pathname,
          eventType,
          details: `${eventType}: ${location.pathname}`,
          isClosing,
        })
        .catch(() => undefined);
    };

    sendPing('PAGE_VIEW');

    const interval = window.setInterval(() => {
      sendPing('HEARTBEAT');
    }, 30_000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        sendPing('HEARTBEAT');
      }
    };
    const handlePageHide = () => {
      sendPing('SESSION_CLOSE', true);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [user, location.pathname]);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError(null);
    setPwdSuccess(null);
    if (pwdForm.next.length < 6) {
      setPwdError('New password must be at least 6 characters');
      return;
    }
    if (pwdForm.next !== pwdForm.confirm) {
      setPwdError('New password and confirmation do not match');
      return;
    }
    setPwdBusy(true);
    try {
      await apiClient.changePassword(pwdForm.current, pwdForm.next);
      markPasswordChanged();
      setPwdForm({ current: '', next: '', confirm: '' });
      setPwdSuccess('Password updated successfully.');
      setShowPwdModal(false);
    } catch (err) {
      setPwdError(err instanceof Error ? err.message : 'Failed to update password');
    } finally {
      setPwdBusy(false);
    }
  };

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
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {user?.avatarData && (
              <img
                src={user.avatarData}
                alt={user.fullName}
                style={{ width: 30, height: 30, borderRadius: '50%', objectFit: 'cover' }}
              />
            )}
            <strong>{user?.fullName}</strong>{' '}
            <span className="badge badge-info" style={{ marginLeft: 4 }}>
              {user?.role}
            </span>
          </div>
          <div className="filter-group" style={{ gap: 10 }}>
            <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{user?.email}</span>
            {user?.role === ROLES.COORDINATOR && (
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => {
                  setPwdError(null);
                  setPwdSuccess(null);
                  setShowPwdModal(true);
                }}
              >
                <KeyRound size={14} /> Change Password
              </button>
            )}
          </div>
        </header>
        <main className="page-content">
          {user?.mustChangePassword && !dismissPrompt && (
            <div
              className="card"
              style={{
                marginBottom: 16,
                borderColor: '#f59e0b',
                background: '#fffbeb',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <strong>First Login Security Notice:</strong> You are currently using the default password. Update it to your own personal password.
              </div>
              <div className="filter-group">
                <button
                  type="button"
                  className="btn-primary btn-sm"
                  onClick={() => setShowPwdModal(true)}
                >
                  Change Password Now
                </button>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => setDismissPrompt(true)}
                >
                  Later
                </button>
              </div>
            </div>
          )}
          {pwdSuccess && (
            <div className="card" style={{ marginBottom: 16, color: 'var(--success)' }}>
              {pwdSuccess}
            </div>
          )}
          <Outlet />
        </main>
        {showPwdModal && (
          <div className="modal-backdrop">
            <form className="modal-card form-grid" onSubmit={handleChangePassword}>
              <h3 style={{ margin: 0 }}>Change Password</h3>
              <div className="form-field">
                <label>Current Password</label>
                <input
                  type="password"
                  value={pwdForm.current}
                  onChange={(e) => setPwdForm({ ...pwdForm, current: e.target.value })}
                  placeholder="Current password"
                  required
                />
              </div>
              <div className="form-field">
                <label>New Password (min 6 chars)</label>
                <input
                  type="password"
                  value={pwdForm.next}
                  onChange={(e) => setPwdForm({ ...pwdForm, next: e.target.value })}
                  required
                />
              </div>
              <div className="form-field">
                <label>Confirm New Password</label>
                <input
                  type="password"
                  value={pwdForm.confirm}
                  onChange={(e) => setPwdForm({ ...pwdForm, confirm: e.target.value })}
                  required
                />
              </div>
              {pwdError && <div className="error-text">{pwdError}</div>}
              <div className="filter-group">
                <button type="submit" className="btn-primary" disabled={pwdBusy}>
                  {pwdBusy ? 'Updating...' : 'Save New Password'}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowPwdModal(false)}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
