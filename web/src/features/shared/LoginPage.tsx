import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ROLES } from '@nec-elite/constants';
import { loginSchema } from '@nec-elite/validation';
import { useAuth } from '../../app/AuthContext';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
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
      <form className="card form-grid" style={{ maxWidth: 420, width: '100%' }} onSubmit={handleSubmit}>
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

        {error && <div className="error-text">{error}</div>}

        <button type="submit" className="btn-primary" disabled={submitting}>
          {submitting ? 'Signing in...' : 'Sign In'}
        </button>
      </form>
    </div>
  );
}
