export interface MapMarkerInput {
  id: string;
  latitude: number;
  longitude: number;
  title: string;
  available_quantity: number;
  unit: string;
  food_type: 'vegetarian' | 'non_vegetarian' | 'vegan' | string;
  address_approx: string;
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
 * Generates Leaflet HTML where all listing values are safely embedded in JSON
 * and rendered strictly via DOM createElement + textContent (zero HTML string interpolation).
 */
export const buildSafeLeafletHtml = (
  userCoords: { latitude: number; longitude: number },
  listings: MapMarkerInput[]
): string => {
  const safeLat = Number.isFinite(userCoords.latitude)
    ? userCoords.latitude
    : 37.7749;
  const safeLng = Number.isFinite(userCoords.longitude)
    ? userCoords.longitude
    : -122.4194;

  const safeMarkers = listings
    .filter(
      (item) =>
        typeof item.id === 'string' &&
        Number.isFinite(item.latitude) &&
        Number.isFinite(item.longitude)
    )
    .map((item) => ({
      id: item.id,
      lat: item.latitude,
      lng: item.longitude,
      title: String(item.title || ''),
      qty: `${item.available_quantity} ${String(item.unit || '')}`.trim(),
      foodType:
        item.food_type === 'vegetarian' ||
        item.food_type === 'vegan' ||
        item.food_type === 'non_vegetarian'
          ? item.food_type
          : 'vegetarian',
      address: String(item.address_approx || ''),
    }));

  const markersScriptJson = serializeJsonForHtmlScript(safeMarkers);
  const centerScriptJson = serializeJsonForHtmlScript([safeLat, safeLng]);

  return `<!DOCTYPE html>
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
      .listing-pill {
        color: white;
        border-radius: 12px;
        padding: 3px 6px;
        font-size: 11px;
        font-weight: bold;
        border: 2px solid white;
        box-shadow: 0 2px 5px rgba(0,0,0,0.3);
        white-space: nowrap;
        display: inline-block;
      }
    </style>
  </head>
  <body>
    <div id="map"></div>
    <script>
      (function () {
        var center = ${centerScriptJson};
        var map = L.map('map').setView(center, 13);

        L.tileLayer('https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png', {
          subdomains: 'abc',
          maxZoom: 20,
          attribution: '© OpenStreetMap France | © OpenStreetMap contributors'
        }).addTo(map);

        var userMarkerEl = document.createElement('div');
        userMarkerEl.style.backgroundColor = '#0284c7';
        userMarkerEl.style.width = '16px';
        userMarkerEl.style.height = '16px';
        userMarkerEl.style.borderRadius = '50%';
        userMarkerEl.style.border = '3px solid white';
        userMarkerEl.style.boxShadow = '0 0 5px rgba(0,0,0,0.4)';

        var userIcon = L.divIcon({
          className: 'user-marker',
          html: userMarkerEl,
          iconSize: [22, 22]
        });

        var userPopupEl = document.createElement('b');
        userPopupEl.textContent = 'Your Current Location';
        L.marker(center, { icon: userIcon }).addTo(map).bindPopup(userPopupEl);

        var colorMap = {
          vegetarian: '#16a34a',
          vegan: '#0d9488',
          non_vegetarian: '#dc2626'
        };

        var markers = ${markersScriptJson};
        markers.forEach(function (m) {
          var pill = document.createElement('div');
          pill.className = 'listing-pill';
          pill.style.backgroundColor = colorMap[m.foodType] || '#16a34a';
          pill.textContent = String(m.qty || '');

          var foodIcon = L.divIcon({
            className: 'listing-marker',
            html: pill,
            iconSize: [40, 24]
          });

          var popupRoot = document.createElement('div');
          popupRoot.className = 'food-popup';

          var heading = document.createElement('h4');
          heading.textContent = String(m.title || '');
          popupRoot.appendChild(heading);

          var badge = document.createElement('div');
          badge.className = 'badge';
          badge.textContent = String(m.foodType || '').toUpperCase();
          popupRoot.appendChild(badge);

          var addressEl = document.createElement('p');
          addressEl.textContent = String(m.address || '');
          popupRoot.appendChild(addressEl);

          var btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = 'View & Claim';
          btn.addEventListener('click', function () {
            var payload = JSON.stringify({ type: 'SELECT', id: String(m.id || '') });
            if (window.ReactNativeWebView && typeof window.ReactNativeWebView.postMessage === 'function') {
              window.ReactNativeWebView.postMessage(payload);
            } else if (window.parent && typeof window.parent.postMessage === 'function') {
              window.parent.postMessage(payload, '*');
            }
          });
          popupRoot.appendChild(btn);

          L.marker([m.lat, m.lng], { icon: foodIcon })
            .addTo(map)
            .bindPopup(popupRoot);
        });
      })();
    </script>
  </body>
</html>`;
};
