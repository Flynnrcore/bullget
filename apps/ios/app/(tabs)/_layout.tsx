import { Tabs, Redirect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/providers/AuthProvider';
import { colors } from '@/theme';

export default function TabsLayout() {
  const { user, loading } = useAuth();
  if (!loading && !user) return <Redirect href="/(auth)/sign-in" />;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarStyle: {
          height: 84,
          paddingTop: 9,
          paddingBottom: 22,
          borderTopColor: colors.border,
          backgroundColor: colors.surface,
        },
        tabBarLabelStyle: { fontSize: 10, fontWeight: '600' },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Обзор',
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="grid-outline"
              color={typeof color === 'string' ? color : colors.accent}
              size={size}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="accounts"
        options={{
          title: 'Счета',
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="wallet-outline"
              color={typeof color === 'string' ? color : colors.accent}
              size={size}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="planning"
        options={{
          title: 'План',
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="pie-chart-outline"
              color={typeof color === 'string' ? color : colors.accent}
              size={size}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="goals"
        options={{
          title: 'Цели',
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="flag-outline"
              color={typeof color === 'string' ? color : colors.accent}
              size={size}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Профиль',
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="person-circle-outline"
              color={typeof color === 'string' ? color : colors.accent}
              size={size}
            />
          ),
        }}
      />
    </Tabs>
  );
}
