import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase';
import { useAuthStore } from '../../../stores/authStore';

export const useModeration = () => {
  const queryClient = useQueryClient();
  const { user, profile } = useAuthStore();

  const submitReportMutation = useMutation({
    mutationFn: async ({
      reportedListingId,
      reportedUserId,
      reason,
      details,
    }: {
      reportedListingId?: string;
      reportedUserId?: string;
      reason: string;
      details?: string;
    }) => {
      if (!user) throw new Error('Not authenticated');

      const { data, error } = await supabase
        .from('reports')
        .insert({
          reporter_id: user.id,
          reported_listing_id: reportedListingId || null,
          reported_user_id: reportedUserId || null,
          reason,
          details: details || null,
          status: 'pending',
        } as any)
        .select()
        .single();

      if (error) throw error;
      return data;
    },
  });

  const blockUserMutation = useMutation({
    mutationFn: async (blockedUserId: string) => {
      if (!user) throw new Error('Not authenticated');

      const { data, error } = await supabase
        .from('user_blocks')
        .insert({
          blocker_id: user.id,
          blocked_id: blockedUserId,
        } as any)
        .select()
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['nearby-listings'] });
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
    },
  });

  // Admin query to list all pending reports
  const useAdminReports = () =>
    useQuery({
      queryKey: ['admin-reports'],
      queryFn: async () => {
        if (!profile?.is_admin) return [];

        const { data, error } = await supabase
          .from('reports')
          .select(`
            *,
            reporter:reporter_id(id, full_name, user_type),
            reported_user:reported_user_id(id, full_name, user_type),
            reported_listing:reported_listing_id(id, title, status, images)
          `)
          .order('created_at', { ascending: false });

        if (error) throw error;
        return (data || []) as any[];
      },
      enabled: !!profile?.is_admin,
    });

  const resolveReportMutation = useMutation({
    mutationFn: async ({
      reportId,
      status,
    }: {
      reportId: string;
      status: 'resolved' | 'dismissed';
    }) => {
      const { data, error } = await supabase
        .from('reports')
        .update({ status } as any)
        .eq('id', reportId)
        .select()
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-reports'] });
    },
  });

  return {
    submitReport: submitReportMutation.mutateAsync,
    isSubmittingReport: submitReportMutation.isPending,
    blockUser: blockUserMutation.mutateAsync,
    isBlocking: blockUserMutation.isPending,
    useAdminReports,
    resolveReport: resolveReportMutation.mutateAsync,
  };
};
