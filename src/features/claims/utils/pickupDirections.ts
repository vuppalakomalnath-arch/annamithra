import { Linking, Platform } from 'react-native';
import { supabase } from '../../../lib/supabase';
import {
  DirectionsUrls,
  LatLngPoint,
  buildExternalDirectionsUrls,
  getDirectionsCandidatesForPlatform,
  parsePostgisPoint,
} from './directionsCore';

export {
  DirectionsUrls,
  LatLngPoint,
  buildExternalDirectionsUrls,
  getDirectionsCandidatesForPlatform,
  parsePostgisPoint,
};

/**
 * Revalidates claim authorization and active pickup window on the server before retrieving
 * exact coordinates strictly from RLS-protected `food_listing_private_locations`.
 */
export async function fetchAuthorizedPickupCoordinates(
  claimId: string,
  currentUserId: string | undefined | null
): Promise<LatLngPoint> {
  if (!claimId || !currentUserId) {
    throw new Error('You must be signed in as the approved claimant to get directions.');
  }

  const { data: claimRow, error: claimErr } = await supabase
    .from('claims')
    .select(
      'id, listing_id, receiver_id, status, food_listings!inner(id, donor_id, status, safe_pickup_deadline)'
    )
    .eq('id', claimId)
    .maybeSingle();

  if (claimErr || !claimRow) {
    throw new Error('Could not verify claim authorization. Please refresh and try again.');
  }

  if (claimRow.receiver_id !== currentUserId) {
    throw new Error('Directions are only available to the approved food claimant.');
  }

  if (claimRow.status !== 'approved') {
    throw new Error('Pickup directions are only available for approved, active claims.');
  }

  const listingMeta = Array.isArray(claimRow.food_listings)
    ? claimRow.food_listings[0]
    : claimRow.food_listings;

  if (!listingMeta || listingMeta.status === 'cancelled') {
    throw new Error('This food listing is no longer active.');
  }

  const deadlineMs = listingMeta.safe_pickup_deadline
    ? new Date(listingMeta.safe_pickup_deadline).getTime()
    : NaN;
  if (!Number.isFinite(deadlineMs) || deadlineMs <= Date.now()) {
    throw new Error('This pickup window has expired.');
  }

  const { data: privateLoc, error: locErr } = await supabase
    .from('food_listing_private_locations')
    .select('exact_location')
    .eq('listing_id', claimRow.listing_id)
    .maybeSingle();

  if (locErr || !privateLoc) {
    throw new Error('Exact pickup location is not authorized or unavailable for this claim.');
  }

  const coords = parsePostgisPoint(privateLoc.exact_location);
  if (!coords) {
    throw new Error('Authorized pickup coordinates could not be validated.');
  }

  return coords;
}

export async function launchExternalDirections(
  coords: LatLngPoint,
  platformOS: string = Platform.OS
): Promise<void> {
  const candidates = getDirectionsCandidatesForPlatform(coords, platformOS);

  if (platformOS === 'web') {
    const targetUrl = candidates[0];
    if (typeof window !== 'undefined' && typeof window.open === 'function') {
      const opened = window.open(targetUrl, '_blank', 'noopener,noreferrer');
      if (opened) return;
    }
    await Linking.openURL(targetUrl);
    return;
  }

  for (const url of candidates) {
    try {
      const supported = await Linking.canOpenURL(url);
      if (supported) {
        await Linking.openURL(url);
        return;
      }
    } catch {
      // Try next fallback URI
    }
  }

  try {
    await Linking.openURL(candidates[0]);
  } catch {
    throw new Error(
      'Unable to open a maps application on this device. Use the exact pickup address shown above.'
    );
  }
}
