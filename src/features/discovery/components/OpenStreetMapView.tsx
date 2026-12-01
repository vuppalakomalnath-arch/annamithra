import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, View, StyleSheet, ActivityIndicator } from 'react-native';
import { WebView } from 'react-native-webview';
import { NearbyFoodListing } from '../../../types/models';
import {
  INDIA_OVERVIEW_ZOOM,
  LOCAL_DISCOVERY_ZOOM,
  buildSafeLeafletHtml,
  parseValidMapSelectMessage,
  parseValidMapViewportMessage,
  sanitizeMapMarkers,
  serializeJsonForHtmlScript,
  MapViewportMessage,
} from '../utils/mapSecurity';

const WebViewComponent = WebView as unknown as React.ComponentType<any>;

interface OpenStreetMapViewProps {
  userCoords: { latitude: number; longitude: number };
  hasGpsFix?: boolean;
  recenterSignal?: number;
  listings: NearbyFoodListing[];
  onSelectListing: (listingId: string) => void;
  onViewportChange?: (viewport: MapViewportMessage) => void;
}

export const OpenStreetMapView: React.FC<OpenStreetMapViewProps> = ({
  userCoords,
  hasGpsFix = false,
  recenterSignal = 0,
  listings,
  onSelectListing,
  onViewportChange,
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const webViewRef = useRef<any>(null);
  const lastRecenterSignalRef = useRef<number>(recenterSignal);

  // Initialize HTML once on mount so panning/filtering updates via postMessage without reloading
  const [safeHtml] = useState(() =>
    buildSafeLeafletHtml(userCoords, listings, {
      hasGpsFix,
      zoom: hasGpsFix ? LOCAL_DISCOVERY_ZOOM : INDIA_OVERVIEW_ZOOM,
    })
  );

  const dispatchToMap = useCallback((payload: Record<string, unknown>) => {
    if (Platform.OS === 'web') {
      iframeRef.current?.contentWindow?.postMessage(JSON.stringify(payload), '*');
      return;
    }
    const serialized = serializeJsonForHtmlScript(payload);
    webViewRef.current?.injectJavaScript?.(
      `window.__foodshareApplyUpdate && window.__foodshareApplyUpdate(${serialized}); true;`
    );
  }, []);

  const syncDataToMap = useCallback(
    (forceRecenter = false) => {
      const safeMarkers = sanitizeMapMarkers(listings, userCoords, hasGpsFix);
      dispatchToMap({
        type: 'UPDATE_DATA',
        center: [userCoords.latitude, userCoords.longitude],
        hasGpsFix,
        zoom: hasGpsFix ? LOCAL_DISCOVERY_ZOOM : INDIA_OVERVIEW_ZOOM,
        recenter: forceRecenter,
        markers: safeMarkers,
      });
    },
    [dispatchToMap, hasGpsFix, listings, userCoords]
  );

  useEffect(() => {
    const recenterRequested = recenterSignal !== lastRecenterSignalRef.current;
    if (recenterRequested) {
      lastRecenterSignalRef.current = recenterSignal;
      dispatchToMap({
        type: 'RECENTER',
        center: [userCoords.latitude, userCoords.longitude],
        hasGpsFix,
        zoom: hasGpsFix ? LOCAL_DISCOVERY_ZOOM : INDIA_OVERVIEW_ZOOM,
      });
    }
    syncDataToMap(false);
  }, [dispatchToMap, hasGpsFix, recenterSignal, syncDataToMap, userCoords]);

  const handleMessagePayload = useCallback(
    (rawData: unknown) => {
      const validId = parseValidMapSelectMessage(rawData);
      if (validId) {
        onSelectListing(validId);
        return;
      }

      if (onViewportChange) {
        const viewport = parseValidMapViewportMessage(rawData);
        if (viewport) {
          onViewportChange(viewport);
        }
      }
    },
    [onSelectListing, onViewportChange]
  );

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
  }, [handleMessagePayload]);

  if (Platform.OS === 'web') {
    return (
      <View style={styles.container}>
        <iframe
          ref={iframeRef}
          title="FoodShare Map"
          sandbox="allow-scripts"
          srcDoc={safeHtml}
          onLoad={() => syncDataToMap(false)}
          style={{ width: '100%', height: '100%', border: 'none' }}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <WebViewComponent
        ref={webViewRef}
        originWhitelist={['*']}
        source={{ html: safeHtml }}
        onLoadEnd={() => syncDataToMap(false)}
        onMessage={(event: { nativeEvent: { data: string } }) =>
          handleMessagePayload(event.nativeEvent.data)
        }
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
