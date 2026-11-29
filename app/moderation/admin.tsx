import React from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
} from 'react-native';
import { Redirect, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useModeration } from '../../src/features/moderation/hooks/useModeration';
import { useAuth } from '../../src/features/auth/hooks/useAuth';
import { getProtectedRedirectHref } from '../../src/features/auth/utils/authVerification';
import { showAppAlert } from '../../src/utils/appAlert';
import { toSafeErrorMessage } from '../../src/utils/safeError';
import { Card } from '../../src/components/ui/Card';
import { Badge } from '../../src/components/ui/Badge';
import { Button } from '../../src/components/ui/Button';
import { LoadingState } from '../../src/components/ui/LoadingState';

export default function AdminModerationScreen() {
  const { profile, isInitialized, isLoggedIn, verificationStatus, pendingRecovery } = useAuth();
  const { useAdminReports, resolveReport } = useModeration();
  const { data: reports = [], isLoading, refetch } = useAdminReports();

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

  if (!profile?.is_admin) {
    return (
      <View style={styles.centerContainer}>
        <Ionicons name="lock-closed-outline" size={64} color="#dc2626" />
        <Text style={styles.unauthTitle}>Access Restricted</Text>
        <Text style={styles.unauthSubtitle}>
          This moderation console is restricted to platform administrators.
        </Text>
        <Button title="Return" onPress={() => router.back()} style={{ marginTop: 16 }} />
      </View>
    );
  }

  const handleAction = async (reportId: string, status: 'resolved' | 'dismissed') => {
    try {
      await resolveReport({ reportId, status });
      showAppAlert('Report Updated', `Report marked as ${status}.`);
      refetch();
    } catch (e: any) {
      showAppAlert('Error', toSafeErrorMessage(e, 'Could not update safety report.'));
    }
  };

  const formatDate = (iso: string) => {
    return new Date(iso).toLocaleDateString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerBar}>
        <Text style={styles.headerTitle}>Safety Reports ({reports.length})</Text>
        <Button title="Refresh" size="sm" variant="outline" onPress={() => refetch()} />
      </View>

      {isLoading ? (
        <LoadingState message="Loading safety reports..." style={{ flex: 1 }} />
      ) : (
        <FlatList
          data={reports}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons name="shield-checkmark-outline" size={48} color="#16a34a" />
              <Text style={styles.emptyTitle}>All Clear</Text>
              <Text style={styles.emptySubtitle}>
                No pending community reports. All listings and accounts comply with safety rules.
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <Card style={styles.reportCard}>
              <View style={styles.reportHeader}>
                <Badge
                  label={item.status}
                  type={item.status === 'pending' ? 'pending' : 'approved'}
                />
                <Text style={styles.date}>{formatDate(item.created_at)}</Text>
              </View>

              <Text style={styles.reasonText}>{item.reason}</Text>

              {item.details && (
                <Text style={styles.detailsText}>&quot;{item.details}&quot;</Text>
              )}

              <View style={styles.metaBox}>
                <Text style={styles.metaLabel}>
                  Reported by: <Text style={styles.metaValue}>{item.reporter?.full_name}</Text>
                </Text>
                {item.reported_listing && (
                  <Text style={styles.metaLabel}>
                    Listing: <Text style={styles.metaValue}>{item.reported_listing.title}</Text>
                  </Text>
                )}
                {item.reported_user && (
                  <Text style={styles.metaLabel}>
                    User: <Text style={styles.metaValue}>{item.reported_user.full_name}</Text>
                  </Text>
                )}
              </View>

              {item.status === 'pending' && (
                <View style={styles.actionRow}>
                  <Button
                    title="Dismiss"
                    variant="ghost"
                    size="sm"
                    onPress={() => handleAction(item.id, 'dismissed')}
                    style={styles.actionBtn}
                  />
                  <Button
                    title="Resolve & Action"
                    variant="danger"
                    size="sm"
                    onPress={() => handleAction(item.id, 'resolved')}
                    style={styles.actionBtn}
                  />
                </View>
              )}
            </Card>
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
  unauthTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#dc2626',
    marginTop: 12,
  },
  unauthSubtitle: {
    fontSize: 14,
    color: '#6b7280',
    textAlign: 'center',
    marginTop: 6,
  },
  headerBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
  },
  listContent: {
    padding: 16,
  },
  reportCard: {
    padding: 14,
    marginBottom: 12,
  },
  reportHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  date: {
    fontSize: 11,
    color: '#9ca3af',
  },
  reasonText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#dc2626',
  },
  detailsText: {
    fontSize: 13,
    color: '#4b5563',
    fontStyle: 'italic',
    marginTop: 6,
  },
  metaBox: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#f3f4f6',
    gap: 2,
  },
  metaLabel: {
    fontSize: 12,
    color: '#6b7280',
  },
  metaValue: {
    fontWeight: '600',
    color: '#111827',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  actionBtn: {
    flex: 1,
  },
  emptyBox: {
    padding: 40,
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
  },
});
