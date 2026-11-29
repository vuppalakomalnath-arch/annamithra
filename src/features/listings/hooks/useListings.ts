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

const PUBLIC_LISTING_COLUMNS =
  'id, donor_id, title, description, food_type, total_quantity, available_quantity, reserved_quantity, unit, preparation_time, safe_pickup_deadline, storage_instructions, allergens, approximate_location, address_approx, images, status, created_at, updated_at';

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
          .select(PUBLIC_LISTING_COLUMNS)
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
          .select(`${PUBLIC_LISTING_COLUMNS}, profiles:donor_id(id, full_name, user_type, avatar_url)`)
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

      const { data, error } = await supabase.rpc('create_food_listing', {
        p_title: payload.title,
        p_description: payload.description,
        p_food_type: payload.foodType,
        p_total_quantity: payload.totalQuantity,
        p_unit: payload.unit,
        p_preparation_time: payload.preparationTime,
        p_safe_pickup_deadline: payload.safePickupDeadline,
        p_storage_instructions: payload.storageInstructions,
        p_allergens: payload.allergens,
        p_address_approx: payload.addressApprox,
        p_address_exact: payload.addressExact,
        p_latitude: payload.latitude,
        p_longitude: payload.longitude,
        p_images: payload.images,
      });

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
      const { data, error } = await supabase.rpc('cancel_food_listing', {
        p_listing_id: listingId,
      });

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
