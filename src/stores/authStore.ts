import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { queryClient } from '../lib/reactQuery';
import { useDraftListingStore } from './draftListingStore';
import { clearSignedUrlCache } from '../lib/storageUrls';
import { Profile } from '../types/models';
import {
  evaluateServerUserVerification,
  ServerVerificationStatus,
} from '../features/auth/utils/authVerification';

const PENDING_RECOVERY_STORAGE_KEY = 'foodshare_pending_recovery_uid';
export const PUBLIC_PROFILE_COLUMNS =
  'id, full_name, avatar_url, user_type, bio, created_at, updated_at';

let authSubscriptionInitialized = false;
let initAuthPromise: Promise<void> | null = null;
let inFlightVerificationKey: string | null = null;
let inFlightVerificationPromise: Promise<{
  verified: boolean;
  status: ServerVerificationStatus;
  user: User | null;
  reason?: string;
}> | null = null;

interface AuthState {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  isServerVerified: boolean;
  verificationStatus: ServerVerificationStatus;
  verificationError: string | null;
  pendingRecovery: boolean;
  isLoading: boolean;
  isInitialized: boolean;
  setSession: (session: Session | null) => void;
  setProfile: (profile: Profile | null) => void;
  setPendingRecovery: (pending: boolean) => void;
  fetchProfile: (userId: string, verifiedUser?: User | null) => Promise<void>;
  verifySessionWithServer: (
    candidateSession: Session | null,
    options?: { allowUnconfirmedRecovery?: boolean }
  ) => Promise<{
    verified: boolean;
    status: ServerVerificationStatus;
    user: User | null;
    reason?: string;
  }>;
  clearAuthState: () => void;
  signOut: () => Promise<void>;
  initializeAuth: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  session: null,
  user: null,
  profile: null,
  isServerVerified: false,
  verificationStatus: 'unauthenticated',
  verificationError: null,
  pendingRecovery: false,
  isLoading: true,
  isInitialized: false,

  setSession: (session) =>
    set({
      session,
      user: session?.user ?? null,
    }),

  setProfile: (profile) => set({ profile }),

  setPendingRecovery: (pendingRecovery) => {
    set({ pendingRecovery });
    if (pendingRecovery) {
      const uid = get().user?.id || get().session?.user?.id || 'pending';
      AsyncStorage.setItem(PENDING_RECOVERY_STORAGE_KEY, uid).catch(() => {});
    } else {
      AsyncStorage.removeItem(PENDING_RECOVERY_STORAGE_KEY).catch(() => {});
    }
  },

  clearAuthState: () => {
    queryClient.clear();
    clearSignedUrlCache();
    AsyncStorage.removeItem(PENDING_RECOVERY_STORAGE_KEY).catch(() => {});
    useDraftListingStore.getState().clearDraft().catch(() => {});
    set({
      session: null,
      user: null,
      profile: null,
      isServerVerified: false,
      verificationStatus: 'unauthenticated',
      verificationError: null,
      pendingRecovery: false,
    });
  },

