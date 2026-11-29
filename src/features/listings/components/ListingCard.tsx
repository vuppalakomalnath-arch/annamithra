import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Card } from '../../../components/ui/Card';
import { Badge } from '../../../components/ui/Badge';
import { StorageImage } from '../../../components/ui/StorageImage';
import { NearbyFoodListing, FoodListing } from '../../../types/models';

interface ListingCardProps {
  listing: NearbyFoodListing | FoodListing;
  distanceMeters?: number;
  onPress: () => void;
}

export const ListingCard: React.FC<ListingCardProps> = ({
  listing,
  distanceMeters,
  onPress,
}) => {
  const imageUrl = listing.images && listing.images.length > 0
    ? listing.images[0]
    : 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=600';

  const formatDistance = (meters?: number) => {
    if (meters === undefined || meters === null) return null;
    if (meters < 1000) return `${Math.round(meters)} m away`;
    return `${(meters / 1000).toFixed(1)} km away`;
  };

  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);

  const getRemainingTime = (deadlineIso: string) => {
    const diffMs = new Date(deadlineIso).getTime() - nowMs;
    if (diffMs <= 0) return 'Expired';
    const hours = Math.floor(diffMs / (1000 * 60 * 60));
    const mins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
    if (hours > 0) return `${hours}h ${mins}m left`;
    return `${mins} mins left`;
  };

  const dist = distanceMeters ?? ('distance_meters' in listing ? (listing as NearbyFoodListing).distance_meters : undefined);
  const timeLeft = getRemainingTime(listing.safe_pickup_deadline);
  const isUrgent = timeLeft !== 'Expired' && !timeLeft.includes('h');

  return (
    <Card onPress={onPress} style={styles.card}>
      <StorageImage
        uri={imageUrl}
        fallbackUri="https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=600"
        style={styles.image}
        resizeMode="cover"
      />

      <View style={styles.content}>
        <View style={styles.topRow}>
          <Badge label={listing.food_type.replace('_', ' ')} type={listing.food_type} />
          {listing.status !== 'active' ? (
            <Badge label={listing.status.replace('_', ' ')} type={listing.status} />
          ) : (
            <View style={[styles.timerBadge, isUrgent && styles.timerUrgent]}>
              <Ionicons
                name="time-outline"
                size={12}
                color={isUrgent ? '#dc2626' : '#4b5563'}
              />
              <Text style={[styles.timerText, isUrgent && styles.timerUrgentText]}>
                {timeLeft}
              </Text>
            </View>
          )}
        </View>

        <Text style={styles.title} numberOfLines={2}>
          {listing.title}
        </Text>

        <Text style={styles.description} numberOfLines={2}>
          {listing.description}
        </Text>

        <View style={styles.footer}>
          <View style={styles.quantityBox}>
            <Text style={styles.quantityNum}>{listing.available_quantity}</Text>
            <Text style={styles.quantityUnit}> {listing.unit} left</Text>
          </View>

          <View style={styles.metaRow}>
            {dist !== undefined && (
              <View style={styles.metaItem}>
                <Ionicons name="location-outline" size={13} color="#6b7280" />
                <Text style={styles.metaText}>{formatDistance(dist)}</Text>
              </View>
            )}
            <Text style={styles.approxAddress} numberOfLines={1}>
              {listing.address_approx}
            </Text>
          </View>
        </View>
      </View>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: {
    padding: 0,
    overflow: 'hidden',
    marginBottom: 14,
  },
  image: {
    width: '100%',
    height: 160,
    backgroundColor: '#f3f4f6',
  },
  content: {
    padding: 14,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  timerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f3f4f6',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    gap: 4,
  },
  timerUrgent: {
    backgroundColor: '#fee2e2',
  },
  timerText: {
    fontSize: 11,
    color: '#4b5563',
    fontWeight: '600',
  },
  timerUrgentText: {
    color: '#dc2626',
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
    lineHeight: 22,
  },
  description: {
    fontSize: 13,
    color: '#6b7280',
    marginTop: 4,
    lineHeight: 18,
  },
  footer: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#f3f4f6',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  quantityBox: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  quantityNum: {
    fontSize: 16,
    fontWeight: '800',
    color: '#16a34a',
  },
  quantityUnit: {
    fontSize: 13,
    color: '#4b5563',
    fontWeight: '500',
  },
  metaRow: {
    alignItems: 'flex-end',
    maxWidth: '55%',
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  metaText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4b5563',
  },
  approxAddress: {
    fontSize: 11,
    color: '#9ca3af',
    marginTop: 2,
  },
});
