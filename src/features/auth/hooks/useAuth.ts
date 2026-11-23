import { useEffect } from 'react';
import { AuthChangeEvent, Session } from '@supabase/supabase-js';
import { useAuthStore } from '../../../stores/authStore';
import { supabase, isSupabaseConfigured, getSupabaseConfigError } from '../../../lib/supabase';
import { SignInInput, SignUpInput, ProfileUpdateInput } from '../schemas/authSchemas';

export const useAuth = () => {
  const {
    session,
    user,
    profile,
    isLoading,
    isInitialized,
    setSession,
    setProfile,
    fetchProfile,
    signOut,
    initializeAuth,
  } = useAuthStore();

  useEffect(() => {
    if (!isInitialized) {
      initializeAuth();
    }

    if (!isSupabaseConfigured()) {
      return;
    }

    const { data: authListener } = supabase.auth.onAuthStateChange(
      async (_event: AuthChangeEvent, currentSession: Session | null) => {
        setSession(currentSession);
        if (currentSession?.user) {
          await fetchProfile(currentSession.user.id);
        } else {
          setProfile(null);
        }
      }
    );

    return () => {
      authListener?.subscription?.unsubscribe();
    };
  }, [isInitialized]);

  const signIn = async ({ email, password }: SignInInput) => {
    if (!isSupabaseConfigured()) {
      throw new Error(
        getSupabaseConfigError() ||
          'Supabase project is not configured. Please add your credentials to .env.'
      );
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) throw error;
    if (data.user) {
      await fetchProfile(data.user.id);
    }
    return data;
  };

  const signUp = async ({ fullName, email, password, userType, phone }: SignUpInput) => {
    if (!isSupabaseConfigured()) {
      throw new Error(
        getSupabaseConfigError() ||
          'Supabase project is not configured. Please add your credentials to .env.'
      );
    }

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          user_type: userType,
          phone: phone || null,
        },
      },
    });
    if (error) throw error;
    if (data.user) {
      await fetchProfile(data.user.id);
    }
    return data;
  };

  const updateProfile = async (values: ProfileUpdateInput) => {
    if (!isSupabaseConfigured()) {
      throw new Error(
        getSupabaseConfigError() || 'Supabase project is not configured.'
      );
    }

    if (!user) throw new Error('Not authenticated');

    const { data, error } = await supabase
      .from('profiles')
      .update({
        full_name: values.fullName,
        user_type: values.userType,
        bio: values.bio || null,
        phone: values.phone || null,
        updated_at: new Date().toISOString(),
      } as any)
      .eq('id', user.id)
      .select()
      .single();

    if (error) throw error;
    setProfile(data as any);
    return data;
  };

  return {
    session,
    user,
    profile,
    isLoading,
    isLoggedIn: !!session?.user,
    signIn,
    signUp,
    signOut,
    updateProfile,
    refreshProfile: () => (user ? fetchProfile(user.id) : Promise.resolve()),
  };
};
