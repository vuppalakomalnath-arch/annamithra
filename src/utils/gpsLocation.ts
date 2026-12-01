import { Linking, Platform } from 'react-native';
import * as Location from 'expo-location';
import {
  INDIA_DEFAULT_COORDS,
  INDIA_OVERVIEW_ZOOM,
  LOCAL_DISCOVERY_ZOOM,
  LatLng,
  calculateDistanceMeters,
  formatDistanceLabel,
  isValidLatLng,
} from '../features/discovery/utils/mapSecurity';

export {
  INDIA_DEFAULT_COORDS,
  INDIA_OVERVIEW_ZOOM,
  LOCAL_DISCOVERY_ZOOM,
  LatLng,
  calculateDistanceMeters,
  formatDistanceLabel,
  isValidLatLng,
};

export const GPS_TIMEOUT_MS = 15000;

export type GpsStatus =
  | 'idle'
  | 'requesting'
  | 'granted'
  | 'denied'
  | 'permanently_denied'
  | 'services_disabled'
  | 'timeout'
  | 'error';

export interface GpsResult {
  status: GpsStatus;
  coords: LatLng | null;
  message: string | null;
}

export async function openDeviceLocationSettings(): Promise<boolean> {
  try {
    if (Platform.OS === 'web') return false;
    await Linking.openSettings();
    return true;
  } catch {
    return false;
  }
}

function getBrowserPosition(timeoutMs = GPS_TIMEOUT_MS): Promise<LatLng> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject({ code: -1, message: 'Geolocation is not supported in this browser.' });
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!isValidLatLng(pos.coords.latitude, pos.coords.longitude)) {
          reject({ code: 2, message: 'Received invalid GPS coordinates from browser.' });
          return;
        }
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        });
      },
      (err) => reject(err),
      {
        enableHighAccuracy: false,
        timeout: timeoutMs,
        maximumAge: 60000,
      }
    );
  });
}

async function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMessage: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(timeoutMessage)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface RequestGpsOptions {
  /**
   * When false (passive startup check), only reads coordinates if permission was already granted.
   * Prevents repeatedly prompting the user without explicit interaction.
   */
  interactive?: boolean;
}

/**
 * Acquires the device's real foreground GPS coordinates with clean handling for
 * disabled location services, denials, permanent denials, and GPS acquisition timeouts.
 */
export async function requestCurrentGpsPosition(
  options: RequestGpsOptions = {}
): Promise<GpsResult> {
  const { interactive = true } = options;

  try {
    if (Platform.OS === 'web') {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        return {
          status: 'services_disabled',
          coords: null,
          message: 'Browser geolocation is unavailable. You can pan the map manually across India.',
        };
      }

      if (!interactive && typeof navigator.permissions?.query === 'function') {
        try {
          const perm = await navigator.permissions.query({
            name: 'geolocation' as PermissionName,
          });
          if (perm.state === 'denied') {
            return {
              status: 'permanently_denied',
              coords: null,
              message:
                'Browser location access is blocked. Enable location permission in browser site settings to center on your area.',
            };
          }
          if (perm.state === 'prompt') {
            return {
              status: 'idle',
              coords: null,
              message: 'Tap the GPS button to center the map on your current location.',
            };
          }
        } catch {
          // Permissions API optional across browsers
        }
      }

      if (!interactive && typeof navigator.permissions?.query !== 'function') {
        return {
          status: 'idle',
          coords: null,
          message: 'Tap the GPS button to center the map on your current location.',
        };
      }

      try {
        const coords = await getBrowserPosition(GPS_TIMEOUT_MS);
        return { status: 'granted', coords, message: null };
      } catch (err: any) {
        if (err?.code === 1) {
          return {
            status: 'permanently_denied',
            coords: null,
            message:
              'Location permission is blocked in your browser. Allow location access in site settings or explore the map manually.',
          };
        }
        if (err?.code === 3) {
          return {
            status: 'timeout',
            coords: null,
            message: 'GPS lookup timed out. Tap GPS again to retry or pan the map manually.',
          };
        }
        return {
          status: 'error',
          coords: null,
          message: 'Could not determine browser location. You can still browse listings across India.',
        };
      }
    }

    const servicesEnabled = await Location.hasServicesEnabledAsync();
    if (!servicesEnabled) {
      return {
        status: 'services_disabled',
        coords: null,
        message: 'Device location services (GPS) are turned off. Turn on Location to center the map.',
      };
    }

    const existingPerm = await Location.getForegroundPermissionsAsync();
    let finalStatus = existingPerm.status;
    let canAskAgain = existingPerm.canAskAgain;

    if (finalStatus !== 'granted') {
      if (!interactive) {
        if (!canAskAgain) {
          return {
            status: 'permanently_denied',
            coords: null,
            message:
              'Location permission was permanently denied. Open Settings to enable foreground location.',
          };
        }
        return {
          status: 'idle',
          coords: null,
          message: 'Tap the GPS button to center the map on your current location.',
        };
      }

      if (!canAskAgain) {
        return {
          status: 'permanently_denied',
          coords: null,
          message:
            'Location permission is permanently denied. Use Open Settings to allow foreground access.',
        };
      }

      const requested = await Location.requestForegroundPermissionsAsync();
      finalStatus = requested.status;
      canAskAgain = requested.canAskAgain;
    }

    if (finalStatus !== 'granted') {
      return {
        status: canAskAgain ? 'denied' : 'permanently_denied',
        coords: null,
        message: canAskAgain
          ? 'Location permission denied. Tap the GPS button anytime to grant access.'
          : 'Location permission permanently denied. Open Settings to enable foreground location.',
      };
    }

    const loc = await withTimeout(
      Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      }),
      GPS_TIMEOUT_MS,
      'GPS acquisition timed out.'
    );

    if (!isValidLatLng(loc.coords.latitude, loc.coords.longitude)) {
      return {
        status: 'error',
        coords: null,
        message: 'Received invalid coordinates from device GPS.',
      };
    }

    return {
      status: 'granted',
      coords: {
        latitude: loc.coords.latitude,
        longitude: loc.coords.longitude,
      },
      message: null,
    };
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (/timed out/i.test(msg)) {
      return {
        status: 'timeout',
        coords: null,
        message: 'GPS signal timed out. Tap GPS to retry or pan the map manually.',
      };
    }
    return {
      status: 'error',
      coords: null,
      message: 'Unable to acquire GPS right now. You can browse listings across India manually.',
    };
  }
}
