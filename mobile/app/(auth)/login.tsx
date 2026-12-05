import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { ROLES } from '@nec-elite/constants';
import {
  forgotPasswordRequestSchema,
  loginSchema,
  resetPasswordWithCodeSchema,
} from '@nec-elite/validation';
import { useMobileAuth } from '../../src/context/AuthContext';
import { PrimaryButton } from '../../src/components/MobileUi';
import { mobileApiClient } from '../../src/services/api';

export default function LoginScreen() {
  const { login } = useMobileAuth();
  const router = useRouter();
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
  const [busy, setBusy] = useState(false);

  const handleLogin = async () => {
    setError(null);
    setInfoMessage(null);
    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid credentials');
      return;
    }

    setBusy(true);
    try {
      const user = await login(parsed.data.email, parsed.data.password);
      if (user.role === ROLES.ADMIN) router.replace('/(admin)');
      else if (user.role === ROLES.COORDINATOR) router.replace('/(coordinator)');
      else router.replace('/(student)');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestCode = async () => {
    setError(null);
    setInfoMessage(null);
    setDevPreviewCode(null);
    const parsed = forgotPasswordRequestSchema.safeParse({ email: resetEmail });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Enter a valid email');
      return;
    }

    setBusy(true);
    try {
      const res = await mobileApiClient.forgotPassword(parsed.data.email);
      setInfoMessage(res.data.message);
      setDevPreviewCode(res.data.devCode ?? null);
      setMode('forgot-verify');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send verification code');
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async () => {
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

    setBusy(true);
    try {
      await mobileApiClient.resetPasswordWithCode(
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
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <View style={styles.hero}>
        <View style={styles.logoCircle}>
          <Ionicons name="school" size={28} color="#ffffff" />
        </View>
        <Text style={styles.brandTitle}>NEC Elite</Text>
        <Text style={styles.brandSubtitle}>National Engineering College • Mobile App</Text>
      </View>

      {mode === 'login' && (
        <View style={styles.card}>
          <Text style={styles.cardHeading}>Sign In</Text>

          <View style={styles.field}>
            <Text style={styles.label}>Email Address</Text>
            <TextInput
              style={styles.input}
              placeholder="name@nec.edu.in"
              placeholderTextColor="#94a3b8"
              autoCapitalize="none"
              keyboardType="email-address"
              value={email}
              onChangeText={setEmail}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Password</Text>
            <TextInput
              style={styles.input}
              placeholder="Enter password"
              placeholderTextColor="#94a3b8"
              secureTextEntry
              value={password}
              onChangeText={setPassword}
            />
          </View>

          {infoMessage && <Text style={styles.successText}>{infoMessage}</Text>}
          {error && <Text style={styles.errorText}>{error}</Text>}

          <PrimaryButton
            label={busy ? 'Signing in...' : 'Sign In'}
            onPress={() => void handleLogin()}
            disabled={busy}
          />
          <PrimaryButton
            label="Forgot Password?"
            variant="secondary"
            onPress={() => {
              setResetEmail(email);
              setError(null);
              setInfoMessage(null);
              setDevPreviewCode(null);
              setMode('forgot-email');
            }}
          />
        </View>
      )}

      {mode === 'forgot-email' && (
        <View style={styles.card}>
          <Text style={styles.cardHeading}>Forgot Password</Text>
          <Text style={styles.helperText}>
            Enter your college email to receive a 6-digit verification code.
          </Text>
          <View style={styles.field}>
            <Text style={styles.label}>College Email</Text>
            <TextInput
              style={styles.input}
              placeholder="24104003@nec.edu.in"
              placeholderTextColor="#94a3b8"
              autoCapitalize="none"
              keyboardType="email-address"
              value={resetEmail}
              onChangeText={setResetEmail}
            />
          </View>
          {error && <Text style={styles.errorText}>{error}</Text>}
          <PrimaryButton
            label={busy ? 'Sending...' : 'Send Verification Code'}
            onPress={() => void handleRequestCode()}
            disabled={busy}
          />
          <PrimaryButton
            label="Back to Sign In"
            variant="secondary"
            onPress={() => {
              setError(null);
              setMode('login');
            }}
          />
        </View>
      )}

      {mode === 'forgot-verify' && (
        <View style={styles.card}>
          <Text style={styles.cardHeading}>Verify Email Code</Text>
          {infoMessage && <Text style={styles.successText}>{infoMessage}</Text>}
          {devPreviewCode && (
            <View style={styles.devCodeBox}>
              <Text style={styles.devCodeText}>
                Dev Preview Code (configure SMTP_* for email): {devPreviewCode}
              </Text>
            </View>
          )}
          <View style={styles.field}>
            <Text style={styles.label}>6-Digit Code</Text>
            <TextInput
              style={styles.input}
              placeholder="123456"
              keyboardType="number-pad"
              maxLength={6}
              value={resetCode}
              onChangeText={setResetCode}
            />
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>New Password (min 6 chars)</Text>
            <TextInput
              style={styles.input}
              secureTextEntry
              value={newPassword}
              onChangeText={setNewPassword}
            />
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>Confirm New Password</Text>
            <TextInput
              style={styles.input}
              secureTextEntry
              value={confirmPassword}
              onChangeText={setConfirmPassword}
            />
          </View>
          {error && <Text style={styles.errorText}>{error}</Text>}
          <PrimaryButton
            label={busy ? 'Resetting...' : 'Verify & Reset Password'}
            onPress={() => void handleResetPassword()}
            disabled={busy}
          />
          <PrimaryButton
            label="Resend Code"
            variant="secondary"
            onPress={() => {
              setError(null);
              setMode('forgot-email');
            }}
          />
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 20,
    backgroundColor: '#f4f6fb',
    gap: 20,
  },
  hero: {
    alignItems: 'center',
    gap: 6,
  },
  logoCircle: {
    width: 58,
    height: 58,
    borderRadius: 18,
    backgroundColor: '#1d4ed8',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  brandTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: '#0f172a',
  },
  brandSubtitle: {
    fontSize: 13,
    color: '#64748b',
    textAlign: 'center',
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 12,
  },
  cardHeading: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0f172a',
  },
  helperText: {
    fontSize: 13,
    color: '#64748b',
  },
  field: {
    gap: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
  },
  input: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: '#0f172a',
    backgroundColor: '#f8fafc',
  },
  errorText: {
    color: '#dc2626',
    fontSize: 13,
    fontWeight: '500',
  },
  successText: {
    color: '#047857',
    fontSize: 13,
    fontWeight: '500',
  },
  devCodeBox: {
    backgroundColor: '#eff6ff',
    borderColor: '#bfdbfe',
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
  },
  devCodeText: {
    color: '#1e3a8a',
    fontSize: 12,
    fontWeight: '600',
  },
});
