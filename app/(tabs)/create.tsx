import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

export default function CreateListingScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Share Surplus Food</Text>
      <Text style={styles.subtitle}>Donate fresh cooked food to neighbors in need.</Text>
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
    fontSize: 20,
    fontWeight: '700',
    color: '#111827',
  },
  subtitle: {
    fontSize: 14,
    color: '#6b7280',
    marginTop: 8,
    textAlign: 'center',
  },
});
