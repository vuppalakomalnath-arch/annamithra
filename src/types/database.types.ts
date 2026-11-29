export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string
          full_name: string
          avatar_url: string | null
          user_type: 'individual' | 'household' | 'restaurant' | 'organization'
          bio: string | null
          phone: string | null
          is_admin: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id: string
          full_name: string
          avatar_url?: string | null
          user_type?: 'individual' | 'household' | 'restaurant' | 'organization'
          bio?: string | null
          phone?: string | null
          is_admin?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          full_name?: string
          avatar_url?: string | null
          user_type?: 'individual' | 'household' | 'restaurant' | 'organization'
          bio?: string | null
          phone?: string | null
          is_admin?: boolean
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      food_listings: {
        Row: {
          id: string
          donor_id: string
          title: string
          description: string
          food_type: 'vegetarian' | 'non_vegetarian' | 'vegan'
          total_quantity: number
          available_quantity: number
          reserved_quantity: number
          unit: string
          preparation_time: string
          safe_pickup_deadline: string
          storage_instructions: string
          allergens: string[]
          approximate_location: unknown
          address_approx: string
          images: string[]
          status: 'active' | 'fully_claimed' | 'expired' | 'cancelled'
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          donor_id: string
          title: string
          description: string
          food_type: 'vegetarian' | 'non_vegetarian' | 'vegan'
          total_quantity: number
          available_quantity: number
          reserved_quantity?: number
          unit: string
          preparation_time: string
          safe_pickup_deadline: string
          storage_instructions: string
          allergens?: string[]
          approximate_location: unknown
          address_approx: string
          images?: string[]
          status?: 'active' | 'fully_claimed' | 'expired' | 'cancelled'
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          donor_id?: string
          title?: string
          description?: string
          food_type?: 'vegetarian' | 'non_vegetarian' | 'vegan'
          total_quantity?: number
          available_quantity?: number
          reserved_quantity?: number
          unit?: string
          preparation_time?: string
          safe_pickup_deadline?: string
          storage_instructions?: string
          allergens?: string[]
          approximate_location?: unknown
          address_approx?: string
          images?: string[]
          status?: 'active' | 'fully_claimed' | 'expired' | 'cancelled'
          created_at?: string
          updated_at?: string
        }
      }
      food_listing_private_locations: {
        Row: {
          listing_id: string
          donor_id: string
          address_exact: string
          exact_location: unknown
          created_at: string
          updated_at: string
        }
        Insert: {
          listing_id: string
          donor_id: string
          address_exact: string
          exact_location: unknown
          created_at?: string
          updated_at?: string
        }
        Update: {
          listing_id?: string
          donor_id?: string
          address_exact?: string
          exact_location?: unknown
          created_at?: string
          updated_at?: string
        }
      }
      claims: {
        Row: {
          id: string
          listing_id: string
          receiver_id: string
          requested_quantity: number
          status: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'completed' | 'expired'
          handover_otp?: string | null
          handover_otp_expires_at: string | null
          handover_otp_attempts: number
          handover_otp_locked_until: string | null
          donor_confirmed_at: string | null
          receiver_confirmed_at: string | null
          notes: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          listing_id: string
          receiver_id: string
          requested_quantity: number
          status?: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'completed' | 'expired'
          handover_otp?: string | null
          handover_otp_expires_at?: string | null
          handover_otp_attempts?: number
          handover_otp_locked_until?: string | null
          donor_confirmed_at?: string | null
          receiver_confirmed_at?: string | null
          notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          listing_id?: string
          receiver_id?: string
          requested_quantity?: number
          status?: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'completed' | 'expired'
          handover_otp?: string | null
          handover_otp_expires_at?: string | null
          handover_otp_attempts?: number
          handover_otp_locked_until?: string | null
          donor_confirmed_at?: string | null
          receiver_confirmed_at?: string | null
          notes?: string | null
          created_at?: string
          updated_at?: string
        }
      }
      messages: {
        Row: {
          id: string
          claim_id: string
          sender_id: string
          content: string
          created_at: string
        }
        Insert: {
          id?: string
          claim_id: string
          sender_id: string
          content: string
          created_at?: string
        }
        Update: {
          id?: string
          claim_id?: string
          sender_id?: string
          content?: string
          created_at?: string
        }
      }
      notifications: {
        Row: {
          id: string
          user_id: string
          title: string
          body: string
          type: 'claim_requested' | 'claim_approved' | 'claim_rejected' | 'handover_confirmed' | 'message_received' | 'listing_expired'
          reference_id: string | null
          is_read: boolean
          created_at: string
        }
        Insert: {
          id?: string
          user_id: string
          title: string
          body: string
          type: 'claim_requested' | 'claim_approved' | 'claim_rejected' | 'handover_confirmed' | 'message_received' | 'listing_expired'
          reference_id?: string | null
          is_read?: boolean
          created_at?: string
        }
        Update: {
          id?: string
          user_id?: string
          title?: string
          body?: string
          type?: 'claim_requested' | 'claim_approved' | 'claim_rejected' | 'handover_confirmed' | 'message_received' | 'listing_expired'
          reference_id?: string | null
          is_read?: boolean
          created_at?: string
        }
      }
      reports: {
        Row: {
          id: string
          reporter_id: string
          reported_user_id: string | null
          reported_listing_id: string | null
          reason: string
          details: string | null
          status: 'pending' | 'resolved' | 'dismissed'
          resolved_by: string | null
          resolved_at: string | null
          created_at: string
        }
        Insert: {
          id?: string
          reporter_id: string
          reported_user_id?: string | null
          reported_listing_id?: string | null
          reason: string
          details?: string | null
          status?: 'pending' | 'resolved' | 'dismissed'
          resolved_by?: string | null
          resolved_at?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          reporter_id?: string
          reported_user_id?: string | null
          reported_listing_id?: string | null
          reason?: string
          details?: string | null
          status?: 'pending' | 'resolved' | 'dismissed'
          resolved_by?: string | null
          resolved_at?: string | null
          created_at?: string
        }
      }
      user_blocks: {
        Row: {
          id: string
          blocker_id: string
          blocked_id: string
          created_at: string
        }
        Insert: {
          id?: string
          blocker_id: string
          blocked_id: string
          created_at?: string
        }
        Update: {
          id?: string
          blocker_id?: string
          blocked_id?: string
          created_at?: string
        }
      }
    }
    Views: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
    Functions: {
      get_nearby_food_listings: {
        Args: {
          p_lat: number
          p_lng: number
          p_radius_meters: number
          p_food_type?: string | null
          p_exclude_allergens?: string[] | null
        }
        Returns: {
          id: string
          donor_id: string
          donor_name: string
          donor_user_type: string
          donor_avatar_url: string | null
          title: string
          description: string
          food_type: string
          total_quantity: number
          available_quantity: number
          unit: string
          preparation_time: string
          safe_pickup_deadline: string
          storage_instructions: string
          allergens: string[]
          address_approx: string
          images: string[]
          status: string
          created_at: string
          distance_meters: number
          latitude: number
          longitude: number
        }[]
      }
      request_food_claim: {
        Args: {
          p_listing_id: string
          p_quantity: number
          p_notes?: string | null
        }
        Returns: string
      }
      approve_food_claim: {
        Args: {
          p_claim_id: string
        }
        Returns: boolean
      }
      reject_food_claim: {
        Args: {
          p_claim_id: string
          p_reason?: string | null
        }
        Returns: boolean
      }
      cancel_food_claim: {
        Args: {
          p_claim_id: string
        }
        Returns: boolean
      }
      confirm_dual_handover: {
        Args: {
          p_claim_id: string
          p_role: 'donor' | 'receiver'
          p_otp?: string | null
        }
        Returns: {
          status: string
          donor_confirmed: boolean
          receiver_confirmed: boolean
          is_completed: boolean
        }
      }
      create_food_listing: {
        Args: {
          p_title: string
          p_description: string
          p_food_type: string
          p_total_quantity: number
          p_unit: string
          p_preparation_time: string
          p_safe_pickup_deadline: string
          p_storage_instructions: string
          p_allergens: string[]
          p_address_approx: string
          p_address_exact: string
          p_latitude: number
          p_longitude: number
          p_images?: string[]
        }
        Returns: Json
      }
      cancel_food_listing: {
        Args: {
          p_listing_id: string
        }
        Returns: Json
      }
      get_claim_handover_otp: {
        Args: {
          p_claim_id: string
        }
        Returns: string | null
      }
      get_my_private_profile: {
        Args: Record<PropertyKey, never>
        Returns: {
          id: string
          is_admin: boolean
          phone: string | null
        }[]
      }
      get_claim_counterpart_phone: {
        Args: {
          p_claim_id: string
        }
        Returns: string | null
      }
      resolve_safety_report: {
        Args: {
          p_report_id: string
          p_status: 'resolved' | 'dismissed'
        }
        Returns: Json
      }
      can_delete_my_account: {
        Args: Record<PropertyKey, never>
        Returns: {
          allowed: boolean
          reason: string | null
        }
      }
      delete_my_account: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
    }
  }
}
