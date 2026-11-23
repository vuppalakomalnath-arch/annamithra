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
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../src/features/auth/hooks/useAuth';
import { isSupabaseConfigured, getSupabaseConfigError } from '../../src/lib/supabase';
import { ConfigBanner } from '../../src/components/ui/ConfigBanner';
import { Avatar } from '../../src/components/ui/Avatar';
import { Badge } from '../../src/components/ui/Badge';
import { Button } from '../../src/components/ui/Button';
import { Card } from '../../src/components/ui/Card';
import { Modal } from '../../src/components/ui/Modal';
import { Input } from '../../src/components/ui/Input';
import { UserType } from '../../src/types/models';

const USER_TYPES: { label: string; value: UserType }[] = [
  { label: 'Individual', value: 'individual' },
  { label: 'Household', value: 'household' },
  { label: 'Restaurant', value: 'restaurant' },
  { label: 'Organization', value: 'organization' },
];

export default function ProfileScreen() {
  const { profile, user, isLoggedIn, signOut, updateProfile, signIn } = useAuth();
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [fullName, setFullName] = useState(profile?.full_name || '');
  const [userType, setUserType] = useState<UserType>(profile?.user_type || 'individual');
  const [bio, setBio] = useState(profile?.bio || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [saving, setSaving] = useState(false);

  const openEditModal = () => {
    if (profile) {
      setFullName(profile.full_name);
      setUserType(profile.user_type);
      setBio(profile.bio || '');
      setPhone(profile.phone || '');
    }
    setEditModalVisible(true);
  };

  const handleSaveProfile = async () => {
    try {
      setSaving(true);
      await updateProfile({
        fullName,
        userType,
        bio,
        phone,
      });
      setEditModalVisible(false);
      Alert.alert('Success', 'Profile updated successfully.');
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Could not update profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = async () => {
    Alert.alert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign Out', style: 'destructive', onPress: () => signOut() },
    ]);
  };

  const handleQuickSwitch = async (email: string) => {
    if (!isSupabaseConfigured()) {
      Alert.alert(
        'Configuration Required',
        getSupabaseConfigError() || 'Please configure your Supabase credentials in .env.'
      );
      return;
    }

    try {
      await signOut();
      await signIn({ email, password: 'FoodShare123!' });
      Alert.alert('Switched', `Now logged in as ${email}`);
    } catch (err: any) {
      Alert.alert(
        'Switch Failed',
        `${err.message}\n\nNote: If this account does not exist in your Supabase project yet, please create it once via "Create an Account" with password "FoodShare123!".`
      );
    }
  };

  if (!isLoggedIn) {
    return (
      <View style={styles.emptyContainer}>
        <Ionicons name="person-circle-outline" size={72} color="#9ca3af" />
        <Text style={styles.emptyTitle}>Sign In to FoodShare</Text>
        <Text style={styles.emptyText}>
          Create food listings, claim surplus meals, and coordinate pickups with neighbors.
        </Text>
        <ConfigBanner />
        <View style={styles.authButtons}>
          <Button
            title="Sign In"
            onPress={() => router.push('/(auth)/login')}
            style={styles.signInBtn}
          />
          <Button
            title="Create an Account"
            variant="outline"
            onPress={() => router.push('/(auth)/register')}
            style={styles.registerBtn}
          />
        </View>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Card style={styles.profileHeaderCard}>
        <View style={styles.avatarRow}>
          <Avatar
            url={profile?.avatar_url}
            name={profile?.full_name || 'User'}
            size={64}
          />
          <View style={styles.headerInfo}>
            <Text style={styles.name}>{profile?.full_name}</Text>
            <Text style={styles.email}>{user?.email}</Text>
            <View style={styles.badgeRow}>
              <Badge label={profile?.user_type || 'individual'} type="default" />
              {profile?.is_admin && (
                <Badge label="Admin" type="approved" />
              )}
            </View>
          </View>
        </View>

        {profile?.bio && <Text style={styles.bio}>{profile.bio}</Text>}

        {profile?.phone && (
          <View style={styles.contactRow}>
            <Ionicons name="call-outline" size={16} color="#6b7280" />
            <Text style={styles.contactText}>{profile.phone}</Text>
          </View>
        )}

        <Button
          title="Edit Profile"
          variant="outline"
          size="sm"
          onPress={openEditModal}
          style={styles.editBtn}
        />
      </Card>

      <Text style={styles.sectionHeader}>Quick Testing Switcher</Text>
      <Card>
        <Text style={styles.switchHelp}>
          Instantly switch personas to test donor/receiver interaction flows:
        </Text>
        <View style={styles.switchRow}>
          <Button
            title="Switch to Donor"
            variant="secondary"
            size="sm"
            onPress={() => handleQuickSwitch('donor@foodshare.local')}
            style={styles.switchBtn}
          />
          <Button
            title="Switch to Receiver"
            variant="outline"
            size="sm"
            onPress={() => handleQuickSwitch('receiver@foodshare.local')}
            style={styles.switchBtn}
          />
        </View>
      </Card>

      {profile?.is_admin && (
        <Card style={styles.adminCard}>
          <View style={styles.adminRow}>
            <Ionicons name="shield-checkmark" size={20} color="#16a34a" />
            <Text style={styles.adminTitle}>Moderator Privileges</Text>
          </View>
          <Text style={styles.adminSubtitle}>
            You have access to the community safety and moderation console.
          </Text>
          <Button
            title="Open Moderation Console"
            size="sm"
            onPress={() => router.push('/moderation/admin')}
            style={styles.adminBtn}
          />
        </Card>
      )}

      <Button
        title="Sign Out"
        variant="danger"
        onPress={handleSignOut}
        style={styles.signOutBtn}
      />

      {/* Edit Profile Modal */}
      <Modal
        visible={editModalVisible}
        onClose={() => setEditModalVisible(false)}
        title="Edit Profile"
      >
        <Input
          label="Full Name"
          value={fullName}
          onChangeText={setFullName}
        />

        <Text style={styles.modalFieldLabel}>Account Type</Text>
        <View style={styles.userTypeSelector}>
          {USER_TYPES.map((t) => (
            <TouchableOpacity
              key={t.value}
              onPress={() => setUserType(t.value)}
              style={[
                styles.typeOption,
                userType === t.value && styles.typeOptionSelected,
              ]}
            >
              <Text
                style={[
                  styles.typeOptionText,
                  userType === t.value && styles.typeOptionTextSelected,
                ]}
              >
                {t.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <Input
          label="Bio"
          placeholder="Brief description about you or your kitchen..."
          value={bio}
          onChangeText={setBio}
          multiline
          numberOfLines={3}
        />

        <Input
          label="Phone Number"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
        />

        <Button
          title="Save Changes"
          onPress={handleSaveProfile}
          loading={saving}
          style={styles.saveBtn}
        />
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    backgroundColor: '#f9fafb',
    flexGrow: 1,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#f9fafb',
  },
  emptyTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#111827',
    marginTop: 16,
  },
  emptyText: {
    fontSize: 14,
    color: '#6b7280',
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 24,
    lineHeight: 20,
  },
  authButtons: {
    width: '100%',
    gap: 12,
  },
  signInBtn: {
    width: '100%',
  },
  registerBtn: {
    width: '100%',
  },
  profileHeaderCard: {
    padding: 18,
  },
  avatarRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerInfo: {
    marginLeft: 14,
    flex: 1,
  },
  name: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
  },
  email: {
    fontSize: 13,
    color: '#6b7280',
    marginTop: 2,
  },
  badgeRow: {
    flexDirection: 'row',
    marginTop: 6,
    gap: 6,
  },
  bio: {
    fontSize: 14,
    color: '#374151',
    marginTop: 14,
    lineHeight: 20,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    gap: 6,
  },
  contactText: {
    fontSize: 13,
    color: '#6b7280',
  },
  editBtn: {
    marginTop: 16,
  },
  sectionHeader: {
    fontSize: 15,
    fontWeight: '700',
    color: '#374151',
    marginTop: 12,
    marginBottom: 8,
  },
  switchHelp: {
    fontSize: 13,
    color: '#6b7280',
    marginBottom: 12,
  },
  switchRow: {
    flexDirection: 'row',
    gap: 10,
  },
  switchBtn: {
    flex: 1,
  },
  adminCard: {
    borderLeftWidth: 4,
    borderLeftColor: '#16a34a',
  },
  adminRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  adminTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111827',
  },
  adminSubtitle: {
    fontSize: 13,
    color: '#6b7280',
    marginTop: 4,
    marginBottom: 12,
  },
  adminBtn: {
    alignSelf: 'flex-start',
  },
  signOutBtn: {
    marginTop: 16,
    marginBottom: 32,
  },
  modalFieldLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#374151',
    marginBottom: 8,
  },
  userTypeSelector: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  typeOption: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#d1d5db',
    backgroundColor: '#ffffff',
  },
  typeOptionSelected: {
    backgroundColor: '#16a34a',
    borderColor: '#16a34a',
  },
  typeOptionText: {
    fontSize: 13,
    color: '#374151',
    fontWeight: '500',
  },
  typeOptionTextSelected: {
    color: '#ffffff',
    fontWeight: '700',
  },
  saveBtn: {
    marginTop: 10,
  },
});
