import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { ROLES } from '@nec-elite/constants';
import { loginSchema } from '@nec-elite/validation';
import { useMobileAuth } from '../../src/context/AuthContext';
import { PrimaryButton } from '../../src/components/MobileUi';

export default function LoginScreen() {
  const { login } = useMobileAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleLogin = async () => {
    setError(null);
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

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <View style={styles.hero}>
        <View style={styles.logoCircle}>
          <Ionicons name="school" size={28} color="#ffffff" />
        </View>
        <Text style={styles.brandTitle}>NEC Elite</Text>
        <Text style={styles.brandSubtitle}>National Engineering College • Mobile App</Text>
      </View>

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

        {error && <Text style={styles.errorText}>{error}</Text>}

        <PrimaryButton
          label={busy ? 'Signing in...' : 'Sign In'}
          onPress={() => void handleLogin()}
          disabled={busy}
        />
      </View>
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
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 18,
    gap: 14,
  },
  cardHeading: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0f172a',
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
    backgroundColor: '#f8fafc',
    fontSize: 15,
    color: '#0f172a',
  },
  errorText: {
    color: '#b91c1c',
    fontSize: 13,
    fontWeight: '600',
  },
});
