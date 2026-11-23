import React from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from '../src/lib/reactQuery';
import { ErrorBoundary } from '../src/components/ErrorBoundary';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <StatusBar style="dark" />
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen
              name="listing/[id]"
              options={{
                headerShown: true,
                title: 'Food Details',
                headerBackTitle: 'Back',
              }}
            />
            <Stack.Screen
              name="claim/[id]"
              options={{
                headerShown: true,
                title: 'Claim & Handover',
                headerBackTitle: 'Back',
              }}
            />
            <Stack.Screen
              name="chat/[id]"
              options={{
                headerShown: true,
                title: 'Direct Chat',
                headerBackTitle: 'Back',
              }}
            />
            <Stack.Screen
              name="(auth)"
              options={{ headerShown: false, presentation: 'modal' }}
            />
            <Stack.Screen
              name="moderation/report"
              options={{
                headerShown: true,
                title: 'Submit Report',
                presentation: 'modal',
              }}
            />
            <Stack.Screen
              name="moderation/admin"
              options={{
                headerShown: true,
                title: 'Moderation Console',
              }}
            />
          </Stack>
        </QueryClientProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
