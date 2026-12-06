import { useEffect } from 'react';
import { Redirect, Tabs, usePathname } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ROLES } from '@nec-elite/constants';
import { useMobileAuth } from '../../src/context/AuthContext';
import { mobileApiClient } from '../../src/services/api';

export default function StudentTabsLayout() {
  const { user } = useMobileAuth();
  const pathname = usePathname();

  useEffect(() => {
    if (!user || user.role !== ROLES.STUDENT) return;
    void mobileApiClient
      .recordStudentHeartbeat({ pagePath: pathname || '/mobile', eventType: 'PAGE_VIEW' })
      .catch(() => undefined);

    const id = setInterval(() => {
      void mobileApiClient
        .recordStudentHeartbeat({ pagePath: pathname || '/mobile', eventType: 'HEARTBEAT' })
        .catch(() => undefined);
    }, 30_000);
    return () => clearInterval(id);
  }, [user, pathname]);

  if (!user) return <Redirect href="/(auth)/login" />;
  if (user.role !== ROLES.STUDENT) return <Redirect href="/" />;

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: '#1d4ed8',
        headerStyle: { backgroundColor: '#0f172a' },
        headerTintColor: '#ffffff',
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, size }) => <Ionicons name="home-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="roadmap"
        options={{
          title: 'Roadmap',
          tabBarIcon: ({ color, size }) => <Ionicons name="book-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="contests"
        options={{
          title: 'Contests',
          tabBarIcon: ({ color, size }) => <Ionicons name="code-slash-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="analytics"
        options={{
          title: 'Analytics',
          tabBarIcon: ({ color, size }) => <Ionicons name="stats-chart-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, size }) => <Ionicons name="person-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen name="contest-ide" options={{ href: null, title: 'Contest Editor' }} />
    </Tabs>
  );
}
