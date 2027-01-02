import 'react-native-gesture-handler';

import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActiveHouseholdProvider } from '@/providers/ActiveHouseholdProvider';
import { AuthProvider } from '@/providers/AuthProvider';
import { colors } from '@/theme';

export default function RootLayout() {
  return (
    <AuthProvider>
      <ActiveHouseholdProvider>
        <StatusBar style="dark" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.background },
            animation: 'fade',
          }}
        >
          <Stack.Screen name="index" />
          <Stack.Screen name="(auth)" />
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="recurring" />
          <Stack.Screen name="history" />
          <Stack.Screen name="household" />
          <Stack.Screen name="invite/[token]" />
        </Stack>
      </ActiveHouseholdProvider>
    </AuthProvider>
  );
}
