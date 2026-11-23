-- ============================================================================
-- Migration 03: Server-Authoritative Atomic Claims & Handover RPCs
-- ============================================================================

-- 1. REQUEST FOOD CLAIM
CREATE OR REPLACE FUNCTION public.request_food_claim(
    p_listing_id UUID,
    p_quantity NUMERIC,
    p_notes TEXT DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    v_user_id UUID;
    v_listing RECORD;
    v_claim_id UUID;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required to claim food.';
    END IF;

    -- Fetch listing and check validity
    SELECT * INTO v_listing 
    FROM public.food_listings 
    WHERE id = p_listing_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Food listing not found.';
    END IF;

    IF v_listing.status <> 'active' THEN
        RAISE EXCEPTION 'Food listing is no longer active.';
    END IF;

    IF v_listing.safe_pickup_deadline <= now() THEN
        RAISE EXCEPTION 'Food safe pickup deadline has passed.';
    END IF;

    IF v_listing.donor_id = v_user_id THEN
        RAISE EXCEPTION 'Donors cannot claim their own food listings.';
    END IF;

    IF p_quantity <= 0 THEN
        RAISE EXCEPTION 'Requested quantity must be greater than zero.';
    END IF;

    IF p_quantity > v_listing.available_quantity THEN
        RAISE EXCEPTION 'Requested quantity (%) exceeds available quantity (%).', 
            p_quantity, v_listing.available_quantity;
    END IF;

    -- Check if user already has an active pending or approved claim for this listing
    IF EXISTS (
        SELECT 1 FROM public.claims 
        WHERE listing_id = p_listing_id 
          AND receiver_id = v_user_id 
          AND status IN ('pending', 'approved')
    ) THEN
        RAISE EXCEPTION 'You already have an active request for this listing.';
    END IF;

    -- Insert claim
    INSERT INTO public.claims (listing_id, receiver_id, requested_quantity, notes, status)
    VALUES (p_listing_id, v_user_id, p_quantity, p_notes, 'pending')
    RETURNING id INTO v_claim_id;

    -- Send in-app notification to donor
    INSERT INTO public.notifications (user_id, title, body, type, reference_id)
    VALUES (
        v_listing.donor_id,
        'New Food Request Received',
        format('A neighbor requested %s %s of "%s".', p_quantity, v_listing.unit, v_listing.title),
        'claim_requested',
        v_claim_id
    );

    RETURN v_claim_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


-- 2. APPROVE FOOD CLAIM (Atomic with SELECT FOR UPDATE row locking)
CREATE OR REPLACE FUNCTION public.approve_food_claim(p_claim_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
    v_user_id UUID;
    v_claim RECORD;
    v_listing RECORD;
    v_otp VARCHAR(6);
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    -- Fetch claim
    SELECT * INTO v_claim 
    FROM public.claims 
    WHERE id = p_claim_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Claim not found.';
    END IF;

    IF v_claim.status <> 'pending' THEN
        RAISE EXCEPTION 'Claim is not in pending status (current status: %).', v_claim.status;
    END IF;

    -- CRITICAL: Lock the listing row exclusively to prevent race conditions & double-claims
    SELECT * INTO v_listing 
    FROM public.food_listings 
    WHERE id = v_claim.listing_id 
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Listing not found for this claim.';
    END IF;

    IF v_listing.donor_id <> v_user_id THEN
        RAISE EXCEPTION 'Only the food donor can approve this claim.';
    END IF;

    IF v_listing.safe_pickup_deadline <= now() THEN
        RAISE EXCEPTION 'Cannot approve claim: safe pickup deadline has passed.';
    END IF;

    IF v_listing.available_quantity < v_claim.requested_quantity THEN
        RAISE EXCEPTION 'Insufficient quantity available (Requested: %, Available: %).',
            v_claim.requested_quantity, v_listing.available_quantity;
    END IF;

    -- Generate random 6-digit verification OTP
    v_otp := lpad(floor(random() * 1000000)::text, 6, '0');

    -- Atomically update listing quantities
    UPDATE public.food_listings
    SET 
        available_quantity = available_quantity - v_claim.requested_quantity,
        reserved_quantity = reserved_quantity + v_claim.requested_quantity,
        status = CASE 
            WHEN (available_quantity - v_claim.requested_quantity) = 0 THEN 'fully_claimed'
            ELSE status 
        END,
        updated_at = now()
    WHERE id = v_listing.id;

    -- Update claim to approved and store OTP
    UPDATE public.claims
    SET 
        status = 'approved',
        handover_otp = v_otp,
        updated_at = now()
    WHERE id = p_claim_id;

    -- Notify receiver that food was approved
    INSERT INTO public.notifications (user_id, title, body, type, reference_id)
    VALUES (
        v_claim.receiver_id,
        'Food Request Approved!',
        format('Your request for %s %s of "%s" was approved! View pickup details and your handover code.', 
            v_claim.requested_quantity, v_listing.unit, v_listing.title),
        'claim_approved',
        p_claim_id
    );

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


-- 3. REJECT FOOD CLAIM
CREATE OR REPLACE FUNCTION public.reject_food_claim(
    p_claim_id UUID,
    p_reason TEXT DEFAULT NULL
)
RETURNS BOOLEAN AS $$
DECLARE
    v_user_id UUID;
    v_claim RECORD;
    v_listing RECORD;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT * INTO v_claim FROM public.claims WHERE id = p_claim_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Claim not found.';
    END IF;

    SELECT * INTO v_listing FROM public.food_listings WHERE id = v_claim.listing_id;
    IF v_listing.donor_id <> v_user_id THEN
        RAISE EXCEPTION 'Only the donor can reject this claim.';
    END IF;

    IF v_claim.status NOT IN ('pending', 'approved') THEN
        RAISE EXCEPTION 'Claim cannot be rejected in its current state (%).', v_claim.status;
    END IF;

    -- If rejecting an already approved claim, refund reserved quantity
    IF v_claim.status = 'approved' THEN
        UPDATE public.food_listings
        SET 
            available_quantity = available_quantity + v_claim.requested_quantity,
            reserved_quantity = reserved_quantity - v_claim.requested_quantity,
            status = 'active',
            updated_at = now()
        WHERE id = v_listing.id;
    END IF;

    UPDATE public.claims
    SET 
        status = 'rejected',
        updated_at = now()
    WHERE id = p_claim_id;

    -- Notify receiver
    INSERT INTO public.notifications (user_id, title, body, type, reference_id)
    VALUES (
        v_claim.receiver_id,
        'Food Request Declined',
        format('Your request for "%s" could not be fulfilled at this time.', v_listing.title),
        'claim_rejected',
        p_claim_id
    );

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


-- 4. CANCEL FOOD CLAIM (Receiver cancellation)
CREATE OR REPLACE FUNCTION public.cancel_food_claim(p_claim_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
    v_user_id UUID;
    v_claim RECORD;
    v_listing RECORD;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT * INTO v_claim FROM public.claims WHERE id = p_claim_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Claim not found.';
    END IF;

    IF v_claim.receiver_id <> v_user_id THEN
        RAISE EXCEPTION 'Only the claimant can cancel this claim.';
    END IF;

    IF v_claim.status NOT IN ('pending', 'approved') THEN
        RAISE EXCEPTION 'Claim cannot be cancelled in status: %', v_claim.status;
    END IF;

    -- If already approved, refund quantity back to the listing
    IF v_claim.status = 'approved' THEN
        SELECT * INTO v_listing 
        FROM public.food_listings 
        WHERE id = v_claim.listing_id 
        FOR UPDATE;

        UPDATE public.food_listings
        SET 
            available_quantity = available_quantity + v_claim.requested_quantity,
            reserved_quantity = reserved_quantity - v_claim.requested_quantity,
            status = 'active',
            updated_at = now()
        WHERE id = v_listing.id;
    END IF;

    UPDATE public.claims
    SET 
        status = 'cancelled',
        updated_at = now()
    WHERE id = p_claim_id;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


-- 5. CONFIRM DUAL HANDOVER
-- Both donor and receiver confirm pickup. Supports 6-digit OTP verification.
CREATE OR REPLACE FUNCTION public.confirm_dual_handover(
    p_claim_id UUID,
    p_role TEXT,
    p_otp TEXT DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_user_id UUID;
    v_claim RECORD;
    v_listing RECORD;
    v_donor_done BOOLEAN;
    v_receiver_done BOOLEAN;
    v_is_completed BOOLEAN := FALSE;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT * INTO v_claim FROM public.claims WHERE id = p_claim_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Claim not found.';
    END IF;

    IF v_claim.status <> 'approved' THEN
        RAISE EXCEPTION 'Claim must be approved before confirming handover (status: %).', v_claim.status;
    END IF;

    SELECT * INTO v_listing FROM public.food_listings WHERE id = v_claim.listing_id;

    -- Receiver confirmation
    IF p_role = 'receiver' THEN
        IF v_claim.receiver_id <> v_user_id THEN
            RAISE EXCEPTION 'You are not the receiver of this claim.';
        END IF;

        UPDATE public.claims
        SET receiver_confirmed_at = COALESCE(receiver_confirmed_at, now()),
            updated_at = now()
        WHERE id = p_claim_id;

    -- Donor confirmation
    ELSIF p_role = 'donor' THEN
        IF v_listing.donor_id <> v_user_id THEN
            RAISE EXCEPTION 'You are not the donor of this food.';
        END IF;

        -- Verify OTP if supplied
        IF p_otp IS NOT NULL AND p_otp <> v_claim.handover_otp THEN
            RAISE EXCEPTION 'Invalid handover verification code.';
        END IF;

        UPDATE public.claims
        SET donor_confirmed_at = COALESCE(donor_confirmed_at, now()),
            updated_at = now()
        WHERE id = p_claim_id;

    ELSE
        RAISE EXCEPTION 'Invalid role specified: %', p_role;
    END IF;

    -- Re-fetch updated claim confirmation timestamps
    SELECT 
        (donor_confirmed_at IS NOT NULL),
        (receiver_confirmed_at IS NOT NULL)
    INTO v_donor_done, v_receiver_done
    FROM public.claims 
    WHERE id = p_claim_id;

    -- If both confirmed OR donor validated OTP, finalize claim
    IF (v_donor_done AND v_receiver_done) OR (p_role = 'donor' AND p_otp = v_claim.handover_otp) THEN
        v_is_completed := TRUE;

        -- Atomically deduct reserved quantity from listing
        UPDATE public.food_listings
        SET 
            reserved_quantity = GREATEST(0, reserved_quantity - v_claim.requested_quantity),
            updated_at = now()
        WHERE id = v_listing.id;

        UPDATE public.claims
        SET 
            status = 'completed',
            donor_confirmed_at = COALESCE(donor_confirmed_at, now()),
            receiver_confirmed_at = COALESCE(receiver_confirmed_at, now()),
            updated_at = now()
        WHERE id = p_claim_id;

        -- Send completion notifications to both parties
        INSERT INTO public.notifications (user_id, title, body, type, reference_id)
        VALUES 
            (v_listing.donor_id, 'Handover Completed!', format('Handover of "%s" confirmed. Thank you for sharing food!', v_listing.title), 'handover_confirmed', p_claim_id),
            (v_claim.receiver_id, 'Food Received!', format('Handover of "%s" confirmed. Enjoy your meal!', v_listing.title), 'handover_confirmed', p_claim_id);
    END IF;

    RETURN jsonb_build_object(
        'status', CASE WHEN v_is_completed THEN 'completed' ELSE 'approved' END,
        'donor_confirmed', v_donor_done,
        'receiver_confirmed', v_receiver_done,
        'is_completed', v_is_completed
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
