import React, { useEffect, useMemo, useRef } from 'react';
import { Platform, View, StyleSheet, ActivityIndicator } from 'react-native';
import { WebView } from 'react-native-webview';
import { NearbyFoodListing } from '../../../types/models';
import {
  buildSafeLeafletHtml,
  parseValidMapSelectMessage,
} from '../utils/mapSecurity';

interface OpenStreetMapViewProps {
  userCoords: { latitude: number; longitude: number };
  listings: NearbyFoodListing[];
  onSelectListing: (listingId: string) => void;
}

export const OpenStreetMapView: React.FC<OpenStreetMapViewProps> = ({
  userCoords,
  listings,
  onSelectListing,
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const safeHtml = useMemo(
    () => buildSafeLeafletHtml(userCoords, listings),
    [userCoords.latitude, userCoords.longitude, listings]
  );

  const handleMessagePayload = (rawData: unknown) => {
    const validId = parseValidMapSelectMessage(rawData);
    if (validId) {
      onSelectListing(validId);
    }
  };

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onMessage = (event: MessageEvent) => {
      // Accept messages strictly from our sandboxed map iframe window
      if (
        iframeRef.current?.contentWindow &&
        event.source !== iframeRef.current.contentWindow
      ) {
        return;
      }
      handleMessagePayload(event.data);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [onSelectListing]);

  if (Platform.OS === 'web') {
    return (
      <View style={styles.container}>
        <iframe
          ref={iframeRef}
          title="FoodShare Map"
          sandbox="allow-scripts"
          srcDoc={safeHtml}
          style={{ width: '100%', height: '100%', border: 'none' }}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <WebView
        originWhitelist={['*']}
        source={{ html: safeHtml }}
        onMessage={(event) => handleMessagePayload(event.nativeEvent.data)}
        renderLoading={() => (
          <View style={styles.loader}>
            <ActivityIndicator size="large" color="#16a34a" />
          </View>
        )}
        startInLoadingState
        style={styles.webview}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#e5e7eb',
  },
  webview: {
    flex: 1,
  },
  loader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f9fafb',
  },
});
