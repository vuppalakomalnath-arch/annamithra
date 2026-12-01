export interface LatLng {
  latitude: number;
  longitude: number;
}

/**
 * Geographic center of India used only as the initial map viewport when
 * device GPS has not yet been acquired (never treated as a user GPS fix).
 */
export const INDIA_DEFAULT_COORDS: LatLng = {
  latitude: 20.5937,
  longitude: 78.9629,
};

export const INDIA_OVERVIEW_ZOOM = 5;
export const LOCAL_DISCOVERY_ZOOM = 14;

export function isValidLatLng(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Haversine distance in meters used purely client-side for map popup distance labels.
 */
export function calculateDistanceMeters(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const dLat = ((b.latitude - a.latitude) * Math.PI) / 180;
  const dLng = ((b.longitude - a.longitude) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.latitude * Math.PI) / 180) *
      Math.cos((b.latitude * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

export function formatDistanceLabel(meters: number | null | undefined): string {
  if (typeof meters !== 'number' || !Number.isFinite(meters) || meters < 0) {
    return '';
  }
  if (meters < 1000) {
    return `${Math.max(10, Math.round(meters))} m away`;
  }
  return `${(meters / 1000).toFixed(1)} km away`;
}

export interface MapMarkerInput {
  id: string;
  latitude: number;
  longitude: number;
  title: string;
  description?: string;
  available_quantity: number;
  unit: string;
  food_type: 'vegetarian' | 'non_vegetarian' | 'vegan' | string;
  status?: string;
  address_approx: string;
  distance_meters?: number;
}

export interface SafeMapMarker {
  id: string;
  lat: number;
  lng: number;
  title: string;
  emoji: string;
  categoryLabel: string;
  qty: string;
  availabilityLabel: string;
  distanceLabel: string;
  foodType: 'vegetarian' | 'non_vegetarian' | 'vegan' | 'other';
  address: string;
}

export interface SafeMapOptions {
  hasGpsFix?: boolean;
  zoom?: number;
}

export interface MapViewportMessage {
  latitude: number;
  longitude: number;
  zoom: number;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Serializes data safely for inline HTML <script> contexts by escaping characters
 * that could close tags or break out of script parsing (e.g. `</script>`).
 */
export const serializeJsonForHtmlScript = (value: unknown): string => {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
    .replace(/\//g, '\\u002f');
};

/**
 * Validates incoming postMessage payloads from the sandboxed map iframe/WebView
 * and ensures listing IDs are strictly valid UUIDs.
 */
export const parseValidMapSelectMessage = (rawData: unknown): string | null => {
  try {
    const parsed =
      typeof rawData === 'string'
        ? JSON.parse(rawData)
        : rawData && typeof rawData === 'object'
        ? rawData
        : null;

    if (!parsed || typeof parsed !== 'object') return null;
    const msg = parsed as { type?: unknown; id?: unknown };
    if (msg.type !== 'SELECT' || typeof msg.id !== 'string') return null;

    const trimmedId = msg.id.trim();
    return UUID_REGEX.test(trimmedId) ? trimmedId : null;
  } catch {
    return null;
  }
};

/**
 * Validates debounced viewport change messages emitted when the user pans/zooms the map.
 */
export const parseValidMapViewportMessage = (
  rawData: unknown
): MapViewportMessage | null => {
  try {
    const parsed =
      typeof rawData === 'string'
        ? JSON.parse(rawData)
        : rawData && typeof rawData === 'object'
        ? rawData
        : null;

    if (!parsed || typeof parsed !== 'object') return null;
    const msg = parsed as {
      type?: unknown;
      latitude?: unknown;
      longitude?: unknown;
      zoom?: unknown;
    };
    if (msg.type !== 'VIEWPORT') return null;
    if (!isValidLatLng(msg.latitude, msg.longitude)) return null;

    const zoom =
      typeof msg.zoom === 'number' && Number.isFinite(msg.zoom)
        ? Math.min(20, Math.max(2, Math.round(msg.zoom)))
        : LOCAL_DISCOVERY_ZOOM;

    return {
      latitude: msg.latitude as number,
      longitude: msg.longitude as number,
      zoom,
    };
  } catch {
    return null;
  }
};

/**
 * Resolves a clear food emoji marker using the app's real listing attributes
 * (food_type + dish/ingredient keywords) without inventing unsupported DB categories.
 */
export function getListingFoodEmoji(
  foodType: string | undefined,
  title = '',
  description = ''
): string {
  const combined = `${title} ${description}`.trim();

  if (/\b(biryanis?|rice|pulao|pulav|khichdi|jeera|idlis?|dosas?|pongal|bhat)\b/i.test(combined)) {
    return '🍚';
  }
  if (/\b(fruits?|apples?|bananas?|mangos?|mangoes|oranges?|papayas?|grapes|watermelons?|guavas?|pomegranates?|pineapples?|melons?|berries)\b/i.test(combined)) {
    return '🍎';
  }
  if (/\b(vegetables?|veggies?|sabzi|sabji|subzi|broccoli|spinach|palak|potatoe?s?|aloo|cauliflower|gobi|bhindi|salads?|greens)\b/i.test(combined)) {
    return '🥦';
  }
  if (/\b(breads?|rotis?|chapatis?|naans?|parathas?|kulchas?|buns?|pavs?|bakery|cakes?|pastries?|pastry|muffins?|croissants?|toast|puris?)\b/i.test(combined)) {
    return '🍞';
  }
  if (/\b(snacks?|samosas?|chaats?|pakoras?|sandwiches?|vadas?|bhajis?|puffs?|cutlets?|chips|namkeen|biscuits?|cookies?|kachoris?)\b/i.test(combined)) {
    return '🥪';
  }
  if (/\b(milk|dairy|curd|dahi|yogurt|paneer|lassi|buttermilk|chaas|butter|ghee|cheese|kheer|payasam)\b/i.test(combined)) {
    return '🥛';
  }
  if (/\b(packaged|packets?|canned|tins?|tinned|sealed|rations?|dry rations?|groceries?|grocery|noodles|pasta|cereals?|oats)\b/i.test(combined)) {
    return '🥫';
  }
  if (/\b(meals?|thalis?|curries|curry|dal|daal|sambar|rasam|tiffins?|khana|lunch|dinner|breakfast|stews?|gravy|korma|masala)\b/i.test(combined)) {
    return '🍱';
  }

  if (foodType === 'vegetarian') return '🍱';
  if (foodType === 'vegan') return '🥦';
  if (foodType === 'non_vegetarian') return '🍱';
  return '🍽️';
}

export function formatFoodCategoryLabel(foodType: string | undefined): string {
  if (foodType === 'vegetarian') return 'Vegetarian';
  if (foodType === 'non_vegetarian') return 'Non-Vegetarian';
  if (foodType === 'vegan') return 'Vegan';
  return 'Surplus Food';
}

export function sanitizeMapMarkers(
  listings: MapMarkerInput[],
  userCoords: { latitude: number; longitude: number },
  hasGpsFix = false
): SafeMapMarker[] {
  const seenIds = new Set<string>();
  const validUserCoords =
    hasGpsFix && isValidLatLng(userCoords.latitude, userCoords.longitude)
      ? userCoords
      : null;

  const markers: SafeMapMarker[] = [];

  for (const item of listings) {
    if (
      typeof item.id !== 'string' ||
      !UUID_REGEX.test(item.id.trim()) ||
      seenIds.has(item.id.trim()) ||
      !isValidLatLng(item.latitude, item.longitude)
    ) {
      continue;
    }

    if (item.status && item.status !== 'active') continue;
    if (typeof item.available_quantity === 'number' && item.available_quantity <= 0) {
      continue;
    }

    const cleanId = item.id.trim();
    seenIds.add(cleanId);

    const normalizedType: SafeMapMarker['foodType'] =
      item.food_type === 'vegetarian' ||
      item.food_type === 'vegan' ||
      item.food_type === 'non_vegetarian'
        ? item.food_type
        : 'other';

    const distanceMeters = validUserCoords
      ? calculateDistanceMeters(validUserCoords, {
          latitude: item.latitude,
          longitude: item.longitude,
        })
      : null;

    markers.push({
      id: cleanId,
      lat: item.latitude,
      lng: item.longitude,
      title: String(item.title || 'Food Listing'),
      emoji: getListingFoodEmoji(item.food_type, item.title, item.description),
      categoryLabel: formatFoodCategoryLabel(item.food_type),
      qty: `${item.available_quantity} ${String(item.unit || '').trim()}`.trim(),
      availabilityLabel: `Available • ${item.available_quantity} ${String(item.unit || '').trim()}`.trim(),
      distanceLabel: formatDistanceLabel(distanceMeters),
      foodType: normalizedType,
      address: String(item.address_approx || ''),
    });
  }

  return markers;
}

/**
 * Generates Leaflet HTML rendered inside a sandboxed iframe/WebView with:
 * - India-centered initial viewport when GPS is not yet acquired
 * - OpenFreeMap vector tiles (free for production, zero API keys, India-ready)
 *   plus automatic CARTO Voyager raster fallback if WebGL is unavailable
 * - Food emoji markers + clustering (leaflet.markercluster)
 * - XSS-safe DOM createElement + textContent rendering only
 * - PostMessage incremental updates (`UPDATE_DATA`, `RECENTER`) without page reloads
 */
export const buildSafeLeafletHtml = (
  userCoords: { latitude: number; longitude: number },
  listings: MapMarkerInput[],
  options: SafeMapOptions = {}
): string => {
  const hasValidCenter = isValidLatLng(userCoords?.latitude, userCoords?.longitude);
  const safeLat = hasValidCenter ? userCoords.latitude : INDIA_DEFAULT_COORDS.latitude;
  const safeLng = hasValidCenter ? userCoords.longitude : INDIA_DEFAULT_COORDS.longitude;
  const hasGpsFix = Boolean(options.hasGpsFix && hasValidCenter);
  const initialZoom =
    typeof options.zoom === 'number' && Number.isFinite(options.zoom)
      ? options.zoom
      : hasGpsFix
      ? LOCAL_DISCOVERY_ZOOM
      : INDIA_OVERVIEW_ZOOM;

  const safeMarkers = sanitizeMapMarkers(listings, { latitude: safeLat, longitude: safeLng }, hasGpsFix);

  const initialStateScriptJson = serializeJsonForHtmlScript({
    center: [safeLat, safeLng],
    zoom: initialZoom,
    hasGpsFix,
    markers: safeMarkers,
  });

  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
    <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
    <link rel="stylesheet" href="https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.css" />
    <link rel="stylesheet" href="https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.Default.css" />
    <link rel="stylesheet" href="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css" />
    <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
    <script src="https://unpkg.com/leaflet.markercluster@1.5.3/dist/leaflet.markercluster.js"></script>
    <script src="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js"></script>
    <script src="https://unpkg.com/@maplibre/maplibre-gl-leaflet@0.0.20/leaflet-maplibre-gl.js"></script>
    <style>
      html, body, #map { height: 100%; width: 100%; margin: 0; padding: 0; background: #eef2f6; }
      .leaflet-control-attribution { font-size: 10px !important; }
      .food-popup {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        padding: 4px;
        min-width: 185px;
      }
      .food-popup h4 { margin: 0 0 6px 0; font-size: 14px; color: #111827; line-height: 1.3; }
      .food-popup p { margin: 0 0 6px 0; font-size: 12px; color: #4b5563; line-height: 1.35; }
      .food-popup .meta-row { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; }
      .food-popup .badge {
        display: inline-block;
        background-color: #dcfce7;
        color: #15803d;
        font-size: 11px;
        font-weight: 700;
        padding: 2px 7px;
        border-radius: 6px;
      }
      .food-popup .status-badge {
        display: inline-block;
        background-color: #eff6ff;
        color: #1d4ed8;
        font-size: 11px;
        font-weight: 600;
        padding: 2px 7px;
        border-radius: 6px;
      }
      .food-popup .dist-text {
        font-size: 11px;
        font-weight: 600;
        color: #0284c7;
        margin-bottom: 4px;
      }
      .food-popup button {
        background: #16a34a;
        color: white;
        border: none;
        border-radius: 8px;
        padding: 8px 12px;
        font-weight: 600;
        font-size: 12px;
        cursor: pointer;
        width: 100%;
      }
      .listing-pill {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        color: white;
        border-radius: 16px;
        padding: 3px 8px;
        font-size: 12px;
        font-weight: 700;
        border: 2px solid white;
        box-shadow: 0 2px 6px rgba(0,0,0,0.32);
        white-space: nowrap;
      }
      .user-gps-dot {
        width: 18px;
        height: 18px;
        border-radius: 50%;
        background: #0284c7;
        border: 3px solid #ffffff;
        box-shadow: 0 0 0 5px rgba(2, 132, 199, 0.28), 0 2px 6px rgba(0,0,0,0.35);
      }
    </style>
  </head>
  <body>
    <div id="map"></div>
    <script>
      (function () {
        var initialState = ${initialStateScriptJson};
        var map = L.map('map', { zoomControl: true, minZoom: 2, maxZoom: 20 }).setView(initialState.center, initialState.zoom);

        function postToHost(msgObj) {
          var payload = JSON.stringify(msgObj);
          if (window.ReactNativeWebView && typeof window.ReactNativeWebView.postMessage === 'function') {
            window.ReactNativeWebView.postMessage(payload);
          } else if (window.parent && typeof window.parent.postMessage === 'function') {
            window.parent.postMessage(payload, '*');
          }
        }

        function attachRasterFallback() {
          L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
            subdomains: 'abcd',
            maxZoom: 20,
            attribution: '© OpenStreetMap contributors © CARTO'
          }).addTo(map);
        }

        var basemapAttached = false;
        try {
          var testCanvas = document.createElement('canvas');
          var hasWebGl = !!(
            window.WebGLRenderingContext &&
            (testCanvas.getContext('webgl2') || testCanvas.getContext('webgl'))
          );
          if (hasWebGl && typeof L.maplibreGL === 'function') {
            var glLayer = L.maplibreGL({
              style: 'https://tiles.openfreemap.org/styles/liberty',
              attribution: '© OpenFreeMap © OpenMapTiles © OpenStreetMap contributors'
            }).addTo(map);
            basemapAttached = true;

            var glMap = typeof glLayer.getMaplibreMap === 'function' ? glLayer.getMaplibreMap() : null;
            if (glMap && typeof glMap.on === 'function') {
              glMap.on('error', function () {
                if (basemapAttached) {
                  basemapAttached = false;
                  try { map.removeLayer(glLayer); } catch (e) {}
                  attachRasterFallback();
                }
              });
            }
          }
        } catch (e) {
          basemapAttached = false;
        }

        if (!basemapAttached) {
          attachRasterFallback();
        }

        var clusterLayer;
        try {
          clusterLayer =
            typeof L.markerClusterGroup === 'function'
              ? L.markerClusterGroup({
                  chunkedLoading: true,
                  maxClusterRadius: 48,
                  spiderfyOnMaxZoom: true,
                  showCoverageOnHover: false
                })
              : L.layerGroup();
          clusterLayer.addTo(map);
        } catch (clusterErr) {
          clusterLayer = L.layerGroup().addTo(map);
        }

        var colorMap = {
          vegetarian: '#16a34a',
          vegan: '#0d9488',
          non_vegetarian: '#dc2626',
          other: '#374151'
        };

        var userMarker = null;
        var markersById = Object.create(null);
        var isProgrammaticMove = false;
        var viewportTimer = null;

        function setViewSafe(latLng, zoom) {
          isProgrammaticMove = true;
          map.setView(latLng, zoom, { animate: true });
          setTimeout(function () {
            isProgrammaticMove = false;
          }, 450);
        }

        function updateUserMarker(coords, hasGpsFix) {
          if (!hasGpsFix || !Array.isArray(coords) || coords.length !== 2) {
            if (userMarker) {
              map.removeLayer(userMarker);
              userMarker = null;
            }
            return;
          }

          if (!userMarker) {
            var userMarkerEl = document.createElement('div');
            userMarkerEl.className = 'user-gps-dot';
            var userIcon = L.divIcon({
              className: 'user-marker',
              html: userMarkerEl,
              iconSize: [24, 24],
              iconAnchor: [12, 12]
            });
            var userPopupEl = document.createElement('b');
            userPopupEl.textContent = 'Your Current GPS Location';
            userMarker = L.marker(coords, { icon: userIcon, zIndexOffset: 1000 })
              .addTo(map)
              .bindPopup(userPopupEl);
          } else {
            userMarker.setLatLng(coords);
          }
        }

        function createListingPopup(m) {
          var popupRoot = document.createElement('div');
          popupRoot.className = 'food-popup';

          var heading = document.createElement('h4');
          heading.textContent = String(m.emoji || '🍽️') + ' ' + String(m.title || '');
          popupRoot.appendChild(heading);

          var metaRow = document.createElement('div');
          metaRow.className = 'meta-row';

          var badge = document.createElement('span');
          badge.className = 'badge';
          badge.textContent = String(m.categoryLabel || m.foodType || '').toUpperCase();
          metaRow.appendChild(badge);

          var statusBadge = document.createElement('span');
          statusBadge.className = 'status-badge';
          statusBadge.textContent = String(m.availabilityLabel || m.qty || 'Available');
          metaRow.appendChild(statusBadge);
          popupRoot.appendChild(metaRow);

          if (m.distanceLabel) {
            var distEl = document.createElement('div');
            distEl.className = 'dist-text';
            distEl.textContent = String(m.distanceLabel);
            popupRoot.appendChild(distEl);
          }

          var addressEl = document.createElement('p');
          addressEl.textContent = String(m.address || '');
          popupRoot.appendChild(addressEl);

          var btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = 'View & Claim';
          btn.addEventListener('click', function () {
            postToHost({ type: 'SELECT', id: String(m.id || '') });
          });
          popupRoot.appendChild(btn);

          return popupRoot;
        }

        function syncListingMarkers(markers) {
          var nextIds = Object.create(null);
          (markers || []).forEach(function (m) {
            if (!m || !m.id) return;
            nextIds[m.id] = true;

            var pill = document.createElement('div');
            pill.className = 'listing-pill';
            pill.style.backgroundColor = colorMap[m.foodType] || '#16a34a';
            pill.textContent = String(m.emoji || '🍽️') + ' ' + String(m.qty || '');

            var foodIcon = L.divIcon({
              className: 'listing-marker',
              html: pill,
              iconSize: null,
              iconAnchor: [24, 14]
            });

            var existing = markersById[m.id];
            if (existing) {
              existing.setLatLng([m.lat, m.lng]);
              existing.setIcon(foodIcon);
              existing.setPopupContent(createListingPopup(m));
            } else {
              var marker = L.marker([m.lat, m.lng], { icon: foodIcon });
              marker.bindPopup(createListingPopup(m));
              markersById[m.id] = marker;
              clusterLayer.addLayer(marker);
            }
          });

          Object.keys(markersById).forEach(function (existingId) {
            if (!nextIds[existingId]) {
              clusterLayer.removeLayer(markersById[existingId]);
              delete markersById[existingId];
            }
          });
        }

        window.__foodshareApplyUpdate = function (payload) {
          if (!payload || typeof payload !== 'object') return;
          if (payload.type === 'RECENTER' && Array.isArray(payload.center) && payload.center.length === 2) {
            updateUserMarker(payload.center, Boolean(payload.hasGpsFix));
            setViewSafe(payload.center, typeof payload.zoom === 'number' ? payload.zoom : 14);
            return;
          }
          if (payload.type === 'UPDATE_DATA') {
            updateUserMarker(payload.center, Boolean(payload.hasGpsFix));
            syncListingMarkers(payload.markers || []);
            if (payload.recenter && Array.isArray(payload.center) && payload.center.length === 2) {
              setViewSafe(payload.center, typeof payload.zoom === 'number' ? payload.zoom : 14);
            }
          }
        };

        window.addEventListener('message', function (event) {
          var data = event.data;
          if (typeof data === 'string') {
            try { data = JSON.parse(data); } catch (e) { return; }
          }
          window.__foodshareApplyUpdate(data);
        });

        map.on('moveend zoomend', function () {
          if (isProgrammaticMove) return;
          if (viewportTimer) clearTimeout(viewportTimer);
          viewportTimer = setTimeout(function () {
            var center = map.getCenter();
            postToHost({
              type: 'VIEWPORT',
              latitude: center.lat,
              longitude: center.lng,
              zoom: map.getZoom()
            });
          }, 550);
        });

        updateUserMarker(initialState.center, initialState.hasGpsFix);
        syncListingMarkers(initialState.markers);
      })();
    </script>
  </body>
</html>`;
};
