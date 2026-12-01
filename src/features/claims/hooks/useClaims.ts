import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase';
import { useAuthStore } from '../../../stores/authStore';
import { parsePostgisPoint } from '../utils/pickupDirections';

export const PUBLIC_CLAIM_COLUMNS =
  'id, listing_id, receiver_id, requested_quantity, status, donor_confirmed_at, receiver_confirmed_at, handover_otp_expires_at, handover_otp_attempts, handover_otp_locked_until, notes, created_at, updated_at';

export const useClaims = () => {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();

  // Requests made by others for the current user's food listings (Donor view)
  const useIncomingRequests = () =>
    useQuery({
      queryKey: ['incoming-requests', user?.id],
      queryFn: async () => {
        if (!user) return [];
        const { data, error } = await supabase
          .from('claims')
          .select(`
            ${PUBLIC_CLAIM_COLUMNS},
            food_listings!inner(
              id,
              title,
              food_type,
              unit,
              available_quantity,
              total_quantity,
              reserved_quantity,
              donor_id,
              safe_pickup_deadline,
              address_approx,
              images
            ),
            receiver:receiver_id(
              id,
              full_name,
              avatar_url
            )
          `)
          .eq('food_listings.donor_id', user.id)
          .order('created_at', { ascending: false });

        if (error) {
          console.error('useIncomingRequests error:', error);
          throw error;
        }
        return (data || []) as any[];
      },
      enabled: !!user,
      refetchInterval: 10000, // Poll every 10s for new incoming requests
    });

  // Claims made by the current user for others' food listings (Receiver view)
  const useOutgoingClaims = () =>
    useQuery({
      queryKey: ['outgoing-claims', user?.id],
      queryFn: async () => {
        if (!user) return [];
        const { data, error } = await supabase
          .from('claims')
          .select(`
            ${PUBLIC_CLAIM_COLUMNS},
            food_listings(
              id,
              title,
              food_type,
              unit,
              safe_pickup_deadline,
              address_approx,
              images,
              donor_id,
              profiles:donor_id(
                id,
                full_name,
                avatar_url,
                user_type
              )
            )
          `)
          .eq('receiver_id', user.id)
          .order('created_at', { ascending: false });

        if (error) {
          console.error('useOutgoingClaims error:', error);
          throw error;
        }
        return (data || []) as any[];
      },
      enabled: !!user,
      refetchInterval: 10000,
    });

  const useClaimDetails = (claimId: string) =>
    useQuery({
      queryKey: ['claim-details', claimId],
      queryFn: async () => {
        const { data, error } = await supabase
          .from('claims')
          .select(`
            ${PUBLIC_CLAIM_COLUMNS},
            food_listings(
              id,
              title,
              description,
              food_type,
              unit,
              status,
              safe_pickup_deadline,
              storage_instructions,
              address_approx,
              images,
              donor_id,
              profiles:donor_id(
                id,
                full_name,
                avatar_url,
                user_type
              )
            ),
            receiver:receiver_id(
              id,
              full_name,
              avatar_url
            )
          `)
          .eq('id', claimId)
          .single();

        if (error) throw error;

        let exactAddress: string | null = null;
        let hasExactCoordinates = false;
        if (data?.listing_id) {
          const { data: privateLoc } = await supabase
            .from('food_listing_private_locations')
            .select('address_exact, exact_location')
            .eq('listing_id', data.listing_id)
            .maybeSingle();
          exactAddress = privateLoc?.address_exact ?? null;
          hasExactCoordinates = Boolean(parsePostgisPoint(privateLoc?.exact_location));
        }

        let receiverOtp: string | null = null;
        if (
          user?.id &&
          data?.receiver_id === user.id &&
          data?.status === 'approved'
        ) {
          const { data: otpVal } = await supabase.rpc('get_claim_handover_otp', {
            p_claim_id: claimId,
          });
          receiverOtp = typeof otpVal === 'string' ? otpVal : null;
        }

        let counterpartPhone: string | null = null;
        if (
          user?.id &&
          (data?.status === 'approved' || data?.status === 'completed')
        ) {
          const { data: phoneVal } = await supabase.rpc('get_claim_counterpart_phone', {
            p_claim_id: claimId,
          });
          counterpartPhone = typeof phoneVal === 'string' ? phoneVal : null;
        }

        const isDonorCaller = user?.id && (data as any)?.food_listings?.donor_id === user.id;
        const isReceiverCaller = user?.id && data?.receiver_id === user.id;

        const baseFoodListing = (data as any)?.food_listings;
        const enrichedFoodListing = baseFoodListing
          ? {
              ...baseFoodListing,
              address_exact: exactAddress,
              has_exact_coordinates: hasExactCoordinates,
              profiles: baseFoodListing.profiles
                ? {
                    ...baseFoodListing.profiles,
                    phone: isReceiverCaller ? counterpartPhone : null,
                  }
                : null,
            }
          : null;

        const baseReceiver = (data as any)?.receiver;
        const enrichedReceiver = baseReceiver
          ? {
              ...baseReceiver,
              phone: isDonorCaller ? counterpartPhone : null,
            }
          : null;

        return {
          ...(data as any),
          handover_otp: receiverOtp,
          receiver: enrichedReceiver,
          food_listings: enrichedFoodListing,
        };
      },
      enabled: !!claimId,
      refetchInterval: (query) =>
        query.state.data?.status === 'approved' ? 4000 : false,
    });

  // Atomic approval RPC
  const approveClaimMutation = useMutation({
    mutationFn: async (claimId: string) => {
      const { data, error } = await supabase.rpc('approve_food_claim', {
        p_claim_id: claimId,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['incoming-requests'] });
      queryClient.invalidateQueries({ queryKey: ['outgoing-claims'] });
      queryClient.invalidateQueries({ queryKey: ['my-listings'] });
      queryClient.invalidateQueries({ queryKey: ['nearby-listings'] });
      queryClient.invalidateQueries({ queryKey: ['claim-details'] });
    },
  });

  // Rejection RPC
  const rejectClaimMutation = useMutation({
    mutationFn: async ({ claimId, reason }: { claimId: string; reason?: string }) => {
      const { data, error } = await supabase.rpc('reject_food_claim', {
        p_claim_id: claimId,
        p_reason: reason || null,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['incoming-requests'] });
      queryClient.invalidateQueries({ queryKey: ['outgoing-claims'] });
      queryClient.invalidateQueries({ queryKey: ['my-listings'] });
      queryClient.invalidateQueries({ queryKey: ['nearby-listings'] });
    },
  });

  // Receiver cancellation RPC
  const cancelClaimMutation = useMutation({
    mutationFn: async (claimId: string) => {
      const { data, error } = await supabase.rpc('cancel_food_claim', {
        p_claim_id: claimId,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['outgoing-claims'] });
      queryClient.invalidateQueries({ queryKey: ['incoming-requests'] });
      queryClient.invalidateQueries({ queryKey: ['my-listings'] });
      queryClient.invalidateQueries({ queryKey: ['nearby-listings'] });
    },
  });

  // Dual Handover confirmation RPC
  const confirmHandoverMutation = useMutation({
    mutationFn: async ({
      claimId,
      role,
      otp,
    }: {
      claimId: string;
      role: 'donor' | 'receiver';
      otp?: string;
    }) => {
      const { data, error } = await supabase.rpc('confirm_dual_handover', {
        p_claim_id: claimId,
        p_role: role,
        p_otp: otp || null,
      });
      if (error) throw error;
      if (data && typeof data === 'object' && (data as any).status === 'invalid_otp') {
        throw new Error((data as any).error || 'Invalid handover verification code.');
      }
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['claim-details'] });
      queryClient.invalidateQueries({ queryKey: ['incoming-requests'] });
      queryClient.invalidateQueries({ queryKey: ['outgoing-claims'] });
      queryClient.invalidateQueries({ queryKey: ['my-listings'] });
      queryClient.invalidateQueries({ queryKey: ['nearby-listings'] });
    },
  });

  return {
    useIncomingRequests,
    useOutgoingClaims,
    useClaimDetails,
    approveClaim: approveClaimMutation.mutateAsync,
    isApproving: approveClaimMutation.isPending,
    rejectClaim: rejectClaimMutation.mutateAsync,
    isRejecting: rejectClaimMutation.isPending,
    cancelClaim: cancelClaimMutation.mutateAsync,
    isCancelling: cancelClaimMutation.isPending,
    confirmHandover: confirmHandoverMutation.mutateAsync,
    isConfirmingHandover: confirmHandoverMutation.isPending,
  };
};
