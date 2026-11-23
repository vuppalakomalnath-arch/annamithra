-- ============================================================================
-- Seed Data for Local Development & Testing
-- ============================================================================

-- Note: In Supabase Auth, users are created through auth.users.
-- The following seed creates mock profiles and listings assuming auth ids:

DO $$
DECLARE
    v_donor_id UUID := '00000000-0000-0000-0000-000000000001';
    v_receiver_id UUID := '00000000-0000-0000-0000-000000000002';
    v_listing_id UUID := '11111111-1111-1111-1111-111111111111';
BEGIN
    -- Insert Mock Profiles
    INSERT INTO public.profiles (id, full_name, user_type, bio, phone, is_admin)
    VALUES 
        (v_donor_id, 'Green Community Kitchen', 'restaurant', 'Local organic restaurant sharing surplus fresh meals every evening.', '+15550192834', false),
        (v_receiver_id, 'Alex Receiver', 'individual', 'Student living in the district looking for homecooked meals.', '+15550199988', false)
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name,
        user_type = EXCLUDED.user_type,
        bio = EXCLUDED.bio;

    -- Insert Sample Cooked Food Listings
    -- Sample location: Central Metro (37.7749, -122.4194)
    INSERT INTO public.food_listings (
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
        approximate_location,
        exact_location,
        address_approx,
        address_exact,
        images,
        status
    )
    VALUES 
        (
            v_listing_id,
            v_donor_id,
            'Freshly Cooked Vegetable Biryani',
            'Fragrant basmati rice cooked with fresh seasonal vegetables, mint, and whole aromatic spices. Packed in food-grade eco containers.',
            'vegetarian',
            6,
            6,
            0,
            'portions',
            now() - interval '1 hour',
            now() + interval '4 hours',
            'Keep sealed in provided thermal container. Refrigerate if not consumed within 2 hours.',
            ARRAY['tree_nuts', 'dairy'],
            ST_SetSRID(ST_MakePoint(-122.4194, 37.7749), 4326)::geography,
            ST_SetSRID(ST_MakePoint(-122.4192, 37.7751), 4326)::geography,
            'Civic Center District, near Main Plaza',
            '450 McAllister St, Door B, San Francisco, CA',
            ARRAY['https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?w=800'],
            'active'
        ),
        (
            '22222222-2222-2222-2222-222222222222',
            v_donor_id,
            'Steamed Vegetable Dumplings & Clear Broth',
            'Handmade steamed dumplings stuffed with cabbage, shiitake mushrooms, and scallions. Comes with ginger sesame dipping sauce.',
            'vegan',
            10,
            10,
            0,
            'boxes',
            now() - interval '30 minutes',
            now() + interval '3 hours',
            'Best enjoyed warm. Steam for 2 minutes or microwave if reheating.',
            ARRAY['soy', 'sesame', 'gluten'],
            ST_SetSRID(ST_MakePoint(-122.4100, 37.7800), 4326)::geography,
            ST_SetSRID(ST_MakePoint(-122.4095, 37.7805), 4326)::geography,
            'SoMa Area, near 4th & Market',
            '780 Mission Street, Ste 200, San Francisco, CA',
            ARRAY['https://images.unsplash.com/photo-1496116218417-1a781b1c416c?w=800'],
            'active'
        ),
        (
            '33333333-3333-3333-3333-333333333333',
            v_donor_id,
            'Herb Roasted Chicken with Glazed Carrots',
            'Tender oven-roasted chicken breast seasoned with rosemary, thyme, garlic, and served with honey-glazed baby carrots.',
            'non_vegetarian',
            4,
            4,
            0,
            'servings',
            now() - interval '2 hours',
            now() + interval '5 hours',
            'Refrigerated immediately after roasting. Reheat thoroughly to 165°F (74°C) before eating.',
            ARRAY['dairy'],
            ST_SetSRID(ST_MakePoint(-122.4300, 37.7650), 4326)::geography,
            ST_SetSRID(ST_MakePoint(-122.4305, 37.7652), 4326)::geography,
            'Mission District, near 16th St',
            '2100 Valencia St, San Francisco, CA',
            ARRAY['https://images.unsplash.com/photo-1598515214211-89d3c73ae83b?w=800'],
            'active'
        )
    ON CONFLICT (id) DO NOTHING;
END $$;
