import { useEffect } from 'react';
import { EmailOtpType, Session, User } from '@supabase/supabase-js';
import {
  PUBLIC_PROFILE_COLUMNS,
  useAuthStore,
} from '../../../stores/authStore';
import {
  supabase,
  isSupabaseConfigured,
  getSupabaseConfigError,
} from '../../../lib/supabase';
import {
  SignInInput,
  SignUpInput,
  ProfileUpdateInput,
} from '../schemas/authSchemas';
import {
  formatAuthErrorMessage,
  getAuthRedirectUrl,
  parseAuthCallbackParams,
} from '../utils/authRedirect';
import { ServerVerificationStatus } from '../utils/authVerification';

export interface SignUpResult {
  user: User | null;
  session: Session | null;
  needsEmailVerification: boolean;
  isExistingUnconfirmedOrDuplicate: boolean;
}

export interface AuthCallbackResult {
  ok: boolean;
  flowType: 'signup' | 'recovery' | 'email_change' | 'unknown';
  session?: Session | null;
  email?: string;
  errorCode?: string;
  message: string;
}

export interface FreshVerificationCheckResult {
  hasSession: boolean;
  verified: boolean;
  status: ServerVerificationStatus;
  user: User | null;
  reason?: string;
}

export const useAuth = () => {
  const {
    session,
    user,
    profile,
    isServerVerified,
    verificationStatus,
    verificationError,
    pendingRecovery,
    isLoading,
    isInitialized,
    setPendingRecovery,
    setProfile,
    fetchProfile,
    verifySessionWithServer,
    clearAuthState,
    signOut,
    initializeAuth,
  } = useAuthStore();

  useEffect(() => {
    if (!isInitialized) {
      initializeAuth();
    }
  }, [isInitialized, initializeAuth]);

  const ensureConfigured = () => {
    if (!isSupabaseConfigured()) {
      throw new Error(
        getSupabaseConfigError() ||
          'Supabase project is not configured. Please add your credentials to .env.'
      );
    }
  };

  const isEmailVerified = Boolean(
    session?.user && user?.email_confirmed_at && isServerVerified
  );
  const isLoggedIn = Boolean(session?.user && isEmailVerified && !pendingRecovery);

  const signIn = async ({ email, password }: SignInInput) => {
    ensureConfigured();

    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) throw error;

    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      console.log('[Auth] signInWithPassword verified session:', Boolean(data.session));
    }

    // Immediately verify authoritative email_confirmed_at status directly from Supabase server
    const check = await verifySessionWithServer(data.session ?? null);
    if (
      !data.session ||
      !data.user?.email_confirmed_at ||
      !check.verified ||
      !check.user?.email_confirmed_at
    ) {
      await signOut();

      if (check.status === 'unverified' || !data.user?.email_confirmed_at) {
        const unconfirmedErr = new Error(
          'Please verify your email first before signing in.'
        ) as Error & { code?: string };
        unconfirmedErr.code = 'email_not_confirmed';
        throw unconfirmedErr;
      }

      // Fail closed on network/server verification error during explicit sign-in
      throw new Error(
        check.reason ||
          'Unable to verify your email status with the server. Please try again.'
      );
    }

    return data;
  };

  const signUp = async ({
    fullName,
    email,
    password,
    userType,
    phone,
  }: SignUpInput): Promise<SignUpResult> => {
    ensureConfigured();

    // Ensure no existing/stale session remains before starting a fresh registration
    const { data: existingSessionData } = await supabase.auth.getSession();
    if (existingSessionData?.session || useAuthStore.getState().session) {
      await signOut();
    } else {
      clearAuthState();
    }

    const redirectTo = getAuthRedirectUrl();
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        emailRedirectTo: redirectTo,
        data: {
          full_name: fullName.trim(),
          user_type: userType,
          phone: phone?.trim() || null,
        },
      },
    });
    if (error) throw error;

    const identities = data.user?.identities;
    const isDuplicate = Boolean(
      data.user && Array.isArray(identities) && identities.length === 0
    );

    if (data.session) {
      const check = await verifySessionWithServer(data.session);
      if (!check.verified) {
        return {
          user: data.user,
          session: null,
          needsEmailVerification: true,
          isExistingUnconfirmedOrDuplicate: isDuplicate,
        };
      }
    } else {
      clearAuthState();
    }

    return {
      user: data.user,
      session: data.session,
      needsEmailVerification: Boolean(data.user && !data.session),
      isExistingUnconfirmedOrDuplicate: isDuplicate,
    };
  };

  const checkServerVerification = async (): Promise<FreshVerificationCheckResult> => {
    ensureConfigured();

    const { data: sessionData, error: sessionErr } =
      await supabase.auth.getSession();

    if (sessionErr || !sessionData?.session) {
      clearAuthState();
      return {
        hasSession: false,
        verified: false,
        status: 'unauthenticated',
        user: null,
        reason: 'Please sign in with your email and password after confirming your email link.',
      };
    }

    const check = await verifySessionWithServer(sessionData.session);
    return {
      hasSession: check.status !== 'unauthenticated' && check.status !== 'invalid_session',
      verified: check.verified,
      status: check.status,
      user: check.user,
      reason: check.reason,
    };
  };

  const resendVerificationEmail = async (email: string) => {
    ensureConfigured();
    const trimmed = email.trim();
    if (!trimmed) {
      throw new Error('Please enter your email address.');
    }

    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: trimmed,
      options: {
        emailRedirectTo: getAuthRedirectUrl(),
      },
    });
    if (error) throw error;
  };

  const requestPasswordReset = async (email: string) => {
    ensureConfigured();
    const trimmed = email.trim();
    if (!trimmed) {
      throw new Error('Please enter your email address.');
    }

    const { error } = await supabase.auth.resetPasswordForEmail(trimmed, {
      redirectTo: getAuthRedirectUrl(),
    });
    if (error) throw error;
  };

  const updatePassword = async (newPassword: string) => {
    ensureConfigured();

    const { data, error } = await supabase.auth.updateUser({
      password: newPassword,
    });
    if (error) throw error;

    setPendingRecovery(false);
    const { data: sessionData } = await supabase.auth.getSession();
    if (sessionData?.session) {
      await verifySessionWithServer(sessionData.session);
    }
    return data;
  };

  const completeAuthFromUrl = async (url: string): Promise<AuthCallbackResult> => {
    ensureConfigured();
    const parsed = parseAuthCallbackParams(url);
    const rawType = parsed.type;
    const flowType: AuthCallbackResult['flowType'] =
      rawType === 'recovery'
        ? 'recovery'
        : rawType === 'signup' || rawType === 'email'
        ? 'signup'
        : rawType === 'email_change'
        ? 'email_change'
        : 'unknown';

    if (parsed.error || parsed.errorCode || parsed.errorDescription) {
      const friendly = formatAuthErrorMessage({
        code: parsed.errorCode || parsed.error,
        message: parsed.errorDescription || parsed.error || 'Invalid verification link.',
      });
      return {
        ok: false,
        flowType,
        errorCode: parsed.errorCode || parsed.error,
        message: friendly,
      };
    }

    // 1. PKCE authorization code flow (?code=...)
    if (parsed.code) {
      const { data, error } = await supabase.auth.exchangeCodeForSession(parsed.code);
      if (error) {
        return {
          ok: false,
          flowType,
          errorCode: (error as { code?: string }).code,
          message: formatAuthErrorMessage(error),
        };
      }

      const exchangeRedirectType = (
        data as unknown as { redirectType?: string | null }
      )?.redirectType;

      const detectedFlow =
        flowType !== 'unknown'
          ? flowType
          : exchangeRedirectType === 'recovery' ||
            useAuthStore.getState().pendingRecovery
          ? 'recovery'
          : 'signup';

      if (detectedFlow === 'recovery') {
        setPendingRecovery(true);
      }

      const check = await verifySessionWithServer(data.session ?? null, {
        allowUnconfirmedRecovery: detectedFlow === 'recovery',
      });

      if (detectedFlow !== 'recovery' && !check.verified) {
        return {
          ok: false,
          flowType: detectedFlow,
          message:
            check.reason ||
            'Email confirmation could not be verified with the server. Please try signing in.',
        };
      }

      return {
        ok: true,
        flowType: detectedFlow,
        session: data.session,
        email: check.user?.email ?? data.session?.user?.email ?? undefined,
        message:
          detectedFlow === 'recovery'
            ? 'Recovery link verified. Please set your new password.'
            : 'Your email has been verified and your session is active.',
      };
    }

    // 2. Token hash OTP verification flow (?token_hash=...&type=...)
    if (parsed.tokenHash && parsed.type) {
      const { data, error } = await supabase.auth.verifyOtp({
        token_hash: parsed.tokenHash,
        type: parsed.type as EmailOtpType,
      });
      if (error) {
        return {
          ok: false,
          flowType,
          errorCode: (error as { code?: string }).code,
          message: formatAuthErrorMessage(error),
        };
      }

      if (flowType === 'recovery') {
        setPendingRecovery(true);
      }

      const check = await verifySessionWithServer(data.session ?? null, {
        allowUnconfirmedRecovery: flowType === 'recovery',
      });

      if (flowType !== 'recovery' && !check.verified) {
        return {
          ok: false,
          flowType,
          message:
            check.reason ||
            'Email confirmation could not be verified with the server. Please try signing in.',
        };
      }

      return {
        ok: true,
        flowType,
        session: data.session,
        email:
          check.user?.email ??
          data.session?.user?.email ??
          data.user?.email ??
          undefined,
        message:
          flowType === 'recovery'
            ? 'Recovery link verified. Please set your new password.'
            : 'Your email has been verified and your session is active.',
      };
    }

    // 3. Implicit token fragment flow (#access_token=...&refresh_token=...)
    if (parsed.accessToken && parsed.refreshToken) {
      const { data, error } = await supabase.auth.setSession({
        access_token: parsed.accessToken,
        refresh_token: parsed.refreshToken,
      });
      if (error) {
        return {
          ok: false,
          flowType,
          errorCode: (error as { code?: string }).code,
          message: formatAuthErrorMessage(error),
        };
      }

      if (flowType === 'recovery') {
        setPendingRecovery(true);
      }

      const check = await verifySessionWithServer(data.session ?? null, {
        allowUnconfirmedRecovery: flowType === 'recovery',
      });

      if (flowType !== 'recovery' && !check.verified) {
        return {
          ok: false,
          flowType,
          message:
            check.reason ||
            'Email confirmation could not be verified with the server. Please try signing in.',
        };
      }

      return {
        ok: true,
        flowType,
        session: data.session,
        email: check.user?.email ?? data.session?.user?.email ?? undefined,
        message:
          flowType === 'recovery'
            ? 'Recovery link verified. Please set your new password.'
            : 'Your email has been verified and your session is active.',
      };
    }

    return {
      ok: false,
      flowType,
      message:
        'This link does not contain a valid verification token or has already been used.',
    };
  };

  const updateProfile = async (values: ProfileUpdateInput) => {
    ensureConfigured();

    if (!user || !isEmailVerified) {
      throw new Error('Please sign in with a verified account first.');
    }

    const cleanPhone = values.phone?.trim() || null;
    const { data, error } = await supabase
      .from('profiles')
      .update({
        full_name: values.fullName.trim(),
        user_type: values.userType,
        bio: values.bio?.trim() || null,
        phone: cleanPhone,
        updated_at: new Date().toISOString(),
      } as any)
      .eq('id', user.id)
      .select(PUBLIC_PROFILE_COLUMNS)
      .single();

    if (error) throw error;

    const { data: priv } = await supabase.rpc('get_my_private_profile');
    const privRow = Array.isArray(priv) ? priv[0] : priv;
    const mergedProfile = {
      ...(data as any),
      phone: privRow?.phone ?? cleanPhone,
      is_admin: Boolean(privRow?.is_admin ?? false),
    };
    setProfile(mergedProfile);
    return mergedProfile;
  };

  const deleteAccount = async () => {
    ensureConfigured();

    if (!user || !isEmailVerified) {
      throw new Error('Please sign in with a verified account first.');
    }

    // Best-effort cleanup of user-owned storage objects via Storage API
    for (const bucket of ['food-listing-images', 'avatars'] as const) {
      try {
        const { data: objects } = await supabase.storage
          .from(bucket)
          .list(user.id, { limit: 100 });
        if (objects && objects.length > 0) {
          const paths = objects
            .filter((obj) => obj.name && !obj.name.endsWith('/'))
            .map((obj) => `${user.id}/${obj.name}`);
          if (paths.length > 0) {
            await supabase.storage.from(bucket).remove(paths);
          }
        }
      } catch {
        // Proceed with authoritative account deletion even if storage listing is empty/unavailable
      }
    }

    const { error } = await supabase.rpc('delete_my_account');
    if (error) throw error;

    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    clearAuthState();
  };

  return {
    session,
    user,
    profile,
    isServerVerified,
    verificationStatus,
    verificationError,
    pendingRecovery,
    isLoading,
    isInitialized,
    isEmailVerified,
    isLoggedIn,
    signIn,
    signUp,
    signOut,
    checkServerVerification,
    resendVerificationEmail,
    requestPasswordReset,
    updatePassword,
    completeAuthFromUrl,
    updateProfile,
    deleteAccount,
    refreshProfile: () => (user ? fetchProfile(user.id) : Promise.resolve()),
  };
};
