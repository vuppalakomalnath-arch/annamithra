import React, { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { Stack, router, usePathname, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as Linking from 'expo-linking';
import { QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from '../src/lib/reactQuery';
import { ErrorBoundary } from '../src/components/ErrorBoundary';
import { useAuth } from '../src/features/auth/hooks/useAuth';
import {
  hasAuthCallbackPayload,
  parseAuthCallbackParams,
} from '../src/features/auth/utils/authRedirect';
import { isAuthRoutePath } from '../src/features/auth/utils/authVerification';

function AuthCoordinator() {
  const {
    isInitialized,
    isLoggedIn,
    verificationStatus,
    pendingRecovery,
  } = useAuth();
  const linkingUrl = Linking.useLinkingURL();
  const pathname = usePathname();
  const segments = useSegments();
  const handledRootUrls = useRef(new Set<string>());

  useEffect(() => {
    const incomingUrl =
      Platform.OS === 'web' &&
      typeof window !== 'undefined' &&
      window.location?.href
        ? window.location.href
        : linkingUrl;
    if (!incomingUrl) return;
    if (pathname === '/auth/callback') return;
    if (handledRootUrls.current.has(incomingUrl)) return;

    const parsed = parseAuthCallbackParams(incomingUrl);
    if (!hasAuthCallbackPayload(parsed)) return;

    handledRootUrls.current.add(incomingUrl);
    const params: Record<string, string> = {};
    if (parsed.code) params.code = parsed.code;
    if (parsed.tokenHash) params.token_hash = parsed.tokenHash;
    if (parsed.type) params.type = parsed.type;
    if (parsed.accessToken) params.access_token = parsed.accessToken;
    if (parsed.refreshToken) params.refresh_token = parsed.refreshToken;
    if (parsed.error) params.error = parsed.error;
    if (parsed.errorCode) params.error_code = parsed.errorCode;
    if (parsed.errorDescription) params.error_description = parsed.errorDescription;

    router.replace({
      pathname: '/auth/callback',
      params,
    });
  }, [linkingUrl, pathname]);

  useEffect(() => {
    if (!isInitialized) return;

    if (pendingRecovery && pathname !== '/reset-password') {
      router.replace('/(auth)/reset-password');
      return;
    }

    const inAuthFlow = isAuthRoutePath(pathname, segments[0]);

    // Fail closed: block any protected route unless verified by Supabase server
    if (!isLoggedIn && !inAuthFlow) {
      if (verificationStatus === 'unverified') {
        router.replace('/(auth)/verify-email');
      } else {
        router.replace('/(auth)/login');
      }
    }
  }, [isInitialized, isLoggedIn, verificationStatus, pendingRecovery, pathname, segments]);

  return null;
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <AuthCoordinator />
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
              options={{ headerShown: false }}
            />
            <Stack.Screen
              name="auth/callback"
              options={{
                headerShown: true,
                title: 'Email Verification',
                headerBackVisible: false,
              }}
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
