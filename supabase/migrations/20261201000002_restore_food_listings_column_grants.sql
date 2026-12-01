-- ============================================================================
-- Migration: Restore explicit safe column grants on public.food_listings
-- Ensures anon & authenticated can SELECT safe listing columns and donors can
-- UPDATE descriptive fields while keeping address_exact & exact_location locked.
-- ============================================================================

REVOKE ALL ON public.food_listings FROM PUBLIC, anon, authenticated;

GRANT SELECT (
    id,
    donor_id,
    title,
    description,
    food_type,
    total_quantity,
    available_quantity,
    reserved_quantity,
    unit,
    preparation_time,
    safe_pickup_deadline,
    storage_instructions,
    allergens,
    address_approx,
    approximate_location,
    images,
    status,
    created_at,
    updated_at
) ON public.food_listings TO anon, authenticated;

GRANT UPDATE (
    title,
    description,
    food_type,
    storage_instructions,
    allergens,
    images,
    updated_at
) ON public.food_listings TO authenticated;

GRANT DELETE ON public.food_listings TO authenticated;

REVOKE SELECT, INSERT, UPDATE, REFERENCES (address_exact, exact_location)
    ON public.food_listings FROM PUBLIC, anon, authenticated;
