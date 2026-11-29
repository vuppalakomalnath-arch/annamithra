import { useState, useEffect, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase';
import { useAuthStore } from '../../../stores/authStore';
import { Message } from '../../../types/models';

export const useRealtimeChat = (claimId: string) => {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const [realtimeMessages, setRealtimeMessages] = useState<Message[]>([]);

  // 1. Initial messages query
  const { data: initialMessages = [], isLoading } = useQuery({
    queryKey: ['messages', claimId, user?.id],
    queryFn: async (): Promise<Message[]> => {
      if (!user) return [];
      const { data, error } = await supabase
        .from('messages')
        .select('*')
        .eq('claim_id', claimId)
        .order('created_at', { ascending: true });

      if (error) throw error;
      return (data || []) as Message[];
    },
    enabled: !!claimId && !!user,
  });

  // 2. Realtime channel subscription with strict cleanup
  useEffect(() => {
    if (!claimId || !user) return;

    const channel = supabase
      .channel(`chat_${claimId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `claim_id=eq.${claimId}`,
        },
        (payload) => {
          const newMsg = payload.new as Message;
          setRealtimeMessages((prev) => {
            // Avoid duplicates
            if (prev.some((m) => m.id === newMsg.id)) return prev;
            return [...prev, newMsg];
          });
        }
      )
      .subscribe();

    return () => {
      // Crucial: remove channel to prevent connection leaks on Supabase free tier
      supabase.removeChannel(channel);
    };
  }, [claimId, user]);

  // 3. Send message mutation
  const sendMutation = useMutation({
    mutationFn: async (content: string) => {
      if (!user) throw new Error('Not authenticated');
      const trimmed = content.trim();
      if (!trimmed) return;

      const { data, error } = await supabase
        .from('messages')
        .insert({
          claim_id: claimId,
          sender_id: user.id,
          content: trimmed,
        } as any)
        .select()
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: (newMsg) => {
      if (newMsg) {
        setRealtimeMessages((prev) => {
          if (prev.some((m) => m.id === (newMsg as any).id)) return prev;
          return [...prev, newMsg as Message];
        });
      }
      queryClient.invalidateQueries({ queryKey: ['messages', claimId] });
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
    },
  });

  const messages = useMemo(() => {
    if (!user || !claimId) return [];
    const seen = new Set(initialMessages.map((m) => m.id));
    const extras = realtimeMessages.filter(
      (m) => m.claim_id === claimId && !seen.has(m.id)
    );
    return [...initialMessages, ...extras];
  }, [user, claimId, initialMessages, realtimeMessages]);

  return {
    messages,
    isLoading,
    sendMessage: sendMutation.mutateAsync,
    isSending: sendMutation.isPending,
  };
};
