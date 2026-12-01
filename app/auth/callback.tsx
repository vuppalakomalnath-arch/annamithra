import React, { useEffect, useMemo, useRef, useState } from "react";
import { Platform, View, Text, StyleSheet } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import * as Linking from "expo-linking";
import { Ionicons } from "@expo/vector-icons";
import { Button } from "../../src/components/ui/Button";
import { LoadingState } from "../../src/components/ui/LoadingState";
import {
  useAuth,
  AuthCallbackResult,
} from "../../src/features/auth/hooks/useAuth";
import { useAuthStore } from "../../src/stores/authStore";
import {
  getAuthCallbackDedupKey,
  hasAuthCallbackPayload,
  parseAuthCallbackParams,
} from "../../src/features/auth/utils/authRedirect";

const processedCallbackKeys = new Set<string>();

export default function AuthCallbackScreen() {
  const searchParams =
    useLocalSearchParams<Record<string, string | string[]>>();
  const linkingUrl = Linking.useLinkingURL();
  const { completeAuthFromUrl } = useAuth();

  const [status, setStatus] = useState<"verifying" | "success" | "error">(
    "verifying",
  );
  const [result, setResult] = useState<AuthCallbackResult | null>(null);
  const mountedRef = useRef(true);
  const runningRef = useRef(false);
  const completedRef = useRef(false);

  const searchQuery = useMemo(() => {
    const qs = new URLSearchParams();
    Object.entries(searchParams)
      .sort(([a], [b]) => a.localeCompare(b))
      .forEach(([key, val]) => {
        if (typeof val === "string" && val) {
          qs.set(key, val);
        } else if (Array.isArray(val) && val[0]) {
          qs.set(key, val[0]);
        }
      });
    return qs.toString();
  }, [searchParams]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const resolveCallback = async () => {
      if (runningRef.current || completedRef.current) return;

      let targetUrl =
        Platform.OS === "web" &&
        typeof window !== "undefined" &&
        window.location?.href
          ? window.location.href
          : linkingUrl || (await Linking.getInitialURL());

      // Reconstruct URL from router search params if raw Linking URL doesn't carry params
      if (
        (!targetUrl ||
          !hasAuthCallbackPayload(parseAuthCallbackParams(targetUrl))) &&
        searchQuery
      ) {
        const baseCallbackUrl = Linking.createURL("auth/callback");
        const separator = baseCallbackUrl.includes("?") ? "&" : "?";
        targetUrl = `${baseCallbackUrl}${separator}${searchQuery}`;
      }

      if (!targetUrl) {
        if (mountedRef.current) {
          setStatus("error");
          setResult({
            ok: false,
            flowType: "unknown",
            message: "No verification parameters were found in the link.",
          });
        }
        return;
      }

      const parsed = parseAuthCallbackParams(targetUrl);
      const dedupKey = getAuthCallbackDedupKey(parsed) || targetUrl;

      if (processedCallbackKeys.has(dedupKey)) {
        if (mountedRef.current && !runningRef.current && !completedRef.current) {
          const authState = useAuthStore.getState();
          if (authState.isServerVerified && authState.user?.email_confirmed_at) {
            completedRef.current = true;
            setStatus("success");
            setResult({
              ok: true,
              flowType: authState.pendingRecovery ? "recovery" : "signup",
              email: authState.user.email ?? undefined,
              message: "Your email has been verified and your session is active.",
            });
          } else {
            setStatus("error");
            setResult({
              ok: false,
              flowType: "unknown",
              message:
                "This verification link has already been processed. Please sign in or request a new link.",
            });
          }
        }
        return;
      }

      runningRef.current = true;
      processedCallbackKeys.add(dedupKey);
      if (mountedRef.current) setStatus("verifying");

      const scrubWebAuthParams = () => {
        if (
          Platform.OS === "web" &&
          typeof window !== "undefined" &&
          window.history?.replaceState
        ) {
          window.history.replaceState(
            window.history.state,
            "",
            window.location.pathname,
          );
        }
      };

      try {
        const outcome = await completeAuthFromUrl(targetUrl);
        if (!mountedRef.current) return;

        setResult(outcome);
        scrubWebAuthParams();
        if (outcome.ok) {
          completedRef.current = true;
          setStatus("success");
          if (outcome.flowType === "recovery") {
            router.replace("/(auth)/reset-password");
          }
        } else {
          setStatus("error");
        }
      } catch (err: any) {
        if (!mountedRef.current) return;
        scrubWebAuthParams();
        setStatus("error");
        setResult({
          ok: false,
          flowType: "unknown",
          message: err?.message || "Unable to verify authentication link.",
        });
      } finally {
        runningRef.current = false;
      }
    };

    resolveCallback();
  }, [linkingUrl, searchQuery]);

  useEffect(() => {
    if (status === "verifying") return;
    if (
      Platform.OS !== "web" ||
      typeof window === "undefined" ||
      !window.history?.replaceState
    ) {
      return;
    }
    const scrub = () => {
      if (window.location.search || window.location.hash) {
        window.history.replaceState(
          window.history.state,
          "",
          window.location.pathname,
        );
      }
    };
    scrub();
    const t1 = setTimeout(scrub, 100);
    const t2 = setTimeout(scrub, 400);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [status]);

  if (status === "verifying") {
    return (
      <View style={styles.container}>
        <LoadingState message="Verifying your email link..." />
      </View>
    );
  }

  if (status === "success") {
    const isRecovery = result?.flowType === "recovery";
    return (
      <View style={styles.container}>
        <View style={styles.successIcon}>
          <Ionicons name="checkmark-circle" size={64} color="#16a34a" />
        </View>
        <Text style={styles.title}>
          {isRecovery ? "Reset Link Verified" : "Email Verified!"}
        </Text>
        <Text style={styles.message}>
          {result?.message ||
            "Your email has been verified and your FoodShare session is now active."}
        </Text>
        {result?.email && <Text style={styles.emailBadge}>{result.email}</Text>}

        <Button
          title={isRecovery ? "Set New Password" : "Continue to FoodShare"}
          onPress={() =>
            router.replace(isRecovery ? "/(auth)/reset-password" : "/(tabs)")
          }
          style={styles.button}
        />
      </View>
    );
  }

  const isRecovery = result?.flowType === "recovery";

  return (
    <View style={styles.container}>
      <View style={styles.errorIcon}>
        <Ionicons name="alert-circle" size={64} color="#dc2626" />
      </View>
      <Text style={styles.title}>Verification Link Issue</Text>
      <Text style={styles.message}>
        {result?.message ||
          "This link is invalid, expired, or has already been used."}
      </Text>
      <Text style={styles.hint}>
        If you opened the confirmation link in another browser or device, your
        email may already be confirmed—try signing in directly.
      </Text>

      <Button
        title="Go to Sign In"
        onPress={() => router.replace("/(auth)/login")}
        style={styles.button}
      />

      {isRecovery ? (
        <Button
          title="Request New Password Reset"
          variant="outline"
          onPress={() => router.replace("/(auth)/forgot-password")}
          style={styles.button}
        />
      ) : (
        <Button
          title="Resend Verification Email"
          variant="outline"
          onPress={() => router.replace("/(auth)/verify-email")}
          style={styles.button}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ffffff",
  },
  successIcon: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: "#dcfce7",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
  },
  errorIcon: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: "#fee2e2",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
  },
  title: {
    fontSize: 24,
    fontWeight: "800",
    color: "#111827",
    textAlign: "center",
  },
  message: {
    fontSize: 15,
    color: "#374151",
    textAlign: "center",
    marginTop: 10,
    lineHeight: 22,
  },
  emailBadge: {
    marginTop: 10,
    fontSize: 13,
    fontWeight: "700",
    color: "#15803d",
    backgroundColor: "#f0fdf4",
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 16,
  },
  hint: {
    fontSize: 12,
    color: "#6b7280",
    textAlign: "center",
    marginTop: 12,
    lineHeight: 18,
  },
  button: {
    width: "100%",
    marginTop: 14,
  },
});
