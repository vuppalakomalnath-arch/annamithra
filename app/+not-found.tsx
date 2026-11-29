import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Link } from 'expo-router';

export default function NotFoundScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Page Not Found</Text>
      <Text style={styles.subtitle}>This screen doesn&apos;t exist.</Text>
      <Link href="/" style={styles.link}>
        <Text style={styles.linkText}>Return to Discovery</Text>
      </Link>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    backgroundColor: '#f9fafb',
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: '#111827',
  },
  subtitle: {
    fontSize: 14,
    color: '#6b7280',
    marginTop: 8,
  },
  link: {
    marginTop: 16,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  linkText: {
    color: '#16a34a',
    fontSize: 15,
    fontWeight: '600',
  },
});
