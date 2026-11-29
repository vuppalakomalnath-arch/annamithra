import React from 'react';
import { Stack } from 'expo-router';

export default function AuthLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerStyle: { backgroundColor: '#ffffff' },
        headerTitleStyle: { fontWeight: '700', color: '#111827' },
        headerTintColor: '#16a34a',
      }}
    >
      <Stack.Screen
        name="login"
        options={{ title: 'Sign In', headerBackVisible: true }}
      />
      <Stack.Screen
        name="register"
        options={{ title: 'Create Account', headerBackVisible: true }}
      />
      <Stack.Screen
        name="verify-email"
        options={{ title: 'Verify Your Email', headerBackVisible: false }}
      />
      <Stack.Screen
        name="forgot-password"
        options={{ title: 'Forgot Password', headerBackVisible: true }}
      />
      <Stack.Screen
        name="reset-password"
        options={{ title: 'Reset Password', headerBackVisible: true }}
      />
    </Stack>
  );
}
