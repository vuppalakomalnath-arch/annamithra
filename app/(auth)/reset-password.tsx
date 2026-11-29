import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Input } from '../../src/components/ui/Input';
import { Button } from '../../src/components/ui/Button';
import { ConfigBanner } from '../../src/components/ui/ConfigBanner';
import { useAuth } from '../../src/features/auth/hooks/useAuth';
import { resetPasswordSchema } from '../../src/features/auth/schemas/authSchemas';
import { formatAuthErrorMessage } from '../../src/features/auth/utils/authRedirect';
import { showAppAlert } from '../../src/utils/appAlert';

export default function ResetPasswordScreen() {
  const { session, updatePassword, signOut } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<{ password?: string; confirmPassword?: string }>({});
  const [loading, setLoading] = useState(false);

  const handleUpdatePassword = async () => {
    setErrors({});

    const validation = resetPasswordSchema.safeParse({
      password,
      confirmPassword,
    });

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
      await updatePassword(password);
      showAppAlert(
        'Password Updated',
        'Your password has been updated. You can now continue using FoodShare.',
        [
          {
            text: 'Continue',
            onPress: () => router.replace('/(tabs)'),
          },
        ]
      );
    } catch (err) {
      showAppAlert('Update Failed', formatAuthErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  if (!session?.user) {
    return (
      <View style={styles.centerContainer}>
        <Ionicons name="lock-closed-outline" size={56} color="#dc2626" />
        <Text style={styles.title}>Recovery Session Required</Text>
        <Text style={styles.subtitle}>
          Please open the password reset link from your email, or request a new recovery link.
        </Text>
        <Button
          title="Request Password Reset"
          onPress={() => router.replace('/(auth)/forgot-password')}
          style={{ width: '100%', marginTop: 16 }}
        />
        <Button
          title="Back to Sign In"
          variant="ghost"
          onPress={() => router.replace('/(auth)/login')}
          style={{ width: '100%', marginTop: 8 }}
        />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <ConfigBanner />

      <Text style={styles.title}>Set New Password</Text>
      <Text style={styles.subtitle}>
        Choose a new password for {session.user.email}.
      </Text>

      <Input
        label="New Password"
        placeholder="At least 6 characters"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        error={errors.password}
      />

      <Input
        label="Confirm New Password"
        placeholder="Re-enter your new password"
        value={confirmPassword}
        onChangeText={setConfirmPassword}
        secureTextEntry
        error={errors.confirmPassword}
      />

      <Button
        title="Update Password"
        onPress={handleUpdatePassword}
        loading={loading}
        style={styles.button}
      />

      <Button
        title="Cancel & Sign Out"
        variant="ghost"
        onPress={async () => {
          await signOut();
          router.replace('/(auth)/login');
        }}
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
  centerContainer: {
    flex: 1,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    color: '#111827',
    marginTop: 12,
  },
  subtitle: {
    fontSize: 14,
    color: '#6b7280',
    marginTop: 6,
    marginBottom: 24,
    lineHeight: 20,
    textAlign: 'left',
  },
  button: {
    marginTop: 10,
  },
});
