import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  FlatList,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { useLocalSearchParams, Redirect, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useRealtimeChat } from '../../src/features/messaging/hooks/useRealtimeChat';
import { useClaims } from '../../src/features/claims/hooks/useClaims';
import { useAuth } from '../../src/features/auth/hooks/useAuth';
import { getProtectedRedirectHref } from '../../src/features/auth/utils/authVerification';
import { ChatBubble } from '../../src/features/messaging/components/ChatBubble';
import { LoadingState } from '../../src/components/ui/LoadingState';

export default function ChatScreen() {
  const { id: claimId } = useLocalSearchParams<{ id: string }>();
  const { user, isInitialized, isLoggedIn, verificationStatus, pendingRecovery } = useAuth();
  const { messages, isLoading, sendMessage, isSending } = useRealtimeChat(claimId);
  const { useClaimDetails } = useClaims();
  const { data: claim } = useClaimDetails(claimId);

  const [inputContent, setInputContent] = useState('');
  const flatListRef = useRef<FlatList>(null);

  useEffect(() => {
    if (messages.length > 0) {
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 100);
    }
  }, [messages.length]);

  if (!isInitialized) {
    return <LoadingState message="Verifying authentication..." style={{ flex: 1 }} />;
  }

  const redirectHref = getProtectedRedirectHref(
    isLoggedIn,
    verificationStatus,
    pendingRecovery
  );
  if (redirectHref) {
    return <Redirect href={redirectHref} />;
  }

  const handleSend = async () => {
    if (!inputContent.trim()) return;
    const msg = inputContent;
    setInputContent('');
    try {
      await sendMessage(msg);
    } catch (e) {
      setInputContent(msg); // restore on error
    }
  };

  if (isLoading) {
    return <LoadingState message="Connecting to secure chat..." style={{ flex: 1 }} />;
  }

  const isDonor = user?.id === claim?.food_listings?.donor_id;
  const counterpartName = isDonor
    ? claim?.receiver?.full_name
    : claim?.food_listings?.profiles?.full_name;

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
    >
      {/* Top Coordination Banner */}
      <TouchableOpacity
        onPress={() => router.push(`/claim/${claimId}`)}
        style={styles.banner}
      >
        <View style={styles.bannerInfo}>
          <Text style={styles.bannerTitle} numberOfLines={1}>
            {claim?.food_listings?.title || 'Food Claim'}
          </Text>
          <Text style={styles.bannerSubtitle}>
            Chatting with {counterpartName || 'Neighbor'} • Tap for Handover Info
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color="#15803d" />
      </TouchableOpacity>

      {/* Messages List */}
      <FlatList
        ref={flatListRef}
        data={messages}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: false })}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Ionicons name="chatbubble-ellipses-outline" size={48} color="#9ca3af" />
            <Text style={styles.emptyTitle}>Direct Coordination</Text>
            <Text style={styles.emptySubtitle}>
              Say hello and arrange the pickup time and spot.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <ChatBubble message={item} isOwn={item.sender_id === user?.id} />
        )}
      />

      {/* Input Bar */}
      <View style={styles.inputBar}>
        <TextInput
          style={styles.textInput}
          placeholder="Type your message..."
          placeholderTextColor="#9ca3af"
          value={inputContent}
          onChangeText={setInputContent}
          multiline
          maxLength={500}
        />
        <TouchableOpacity
          onPress={handleSend}
          disabled={!inputContent.trim() || isSending}
          style={[
            styles.sendBtn,
            !inputContent.trim() && styles.sendBtnDisabled,
          ]}
        >
          {isSending ? (
            <ActivityIndicator size="small" color="#ffffff" />
          ) : (
            <Ionicons name="send" size={18} color="#ffffff" />
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f9fafb',
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#dcfce7',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#bbf7d0',
  },
  bannerInfo: {
    flex: 1,
  },
  bannerTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#15803d',
  },
  bannerSubtitle: {
    fontSize: 11,
    color: '#166534',
    marginTop: 1,
  },
  listContent: {
    paddingVertical: 12,
    flexGrow: 1,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#374151',
    marginTop: 10,
  },
  emptySubtitle: {
    fontSize: 13,
    color: '#6b7280',
    textAlign: 'center',
    marginTop: 4,
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#e5e7eb',
    gap: 8,
  },
  textInput: {
    flex: 1,
    backgroundColor: '#f3f4f6',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    fontSize: 14,
    color: '#111827',
    maxHeight: 100,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#16a34a',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    backgroundColor: '#d1d5db',
  },
});
