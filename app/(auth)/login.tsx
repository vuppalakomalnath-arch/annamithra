import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Input } from '../../src/components/ui/Input';
import { Button } from '../../src/components/ui/Button';
import { ConfigBanner } from '../../src/components/ui/ConfigBanner';
import { useAuth } from '../../src/features/auth/hooks/useAuth';
import { isSupabaseConfigured, getSupabaseConfigError } from '../../src/lib/supabase';
import { signInSchema } from '../../src/features/auth/schemas/authSchemas';
import {
  formatAuthErrorMessage,
  isUnconfirmedEmailError,
} from '../../src/features/auth/utils/authRedirect';
import { showAppAlert } from '../../src/utils/appAlert';

export default function LoginScreen() {
  const { email: paramEmail } = useLocalSearchParams<{ email?: string }>();
  const { signIn, isLoggedIn, pendingRecovery, verificationError } = useAuth();
  const [email, setEmail] = useState(paramEmail || '');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isLoggedIn && !pendingRecovery) {
      router.replace('/(tabs)');
    }
  }, [isLoggedIn, pendingRecovery]);

  const handleSignIn = async () => {
    setErrors({});
    setUnconfirmedEmail(null);

    if (!isSupabaseConfigured()) {
      showAppAlert(
        'Configuration Required',
        getSupabaseConfigError() || 'Please configure your Supabase credentials in .env.'
      );
      return;
    }

    const validation = signInSchema.safeParse({ email, password });
    if (!validation.success) {
      const fieldErrors: { [key: string]: string } = {};
      validation.error.issues.forEach((err) => {
        if (err.path[0]) fieldErrors[err.path[0].toString()] = err.message;
      });
      setErrors(fieldErrors);
      return;
    }

    try {
      setLoading(true);
      await signIn({ email, password });
      router.replace('/(tabs)');
    } catch (err: any) {
      const message = formatAuthErrorMessage(err);
      if (isUnconfirmedEmailError(err)) {
        const cleanEmail = email.trim();
        setUnconfirmedEmail(cleanEmail);
        showAppAlert('Email Verification Required', message, [
          {
            text: 'Verify / Resend Email',
            onPress: () =>
              router.push({
                pathname: '/(auth)/verify-email',
                params: { email: cleanEmail },
              }),
          },
          { text: 'OK', style: 'cancel' },
        ]);
      } else {
        showAppAlert('Sign In Failed', message);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      <View style={styles.header}>
        <Text style={styles.title}>Welcome Back</Text>
        <Text style={styles.subtitle}>Sign in to share or discover surplus food</Text>
      </View>

      <ConfigBanner />

      {!unconfirmedEmail && verificationError && (
        <View style={styles.unconfirmedBox}>
          <Text style={styles.unconfirmedTitle}>Verification Required</Text>
          <Text style={styles.unconfirmedText}>{verificationError}</Text>
        </View>
      )}

      {unconfirmedEmail && (
        <View style={styles.unconfirmedBox}>
          <Text style={styles.unconfirmedTitle}>Email Not Verified Yet</Text>
          <Text style={styles.unconfirmedText}>
            Please verify {unconfirmedEmail} before signing in.
          </Text>
          <Button
            title="Verify / Resend Confirmation Email"
            variant="outline"
            size="sm"
            onPress={() =>
              router.push({
                pathname: '/(auth)/verify-email',
                params: { email: unconfirmedEmail },
              })
            }
            style={{ marginTop: 10 }}
          />
        </View>
      )}

      <View style={styles.form}>
        <Input
          label="Email Address"
          placeholder="your.email@example.com"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          error={errors.email}
        />

        <Input
          label="Password"
          placeholder="Enter your password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          error={errors.password}
        />

        <Button
          title="Sign In"
          onPress={handleSignIn}
          loading={loading}
          style={styles.button}
        />

        <View style={styles.links}>
          <TouchableOpacity onPress={() => router.push('/(auth)/forgot-password')}>
            <Text style={styles.linkText}>Forgot password?</Text>
          </TouchableOpacity>

          <View style={styles.signupPrompt}>
            <Text style={styles.normalText}>Don&apos;t have an account? </Text>
            <TouchableOpacity onPress={() => router.push('/(auth)/register')}>
              <Text style={[styles.linkText, { fontWeight: '700' }]}>Sign Up</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flexGrow: 1,
    padding: 24,
    backgroundColor: '#ffffff',
  },
  header: {
    marginTop: 20,
    marginBottom: 32,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: '#111827',
  },
  subtitle: {
    fontSize: 15,
    color: '#6b7280',
    marginTop: 6,
  },
  unconfirmedBox: {
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 10,
    padding: 14,
    marginBottom: 16,
  },
  unconfirmedTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#92400e',
  },
  unconfirmedText: {
    fontSize: 12,
    color: '#b45309',
    marginTop: 4,
  },
  form: {
    width: '100%',
  },
  button: {
    marginTop: 10,
  },
  links: {
    marginTop: 24,
    alignItems: 'center',
    gap: 16,
  },
  signupPrompt: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  normalText: {
    fontSize: 14,
    color: '#4b5563',
  },
  linkText: {
    fontSize: 14,
    color: '#16a34a',
    fontWeight: '600',
  },
});
