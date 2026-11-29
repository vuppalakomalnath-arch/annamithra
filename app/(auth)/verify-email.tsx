import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Input } from '../../src/components/ui/Input';
import { Button } from '../../src/components/ui/Button';
import { Card } from '../../src/components/ui/Card';
import { ConfigBanner } from '../../src/components/ui/ConfigBanner';
import { useAuth } from '../../src/features/auth/hooks/useAuth';
import { forgotPasswordSchema } from '../../src/features/auth/schemas/authSchemas';
import {
  extractRateLimitCooldownSeconds,
  formatAuthErrorMessage,
  getExpoGoRedirectWarning,
  isRateLimitError,
} from '../../src/features/auth/utils/authRedirect';
import { showAppAlert } from '../../src/utils/appAlert';

const RESEND_COOLDOWN_SECONDS = 60;

export default function VerifyEmailScreen() {
  const { email: paramEmail, justSignedUp } = useLocalSearchParams<{
    email?: string;
    justSignedUp?: string;
  }>();
  const {
    resendVerificationEmail,
    checkServerVerification,
    isLoggedIn,
    user,
  } = useAuth();

  const [email, setEmail] = useState(paramEmail || '');
  const [emailError, setEmailError] = useState<string | undefined>();
  const [resending, setResending] = useState(false);
  const [checkingVerification, setCheckingVerification] = useState(false);
  const [cooldown, setCooldown] = useState(
    justSignedUp === '1' ? RESEND_COOLDOWN_SECONDS : 0
  );
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [devRedirectWarning] = useState<string | null>(() =>
    getExpoGoRedirectWarning()
  );

  useEffect(() => {
    if (!isLoggedIn) return;
    const matchesTargetEmail =
      !paramEmail ||
      user?.email?.toLowerCase() === paramEmail.trim().toLowerCase();
    if (matchesTargetEmail && user?.email_confirmed_at) {
      router.replace('/(tabs)');
    }
  }, [isLoggedIn, paramEmail, user]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleResend = async () => {
    if (cooldown > 0 || resending) return;

    setEmailError(undefined);
    setErrorMessage(null);
    setStatusMessage(null);

    const validation = forgotPasswordSchema.safeParse({ email });
    if (!validation.success) {
      const msg =
        validation.error.issues[0]?.message || 'Please enter a valid email address.';
      setEmailError(msg);
      return;
    }

    const cleanEmail = validation.data.email;

    try {
      setResending(true);
      await resendVerificationEmail(cleanEmail);
      setCooldown(RESEND_COOLDOWN_SECONDS);
      setStatusMessage(
        `A fresh verification link has been sent to ${cleanEmail}. Please check your inbox and spam folder.`
      );
    } catch (err) {
      const msg = formatAuthErrorMessage(err);
      if (isRateLimitError(err)) {
        const waitSeconds = extractRateLimitCooldownSeconds(
          err,
          RESEND_COOLDOWN_SECONDS
        );
        setCooldown(waitSeconds);
      }
      setErrorMessage(msg);
      showAppAlert('Could Not Resend Email', msg);
    } finally {
      setResending(false);
    }
  };

  /**
   * Performs an authoritative Supabase server check before ever allowing navigation.
   * Never navigates directly to the dashboard without verified email_confirmed_at.
   */
  const handleCheckVerificationAndSignIn = async () => {
    if (checkingVerification) return;
    setErrorMessage(null);

    try {
      setCheckingVerification(true);
      const check = await checkServerVerification();

      if (check.verified && check.user?.email_confirmed_at) {
        const targetEmail = (paramEmail || email).trim().toLowerCase();
        const matchesTarget =
          !targetEmail ||
          check.user.email?.toLowerCase() === targetEmail;

        if (matchesTarget) {
          router.replace('/(tabs)');
          return;
        }
      }

      if (!check.hasSession) {
        const pendingMsg =
          'Verification not detected yet. Please open the confirmation link in your email inbox first.';
        setErrorMessage(pendingMsg);
        showAppAlert(
          'Verification Not Detected Yet',
          `${pendingMsg}\n\nIf you already clicked the confirmation link on another device or browser, you can sign in to check your account status.`,
          [
            {
              text: 'Stay Here (Check Email)',
              style: 'cancel',
            },
            {
              text: 'Go to Sign In',
              onPress: () =>
                router.replace({
                  pathname: '/(auth)/login',
                  params: email ? { email: email.trim() } : undefined,
                }),
            },
          ]
        );
        return;
      }

      const msg =
        check.reason ||
        'Please verify your email first before signing in.';
      setErrorMessage(msg);
      showAppAlert('Email Not Verified', msg);
    } catch (err) {
      const msg = formatAuthErrorMessage(err);
      setErrorMessage(msg);
      showAppAlert('Verification Check Failed', msg);
    } finally {
      setCheckingVerification(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <ConfigBanner />

      <View style={styles.iconWrapper}>
        <Ionicons name="mail-unread-outline" size={56} color="#16a34a" />
      </View>

      <Text style={styles.title}>Verify Your Email</Text>
      <Text style={styles.subtitle}>
        We sent a confirmation link to verify your account before you can sign in.
      </Text>

      <Card style={styles.infoCard}>
        <Text style={styles.stepTitle}>Next steps:</Text>
        <Text style={styles.stepText}>
          1. Open the inbox for{' '}
          <Text style={styles.emailHighlight}>{email || 'your email address'}</Text>.
        </Text>
        <Text style={styles.stepText}>
          2. Look for an email from FoodShare (also check Spam / Promotions).
        </Text>
        <Text style={styles.stepText}>
          3. Tap the confirmation link in the email to return to FoodShare and activate your account.
        </Text>
      </Card>

      {devRedirectWarning && (
        <View style={styles.warningBanner}>
          <Ionicons name="warning-outline" size={18} color="#92400e" />
          <Text style={styles.warningText}>{devRedirectWarning}</Text>
        </View>
      )}

      {statusMessage && (
        <View style={styles.successBanner}>
          <Ionicons name="checkmark-circle" size={18} color="#15803d" />
          <Text style={styles.successText}>{statusMessage}</Text>
        </View>
      )}

      {errorMessage && (
        <View style={styles.errorBanner}>
          <Ionicons name="alert-circle" size={18} color="#b91c1c" />
          <Text style={styles.errorText}>{errorMessage}</Text>
        </View>
      )}

      {!paramEmail && (
        <Input
          label="Email Address"
          placeholder="your.email@example.com"
          value={email}
          onChangeText={(text) => {
            setEmail(text);
            if (emailError) setEmailError(undefined);
          }}
          autoCapitalize="none"
          keyboardType="email-address"
          error={emailError}
        />
      )}

      <Button
        title={
          cooldown > 0
            ? `Resend Verification Email (${cooldown}s)`
            : 'Resend Verification Email'
        }
        variant="outline"
        onPress={handleResend}
        loading={resending}
        disabled={cooldown > 0 || resending}
        style={styles.button}
      />

      <Button
        title="Verified Already, Sign In"
        onPress={handleCheckVerificationAndSignIn}
        loading={checkingVerification}
        disabled={checkingVerification}
        style={styles.button}
      />

      <Button
        title="Use a Different Email"
        variant="ghost"
        onPress={() => router.replace('/(auth)/register')}
        style={styles.button}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    padding: 24,
    backgroundColor: '#ffffff',
  },
  iconWrapper: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: '#dcfce7',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginTop: 16,
    marginBottom: 20,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    color: '#111827',
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 14,
    color: '#6b7280',
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 20,
    lineHeight: 20,
  },
  infoCard: {
    backgroundColor: '#f9fafb',
    marginBottom: 16,
  },
  stepTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 8,
  },
  stepText: {
    fontSize: 13,
    color: '#374151',
    lineHeight: 20,
    marginBottom: 4,
  },
  emailHighlight: {
    fontWeight: '700',
    color: '#15803d',
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  successText: {
    flex: 1,
    fontSize: 13,
    color: '#166534',
    lineHeight: 18,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    color: '#991b1b',
    lineHeight: 18,
  },
  warningBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  warningText: {
    flex: 1,
    fontSize: 12,
    color: '#92400e',
    lineHeight: 18,
  },
  button: {
    marginTop: 10,
  },
});
