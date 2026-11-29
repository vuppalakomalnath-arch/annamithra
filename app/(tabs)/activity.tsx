import React, { useState } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  RefreshControl,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useClaims } from '../../src/features/claims/hooks/useClaims';
import { useListings } from '../../src/features/listings/hooks/useListings';
import { useAuth } from '../../src/features/auth/hooks/useAuth';
import { showAppAlert } from '../../src/utils/appAlert';
import { toSafeErrorMessage } from '../../src/utils/safeError';
import { ClaimCard } from '../../src/features/claims/components/ClaimCard';
import { ListingCard } from '../../src/features/listings/components/ListingCard';
import { Button } from '../../src/components/ui/Button';
import { LoadingState } from '../../src/components/ui/LoadingState';

export default function ActivityScreen() {
  const { isLoggedIn } = useAuth();
  const [activeTab, setActiveTab] = useState<'incoming' | 'outgoing' | 'donations'>('incoming');

  const {
    useIncomingRequests,
    useOutgoingClaims,
    approveClaim,
    rejectClaim,
    cancelClaim,
  } = useClaims();

  const { useMyListings } = useListings();

  const incomingQuery = useIncomingRequests();
  const outgoingQuery = useOutgoingClaims();
  const listingsQuery = useMyListings();

  if (!isLoggedIn) {
    return (
      <View style={styles.centerContainer}>
        <Ionicons name="receipt-outline" size={64} color="#9ca3af" />
        <Text style={styles.emptyTitle}>Track Food Activity</Text>
        <Text style={styles.emptySubtitle}>
          Sign in to view your outgoing food claims and manage incoming requests from neighbors.
        </Text>
        <Button
          title="Sign In to View Activity"
          onPress={() => router.push('/(auth)/login')}
          style={{ width: '80%', marginTop: 16 }}
        />
      </View>
    );
  }

  const handleApprove = async (claimId: string) => {
    try {
      await approveClaim(claimId);
      showAppAlert('Claim Approved', 'Quantity has been reserved atomically. The receiver has been given pickup instructions.');
    } catch (e: any) {
      showAppAlert('Approval Error', toSafeErrorMessage(e, 'Could not approve claim.'));
    }
  };

  const handleReject = async (claimId: string) => {
    showAppAlert('Decline Request', 'Are you sure you want to decline this food request?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Decline',
        style: 'destructive',
        onPress: async () => {
          try {
            await rejectClaim({ claimId });
          } catch (e: any) {
            showAppAlert('Error', toSafeErrorMessage(e, 'Could not decline request.'));
          }
        },
      },
    ]);
  };

  const handleCancelClaim = async (claimId: string) => {
    showAppAlert('Cancel Request', 'Are you sure you want to cancel your food claim?', [
      { text: 'No', style: 'cancel' },
      {
        text: 'Yes, Cancel',
        style: 'destructive',
        onPress: async () => {
          try {
            await cancelClaim(claimId);
          } catch (e: any) {
            showAppAlert('Error', toSafeErrorMessage(e, 'Could not cancel request.'));
          }
        },
      },
    ]);
  };

  const isCurrentLoading =
    activeTab === 'incoming'
      ? incomingQuery.isLoading
      : activeTab === 'outgoing'
      ? outgoingQuery.isLoading
      : listingsQuery.isLoading;

  const handleRefresh = () => {
    if (activeTab === 'incoming') incomingQuery.refetch();
    else if (activeTab === 'outgoing') outgoingQuery.refetch();
    else listingsQuery.refetch();
  };

  const isCurrentRefetching =
    activeTab === 'incoming'
      ? incomingQuery.isRefetching
      : activeTab === 'outgoing'
      ? outgoingQuery.isRefetching
      : listingsQuery.isRefetching;

  const incomingCount =
    incomingQuery.data?.filter((c) => c.status === 'pending').length || 0;

  return (
    <View style={styles.container}>
      {/* Segmented Top Bar */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          onPress={() => setActiveTab('incoming')}
          style={[styles.tabBtn, activeTab === 'incoming' && styles.tabBtnActive]}
        >
          <Text
            style={[
              styles.tabBtnText,
              activeTab === 'incoming' && styles.tabBtnTextActive,
            ]}
          >
            Incoming Requests
          </Text>
          {incomingCount > 0 && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{incomingCount}</Text>
            </View>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setActiveTab('outgoing')}
          style={[styles.tabBtn, activeTab === 'outgoing' && styles.tabBtnActive]}
        >
          <Text
            style={[
              styles.tabBtnText,
              activeTab === 'outgoing' && styles.tabBtnTextActive,
            ]}
          >
            My Claims
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setActiveTab('donations')}
          style={[styles.tabBtn, activeTab === 'donations' && styles.tabBtnActive]}
        >
          <Text
            style={[
              styles.tabBtnText,
              activeTab === 'donations' && styles.tabBtnTextActive,
            ]}
          >
            My Donations
          </Text>
        </TouchableOpacity>
      </View>

      {/* Main Content Area */}
      {isCurrentLoading ? (
        <LoadingState message="Loading activity records..." style={{ flex: 1 }} />
      ) : activeTab === 'incoming' ? (
        <FlatList
          data={incomingQuery.data || []}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={isCurrentRefetching}
              onRefresh={handleRefresh}
              tintColor="#16a34a"
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons name="mail-open-outline" size={48} color="#9ca3af" />
              <Text style={styles.emptyTitle}>No Incoming Requests</Text>
              <Text style={styles.emptySubtitle}>
                When neighbors request portions of your food donations, their requests will appear here for your approval.
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <ClaimCard
              claim={item}
              mode="incoming"
              onPress={() => router.push(`/claim/${item.id}`)}
              onApprove={() => handleApprove(item.id)}
              onReject={() => handleReject(item.id)}
            />
          )}
        />
      ) : activeTab === 'outgoing' ? (
        <FlatList
          data={outgoingQuery.data || []}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={isCurrentRefetching}
              onRefresh={handleRefresh}
              tintColor="#16a34a"
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons name="basket-outline" size={48} color="#9ca3af" />
              <Text style={styles.emptyTitle}>No Outgoing Claims</Text>
              <Text style={styles.emptySubtitle}>
                You haven&apos;t requested any food yet. Explore nearby surplus meals in the Discover tab.
              </Text>
              <Button
                title="Discover Food"
                onPress={() => router.push('/(tabs)')}
                style={{ marginTop: 16 }}
              />
            </View>
          }
          renderItem={({ item }) => (
            <ClaimCard
              claim={item}
              mode="outgoing"
              onPress={() => router.push(`/claim/${item.id}`)}
              onCancel={() => handleCancelClaim(item.id)}
            />
          )}
        />
      ) : (
        <FlatList
          data={listingsQuery.data || []}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={isCurrentRefetching}
              onRefresh={handleRefresh}
              tintColor="#16a34a"
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons name="restaurant-outline" size={48} color="#9ca3af" />
              <Text style={styles.emptyTitle}>No Donations Posted Yet</Text>
              <Text style={styles.emptySubtitle}>
                You have not posted any food listings. Share surplus cooked food with your community today!
              </Text>
              <Button
                title="Post Food Donation"
                onPress={() => router.push('/(tabs)/create')}
                style={{ marginTop: 16 }}
              />
            </View>
          }
          renderItem={({ item }) => (
            <ListingCard
              listing={item}
              onPress={() => router.push(`/listing/${item.id}`)}
            />
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f9fafb',
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
    paddingHorizontal: 8,
    paddingTop: 8,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
    gap: 4,
  },
  tabBtnActive: {
    borderBottomColor: '#16a34a',
  },
  tabBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#6b7280',
  },
  tabBtnTextActive: {
    color: '#16a34a',
    fontWeight: '700',
  },
  badge: {
    backgroundColor: '#ef4444',
    borderRadius: 8,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  badgeText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '700',
  },
  listContent: {
    padding: 16,
    paddingBottom: 32,
  },
  emptyBox: {
    padding: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
    marginTop: 12,
  },
  emptySubtitle: {
    fontSize: 13,
    color: '#6b7280',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
});
