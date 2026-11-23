import { Database } from './database.types';

export type UserType = Database['public']['Tables']['profiles']['Row']['user_type'];
export type FoodType = Database['public']['Tables']['food_listings']['Row']['food_type'];
export type ListingStatus = Database['public']['Tables']['food_listings']['Row']['status'];
export type ClaimStatus = Database['public']['Tables']['claims']['Row']['status'];
export type NotificationType = Database['public']['Tables']['notifications']['Row']['type'];

export type Profile = Database['public']['Tables']['profiles']['Row'];
export type FoodListing = Database['public']['Tables']['food_listings']['Row'];
export type Claim = Database['public']['Tables']['claims']['Row'];
export type Message = Database['public']['Tables']['messages']['Row'];
export type Notification = Database['public']['Tables']['notifications']['Row'];
export type Report = Database['public']['Tables']['reports']['Row'];

export interface NearbyFoodListing {
  id: string;
  donor_id: string;
  donor_name: string;
  donor_user_type: UserType;
  donor_avatar_url: string | null;
  title: string;
  description: string;
  food_type: FoodType;
  total_quantity: number;
  available_quantity: number;
  unit: string;
  preparation_time: string;
  safe_pickup_deadline: string;
  storage_instructions: string;
  allergens: string[];
  address_approx: string;
  images: string[];
  status: ListingStatus;
  created_at: string;
  distance_meters: number;
  latitude: number;
  longitude: number;
}

export interface ClaimWithListingAndProfiles extends Claim {
  food_listings: {
    id: string;
    title: string;
    food_type: FoodType;
    unit: string;
    address_approx: string;
    address_exact: string | null;
    safe_pickup_deadline: string;
    images: string[];
    donor_id: string;
    profiles: {
      id: string;
      full_name: string;
      phone: string | null;
      avatar_url: string | null;
    };
  };
  receiver: {
    id: string;
    full_name: string;
    avatar_url: string | null;
  };
}

export const COMMON_ALLERGENS = [
  'dairy',
  'eggs',
  'peanuts',
  'tree_nuts',
  'soy',
  'gluten',
  'fish',
  'shellfish',
  'sesame',
  'mustard',
  'celery',
] as const;

export type Allergen = (typeof COMMON_ALLERGENS)[number];
