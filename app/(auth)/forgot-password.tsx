import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Input } from "../../src/components/ui/Input";
import { Button } from "../../src/components/ui/Button";
import { ConfigBanner } from "../../src/components/ui/ConfigBanner";
import { useAuth } from "../../src/features/auth/hooks/useAuth";
import {
  isSupabaseConfigured,
  getSupabaseConfigError,
} from "../../src/lib/supabase";
import { forgotPasswordSchema } from "../../src/features/auth/schemas/authSchemas";
import {
  formatAuthErrorMessage,
  getExpoGoRedirectWarning,
} from "../../src/features/auth/utils/authRedirect";
import { showAppAlert } from "../../src/utils/appAlert";

const COOLDOWN_SECONDS = 60;

export default function ForgotPasswordScreen() {
  const { requestPasswordReset } = useAuth();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [devRedirectWarning] = useState<string | null>(() =>
    getExpoGoRedirectWarning()
  );

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleReset = async () => {
    setError(undefined);

    if (!isSupabaseConfigured()) {
      showAppAlert(
        "Configuration Required",
        getSupabaseConfigError() ||
          "Please configure your Supabase credentials in .env.",
      );
      return;
    }

    const validation = forgotPasswordSchema.safeParse({ email });
    if (!validation.success) {
      setError(validation.error.issues[0]?.message || "Invalid email address.");
      return;
    }

    if (cooldown > 0) return;

    try {
      setLoading(true);
      await requestPasswordReset(validation.data.email);
      setSentTo(validation.data.email);
      setCooldown(COOLDOWN_SECONDS);
    } catch (err: any) {
      showAppAlert("Reset Failed", formatAuthErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Reset Password</Text>
      <Text style={styles.subtitle}>
        Enter the email associated with your account and we will send you a
        password recovery link.
      </Text>

      <ConfigBanner />

      {devRedirectWarning && (
        <View style={styles.warningBanner}>
          <Ionicons name="warning-outline" size={18} color="#92400e" />
          <Text style={styles.warningText}>{devRedirectWarning}</Text>
        </View>
      )}

      {sentTo && (
        <View style={styles.successBanner}>
          <Ionicons name="checkmark-circle" size={18} color="#15803d" />
          <Text style={styles.successText}>
            If an account is associated with {sentTo}, password recovery
            instructions have been sent. Open the link in your email to return
            to FoodShare and choose a new password.
          </Text>
        </View>
      )}

      <Input
        label="Email Address"
        placeholder="your.email@example.com"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        keyboardType="email-address"
        error={error}
      />

      <Button
        title={
          cooldown > 0
            ? `Resend Reset Email (${cooldown}s)`
            : "Send Reset Instructions"
        }
        onPress={handleReset}
        loading={loading}
        disabled={cooldown > 0}
        style={styles.button}
      />

      <Button
        title="Back to Sign In"
        variant="ghost"
        onPress={() => router.back()}
        style={styles.button}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 24,
    backgroundColor: "#ffffff",
  },
  title: {
    fontSize: 24,
    fontWeight: "800",
    color: "#111827",
    marginTop: 10,
  },
  subtitle: {
    fontSize: 14,
    color: "#6b7280",
    marginTop: 6,
    marginBottom: 24,
    lineHeight: 20,
  },
  successBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#f0fdf4",
    borderWidth: 1,
    borderColor: "#bbf7d0",
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  successText: {
    flex: 1,
    fontSize: 13,
    color: "#166534",
    lineHeight: 18,
  },
  warningBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: "#fffbeb",
    borderWidth: 1,
    borderColor: "#fde68a",
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  warningText: {
    flex: 1,
    fontSize: 12,
    color: "#92400e",
    lineHeight: 17,
  },
  button: {
    marginTop: 10,
  },
});
