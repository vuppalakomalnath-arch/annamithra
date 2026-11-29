import React from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  RefreshControl,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../src/lib/supabase';
import { useAuth } from '../../src/features/auth/hooks/useAuth';
import { Avatar } from '../../src/components/ui/Avatar';
import { Badge } from '../../src/components/ui/Badge';
import { Button } from '../../src/components/ui/Button';
import { LoadingState } from '../../src/components/ui/LoadingState';

export default function MessagesScreen() {
  const { user, isLoggedIn } = useAuth();

  // Fetch all active claim threads where user is either receiver or donor
  const { data: conversations = [], isLoading, isRefetching, refetch } = useQuery({
    queryKey: ['conversations', user?.id],
    queryFn: async () => {
      if (!user) return [];

      const { data, error } = await supabase
        .from('claims')
        .select(`
          id,
          receiver_id,
          status,
          created_at,
          updated_at,
          food_listings(
            id,
            title,
            donor_id,
            profiles:donor_id(
              id,
              full_name,
              avatar_url
            )
          ),
          receiver:receiver_id(
            id,
            full_name,
            avatar_url
          ),
          messages(
            id,
            content,
            created_at,
            sender_id
          )
        `)
        .order('updated_at', { ascending: false });

      if (error) {
        console.error('Fetch conversations error:', error);
        throw error;
      }

      return ((data || []) as any[]).filter(
        (item) =>
          item.food_listings &&
          (item.receiver_id === user.id || item.food_listings.donor_id === user.id)
      );
    },
    enabled: !!user,
  });

  if (!isLoggedIn) {
    return (
      <View style={styles.centerContainer}>
        <Ionicons name="chatbubbles-outline" size={64} color="#9ca3af" />
        <Text style={styles.emptyTitle}>Direct Messages</Text>
        <Text style={styles.emptySubtitle}>
          Sign in to coordinate food handovers and chat with community members.
        </Text>
        <Button
          title="Sign In"
          onPress={() => router.push('/(auth)/login')}
          style={{ width: '80%', marginTop: 16 }}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {isLoading ? (
        <LoadingState message="Loading conversations..." style={{ flex: 1 }} />
      ) : (
        <FlatList
          data={conversations}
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
            <View style={styles.emptyBox}>
              <Ionicons name="chatbox-outline" size={48} color="#9ca3af" />
              <Text style={styles.emptyTitle}>No Conversations Yet</Text>
              <Text style={styles.emptySubtitle}>
                Once you request food or approve a claim from a neighbor, a direct chat thread will open here.
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const isDonor = item.food_listings.donor_id === user?.id;
            const otherUser = isDonor ? item.receiver : item.food_listings.profiles;
            const messages = item.messages || [];
            const latestMsg =
              messages.length > 0 ? messages[messages.length - 1] : null;

            return (
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => router.push(`/chat/${item.id}`)}
                style={styles.chatRow}
              >
                <Avatar
                  url={otherUser?.avatar_url}
                  name={otherUser?.full_name || 'User'}
                  size={48}
                />
                <View style={styles.chatDetails}>
                  <View style={styles.chatHeader}>
                    <Text style={styles.userName} numberOfLines={1}>
                      {otherUser?.full_name || 'Neighbor'}
                    </Text>
                    <Badge label={item.status} type={item.status} />
                  </View>
                  <Text style={styles.foodTitle} numberOfLines={1}>
                    {item.food_listings.title}
                  </Text>
                  <Text style={styles.lastMessage} numberOfLines={1}>
                    {latestMsg
                      ? (latestMsg.sender_id === user?.id ? 'You: ' : '') + latestMsg.content
                      : 'No messages yet. Tap to start chatting.'}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f9fafb',
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  listContent: {
    paddingVertical: 8,
  },
  chatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
  },
  chatDetails: {
    flex: 1,
    marginLeft: 12,
  },
  chatHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  userName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111827',
  },
  foodTitle: {
    fontSize: 12,
    color: '#16a34a',
    fontWeight: '600',
    marginTop: 1,
  },
  lastMessage: {
    fontSize: 13,
    color: '#6b7280',
    marginTop: 3,
  },
  emptyBox: {
    padding: 40,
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
});
