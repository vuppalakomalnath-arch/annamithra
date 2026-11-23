import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import * as Location from 'expo-location';
import { supabase } from '../../../lib/supabase';
import { NearbyFoodListing, FoodType, Allergen } from '../../../types/models';

export interface DiscoveryFilters {
  radiusMeters: number;
  foodType: FoodType | 'all';
  excludeAllergens: Allergen[];
  searchQuery: string;
}

export const useDiscovery = () => {
  const [coords, setCoords] = useState<{ latitude: number; longitude: number }>({
    latitude: 37.7749,
    longitude: -122.4194, // Default to metropolitan center
  });
  const [hasLocationPermission, setHasLocationPermission] = useState<boolean | null>(null);
  const [filters, setFilters] = useState<DiscoveryFilters>({
    radiusMeters: 15000, // 15 km default
    foodType: 'all',
    excludeAllergens: [],
    searchQuery: '',
  });

  useEffect(() => {
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        setHasLocationPermission(status === 'granted');
        if (status === 'granted') {
          const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
          setCoords({
            latitude: loc.coords.latitude,
            longitude: loc.coords.longitude,
          });
        }
      } catch (e) {
        console.warn('Could not acquire user GPS coordinates:', e);
      }
    })();
  }, []);

  const {
    data: allListings = [],
    isLoading,
    isRefetching,
    refetch,
    error,
  } = useQuery({
    queryKey: [
      'nearby-listings',
      coords.latitude,
      coords.longitude,
      filters.radiusMeters,
      filters.foodType,
      filters.excludeAllergens,
    ],
    queryFn: async (): Promise<NearbyFoodListing[]> => {
      const foodTypeParam = filters.foodType === 'all' ? null : filters.foodType;
      const allergensParam =
        filters.excludeAllergens.length > 0 ? filters.excludeAllergens : null;

      const { data, error } = await supabase.rpc('get_nearby_food_listings', {
        p_lat: coords.latitude,
        p_lng: coords.longitude,
        p_radius_meters: filters.radiusMeters,
        p_food_type: foodTypeParam,
        p_exclude_allergens: allergensParam,
      });

      if (error) {
        console.error('get_nearby_food_listings error:', error);
        throw error;
      }

      return (data || []) as NearbyFoodListing[];
    },
    staleTime: 1000 * 60 * 3, // Cache discovery data for 3 minutes
  });

  // Client-side text search filter for instantaneous typing response
  const filteredListings = allListings.filter((item) => {
    if (!filters.searchQuery.trim()) return true;
    const query = filters.searchQuery.toLowerCase();
    return (
      item.title.toLowerCase().includes(query) ||
      item.description.toLowerCase().includes(query) ||
      item.address_approx.toLowerCase().includes(query)
    );
  });

  return {
    listings: filteredListings,
    allCount: allListings.length,
    isLoading,
    isRefetching,
    refetch,
    error,
    coords,
    setCoords,
    filters,
    setFilters,
    hasLocationPermission,
  };
};
