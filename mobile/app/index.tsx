import { Redirect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { ROLES } from '@nec-elite/constants';
import { useMobileAuth } from '../src/context/AuthContext';

export default function IndexGate() {
  const { user, loading } = useMobileAuth();

  if (loading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color="#1d4ed8" />
      </View>
    );
  }

  if (!user) return <Redirect href="/(auth)/login" />;
  if (user.role === ROLES.ADMIN) return <Redirect href="/(admin)" />;
  if (user.role === ROLES.COORDINATOR) return <Redirect href="/(coordinator)" />;
  return <Redirect href="/(student)" />;
}
