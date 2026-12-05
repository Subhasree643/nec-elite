import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ROLES } from '@nec-elite/constants';
import {
  forgotPasswordRequestSchema,
  loginSchema,
  resetPasswordWithCodeSchema,
} from '@nec-elite/validation';
import { useAuth } from '../../app/AuthContext';
import { apiClient } from '../../services/api';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'login' | 'forgot-email' | 'forgot-verify'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [devPreviewCode, setDevPreviewCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid credentials');
      return;
    }

    setSubmitting(true);
    try {
      const user = await login(parsed.data.email, parsed.data.password);
      if (user.role === ROLES.ADMIN) navigate('/admin/dashboard');
      else if (user.role === ROLES.COORDINATOR) navigate('/coordinator/dashboard');
      else navigate('/student/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setDevPreviewCode(null);

    const parsed = forgotPasswordRequestSchema.safeParse({ email: resetEmail });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Enter a valid email');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiClient.forgotPassword(parsed.data.email);
      setInfoMessage(res.data.message);
      setDevPreviewCode(res.data.devCode ?? null);
      setMode('forgot-verify');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send verification code');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    if (newPassword !== confirmPassword) {
      setError('New password and confirm password do not match');
      return;
    }

    const parsed = resetPasswordWithCodeSchema.safeParse({
      email: resetEmail,
      code: resetCode,
      newPassword,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid verification code or password');
      return;
    }

    setSubmitting(true);
    try {
      await apiClient.resetPasswordWithCode(
        parsed.data.email,
        parsed.data.code,
        parsed.data.newPassword,
      );
      setEmail(parsed.data.email);
      setPassword('');
      setResetCode('');
      setNewPassword('');
      setConfirmPassword('');
      setDevPreviewCode(null);
      setMode('login');
      setInfoMessage('Password reset successfully. Sign in with your new password.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
    >
      {mode === 'login' && (
        <form
          className="card form-grid"
          style={{ maxWidth: 420, width: '100%' }}
          onSubmit={handleSubmit}
        >
          <div>
            <h1 style={{ margin: '0 0 4px', fontSize: 22 }}>NEC Elite Training Platform</h1>
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 14 }}>
              National Engineering College — Sign in to your role workspace
            </p>
          </div>

          <div className="form-field">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@nec.edu.in"
              required
            />
          </div>

          <div className="form-field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          {infoMessage && (
            <div style={{ color: 'var(--success)', fontSize: 13 }}>{infoMessage}</div>
          )}
          {error && <div className="error-text">{error}</div>}

          <button type="submit" className="btn-primary" disabled={submitting}>
            {submitting ? 'Signing in...' : 'Sign In'}
          </button>

          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center' }}>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => {
                setResetEmail(email);
                setError(null);
                setInfoMessage(null);
                setDevPreviewCode(null);
                setMode('forgot-email');
              }}
            >
              Forgot Password?
            </button>
          </div>
        </form>
      )}

      {mode === 'forgot-email' && (
        <form
          className="card form-grid"
          style={{ maxWidth: 420, width: '100%' }}
          onSubmit={handleRequestCode}
        >
          <div>
            <h1 style={{ margin: '0 0 4px', fontSize: 20 }}>Reset Password</h1>
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 13 }}>
              Enter your registered email ID to receive a 6-digit verification code.
            </p>
          </div>

          <div className="form-field">
            <label htmlFor="reset-email">College Email</label>
            <input
              id="reset-email"
              type="email"
              value={resetEmail}
              onChange={(e) => setResetEmail(e.target.value)}
              placeholder="24104003@nec.edu.in"
              required
            />
          </div>

          {error && <div className="error-text">{error}</div>}

          <div className="filter-group">
            <button type="submit" className="btn-primary" disabled={submitting}>
              {submitting ? 'Sending...' : 'Send Verification Code'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setError(null);
                setMode('login');
              }}
            >
              Back to Sign In
            </button>
          </div>
        </form>
      )}

      {mode === 'forgot-verify' && (
        <form
          className="card form-grid"
          style={{ maxWidth: 420, width: '100%' }}
          onSubmit={handleResetPassword}
        >
          <div>
            <h1 style={{ margin: '0 0 4px', fontSize: 20 }}>Verify Email Code</h1>
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 13 }}>
              Enter the 6-digit code sent to <strong>{resetEmail}</strong> and choose a new password.
            </p>
          </div>

          {infoMessage && (
            <div style={{ color: 'var(--success)', fontSize: 13 }}>{infoMessage}</div>
          )}
          {devPreviewCode && (
            <div
              style={{
                padding: 10,
                borderRadius: 8,
                background: '#eff6ff',
                border: '1px solid #bfdbfe',
                fontSize: 13,
              }}
            >
              SMTP not configured in dev mode — verification code:{' '}
              <strong>{devPreviewCode}</strong>
            </div>
          )}

          <div className="form-field">
            <label htmlFor="otp-code">6-Digit Verification Code</label>
            <input
              id="otp-code"
              value={resetCode}
              onChange={(e) => setResetCode(e.target.value)}
              placeholder="123456"
              maxLength={6}
              required
            />
          </div>

          <div className="form-field">
            <label htmlFor="new-pwd">New Password (min 6 characters)</label>
            <input
              id="new-pwd"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
          </div>

          <div className="form-field">
            <label htmlFor="confirm-pwd">Confirm New Password</label>
            <input
              id="confirm-pwd"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
          </div>

          {error && <div className="error-text">{error}</div>}

          <div className="filter-group">
            <button type="submit" className="btn-primary" disabled={submitting}>
              {submitting ? 'Resetting...' : 'Verify & Reset Password'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setError(null);
                setMode('forgot-email');
              }}
            >
              Resend Code
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
