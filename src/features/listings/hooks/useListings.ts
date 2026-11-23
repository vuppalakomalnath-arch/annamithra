import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase';
import { FoodListing, FoodType, Allergen } from '../../../types/models';
import { useAuthStore } from '../../../stores/authStore';

export interface CreateListingPayload {
  title: string;
  description: string;
  foodType: FoodType;
  totalQuantity: number;
  unit: string;
  preparationTime: string;
  safePickupDeadline: string;
  storageInstructions: string;
  allergens: Allergen[];
  addressApprox: string;
  addressExact: string;
  latitude: number;
  longitude: number;
  images: string[];
}

export const useListings = () => {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();

  const useMyListings = () =>
    useQuery({
      queryKey: ['my-listings', user?.id],
      queryFn: async (): Promise<FoodListing[]> => {
        if (!user) return [];
        const { data, error } = await supabase
          .from('food_listings')
          .select('*')
          .eq('donor_id', user.id)
          .order('created_at', { ascending: false });

        if (error) throw error;
        return (data || []) as FoodListing[];
      },
      enabled: !!user,
    });

  const useListingDetails = (id: string) =>
    useQuery({
      queryKey: ['listing-details', id],
      queryFn: async () => {
        const { data, error } = await supabase
          .from('food_listings')
          .select('*, profiles:donor_id(id, full_name, user_type, avatar_url, phone)')
          .eq('id', id)
          .single();

        if (error) throw error;
        return data as any;
      },
      enabled: !!id,
    });

  const createListingMutation = useMutation({
    mutationFn: async (payload: CreateListingPayload) => {
      if (!user) throw new Error('You must be signed in to donate food.');

      // In PostGIS geography, WKT is POINT(longitude latitude)
      const approxPointWkt = `POINT(${payload.longitude} ${payload.latitude})`;
      const exactPointWkt = `POINT(${payload.longitude} ${payload.latitude})`;

      const { data, error } = await supabase
        .from('food_listings')
        .insert({
          donor_id: user.id,
          title: payload.title,
          description: payload.description,
          food_type: payload.foodType,
          total_quantity: payload.totalQuantity,
          available_quantity: payload.totalQuantity,
          reserved_quantity: 0,
          unit: payload.unit,
          preparation_time: payload.preparationTime,
          safe_pickup_deadline: payload.safePickupDeadline,
          storage_instructions: payload.storageInstructions,
          allergens: payload.allergens,
          address_approx: payload.addressApprox,
          address_exact: payload.addressExact,
          approximate_location: approxPointWkt,
          exact_location: exactPointWkt,
          images: payload.images,
          status: 'active',
        } as any)
        .select()
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['my-listings'] });
      queryClient.invalidateQueries({ queryKey: ['nearby-listings'] });
    },
  });

  const cancelListingMutation = useMutation({
    mutationFn: async (listingId: string) => {
      const { data, error } = await supabase
        .from('food_listings')
        .update({ status: 'cancelled', updated_at: new Date().toISOString() } as any)
        .eq('id', listingId)
        .select()
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['my-listings'] });
      queryClient.invalidateQueries({ queryKey: ['nearby-listings'] });
    },
  });

  return {
    useMyListings,
    useListingDetails,
    createListing: createListingMutation.mutateAsync,
    isCreating: createListingMutation.isPending,
    cancelListing: cancelListingMutation.mutateAsync,
    isCancelling: cancelListingMutation.isPending,
  };
};
