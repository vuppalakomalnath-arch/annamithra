import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Switch,
} from 'react-native';
import { useLocalSearchParams, Redirect, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useModeration } from '../../src/features/moderation/hooks/useModeration';
import { useAuth } from '../../src/features/auth/hooks/useAuth';
import { getProtectedRedirectHref } from '../../src/features/auth/utils/authVerification';
import { showAppAlert } from '../../src/utils/appAlert';
import { toSafeErrorMessage } from '../../src/utils/safeError';
import { LoadingState } from '../../src/components/ui/LoadingState';
import { Button } from '../../src/components/ui/Button';
import { Input } from '../../src/components/ui/Input';
import { Card } from '../../src/components/ui/Card';

const REPORT_REASONS = [
  'Food Safety Violation / Spoiled Food',
  'Undisclosed Allergens',
  'Inaccurate or Misleading Food Description',
  'Unsafe / Inappropriate Pickup Location',
  'Harassment or Abusive Behavior',
  'Commercial Solicitation or Scam',
  'Other Policy Violation',
];

export default function ReportScreen() {
  const { listingId, reportedUserId } = useLocalSearchParams<{
    listingId?: string;
    reportedUserId?: string;
  }>();

  const { isInitialized, isLoggedIn, verificationStatus, pendingRecovery } = useAuth();
  const { submitReport, isSubmittingReport, blockUser } = useModeration();

  const [selectedReason, setSelectedReason] = useState(REPORT_REASONS[0]);
  const [details, setDetails] = useState('');
  const [alsoBlockUser, setAlsoBlockUser] = useState(false);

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

  const handleSubmit = async () => {
    if (!isLoggedIn) {
      showAppAlert('Sign In Required', 'You must be signed in to submit a report.');
      return;
    }

    try {
      await submitReport({
        reportedListingId: listingId,
        reportedUserId,
        reason: selectedReason,
        details: details.trim() || undefined,
      });

      if (alsoBlockUser && reportedUserId) {
        await blockUser(reportedUserId);
      }

      showAppAlert(
        'Report Submitted',
        'Thank you for helping keep the FoodShare community safe. Our team will review this report promptly.',
        [{ text: 'OK', onPress: () => router.back() }]
      );
    } catch (e: any) {
      showAppAlert('Report Failed', toSafeErrorMessage(e, 'Could not submit report.'));
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.header}>
        <Ionicons name="shield-outline" size={36} color="#dc2626" />
        <Text style={styles.title}>Submit Community Safety Report</Text>
        <Text style={styles.subtitle}>
          We take food safety, hygiene, and community security very seriously.
          Please select the reason for your report:
        </Text>
      </View>

      <Card style={styles.card}>
        <Text style={styles.sectionTitle}>Reason for Report</Text>
        {REPORT_REASONS.map((r) => {
          const isSelected = selectedReason === r;
          return (
            <TouchableOpacity
              key={r}
              onPress={() => setSelectedReason(r)}
              style={[styles.reasonRow, isSelected && styles.reasonRowSelected]}
            >
              <Ionicons
                name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                size={18}
                color={isSelected ? '#16a34a' : '#9ca3af'}
              />
              <Text style={[styles.reasonText, isSelected && styles.reasonTextSelected]}>
                {r}
              </Text>
            </TouchableOpacity>
          );
        })}
      </Card>

      <Card style={styles.card}>
        <Input
          label="Additional Details (Optional)"
          placeholder="Please describe what occurred or what raised concern..."
          value={details}
          onChangeText={setDetails}
          multiline
          numberOfLines={4}
        />

        {reportedUserId && (
          <View style={styles.blockRow}>
            <Switch
              value={alsoBlockUser}
              onValueChange={setAlsoBlockUser}
              trackColor={{ false: '#d1d5db', true: '#fca5a5' }}
              thumbColor={alsoBlockUser ? '#dc2626' : '#f4f3f4'}
            />
            <View style={styles.blockTextWrap}>
              <Text style={styles.blockTitle}>Also Block this User</Text>
              <Text style={styles.blockSubtitle}>
                Hides all listings from this user and prevents future messages.
              </Text>
            </View>
          </View>
        )}
      </Card>

      <Button
        title="Submit Report"
        variant="danger"
        size="lg"
        onPress={handleSubmit}
        loading={isSubmittingReport}
        style={styles.submitBtn}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    backgroundColor: '#f9fafb',
    paddingBottom: 40,
  },
  header: {
    alignItems: 'center',
    marginVertical: 12,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: '#111827',
    marginTop: 8,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 13,
    color: '#6b7280',
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
    paddingHorizontal: 12,
  },
  card: {
    marginBottom: 14,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 10,
  },
  reasonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 8,
    gap: 10,
  },
  reasonRowSelected: {
    backgroundColor: '#f0fdf4',
  },
  reasonText: {
    fontSize: 14,
    color: '#374151',
    flex: 1,
  },
  reasonTextSelected: {
    color: '#15803d',
    fontWeight: '700',
  },
  blockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#f3f4f6',
  },
  blockTextWrap: {
    marginLeft: 12,
    flex: 1,
  },
  blockTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
  },
  blockSubtitle: {
    fontSize: 12,
    color: '#6b7280',
    marginTop: 2,
  },
  submitBtn: {
    marginTop: 8,
  },
});
