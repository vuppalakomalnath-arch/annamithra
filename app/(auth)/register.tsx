import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { router } from 'expo-router';
import { Input } from '../../src/components/ui/Input';
import { Button } from '../../src/components/ui/Button';
import { ConfigBanner } from '../../src/components/ui/ConfigBanner';
import { useAuth } from '../../src/features/auth/hooks/useAuth';
import { isSupabaseConfigured, getSupabaseConfigError } from '../../src/lib/supabase';
import { signUpSchema } from '../../src/features/auth/schemas/authSchemas';
import { formatAuthErrorMessage } from '../../src/features/auth/utils/authRedirect';
import { showAppAlert } from '../../src/utils/appAlert';
import { UserType } from '../../src/types/models';

const USER_TYPES: { label: string; value: UserType; description: string }[] = [
  { label: 'Individual', value: 'individual', description: 'Personal meals & excess food' },
  { label: 'Household', value: 'household', description: 'Family cooking & bulk prep' },
  { label: 'Restaurant', value: 'restaurant', description: 'Commercial kitchen surplus' },
  { label: 'Organization', value: 'organization', description: 'Community kitchen or NGO' },
];

export default function RegisterScreen() {
  const { signUp } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [userType, setUserType] = useState<UserType>('individual');
  const [errors, setErrors] = useState<{ [key: string]: string }>({});
  const [loading, setLoading] = useState(false);

  const handleSignUp = async () => {
    setErrors({});

    if (!isSupabaseConfigured()) {
      showAppAlert(
        'Configuration Required',
        getSupabaseConfigError() || 'Please configure your Supabase credentials in .env.'
      );
      return;
    }

    const validation = signUpSchema.safeParse({
      fullName,
      email,
      password,
      userType,
      phone: phone || undefined,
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
      const result = await signUp({
        fullName,
        email,
        password,
        userType,
        phone,
      });

      if (result.isExistingUnconfirmedOrDuplicate || result.needsEmailVerification) {
        router.replace({
          pathname: '/(auth)/verify-email',
          params: { email: email.trim(), justSignedUp: '1' },
        });
        return;
      }

      showAppAlert(
        'Account Created',
        'Your profile has been created! You can now start sharing or claiming food.',
        [{ text: 'Continue', onPress: () => router.replace('/(tabs)') }]
      );
    } catch (err: any) {
      showAppAlert('Registration Failed', formatAuthErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      <View style={styles.header}>
        <Text style={styles.title}>Join FoodShare</Text>
        <Text style={styles.subtitle}>Connect with your local community to reduce food waste</Text>
      </View>

      <ConfigBanner />

      <View style={styles.form}>
        <Input
          label="Full Name / Kitchen Name"
          placeholder="e.g. Maria Silva or Downtown Deli"
          value={fullName}
          onChangeText={setFullName}
          error={errors.fullName}
        />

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
          placeholder="At least 6 characters"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          error={errors.password}
        />

        <Input
          label="Phone Number (Optional)"
          placeholder="+1 555-0199"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          error={errors.phone}
          helper="Used for pickup coordination"
        />

        <Text style={styles.typeLabel}>Account Type</Text>
        <View style={styles.typeGrid}>
          {USER_TYPES.map((type) => {
            const isSelected = userType === type.value;
            return (
              <TouchableOpacity
                key={type.value}
                onPress={() => setUserType(type.value)}
                style={[styles.typeCard, isSelected && styles.typeCardSelected]}
              >
                <Text style={[styles.typeCardTitle, isSelected && styles.typeTextSelected]}>
                  {type.label}
                </Text>
                <Text style={styles.typeCardDesc}>{type.description}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Button
          title="Create Account"
          onPress={handleSignUp}
          loading={loading}
          style={styles.button}
        />

        <View style={styles.footer}>
          <Text style={styles.normalText}>Already have an account? </Text>
          <TouchableOpacity onPress={() => router.push('/(auth)/login')}>
            <Text style={styles.linkText}>Sign In</Text>
          </TouchableOpacity>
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
    marginTop: 10,
    marginBottom: 24,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: '#111827',
  },
  subtitle: {
    fontSize: 14,
    color: '#6b7280',
    marginTop: 6,
  },
  form: {
    width: '100%',
  },
  typeLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#374151',
    marginBottom: 8,
    marginTop: 4,
  },
  typeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 20,
  },
  typeCard: {
    width: '48%',
    padding: 12,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#e5e7eb',
    backgroundColor: '#f9fafb',
  },
  typeCardSelected: {
    borderColor: '#16a34a',
    backgroundColor: '#f0fdf4',
  },
  typeCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1f2937',
  },
  typeTextSelected: {
    color: '#16a34a',
  },
  typeCardDesc: {
    fontSize: 11,
    color: '#6b7280',
    marginTop: 4,
  },
  button: {
    marginTop: 8,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 20,
    marginBottom: 30,
  },
  normalText: {
    fontSize: 14,
    color: '#4b5563',
  },
  linkText: {
    fontSize: 14,
    color: '#16a34a',
    fontWeight: '700',
  },
});
