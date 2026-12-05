-- Evenbooks core schema, part 128: staff accounts without an authenticator (SECURITY.md S8c).
--
-- The owner's decision of 6 Dec 2026, for the testing phase: a staff account may be set up with a password only, when
-- the API's STAFF_REQUIRE_CODE is off. Everything else in 066 stands: accounts are made only by the operator, the
-- password is kept only as a bcrypt hash, tokens are checked here, and every step is in the staff log. An account that
-- has an authenticator keeps needing its code; turning STAFF_REQUIRE_CODE back on makes a password-only account unable
-- to sign in until the operator re-sends its setup link.

-- 066 tied the two together (a password exactly when a secret). Now a secret still needs a password, not the reverse.
DO $$
DECLARE
    c text;
BEGIN
    FOR c IN SELECT conname FROM pg_constraint
              WHERE conrelid = 'staff_users'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%mfa_secret%'
    LOOP
        EXECUTE format('ALTER TABLE staff_users DROP CONSTRAINT %I', c);
    END LOOP;
END $$;
ALTER TABLE staff_users ADD CONSTRAINT staff_users_secret_needs_password CHECK (mfa_secret IS NULL OR password IS NOT NULL);

-- Setting up: a bcrypt password always; an authenticator secret (encrypted, 20 characters or more) with the step of
-- its first code, or neither.
CREATE OR REPLACE FUNCTION staff_setup_complete(p_setup_hash text, p_password text, p_mfa_secret text, p_step bigint) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    done uuid;
BEGIN
    IF p_password IS NULL OR p_password !~ '^\$2[aby]\$' THEN
        RAISE EXCEPTION 'A staff password is kept only as a bcrypt hash' USING ERRCODE = 'check_violation';
    END IF;
    IF (p_mfa_secret IS NULL) <> (p_step IS NULL) OR length(p_mfa_secret) < 20 THEN
        RAISE EXCEPTION 'An authenticator is kept as an encrypted secret with the step of its first code' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE staff_users SET password = p_password, mfa_secret = p_mfa_secret, mfa_last_step = p_step, setup_hash = NULL, setup_expires_at = NULL
     WHERE setup_hash = p_setup_hash AND setup_expires_at > now() AND active
    RETURNING id INTO done;
    RETURN done;
END $$;

-- Signing in: an account with an authenticator still uses each code once; one without passes no step.
CREATE OR REPLACE FUNCTION staff_sign_in_complete(p_staff_id uuid, p_step bigint, p_token_hash text, p_hours integer, p_ip text) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    ends timestamptz := now() + make_interval(hours => least(greatest(p_hours, 1), 8));
BEGIN
    UPDATE staff_users SET mfa_last_step = coalesce(p_step, mfa_last_step), last_sign_in_at = now()
     WHERE id = p_staff_id AND active AND password IS NOT NULL
       AND CASE WHEN mfa_secret IS NULL THEN p_step IS NULL
                ELSE p_step IS NOT NULL AND (mfa_last_step IS NULL OR p_step > mfa_last_step) END;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'That code was used already' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO staff_tokens (staff_id, token_hash, expires_at, ip) VALUES (p_staff_id, p_token_hash, ends, p_ip);
    RETURN ends;
END $$;
