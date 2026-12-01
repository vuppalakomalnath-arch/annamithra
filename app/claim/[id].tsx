import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { useLocalSearchParams, Redirect, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useClaims } from '../../src/features/claims/hooks/useClaims';
import { useAuth } from '../../src/features/auth/hooks/useAuth';
import { getProtectedRedirectHref } from '../../src/features/auth/utils/authVerification';
import { showAppAlert } from '../../src/utils/appAlert';
import { toSafeErrorMessage } from '../../src/utils/safeError';
import {
  fetchAuthorizedPickupCoordinates,
  launchExternalDirections,
} from '../../src/features/claims/utils/pickupDirections';
import { Card } from '../../src/components/ui/Card';
import { Badge } from '../../src/components/ui/Badge';
import { Button } from '../../src/components/ui/Button';
import { Input } from '../../src/components/ui/Input';
import { Avatar } from '../../src/components/ui/Avatar';
import { LoadingState } from '../../src/components/ui/LoadingState';

export default function ClaimCoordinationScreen() {
  const { id: claimId } = useLocalSearchParams<{ id: string }>();
  const { user, isInitialized, isLoggedIn, verificationStatus, pendingRecovery } = useAuth();
  const {
    useClaimDetails,
    confirmHandover,
    isConfirmingHandover,
    cancelClaim,
    isCancelling,
  } = useClaims();
  const { data: claim, isLoading, error, refetch } = useClaimDetails(claimId);

  const [otpInput, setOtpInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [openingDirections, setOpeningDirections] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const isVerifying = verifying || isConfirmingHandover;

  useEffect(() => {
    const intervalId = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(intervalId);
  }, []);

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
    return <LoadingState message="Loading handover coordination details..." style={{ flex: 1 }} />;
  }

  if (error || !claim) {
    return (
      <View style={styles.errorContainer}>
        <Ionicons name="alert-circle-outline" size={48} color="#ef4444" />
        <Text style={styles.errorTitle}>Claim Not Found</Text>
        <Text style={styles.errorSubtitle}>
          This claim could not be loaded or you do not have permission to view it.
        </Text>
        <Button title="Back" onPress={() => router.back()} style={{ marginTop: 16 }} />
      </View>
    );
  }

  const listing = claim.food_listings;
  const isDonor = user?.id === listing?.donor_id;
  const isReceiver = user?.id === claim.receiver_id;
  const isApproved = claim.status === 'approved';
  const isCompleted = claim.status === 'completed';
  const isDeadlineExpired = Boolean(
    listing?.safe_pickup_deadline &&
      Number.isFinite(new Date(listing.safe_pickup_deadline).getTime()) &&
      new Date(listing.safe_pickup_deadline).getTime() <= nowMs
  );
  const canGetDirections =
    isReceiver &&
    !isDonor &&
    isApproved &&
    listing?.status !== 'cancelled' &&
    !isDeadlineExpired &&
    Boolean(listing?.has_exact_coordinates);

  const otherUser = isDonor ? claim.receiver : listing?.profiles;

  const handleGetDirections = async () => {
    if (openingDirections) return;
    setOpeningDirections(true);
    try {
      const exactCoords = await fetchAuthorizedPickupCoordinates(claimId, user?.id);
      await launchExternalDirections(exactCoords);
    } catch (e: any) {
      showAppAlert(
        'Directions Unavailable',
        toSafeErrorMessage(
          e,
          'Could not open navigation for this pickup claim. Please verify the claim is still approved.'
        )
      );
      refetch();
    } finally {
      setOpeningDirections(false);
    }
  };

  const handleReceiverConfirm = async () => {
    try {
      setVerifying(true);
      await confirmHandover({ claimId, role: 'receiver' });
      showAppAlert(
        'Handover Confirmed',
        'You have confirmed pickup. Once the donor also confirms or enters your code, the handover is finalized.'
      );
      refetch();
    } catch (e: any) {
      showAppAlert('Error', toSafeErrorMessage(e, 'Could not record confirmation.'));
    } finally {
      setVerifying(false);
    }
  };

  const handleDonorVerifyOtp = async () => {
    const trimmedOtp = otpInput.trim();
    if (!/^\d{6}$/.test(trimmedOtp)) {
      showAppAlert('Code Required', 'Please enter the 6-digit code shown on the receiver’s phone.');
      return;
    }

    try {
      setVerifying(true);
      await confirmHandover({
        claimId,
        role: 'donor',
        otp: trimmedOtp,
      });
      showAppAlert(
        'Handover Successful!',
        'Verification code confirmed. The handover is complete and inventory has been deducted.'
      );
      refetch();
    } catch (e: any) {
      showAppAlert('Verification Failed', toSafeErrorMessage(e, 'Invalid handover code.'));
      refetch();
    } finally {
      setVerifying(false);
    }
  };

  const handleCancel = async () => {
    showAppAlert('Cancel Claim', 'Are you sure you want to cancel this food request?', [
      { text: 'No', style: 'cancel' },
      {
        text: 'Yes, Cancel',
        style: 'destructive',
        onPress: async () => {
          try {
            await cancelClaim(claimId);
            showAppAlert('Cancelled', 'Your request has been cancelled.');
            router.back();
          } catch (e: any) {
            showAppAlert('Error', toSafeErrorMessage(e, 'Could not cancel request.'));
          }
        },
      },
    ]);
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      {/* Status Header Banner */}
      <Card
        style={[
          styles.statusCard,
          isCompleted && styles.statusCardCompleted,
          isApproved && styles.statusCardApproved,
        ]}
      >
        <View style={styles.statusRow}>
          <Ionicons
            name={
              isCompleted
                ? 'checkmark-done-circle'
                : isApproved
                ? 'shield-checkmark'
                : 'time-outline'
            }
            size={28}
            color={isCompleted ? '#15803d' : isApproved ? '#0284c7' : '#d97706'}
          />
          <View style={styles.statusInfo}>
            <Text style={styles.statusTitle}>
              {isCompleted
                ? 'Handover Completed!'
                : isApproved
                ? 'Claim Approved & Reserved'
                : `Claim Status: ${claim.status.toUpperCase()}`}
            </Text>
            <Text style={styles.statusSubtitle}>
              {isCompleted
                ? 'Both parties have verified the food handover.'
                : isApproved
                ? 'Ready for pickup. Review coordination details below.'
                : 'Waiting for donor review and quantity reservation.'}
            </Text>
          </View>
        </View>
      </Card>

      {/* Listing Summary */}
      <Card style={styles.card}>
        <Text style={styles.sectionHeader}>Food Details</Text>
        <Text style={styles.listingTitle}>{listing?.title}</Text>
        <View style={styles.badgeRow}>
          <Badge label={listing?.food_type || 'Food'} type={listing?.food_type} />
          <Text style={styles.quantityHighlight}>
            {claim.requested_quantity} {listing?.unit} claimed
          </Text>
        </View>
        <Text style={styles.storageNote}>
          Storage note: {listing?.storage_instructions}
        </Text>
      </Card>

      {/* Exact Address Privacy Section */}
      <Card style={styles.card}>
        <View style={styles.sectionHeaderRow}>
          <Ionicons name="location" size={18} color="#16a34a" />
          <Text style={[styles.sectionHeader, { marginLeft: 6 }]}>
            {isApproved ? 'Unlocked Exact Pickup Address' : 'Pickup Area'}
          </Text>
        </View>

        {isApproved || isCompleted ? (
          <View style={styles.unlockedBox}>
            <Text style={styles.exactAddress}>
              {listing?.address_exact || listing?.address_approx}
            </Text>
            <Text style={styles.unlockedNote}>
              Private address unlocked for approved pickup.
            </Text>
            {canGetDirections && (
              <Button
                title="Get Directions"
                variant="secondary"
                size="sm"
                loading={openingDirections}
                disabled={openingDirections}
                icon={<Ionicons name="navigate-outline" size={16} color="#ffffff" />}
                onPress={handleGetDirections}
                style={{ marginTop: 12 }}
              />
            )}
          </View>
        ) : (
          <View style={styles.lockedBox}>
            <Text style={styles.approxAddress}>{listing?.address_approx}</Text>
            <Text style={styles.lockedNote}>
              Exact address will be unlocked once the donor approves your request.
            </Text>
          </View>
        )}
      </Card>

      {/* Counterpart Contact & Chat */}
      <Card style={styles.card}>
        <Text style={styles.sectionHeader}>
          {isDonor ? 'Receiver Contact' : 'Donor Contact'}
        </Text>
        <View style={styles.otherPartyRow}>
          <Avatar
            url={otherUser?.avatar_url}
            name={otherUser?.full_name || 'User'}
            size={48}
          />
          <View style={styles.otherPartyDetails}>
            <Text style={styles.otherPartyName}>{otherUser?.full_name}</Text>
            {otherUser?.phone && (
              <Text style={styles.otherPartyPhone}>{otherUser.phone}</Text>
            )}
          </View>
          <Button
            title="Chat"
            size="sm"
            variant="outline"
            icon={<Ionicons name="chatbubbles-outline" size={16} color="#16a34a" />}
            onPress={() => router.push(`/chat/${claimId}`)}
          />
        </View>
      </Card>

      {/* Dual Handover Verification Protocol */}
      {isApproved && (
        <Card style={[styles.card, styles.verificationCard]}>
          <Text style={styles.sectionHeader}>Handover Dual-Confirmation</Text>

          {isReceiver && (
            <View style={styles.receiverOtpBox}>
              <Text style={styles.otpInstructions}>
                Show this 6-digit verification code to the food donor upon pickup:
              </Text>
              <View style={styles.otpDisplay}>
                <Text style={styles.otpCode}>{claim.handover_otp || '••••••'}</Text>
              </View>
              <Text style={styles.otpSubtext}>
                This guarantees secure peer-to-peer verification.
              </Text>

              <Button
                title={
                  claim.receiver_confirmed_at
                    ? '✓ You Confirmed Pickup'
                    : 'I Have Received This Food'
                }
                variant={claim.receiver_confirmed_at ? 'secondary' : 'primary'}
                onPress={handleReceiverConfirm}
                loading={verifying}
                disabled={!!claim.receiver_confirmed_at}
                style={{ marginTop: 14 }}
              />
            </View>
          )}

          {isDonor && (
            <View style={styles.donorVerifyBox}>
              <Text style={styles.otpInstructions}>
                {claim.receiver_confirmed_at
                  ? 'Receiver confirmed pickup. Enter their 6-digit verification code to complete handover:'
                  : 'Ask the receiver to tap "I Have Received This Food", then enter their 6-digit code below to confirm pickup:'}
              </Text>

              <View
                style={[
                  styles.receiverStatusBanner,
                  claim.receiver_confirmed_at
                    ? styles.receiverStatusReady
                    : styles.receiverStatusWaiting,
                ]}
              >
                <Ionicons
                  name={claim.receiver_confirmed_at ? 'checkmark-circle' : 'time-outline'}
                  size={16}
                  color={claim.receiver_confirmed_at ? '#15803d' : '#b45309'}
                />
                <Text
                  style={[
                    styles.receiverStatusText,
                    claim.receiver_confirmed_at
                      ? styles.receiverStatusTextReady
                      : styles.receiverStatusTextWaiting,
                  ]}
                >
                  {claim.receiver_confirmed_at
                    ? 'Receiver confirmed pickup — ready to verify code'
                    : 'Waiting for receiver confirmation (auto-refreshing)'}
                </Text>
              </View>

              <View style={styles.otpInputRow}>
                <Input
                  placeholder="Enter 6-digit OTP"
                  value={otpInput}
                  onChangeText={(text) => setOtpInput(text.replace(/[^0-9]/g, '').slice(0, 6))}
                  keyboardType="numeric"
                  inputMode="numeric"
                  maxLength={6}
                  editable={!isVerifying}
                  containerStyle={{ flex: 1, minWidth: 0, marginBottom: 0 }}
                />
                <Button
                  title="Confirm Pickup"
                  onPress={handleDonorVerifyOtp}
                  loading={isVerifying}
                  disabled={isVerifying || otpInput.trim().length < 6}
                  style={{ marginLeft: 10 }}
                />
              </View>
            </View>
          )}
        </Card>
      )}

      {/* Cancel button if pending */}
      {claim.status === 'pending' && (
        <Button
          title="Cancel This Request"
          variant="danger"
          onPress={handleCancel}
          loading={isCancelling}
          style={styles.cancelBtn}
        />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    backgroundColor: '#f9fafb',
    paddingBottom: 40,
  },
  statusCard: {
    padding: 16,
    backgroundColor: '#fffbeb',
    borderColor: '#fef3c7',
    marginBottom: 14,
  },
  statusCardApproved: {
    backgroundColor: '#f0fdf4',
    borderColor: '#bbf7d0',
  },
  statusCardCompleted: {
    backgroundColor: '#f0fdf4',
    borderColor: '#86efac',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  statusInfo: {
    flex: 1,
  },
  statusTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
  },
  statusSubtitle: {
    fontSize: 12,
    color: '#6b7280',
    marginTop: 2,
  },
  card: {
    marginBottom: 12,
  },
  sectionHeader: {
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
  listingTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
    gap: 10,
  },
  quantityHighlight: {
    fontSize: 14,
    fontWeight: '700',
    color: '#16a34a',
  },
  storageNote: {
    fontSize: 13,
    color: '#4b5563',
    marginTop: 8,
    fontStyle: 'italic',
  },
  unlockedBox: {
    backgroundColor: '#f0fdf4',
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#bbf7d0',
  },
  exactAddress: {
    fontSize: 15,
    fontWeight: '700',
    color: '#166534',
  },
  unlockedNote: {
    fontSize: 11,
    color: '#15803d',
    marginTop: 4,
  },
  lockedBox: {
    backgroundColor: '#f3f4f6',
    padding: 12,
    borderRadius: 8,
  },
  approxAddress: {
    fontSize: 14,
    fontWeight: '600',
    color: '#374151',
  },
  lockedNote: {
    fontSize: 12,
    color: '#6b7280',
    marginTop: 4,
  },
  otherPartyRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  otherPartyDetails: {
    flex: 1,
    marginLeft: 12,
  },
  otherPartyName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111827',
  },
  otherPartyPhone: {
    fontSize: 13,
    color: '#6b7280',
    marginTop: 2,
  },
  verificationCard: {
    borderLeftWidth: 4,
    borderLeftColor: '#16a34a',
  },
  receiverOtpBox: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  otpInstructions: {
    fontSize: 13,
    color: '#374151',
    textAlign: 'center',
    marginBottom: 10,
  },
  otpDisplay: {
    backgroundColor: '#dcfce7',
    paddingVertical: 12,
    paddingHorizontal: 28,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#16a34a',
    marginVertical: 8,
  },
  otpCode: {
    fontSize: 32,
    fontWeight: '900',
    color: '#15803d',
    letterSpacing: 8,
  },
  otpSubtext: {
    fontSize: 11,
    color: '#6b7280',
    marginTop: 4,
  },
  donorVerifyBox: {
    paddingVertical: 6,
  },
  otpInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
  },
  receiverStatusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: 10,
  },
  receiverStatusReady: {
    backgroundColor: '#f0fdf4',
    borderColor: '#bbf7d0',
  },
  receiverStatusWaiting: {
    backgroundColor: '#fffbeb',
    borderColor: '#fde68a',
  },
  receiverStatusText: {
    fontSize: 12,
    fontWeight: '600',
    marginLeft: 6,
    flex: 1,
  },
  receiverStatusTextReady: {
    color: '#15803d',
  },
  receiverStatusTextWaiting: {
    color: '#92400e',
  },
  orDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 12,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#e5e7eb',
  },
  orText: {
    marginHorizontal: 10,
    fontSize: 12,
    color: '#9ca3af',
    fontWeight: '600',
  },
  cancelBtn: {
    marginTop: 10,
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
