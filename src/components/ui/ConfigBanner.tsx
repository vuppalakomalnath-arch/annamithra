import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { isSupabaseConfigured, getSupabaseConfigError } from '../../lib/supabase';

interface ConfigBannerProps {
  compact?: boolean;
}

export const ConfigBanner: React.FC<ConfigBannerProps> = ({ compact = false }) => {
  if (isSupabaseConfigured()) {
    return null;
  }

  const errorMsg = getSupabaseConfigError();

  if (compact) {
    return (
      <View style={styles.compactContainer}>
        <Ionicons name="warning" size={16} color="#b45309" />
        <Text style={styles.compactText} numberOfLines={1}>
          Supabase Not Connected: Configure .env credentials
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Ionicons name="warning" size={20} color="#b45309" />
        <Text style={styles.title}>Supabase Configuration Required</Text>
      </View>
      <Text style={styles.message}>
        {errorMsg || 'The app is not yet connected to a live Supabase project.'}
      </Text>
      <View style={styles.stepsBox}>
        <Text style={styles.stepsTitle}>To connect your Supabase project:</Text>
        <Text style={styles.stepItem}>1. Open your project dashboard at supabase.com</Text>
        <Text style={styles.stepItem}>2. Navigate to Project Settings → API</Text>
        <Text style={styles.stepItem}>3. Copy Project URL and Project API Key (anon/public)</Text>
        <Text style={styles.stepItem}>4. Paste them into .env in the project root</Text>
        <Text style={styles.stepItem}>5. Restart Expo: npm start -c</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#fffbeb',
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#fde68a',
    padding: 14,
    marginBottom: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  title: {
    fontSize: 14,
    fontWeight: '700',
    color: '#92400e',
  },
  message: {
    fontSize: 12,
    color: '#b45309',
    lineHeight: 18,
    marginBottom: 8,
  },
  stepsBox: {
    backgroundColor: '#ffffff',
    padding: 10,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#fef3c7',
  },
  stepsTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#78350f',
    marginBottom: 4,
  },
  stepItem: {
    fontSize: 11,
    color: '#92400e',
    lineHeight: 16,
  },
  compactContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#fef3c7',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 6,
    marginBottom: 10,
  },
  compactText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#92400e',
    flex: 1,
  },
});
