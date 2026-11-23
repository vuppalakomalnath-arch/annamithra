import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { router } from 'expo-router';
import { Input } from '../../src/components/ui/Input';
import { Button } from '../../src/components/ui/Button';
import { ConfigBanner } from '../../src/components/ui/ConfigBanner';
import { useAuth } from '../../src/features/auth/hooks/useAuth';
import { isSupabaseConfigured, getSupabaseConfigError } from '../../src/lib/supabase';
import { signInSchema } from '../../src/features/auth/schemas/authSchemas';

export default function LoginScreen() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [loading, setLoading] = useState(false);

  const handleSignIn = async () => {
    setErrors({});

    if (!isSupabaseConfigured()) {
      Alert.alert(
        'Configuration Required',
        getSupabaseConfigError() || 'Please configure your Supabase credentials in .env.'
      );
      return;
    }

    const validation = signInSchema.safeParse({ email, password });
    if (!validation.success) {
      const fieldErrors: { [key: string]: string } = {};
      validation.error.errors.forEach((err) => {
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
      Alert.alert('Sign In Failed', err.message || 'Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  const fillQuickAccount = (demoEmail: string) => {
    setEmail(demoEmail);
    setPassword('FoodShare123!');
  };

  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      <View style={styles.header}>
        <Text style={styles.title}>Welcome Back</Text>
        <Text style={styles.subtitle}>Sign in to share or discover surplus food</Text>
      </View>

      <ConfigBanner />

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

        <View style={styles.testAccountBox}>
          <Text style={styles.testAccountTitle}>Quick Test Credentials:</Text>
          <View style={styles.testBtnRow}>
            <TouchableOpacity
              onPress={() => fillQuickAccount('donor@foodshare.local')}
              style={styles.chip}
            >
              <Text style={styles.chipText}>Fill Donor</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => fillQuickAccount('receiver@foodshare.local')}
              style={styles.chip}
            >
              <Text style={styles.chipText}>Fill Receiver</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.links}>
          <TouchableOpacity onPress={() => router.push('/(auth)/forgot-password')}>
            <Text style={styles.linkText}>Forgot password?</Text>
          </TouchableOpacity>

          <View style={styles.signupPrompt}>
            <Text style={styles.normalText}>Don't have an account? </Text>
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
  form: {
    width: '100%',
  },
  button: {
    marginTop: 10,
  },
  testAccountBox: {
    marginTop: 24,
    padding: 14,
    backgroundColor: '#f3f4f6',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  testAccountTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#374151',
    marginBottom: 8,
  },
  testBtnRow: {
    flexDirection: 'row',
    gap: 10,
  },
  chip: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    backgroundColor: '#e5e7eb',
    borderRadius: 6,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1f2937',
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
