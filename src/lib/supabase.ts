import { createClient } from '@supabase/supabase-js';
import { supabaseAuthStorage } from './secureStorage';

const rawUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
const rawKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();

export interface SupabaseConfigStatus {
  isConfigured: boolean;
  error: string | null;
  url: string | null;
}

/**
 * Validates whether real Supabase credentials have been provided
 * and ensures placeholder/dummy URLs are not used at runtime.
 */
export const getSupabaseConfigStatus = (): SupabaseConfigStatus => {
  if (!rawUrl || !rawKey) {
    return {
      isConfigured: false,
      error:
        'Supabase credentials are missing. Please add your actual EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY to your .env file.',
      url: null,
    };
  }

  const isPlaceholderUrl =
    rawUrl.includes('placeholder') ||
    rawUrl.includes('your-project-id') ||
    rawUrl === 'https://.supabase.co';

  const isPlaceholderKey =
    rawKey.includes('placeholder') ||
    rawKey.includes('your-anon-public-key');

  if (isPlaceholderUrl || isPlaceholderKey) {
    return {
      isConfigured: false,
      error:
        'Active configuration contains placeholder Supabase credentials. Please replace them with your actual Project URL and Anon Public Key in .env.',
      url: null,
    };
  }

  const isLocal =
    rawUrl.startsWith('http://localhost') ||
    rawUrl.startsWith('http://10.0.2.2') ||
    rawUrl.startsWith('http://127.0.0.1');

  if (!rawUrl.startsWith('https://') && !isLocal) {
    return {
      isConfigured: false,
      error:
        'EXPO_PUBLIC_SUPABASE_URL must be a valid URL starting with https:// (or http://localhost for local development).',
      url: null,
    };
  }

  return {
    isConfigured: true,
    error: null,
    url: rawUrl,
  };
};

export const isSupabaseConfigured = (): boolean => getSupabaseConfigStatus().isConfigured;
export const getSupabaseConfigError = (): string | null => getSupabaseConfigStatus().error;

// Use safe loopback fallback strictly to satisfy createClient initialization without crashing React Native bundle import
const status = getSupabaseConfigStatus();
const safeUrl = status.isConfigured && rawUrl ? rawUrl : 'https://unconfigured-local-app.supabase.co';
const safeKey = status.isConfigured && rawKey ? rawKey : 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.unconfigured';

export const supabase = createClient(safeUrl, safeKey, {
  auth: {
    storage: supabaseAuthStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    flowType: 'pkce',
  },
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
});
