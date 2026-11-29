import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { useLocalSearchParams, Redirect, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useListings } from '../../src/features/listings/hooks/useListings';
import { useAuth } from '../../src/features/auth/hooks/useAuth';
import { getProtectedRedirectHref } from '../../src/features/auth/utils/authVerification';
import { showAppAlert } from '../../src/utils/appAlert';
import { toSafeErrorMessage } from '../../src/utils/safeError';
import { supabase } from '../../src/lib/supabase';
import { Button } from '../../src/components/ui/Button';
import { Badge } from '../../src/components/ui/Badge';
import { Card } from '../../src/components/ui/Card';
import { Avatar } from '../../src/components/ui/Avatar';
import { StorageImage } from '../../src/components/ui/StorageImage';
import { Modal } from '../../src/components/ui/Modal';
import { Input } from '../../src/components/ui/Input';
import { LoadingState } from '../../src/components/ui/LoadingState';

export default function ListingDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, isInitialized, isLoggedIn, verificationStatus, pendingRecovery } = useAuth();
  const { useListingDetails, cancelListing, isCancelling } = useListings();
  const { data: listing, isLoading, error, refetch } = useListingDetails(id);

  const [requestModalVisible, setRequestModalVisible] = useState(false);
  const [requestedQty, setRequestedQty] = useState('1');
  const [notes, setNotes] = useState('');
  const [submittingRequest, setSubmittingRequest] = useState(false);

  if (!isInitialized) {
    return <LoadingState message="Verifying authentication..." style={{ flex: 1 }} />;
  }

  const redirectHref = getProtectedRedirectHref(
    isLoggedIn,
    verificationStatus,
    pendingRecovery
  );
  if (redirectHref) {
    return <Redirect href={redirectHref} />;
  }

  if (isLoading) {
    return <LoadingState message="Loading food details..." style={{ flex: 1 }} />;
  }

  if (error || !listing) {
    return (
      <View style={styles.errorContainer}>
        <Ionicons name="alert-circle-outline" size={48} color="#ef4444" />
        <Text style={styles.errorTitle}>Listing Unavailable</Text>
        <Text style={styles.errorSubtitle}>
          This food listing may have expired, been fully claimed, or removed.
        </Text>
        <Button title="Back to Feed" onPress={() => router.back()} style={{ marginTop: 16 }} />
      </View>
    );
  }

  const isDonor = user?.id === listing.donor_id;
  const isAvailable = listing.status === 'active' && listing.available_quantity > 0;
  const donorProfile = listing.profiles;

  const handleOpenRequestModal = () => {
    if (!isLoggedIn) {
      showAppAlert('Sign In Required', 'Please sign in to request food.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign In', onPress: () => router.push('/(auth)/login') },
      ]);
      return;
    }
    setRequestedQty('1');
    setRequestModalVisible(true);
  };

  const handleSubmitClaim = async () => {
    const qty = parseFloat(requestedQty);
    if (isNaN(qty) || qty <= 0) {
      showAppAlert('Invalid Quantity', 'Please enter a valid quantity.');
      return;
    }

    if (qty > listing.available_quantity) {
      showAppAlert(
        'Quantity Exceeded',
        `Only ${listing.available_quantity} ${listing.unit} are available.`
      );
      return;
    }

    try {
      setSubmittingRequest(true);
      // Server-authoritative RPC call
      const { data, error: rpcError } = await supabase.rpc('request_food_claim', {
        p_listing_id: listing.id,
        p_quantity: qty,
        p_notes: notes || null,
      });

      if (rpcError) throw rpcError;

      setRequestModalVisible(false);
      showAppAlert(
        'Request Sent!',
        'The donor has been notified. You can track this request in your Activity tab.',
        [
          {
            text: 'View Activity',
            onPress: () => router.push('/(tabs)/activity'),
          },
        ]
      );
      refetch();
    } catch (e: any) {
      showAppAlert('Claim Failed', toSafeErrorMessage(e, 'Could not submit food request.'));
    } finally {
      setSubmittingRequest(false);
    }
  };

  const handleCancelListing = async () => {
    showAppAlert(
      'Cancel Listing',
      'Are you sure you want to cancel this food donation?',
      [
        { text: 'No', style: 'cancel' },
        {
          text: 'Yes, Cancel',
          style: 'destructive',
          onPress: async () => {
            try {
              await cancelListing(listing.id);
              showAppAlert('Listing Cancelled', 'Your food listing has been withdrawn.');
              router.back();
            } catch (e: any) {
              showAppAlert('Error', toSafeErrorMessage(e, 'Could not cancel this listing.'));
            }
          },
        },
      ]
    );
  };

  const formatDeadline = (iso: string) => {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) +
      ', ' +
      d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      {/* Header Image */}
      <StorageImage
        uri={
          listing.images && listing.images.length > 0
            ? listing.images[0]
            : undefined
        }
        fallbackUri="https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=800"
        style={styles.heroImage}
        resizeMode="cover"
      />

      <View style={styles.body}>
        <View style={styles.badgeRow}>
          <Badge label={listing.food_type.replace('_', ' ')} type={listing.food_type} />
          <Badge label={listing.status.replace('_', ' ')} type={listing.status} />
        </View>

        <Text style={styles.title}>{listing.title}</Text>

        {/* Quantity & Deadline Banner */}
        <Card style={styles.statsCard}>
          <View style={styles.statItem}>
            <Text style={styles.statLabel}>Available</Text>
            <Text style={styles.statValue}>
              {listing.available_quantity} {listing.unit}
            </Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <Text style={styles.statLabel}>Safe Pickup By</Text>
            <Text style={[styles.statValue, { color: '#dc2626' }]}>
              {formatDeadline(listing.safe_pickup_deadline)}
            </Text>
          </View>
        </Card>

        {/* Description */}
        <Card style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>About This Food</Text>
          <Text style={styles.description}>{listing.description}</Text>
        </Card>

        {/* Safety & Storage */}
        <Card style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <Ionicons name="shield-checkmark-outline" size={18} color="#16a34a" />
            <Text style={[styles.sectionTitle, { marginLeft: 6 }]}>Food Safety & Storage</Text>
          </View>
          <Text style={styles.storageText}>{listing.storage_instructions}</Text>

          {listing.allergens && listing.allergens.length > 0 && (
            <View style={styles.allergenSection}>
              <Text style={styles.allergenTitle}>Disclosed Allergens:</Text>
              <View style={styles.allergenChips}>
                {listing.allergens.map((a: string) => (
                  <View key={a} style={styles.allergenBadge}>
                    <Text style={styles.allergenText}>{a.replace('_', ' ')}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}
        </Card>

        {/* Donor Profile */}
        <Card style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>Prepared By</Text>
          <View style={styles.donorRow}>
            <Avatar
              url={donorProfile?.avatar_url}
              name={donorProfile?.full_name || 'Donor'}
              size={48}
            />
            <View style={styles.donorInfo}>
              <Text style={styles.donorName}>{donorProfile?.full_name}</Text>
              <Badge label={donorProfile?.user_type || 'individual'} type="default" />
            </View>
          </View>
        </Card>

        {/* Location Notice */}
        <Card style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <Ionicons name="location-outline" size={18} color="#0284c7" />
            <Text style={[styles.sectionTitle, { marginLeft: 6 }]}>Pickup Location</Text>
          </View>
          <Text style={styles.approxAddress}>{listing.address_approx}</Text>
          <Text style={styles.privacyNotice}>
            Exact residential address is kept confidential until your claim is approved by the donor.
          </Text>
        </Card>

        {/* Action Buttons */}
        <View style={styles.actionContainer}>
          {isDonor ? (
            <View style={styles.donorActions}>
              <Button
                title="View Requests for this Listing"
                onPress={() => router.push('/(tabs)/activity')}
                style={styles.actionBtn}
              />
              {listing.status === 'active' && (
                <Button
                  title="Cancel Food Listing"
                  variant="danger"
                  onPress={handleCancelListing}
                  loading={isCancelling}
                  style={styles.actionBtn}
                />
              )}
            </View>
          ) : (
            <Button
              title={
                !isAvailable
                  ? 'No Longer Available'
                  : `Request Food (${listing.available_quantity} ${listing.unit} left)`
              }
              onPress={handleOpenRequestModal}
              disabled={!isAvailable}
              size="lg"
              style={styles.actionBtn}
            />
          )}

          {!isDonor && (
            <TouchableOpacity
              onPress={() =>
                router.push({
                  pathname: '/moderation/report',
                  params: { listingId: listing.id, reportedUserId: listing.donor_id },
                })
              }
              style={styles.reportBtn}
            >
              <Ionicons name="flag-outline" size={14} color="#9ca3af" />
              <Text style={styles.reportBtnText}>Report this listing</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Claim Modal */}
      <Modal
        visible={requestModalVisible}
        onClose={() => setRequestModalVisible(false)}
        title="Request Food"
      >
        <Text style={styles.modalSubtitle}>
          How many {listing.unit} would you like to request?
        </Text>

        <Input
          label={`Quantity (Max: ${listing.available_quantity})`}
          value={requestedQty}
          onChangeText={setRequestedQty}
          keyboardType="numeric"
        />

        <Input
          label="Note to Donor (Optional)"
          placeholder="e.g. Can pick up in 30 minutes, thank you!"
          value={notes}
          onChangeText={setNotes}
          multiline
          numberOfLines={2}
        />

        <Button
          title="Submit Request"
          onPress={handleSubmitClaim}
          loading={submittingRequest}
          style={{ marginTop: 12 }}
        />
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#f9fafb',
    paddingBottom: 40,
  },
  heroImage: {
    width: '100%',
    height: 240,
    backgroundColor: '#e5e7eb',
  },
  body: {
    padding: 16,
  },
  badgeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: '#111827',
    marginBottom: 12,
  },
  statsCard: {
    flexDirection: 'row',
    padding: 14,
    marginBottom: 14,
  },
  statItem: {
    flex: 1,
    alignItems: 'center',
  },
  statLabel: {
    fontSize: 12,
    color: '#6b7280',
    fontWeight: '500',
  },
  statValue: {
    fontSize: 16,
    fontWeight: '700',
    color: '#16a34a',
    marginTop: 4,
  },
  statDivider: {
    width: 1,
    backgroundColor: '#e5e7eb',
    marginHorizontal: 12,
  },
  sectionCard: {
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 8,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  description: {
    fontSize: 14,
    color: '#374151',
    lineHeight: 22,
  },
  storageText: {
    fontSize: 13,
    color: '#4b5563',
    lineHeight: 18,
  },
  allergenSection: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#f3f4f6',
  },
  allergenTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#b91c1c',
    marginBottom: 6,
  },
  allergenChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  allergenBadge: {
    backgroundColor: '#fee2e2',
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  allergenText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#b91c1c',
    textTransform: 'capitalize',
  },
  donorRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  donorInfo: {
    marginLeft: 12,
    flex: 1,
  },
  donorName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 4,
  },
  approxAddress: {
    fontSize: 14,
    color: '#1f2937',
    fontWeight: '600',
  },
  privacyNotice: {
    fontSize: 12,
    color: '#6b7280',
    marginTop: 4,
    lineHeight: 16,
  },
  actionContainer: {
    marginTop: 8,
  },
  donorActions: {
    gap: 10,
  },
  actionBtn: {
    width: '100%',
  },
  reportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    marginTop: 16,
    paddingVertical: 8,
  },
  reportBtnText: {
    fontSize: 12,
    color: '#9ca3af',
  },
  modalSubtitle: {
    fontSize: 13,
    color: '#6b7280',
    marginBottom: 12,
  },
  errorContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  errorTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#111827',
    marginTop: 12,
  },
  errorSubtitle: {
    fontSize: 14,
    color: '#6b7280',
    textAlign: 'center',
    marginTop: 6,
  },
});
