import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Card } from '../../../components/ui/Card';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Avatar } from '../../../components/ui/Avatar';
import { ClaimStatus } from '../../../types/models';

interface ClaimCardProps {
  claim: any;
  mode: 'incoming' | 'outgoing';
  onPress: () => void;
  onApprove?: () => void;
  onReject?: () => void;
  onCancel?: () => void;
  isActionLoading?: boolean;
}

export const ClaimCard: React.FC<ClaimCardProps> = ({
  claim,
  mode,
  onPress,
  onApprove,
  onReject,
  onCancel,
  isActionLoading = false,
}) => {
  const listing = claim.food_listings;
  const isIncoming = mode === 'incoming';
  const otherParty = isIncoming ? claim.receiver : listing?.profiles;
  const status: ClaimStatus = claim.status;

  const formatDate = (iso: string) => {
    const d = new Date(iso);
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) +
      ' at ' +
      d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <Card onPress={onPress} style={styles.card}>
      {/* Top Bar: Status and Timestamp */}
      <View style={styles.topRow}>
        <Badge label={status.replace('_', ' ')} type={status} />
        <Text style={styles.timestamp}>{formatDate(claim.created_at)}</Text>
      </View>

      {/* Listing Title & Quantity */}
      <View style={styles.listingRow}>
        <View style={styles.listingDetails}>
          <Text style={styles.listingTitle} numberOfLines={1}>
            {listing?.title || 'Food Listing'}
          </Text>
          <Text style={styles.quantityText}>
            Requested: <Text style={styles.quantityBold}>{claim.requested_quantity} {listing?.unit}</Text>
          </Text>
        </View>
      </View>

      {/* Notes if provided */}
      {claim.notes ? (
        <View style={styles.noteBox}>
          <Ionicons name="chatbubble-ellipses-outline" size={13} color="#6b7280" />
          <Text style={styles.noteText} numberOfLines={2}>
            &quot;{claim.notes}&quot;
          </Text>
        </View>
      ) : null}

      {/* Counterpart Info */}
      <View style={styles.partyRow}>
        <Avatar
          url={otherParty?.avatar_url}
          name={otherParty?.full_name || 'User'}
          size={32}
        />
        <View style={styles.partyTextWrap}>
          <Text style={styles.partyRole}>
            {isIncoming ? 'Requested by' : 'Prepared by'}
          </Text>
          <Text style={styles.partyName}>{otherParty?.full_name || 'Community Member'}</Text>
        </View>

        {status === 'approved' && (
          <View style={styles.approvedPill}>
            <Ionicons name="checkmark-circle" size={14} color="#16a34a" />
            <Text style={styles.approvedPillText}>Ready for pickup</Text>
          </View>
        )}
      </View>

      {/* Action Buttons */}
      {isIncoming && status === 'pending' && (
        <View style={styles.actionRow}>
          <Button
            title="Decline"
            variant="danger"
            size="sm"
            onPress={onReject || (() => {})}
            loading={isActionLoading}
            style={styles.actionBtn}
          />
          <Button
            title="Approve & Reserve"
            variant="primary"
            size="sm"
            onPress={onApprove || (() => {})}
            loading={isActionLoading}
            style={[styles.actionBtn, { flex: 1.5 }]}
          />
        </View>
      )}

      {!isIncoming && status === 'pending' && onCancel && (
        <View style={styles.actionRowSingle}>
          <Button
            title="Cancel Request"
            variant="ghost"
            size="sm"
            onPress={onCancel}
            loading={isActionLoading}
          />
        </View>
      )}

      {status === 'approved' && (
        <View style={styles.actionRowSingle}>
          <Button
            title="View Pickup & Handover Details"
            variant="secondary"
            size="sm"
            onPress={onPress}
          />
        </View>
      )}
    </Card>
  );
};

const styles = StyleSheet.create({
  card: {
    padding: 14,
    marginBottom: 12,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  timestamp: {
    fontSize: 11,
    color: '#9ca3af',
  },
  listingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  listingDetails: {
    flex: 1,
  },
  listingTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
  },
  quantityText: {
    fontSize: 13,
    color: '#4b5563',
    marginTop: 2,
  },
  quantityBold: {
    fontWeight: '700',
    color: '#16a34a',
  },
  noteBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f3f4f6',
    padding: 8,
    borderRadius: 6,
    gap: 6,
    marginBottom: 10,
  },
  noteText: {
    fontSize: 12,
    color: '#4b5563',
    fontStyle: 'italic',
    flex: 1,
  },
  partyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#f3f4f6',
  },
  partyTextWrap: {
    marginLeft: 8,
    flex: 1,
  },
  partyRole: {
    fontSize: 11,
    color: '#6b7280',
  },
  partyName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#111827',
  },
  approvedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#dcfce7',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  approvedPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803d',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  actionRowSingle: {
    marginTop: 10,
  },
  actionBtn: {
    flex: 1,
  },
});