  fetchProfile: async (userId: string, verifiedUser?: User | null) => {
    try {
      if (!isSupabaseConfigured()) return;
      const { data, error } = await supabase
        .from('profiles')
        .select(PUBLIC_PROFILE_COLUMNS)
        .eq('id', userId)
        .maybeSingle();

      const mergePrivateFields = async (
        publicRow: Record<string, any>,
        fallbackPhone: string | null = null
      ): Promise<Profile> => {
        const { data: priv } = await supabase.rpc('get_my_private_profile');
        const privRow = Array.isArray(priv) ? priv[0] : priv;
        return {
          ...(publicRow as Profile),
          is_admin: Boolean(privRow?.is_admin ?? false),
          phone: privRow?.phone ?? fallbackPhone,
        };
      };

      if (!error && data) {
        set({ profile: await mergePrivateFields(data) });
        return;
      }

      // Only create missing profile details once the server has confirmed email_confirmed_at
      if (!error && !data && verifiedUser?.email_confirmed_at) {
        const meta = (verifiedUser.user_metadata || {}) as Record<string, any>;
        const validTypes = ['individual', 'household', 'restaurant', 'organization'];
        const userType = validTypes.includes(meta.user_type)
          ? meta.user_type
          : 'individual';
        const initialPhone = typeof meta.phone === 'string' ? meta.phone : null;

        const { data: created, error: insertError } = await supabase
          .from('profiles')
          .upsert(
            {
              id: userId,
              full_name:
                typeof meta.full_name === 'string' && meta.full_name.trim()
                  ? meta.full_name.trim()
                  : 'Community Member',
              user_type: userType,
              avatar_url:
                typeof meta.avatar_url === 'string' ? meta.avatar_url : null,
              phone: initialPhone,
            } as any,
            { onConflict: 'id' }
          )
          .select(PUBLIC_PROFILE_COLUMNS)
          .maybeSingle();

        if (!insertError && created) {
          set({ profile: await mergePrivateFields(created, initialPhone) });
        }
      }
    } catch (e) {
      console.error('Failed to fetch user profile:', e);
    }
  },

  verifySessionWithServer: async (candidateSession, options) => {
    if (!candidateSession || !isSupabaseConfigured()) {
      get().clearAuthState();
      return {
        verified: false,
        status: 'unauthenticated' as ServerVerificationStatus,
        user: null,
      };
    }

    const dedupKey = `${candidateSession.access_token}:${
      options?.allowUnconfirmedRecovery ? 'recovery' : 'strict'
    }`;

    if (inFlightVerificationPromise && inFlightVerificationKey === dedupKey) {
      return inFlightVerificationPromise;
    }

    const runVerification = async () => {
      try {
        const { data: userData, error: userError } = await supabase.auth.getUser();
        const evaluated = evaluateServerUserVerification({
          session: candidateSession,
          serverUser: userData?.user ?? null,
          serverError: userError,
        });

        if (typeof __DEV__ !== 'undefined' && __DEV__) {
          console.log('[Auth] verifySessionWithServer status:', evaluated.status);
        }

        if (evaluated.status === 'verified' && evaluated.user) {
          let isRestoredRecovery = get().pendingRecovery;
          if (!isRestoredRecovery && !options?.allowUnconfirmedRecovery) {
            try {
              const storedRecoveryUid = await AsyncStorage.getItem(PENDING_RECOVERY_STORAGE_KEY);
              if (
                storedRecoveryUid &&
                (storedRecoveryUid === evaluated.user.id || storedRecoveryUid === 'pending')
              ) {
                isRestoredRecovery = true;
              }
            } catch {
              // ignore storage error
            }
          }

          if (options?.allowUnconfirmedRecovery) {
            isRestoredRecovery = true;
          }

          set({
            session: candidateSession,
            user: evaluated.user,
            isServerVerified: true,
            verificationStatus: 'verified',
            verificationError: null,
            pendingRecovery: isRestoredRecovery,
          });
          if (!isRestoredRecovery) {
            await get().fetchProfile(evaluated.user.id, evaluated.user);
          }
          return {
            verified: !isRestoredRecovery,
            status: 'verified' as ServerVerificationStatus,
            user: evaluated.user,
          };
        }

        // Allow active password recovery session only if specifically flagged during recovery flow
        if (
          options?.allowUnconfirmedRecovery &&
          evaluated.status === 'unverified' &&
          evaluated.user
        ) {
          set({
            session: candidateSession,
            user: evaluated.user,
            isServerVerified: false,
            verificationStatus: 'unverified',
            verificationError: evaluated.reason ?? null,
          });
          return {
            verified: false,
            status: 'unverified' as ServerVerificationStatus,
            user: evaluated.user,
            reason: evaluated.reason,
          };
        }

        if (evaluated.shouldClearSession) {
          try {
            await supabase.auth.signOut();
          } catch (signOutErr) {
            console.warn('Error clearing unverified session:', signOutErr);
          }
          queryClient.clear();
          set({
            session: null,
            user: null,
            profile: null,
            isServerVerified: false,
            verificationStatus: evaluated.status,
            verificationError: evaluated.reason ?? null,
            pendingRecovery: false,
          });
        } else {
          // Fail closed on network/server error without storing session or user in memory
          set({
            session: null,
            user: null,
            profile: null,
            isServerVerified: false,
            verificationStatus: evaluated.status,
            verificationError: evaluated.reason ?? null,
          });
        }

        return {
          verified: false,
          status: evaluated.status,
          user: null,
          reason: evaluated.reason,
        };
      } catch (err) {
        // Fail closed on unexpected exception
        set({
          session: null,
          user: null,
          profile: null,
          isServerVerified: false,
          verificationStatus: 'network_error',
          verificationError:
            'Unable to confirm email verification status with the server. Check your connection and try again.',
        });
        return {
          verified: false,
          status: 'network_error' as ServerVerificationStatus,
          user: null,
          reason:
            'Unable to confirm email verification status with the server. Check your connection and try again.',
        };
      } finally {
        if (inFlightVerificationKey === dedupKey) {
          inFlightVerificationKey = null;
          inFlightVerificationPromise = null;
        }
      }
    };

    inFlightVerificationKey = dedupKey;
    inFlightVerificationPromise = runVerification();
    return inFlightVerificationPromise;
  },

