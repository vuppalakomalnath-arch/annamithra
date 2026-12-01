import { useState, useEffect, useCallback, useRef } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase';
import { NearbyFoodListing, FoodType, Allergen } from '../../../types/models';
import {
  INDIA_DEFAULT_COORDS,
  LatLng,
  GpsStatus,
  calculateDistanceMeters,
  isValidLatLng,
  requestCurrentGpsPosition,
} from '../../../utils/gpsLocation';

export interface DiscoveryFilters {
  radiusMeters: number;
  foodType: FoodType | 'all';
  excludeAllergens: Allergen[];
  searchQuery: string;
}

export const useDiscovery = () => {
  const [searchCenter, setSearchCenter] = useState<LatLng>(INDIA_DEFAULT_COORDS);
  const [userGpsCoords, setUserGpsCoords] = useState<LatLng | null>(null);
  const [gpsStatus, setGpsStatus] = useState<GpsStatus>('idle');
  const [gpsMessage, setGpsMessage] = useState<string | null>(null);
  const [recenterSignal, setRecenterSignal] = useState(0);
  const [isLocating, setIsLocating] = useState(false);

  const [filters, setFilters] = useState<DiscoveryFilters>({
    radiusMeters: 15000, // 15 km default
    foodType: 'all',
    excludeAllergens: [],
    searchQuery: '',
  });

  const lastFetchedCenterRef = useRef<LatLng>(INDIA_DEFAULT_COORDS);

  const applyGpsResult = useCallback(
    (result: Awaited<ReturnType<typeof requestCurrentGpsPosition>>) => {
      setGpsStatus(result.status);
      setGpsMessage(result.message);
      setIsLocating(false);

      if (result.status === 'granted' && result.coords) {
        setUserGpsCoords(result.coords);
        setSearchCenter(result.coords);
        lastFetchedCenterRef.current = result.coords;
        setRecenterSignal((n) => n + 1);
      }

      return result;
    },
    []
  );

  // Passive startup check: uses real GPS immediately if already granted, otherwise stays centered on India without nagging
  useEffect(() => {
    let active = true;
    requestCurrentGpsPosition({ interactive: false })
      .then((result) => {
        if (active) {
          applyGpsResult(result);
        }
      })
      .catch(() => {
        if (active) setIsLocating(false);
      });
    return () => {
      active = false;
    };
  }, [applyGpsResult]);

  const locateUser = useCallback(async () => {
    setIsLocating(true);
    setGpsStatus('requesting');
    const result = await requestCurrentGpsPosition({ interactive: true });
    return applyGpsResult(result);
  }, [applyGpsResult]);

  const handleViewportChange = useCallback(
    (viewport: { latitude: number; longitude: number; zoom: number }) => {
      if (!isValidLatLng(viewport.latitude, viewport.longitude)) return;

      const candidate: LatLng = {
        latitude: viewport.latitude,
        longitude: viewport.longitude,
      };

      const minMoveMeters = viewport.zoom <= 8 ? 25000 : 2500;
      const movedMeters = calculateDistanceMeters(lastFetchedCenterRef.current, candidate);
      if (movedMeters < minMoveMeters) return;

      lastFetchedCenterRef.current = candidate;
      setSearchCenter(candidate);
    },
    []
  );

  const hasGpsFix = userGpsCoords !== null;
  const hasLocationPermission: boolean | null =
    gpsStatus === 'granted'
      ? true
      : gpsStatus === 'denied' || gpsStatus === 'permanently_denied'
      ? false
      : null;

  // Effective radius widens to max server-allowed 50 km while exploring India without a GPS fix
  const effectiveRadiusMeters = hasGpsFix
    ? filters.radiusMeters
    : Math.max(filters.radiusMeters, 50000);

  const {
    data: allListings = [],
    isLoading,
    isRefetching,
    refetch,
    error,
  } = useQuery({
    queryKey: [
      'nearby-listings',
      Number(searchCenter.latitude.toFixed(3)),
      Number(searchCenter.longitude.toFixed(3)),
      effectiveRadiusMeters,
      filters.foodType,
      filters.excludeAllergens,
    ],
    queryFn: async (): Promise<NearbyFoodListing[]> => {
      const foodTypeParam = filters.foodType === 'all' ? null : filters.foodType;
      const allergensParam =
        filters.excludeAllergens.length > 0 ? filters.excludeAllergens : null;

      const { data, error } = await supabase.rpc('get_nearby_food_listings', {
        p_lat: searchCenter.latitude,
        p_lng: searchCenter.longitude,
        p_radius_meters: effectiveRadiusMeters,
        p_food_type: foodTypeParam,
        p_exclude_allergens: allergensParam,
      });

      if (error) {
        console.error('get_nearby_food_listings error:', error);
        throw error;
      }

      return (data || []) as NearbyFoodListing[];
    },
    placeholderData: keepPreviousData,
    staleTime: 1000 * 60 * 3,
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
    coords: searchCenter,
    setCoords: setSearchCenter,
    userGpsCoords,
    hasGpsFix,
    gpsStatus,
    gpsMessage,
    isLocating,
    recenterSignal,
    locateUser,
    handleViewportChange,
    filters,
    setFilters,
    hasLocationPermission,
  };
};
