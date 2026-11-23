import React, { useState } from 'react';
import { View, Text, StyleSheet, Alert } from 'react-native';
import { router } from 'expo-router';
import { Input } from '../../src/components/ui/Input';
import { Button } from '../../src/components/ui/Button';
import { ConfigBanner } from '../../src/components/ui/ConfigBanner';
import { supabase, isSupabaseConfigured, getSupabaseConfigError } from '../../src/lib/supabase';

export default function ForgotPasswordScreen() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);

  const handleReset = async () => {
    if (!isSupabaseConfigured()) {
      Alert.alert(
        'Configuration Required',
        getSupabaseConfigError() || 'Please configure your Supabase credentials in .env.'
      );
      return;
    }

    if (!email) {
      Alert.alert('Error', 'Please enter your email address.');
      return;
    }

    try {
      setLoading(true);
      const { error } = await supabase.auth.resetPasswordForEmail(email);
      if (error) throw error;
      Alert.alert(
        'Check Your Email',
        'A password reset link has been dispatched to your email address.',
        [{ text: 'Return to Sign In', onPress: () => router.back() }]
      );
    } catch (err: any) {
      Alert.alert('Reset Failed', err.message || 'Unable to send reset email.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Reset Password</Text>
      <Text style={styles.subtitle}>
        Enter the email associated with your account and we'll send you a recovery link.
      </Text>

      <ConfigBanner />

      <Input
        label="Email Address"
        placeholder="your.email@example.com"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        keyboardType="email-address"
      />

      <Button
        title="Send Reset Instructions"
        onPress={handleReset}
        loading={loading}
        style={styles.button}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 24,
    backgroundColor: '#ffffff',
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    color: '#111827',
    marginTop: 10,
  },
  subtitle: {
    fontSize: 14,
    color: '#6b7280',
    marginTop: 6,
    marginBottom: 24,
    lineHeight: 20,
  },
  button: {
    marginTop: 10,
  },
});