  signOut: async () => {
    try {
      if (isSupabaseConfigured()) {
        await supabase.auth.signOut();
      }
    } catch (e) {
      console.error('Error signing out:', e);
    } finally {
      get().clearAuthState();
    }
  },

  initializeAuth: async () => {
    if (initAuthPromise) {
      return initAuthPromise;
    }

    initAuthPromise = (async () => {
      try {
        if (!isSupabaseConfigured()) {
          set({
            isLoading: false,
            isInitialized: true,
            isServerVerified: false,
            verificationStatus: 'unauthenticated',
          });
          return;
        }

        if (!authSubscriptionInitialized) {
          authSubscriptionInitialized = true;
          supabase.auth.onAuthStateChange(
            async (event: AuthChangeEvent, currentSession: Session | null) => {
              if (!currentSession) {
                queryClient.clear();
                set({
                  session: null,
                  user: null,
                  profile: null,
                  isServerVerified: false,
                  verificationStatus: 'unauthenticated',
                  verificationError: null,
                  pendingRecovery:
                    event === 'SIGNED_OUT' ? false : get().pendingRecovery,
                });
                return;
              }

              // INITIAL_SESSION is verified immediately below by initializeAuth()
              if (event === 'INITIAL_SESSION') {
                return;
              }

              const isRecovery = event === 'PASSWORD_RECOVERY';
              if (isRecovery) {
                set({ pendingRecovery: true });
              } else if (event === 'USER_UPDATED') {
                set({ pendingRecovery: false });
              }

              await get().verifySessionWithServer(currentSession, {
                allowUnconfirmedRecovery: isRecovery,
              });
            }
          );
        }

        const { data } = await supabase.auth.getSession();
        if (data?.session) {
          await get().verifySessionWithServer(data.session);
        } else {
          set({
            session: null,
            user: null,
            profile: null,
            isServerVerified: false,
            verificationStatus: 'unauthenticated',
          });
        }
      } catch (e) {
        console.error('Error initializing auth:', e);
        // Fail closed on initialization failure
        set({
          user: null,
          profile: null,
          isServerVerified: false,
          verificationStatus: 'network_error',
        });
      } finally {
        initAuthPromise = null;
        set({ isLoading: false, isInitialized: true });
      }
    })();

    return initAuthPromise;
  },
}));
