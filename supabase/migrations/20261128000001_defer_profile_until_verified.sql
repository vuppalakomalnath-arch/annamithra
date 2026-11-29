-- ============================================================================
-- Migration: Defer public.profiles Creation Until Email Confirmed & Logged In
-- ============================================================================
-- Prevents unverified signups (where email_confirmed_at IS NULL) from storing
-- user profile details in public.profiles prior to verification & dashboard login.

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.email_confirmed_at IS NULL OR NEW.last_sign_in_at IS NULL THEN
        RETURN NEW;
    END IF;

    INSERT INTO public.profiles (id, full_name, user_type, avatar_url, phone)
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'full_name', 'Community Member'),
        COALESCE(NEW.raw_user_meta_data->>'user_type', 'individual'),
        NEW.raw_user_meta_data->>'avatar_url',
        NEW.raw_user_meta_data->>'phone'
    )
    ON CONFLICT (id) DO NOTHING;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW
    WHEN (NEW.email_confirmed_at IS NOT NULL AND NEW.last_sign_in_at IS NOT NULL)
    EXECUTE FUNCTION public.handle_new_user();

DROP TRIGGER IF EXISTS on_auth_user_verified_login ON auth.users;
CREATE TRIGGER on_auth_user_verified_login
    AFTER UPDATE OF email_confirmed_at, last_sign_in_at ON auth.users
    FOR EACH ROW
    WHEN (NEW.email_confirmed_at IS NOT NULL AND NEW.last_sign_in_at IS NOT NULL)
    EXECUTE FUNCTION public.handle_new_user();

-- Allow verified authenticated users to initialize their own profile on first
-- dashboard login if the row has not been created yet.
DROP POLICY IF EXISTS "Users can insert own verified profile" ON public.profiles;
CREATE POLICY "Users can insert own verified profile"
    ON public.profiles FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = id);
