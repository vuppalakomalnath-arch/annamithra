import React, { useState } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  RefreshControl,
  TextInput,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useDiscovery } from '../../src/features/discovery/hooks/useDiscovery';
import { ListingCard } from '../../src/features/listings/components/ListingCard';
import { FilterSheet } from '../../src/features/discovery/components/FilterSheet';
import { OpenStreetMapView } from '../../src/features/discovery/components/OpenStreetMapView';
import { ConfigBanner } from '../../src/components/ui/ConfigBanner';
import { LoadingState } from '../../src/components/ui/LoadingState';

export default function DiscoveryScreen() {
  const {
    listings,
    isLoading,
    isRefetching,
    refetch,
    coords,
    filters,
    setFilters,
  } = useDiscovery();

  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');
  const [filterModalVisible, setFilterModalVisible] = useState(false);

  const activeFilterCount =
    (filters.foodType !== 'all' ? 1 : 0) +
    (filters.excludeAllergens.length > 0 ? 1 : 0) +
    (filters.radiusMeters !== 15000 ? 1 : 0);

  return (
    <View style={styles.container}>
      {/* Top Configuration Warning if unconfigured */}
      <ConfigBanner compact />

      {/* Search & Filter Header */}
      <View style={styles.header}>
        <View style={styles.searchBar}>
          <Ionicons name="search-outline" size={18} color="#6b7280" />
          <TextInput
            style={styles.searchInput}
            placeholder="Search cooked food, dishes, ingredients..."
            placeholderTextColor="#9ca3af"
            value={filters.searchQuery}
            onChangeText={(text) =>
              setFilters((prev) => ({ ...prev, searchQuery: text }))
            }
          />
          {filters.searchQuery.length > 0 && (
            <TouchableOpacity
              onPress={() => setFilters((prev) => ({ ...prev, searchQuery: '' }))}
            >
              <Ionicons name="close-circle" size={16} color="#9ca3af" />
            </TouchableOpacity>
          )}
        </View>

        <TouchableOpacity
          onPress={() => setFilterModalVisible(true)}
          style={[
            styles.filterBtn,
            activeFilterCount > 0 && styles.filterBtnActive,
          ]}
        >
          <Ionicons
            name="options-outline"
            size={20}
            color={activeFilterCount > 0 ? '#16a34a' : '#374151'}
          />
          {activeFilterCount > 0 && (
            <View style={styles.filterBadge}>
              <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
            </View>
          )}
        </TouchableOpacity>
      </View>

      {/* View Switcher and Radius Pill */}
      <View style={styles.subHeader}>
        <View style={styles.locationPill}>
          <Ionicons name="location-sharp" size={13} color="#16a34a" />
          <Text style={styles.locationPillText}>
            Within {(filters.radiusMeters / 1000).toFixed(0)} km
          </Text>
        </View>

        <View style={styles.viewToggle}>
          <TouchableOpacity
            onPress={() => setViewMode('list')}
            style={[
              styles.toggleBtn,
              viewMode === 'list' && styles.toggleBtnActive,
            ]}
          >
            <Ionicons
              name="list"
              size={16}
              color={viewMode === 'list' ? '#16a34a' : '#6b7280'}
            />
            <Text
              style={[
                styles.toggleText,
                viewMode === 'list' && styles.toggleTextActive,
              ]}
            >
              List
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setViewMode('map')}
            style={[
              styles.toggleBtn,
              viewMode === 'map' && styles.toggleBtnActive,
            ]}
          >
            <Ionicons
              name="map"
              size={16}
              color={viewMode === 'map' ? '#16a34a' : '#6b7280'}
            />
            <Text
              style={[
                styles.toggleText,
                viewMode === 'map' && styles.toggleTextActive,
              ]}
            >
              Map
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Content: List or Map View */}
      {viewMode === 'map' ? (
        <OpenStreetMapView
          userCoords={coords}
          listings={listings}
          onSelectListing={(id) => router.push(`/listing/${id}`)}
        />
      ) : (
        <FlatList
          data={listings}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={() => {
                refetch();
              }}
              tintColor="#16a34a"
            />
          }
          ListEmptyComponent={
            isLoading ? (
              <LoadingState message="Discovering nearby surplus food..." />
            ) : (
              <View style={styles.emptyContainer}>
                <Ionicons name="fast-food-outline" size={56} color="#9ca3af" />
                <Text style={styles.emptyTitle}>No Food Found Nearby</Text>
                <Text style={styles.emptySubtitle}>
                  No active donations matched your search radius or dietary filters.
                  Try widening your radius or clearing dietary exclusions.
                </Text>
                <TouchableOpacity
                  onPress={() => {
                    const nextRadius =
                      filters.radiusMeters < 25000
                        ? 25000
                        : filters.radiusMeters < 50000
                        ? 50000
                        : 15000;
                    setFilters({
                      radiusMeters: nextRadius,
                      foodType: 'all',
                      excludeAllergens: [],
                      searchQuery: '',
                    });
                  }}
                  style={styles.resetPill}
                >
                  <Text style={styles.resetPillText}>
                    {filters.radiusMeters < 25000
                      ? 'Expand Search to 25 km'
                      : filters.radiusMeters < 50000
                      ? 'Expand Search to 50 km'
                      : 'Reset All Filters'}
                  </Text>
                </TouchableOpacity>
              </View>
            )
          }
          renderItem={({ item }) => (
            <ListingCard
              listing={item}
              distanceMeters={item.distance_meters}
              onPress={() => router.push(`/listing/${item.id}`)}
            />
          )}
        />
      )}

      {/* Filter Modal */}
      <FilterSheet
        visible={filterModalVisible}
        onClose={() => setFilterModalVisible(false)}
        filters={filters}
        onApply={setFilters}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f9fafb',
  },
  header: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
    backgroundColor: '#ffffff',
    gap: 10,
    alignItems: 'center',
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f3f4f6',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 42,
  },
  searchInput: {
    flex: 1,
    marginLeft: 8,
    fontSize: 14,
    color: '#111827',
  },
  filterBtn: {
    width: 42,
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
    position: 'relative',
  },
  filterBtnActive: {
    borderColor: '#16a34a',
    backgroundColor: '#f0fdf4',
  },
  filterBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    backgroundColor: '#16a34a',
    borderRadius: 9,
    width: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBadgeText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '700',
  },
  subHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
  },
  locationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  locationPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4b5563',
  },
  viewToggle: {
    flexDirection: 'row',
    backgroundColor: '#f3f4f6',
    borderRadius: 8,
    padding: 2,
  },
  toggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 6,
  },
  toggleBtnActive: {
    backgroundColor: '#ffffff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 1,
    elevation: 1,
  },
  toggleText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6b7280',
  },
  toggleTextActive: {
    color: '#16a34a',
  },
  listContent: {
    padding: 16,
    paddingBottom: 32,
  },
  emptyContainer: {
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
  resetPill: {
    marginTop: 16,
    paddingVertical: 8,
    paddingHorizontal: 16,
    backgroundColor: '#16a34a',
    borderRadius: 20,
  },
  resetPillText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },
});
