-- ============================================================================
-- Migration 02: PostGIS Spatial Indexes & Privacy-Preserving Discovery RPC
-- ============================================================================

-- Spatial GiST Indexes for fast proximity queries
CREATE INDEX IF NOT EXISTS idx_food_listings_approx_loc ON public.food_listings USING GIST (approximate_location);
CREATE INDEX IF NOT EXISTS idx_food_listings_status ON public.food_listings(status);
CREATE INDEX IF NOT EXISTS idx_food_listings_deadline ON public.food_listings(safe_pickup_deadline);
CREATE INDEX IF NOT EXISTS idx_claims_listing_id ON public.claims(listing_id);
CREATE INDEX IF NOT EXISTS idx_claims_receiver_id ON public.claims(receiver_id);
CREATE INDEX IF NOT EXISTS idx_messages_claim_id ON public.messages(claim_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON public.notifications(user_id);

-- Privacy-Preserving Food Discovery Function
-- Excludes exact address and exact coordinates; filters out blocked users and expired food
CREATE OR REPLACE FUNCTION public.get_nearby_food_listings(
    p_lat FLOAT8,
    p_lng FLOAT8,
    p_radius_meters FLOAT8 DEFAULT 15000,
    p_food_type TEXT DEFAULT NULL,
    p_exclude_allergens TEXT[] DEFAULT NULL
)
RETURNS TABLE (
    id UUID,
    donor_id UUID,
    donor_name TEXT,
    donor_user_type TEXT,
    donor_avatar_url TEXT,
    title TEXT,
    description TEXT,
    food_type TEXT,
    total_quantity NUMERIC,
    available_quantity NUMERIC,
    unit TEXT,
    preparation_time TIMESTAMPTZ,
    safe_pickup_deadline TIMESTAMPTZ,
    storage_instructions TEXT,
    allergens TEXT[],
    address_approx TEXT,
    images TEXT[],
    status TEXT,
    created_at TIMESTAMPTZ,
    distance_meters FLOAT8,
    latitude FLOAT8,
    longitude FLOAT8
) AS $$
DECLARE
    v_user_location GEOGRAPHY;
    v_current_user_id UUID;
BEGIN
    v_user_location := ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography;
    v_current_user_id := auth.uid();

    RETURN QUERY
    SELECT 
        fl.id,
        fl.donor_id,
        p.full_name AS donor_name,
        p.user_type AS donor_user_type,
        p.avatar_url AS donor_avatar_url,
        fl.title,
        fl.description,
        fl.food_type,
        fl.total_quantity,
        fl.available_quantity,
        fl.unit,
        fl.preparation_time,
        fl.safe_pickup_deadline,
        fl.storage_instructions,
        fl.allergens,
        fl.address_approx,
        fl.images,
        fl.status,
        fl.created_at,
        ST_Distance(fl.approximate_location, v_user_location) AS distance_meters,
        ST_Y(fl.approximate_location::geometry) AS latitude,
        ST_X(fl.approximate_location::geometry) AS longitude
    FROM public.food_listings fl
    JOIN public.profiles p ON fl.donor_id = p.id
    WHERE fl.status = 'active'
      AND fl.available_quantity > 0
      AND fl.safe_pickup_deadline > now()
      AND ST_DWithin(fl.approximate_location, v_user_location, p_radius_meters)
      -- Filter out listings if donor blocked caller or caller blocked donor
      AND NOT EXISTS (
          SELECT 1 FROM public.user_blocks ub
          WHERE (ub.blocker_id = v_current_user_id AND ub.blocked_id = fl.donor_id)
             OR (ub.blocker_id = fl.donor_id AND ub.blocked_id = v_current_user_id)
      )
      -- Optional food type filter (veg/non_veg/vegan)
      AND (p_food_type IS NULL OR fl.food_type = p_food_type)
      -- Optional allergen exclusion filter
      AND (p_exclude_allergens IS NULL OR NOT (fl.allergens && p_exclude_allergens))
    ORDER BY distance_meters ASC;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;
