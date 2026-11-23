import React from 'react';
import { View, StyleSheet, ActivityIndicator } from 'react-native';
import { WebView } from 'react-native-webview';
import { NearbyFoodListing } from '../../../types/models';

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
  // Generate HTML with Leaflet and OpenStreetMap tiles (100% free, zero API key)
  const generateLeafletHtml = () => {
    const markersJson = JSON.stringify(
      listings.map((item) => ({
        id: item.id,
        lat: item.latitude,
        lng: item.longitude,
        title: item.title.replace(/"/g, '&quot;'),
        qty: `${item.available_quantity} ${item.unit}`,
        foodType: item.food_type,
        address: item.address_approx.replace(/"/g, '&quot;'),
      }))
    );

    return `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
          <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
          <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
          <style>
            html, body, #map { height: 100%; width: 100%; margin: 0; padding: 0; }
            .food-popup {
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
              padding: 4px;
            }
            .food-popup h4 { margin: 0 0 4px 0; font-size: 14px; color: #111827; }
            .food-popup p { margin: 0 0 6px 0; font-size: 12px; color: #4b5563; }
            .food-popup .badge {
              display: inline-block;
              background-color: #dcfce7;
              color: #15803d;
              font-size: 11px;
              font-weight: bold;
              padding: 2px 6px;
              border-radius: 4px;
              margin-bottom: 6px;
            }
            .food-popup button {
              background: #16a34a;
              color: white;
              border: none;
              border-radius: 6px;
              padding: 6px 12px;
              font-weight: 600;
              font-size: 12px;
              cursor: pointer;
              width: 100%;
            }
          </style>
        </head>
        <body>
          <div id="map"></div>
          <script>
            var map = L.map('map').setView([${userCoords.latitude}, ${userCoords.longitude}], 13);
            
            // Standard free OpenStreetMap tile provider
            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
              maxZoom: 19,
              attribution: '© OpenStreetMap contributors'
            }).addTo(map);

            // User location marker
            var userIcon = L.divIcon({
              className: 'user-marker',
              html: '<div style="background-color: #0284c7; width: 16px; height: 16px; border-radius: 50%; border: 3px solid white; box-shadow: 0 0 5px rgba(0,0,0,0.4);"></div>',
              iconSize: [22, 22]
            });
            L.marker([${userCoords.latitude}, ${userCoords.longitude}], { icon: userIcon })
              .addTo(map)
              .bindPopup('<b>Your Current Location</b>');

            // Listing markers
            var markers = ${markersJson};
            markers.forEach(function(m) {
              var color = m.foodType === 'vegetarian' ? '#16a34a' : m.foodType === 'vegan' ? '#0d9488' : '#dc2626';
              var foodIcon = L.divIcon({
                className: 'listing-marker',
                html: '<div style="background-color: ' + color + '; color: white; border-radius: 12px; padding: 3px 6px; font-size: 11px; font-weight: bold; border: 2px solid white; box-shadow: 0 2px 5px rgba(0,0,0,0.3); white-space: nowrap;">' + m.qty + '</div>',
                iconSize: [40, 24]
              });

              var marker = L.marker([m.lat, m.lng], { icon: foodIcon }).addTo(map);
              var popupContent = 
                '<div class="food-popup">' +
                  '<h4>' + m.title + '</h4>' +
                  '<div class="badge">' + m.foodType.toUpperCase() + '</div>' +
                  '<p>' + m.address + '</p>' +
                  '<button onclick="window.ReactNativeWebView.postMessage(JSON.stringify({ type: \\'SELECT\\', id: \\'' + m.id + '\\' }))">View & Claim</button>' +
                '</div>';
              marker.bindPopup(popupContent);
            });
          </script>
        </body>
      </html>
    `;
  };

  const handleMessage = (event: any) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data.type === 'SELECT' && data.id) {
        onSelectListing(data.id);
      }
    } catch (e) {
      console.warn('Failed to parse webview message:', e);
    }
  };

  return (
    <View style={styles.container}>
      <WebView
        originWhitelist={['*']}
        source={{ html: generateLeafletHtml() }}
        onMessage={handleMessage}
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
    backgroundColor: '#f3f4f6',
  },
});
