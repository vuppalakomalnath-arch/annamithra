import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase';
import { useAuthStore } from '../../../stores/authStore';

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
            *,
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
              avatar_url,
              phone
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
            *,
            food_listings(
              id,
              title,
              food_type,
              unit,
              safe_pickup_deadline,
              address_approx,
              address_exact,
              images,
              donor_id,
              profiles:donor_id(
                id,
                full_name,
                avatar_url,
                phone,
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
            *,
            food_listings(
              id,
              title,
              description,
              food_type,
              unit,
              safe_pickup_deadline,
              storage_instructions,
              address_approx,
              address_exact,
              images,
              donor_id,
              profiles:donor_id(
                id,
                full_name,
                avatar_url,
                phone,
                user_type
              )
            ),
            receiver:receiver_id(
              id,
              full_name,
              avatar_url,
              phone
            )
          `)
          .eq('id', claimId)
          .single();

        if (error) throw error;
        return data as any;
      },
      enabled: !!claimId,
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
