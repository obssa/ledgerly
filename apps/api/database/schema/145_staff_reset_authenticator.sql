-- Evenbooks core schema, part 145: support staff reset a lost authenticator (SECURITY.md S8d).
--
-- The owner's decision of 10 Dec 2026. Someone who lost the phone with their authenticator app and has no recovery
-- code left could not sign in at all. Evenbooks support staff may now reset that person's authenticator from the staff
-- console (066), after checking who they are. Rules here:
--   1. Only for a valid staff token (staff_token_check), with a reason and a statement of how the person's identity
--      was checked, 10 to 300 characters each; both are kept in the staff log, which is append-only.
--   2. The account is found by its exact email address. An account without a working authenticator has nothing to
--      reset and is refused; so is the staff member's own customer account (another staff member does that).
--   3. The reset clears the authenticator (secret, confirmation, last step), deletes the recovery codes and ends every
--      sign-in the person has (their API tokens and the remember token), so whoever holds the old phone or an open
--      session is cut off. The password, the memberships, the roles and every company's books are not touched.
--   4. It writes the staff log row itself (who, when, whom, why, how identity was checked), in the same transaction as
--      the reset, and one audit record in each company the person is an active member of. The audit record says that
--      support reset the member's authenticator; the staff member's reason stays in the staff log.
--   5. A staff member resets at most 10 accounts in an hour.
-- No table is added and no existing rule changes.

-- The account an email address belongs to, for the confirm step before a reset: its name, whether it has a working
-- authenticator, how many recovery codes are unused, and the companies it works in (names and roles, nothing of
-- their books). For a valid staff token only.
CREATE FUNCTION staff_user_find(p_token_hash text, p_user_email text)
RETURNS TABLE (account_name text, account_email text, authenticator boolean, recovery_codes integer, companies jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
    SELECT u.name, u.email, u.mfa_confirmed_at IS NOT NULL,
           (SELECT count(*)::integer FROM user_recovery_codes rc WHERE rc.user_id = u.id AND rc.used_at IS NULL),
           coalesce((SELECT jsonb_agg(jsonb_build_object('name', coalesce(c.trading_name, c.legal_name), 'role', m.role) ORDER BY c.legal_name)
                       FROM memberships m JOIN companies c ON c.id = m.company_id
                      WHERE m.user_id = u.id AND m.status = 'active'), '[]'::jsonb)
      FROM users u
     WHERE lower(u.email) = lower(btrim(p_user_email))
       AND EXISTS (SELECT 1 FROM staff_token_check(p_token_hash))
$$;

-- The reset. Returns who to tell, and what was ended.
CREATE FUNCTION staff_reset_authenticator(p_token_hash text, p_user_email text, p_reason text, p_checked text, p_ip text)
RETURNS TABLE (account_name text, account_email text, sign_ins_ended integer, recovery_codes_removed integer, companies_told integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    s record;
    u record;
    v_reason text := btrim(coalesce(p_reason, ''));
    v_checked text := btrim(coalesce(p_checked, ''));
    v_tokens integer := 0;
    v_codes integer := 0;
    v_companies integer := 0;
BEGIN
    SELECT * INTO s FROM staff_token_check(p_token_hash);
    IF s.staff_id IS NULL THEN
        RAISE EXCEPTION 'Sign in as staff first' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF length(v_reason) NOT BETWEEN 10 AND 300 THEN
        RAISE EXCEPTION 'Say why the authenticator is reset, in 10 to 300 characters' USING ERRCODE = 'check_violation';
    END IF;
    IF length(v_checked) NOT BETWEEN 10 AND 300 THEN
        RAISE EXCEPTION 'Say how you checked who the person is, in 10 to 300 characters' USING ERRCODE = 'check_violation';
    END IF;
    IF (SELECT count(*) FROM staff_log l WHERE l.staff_id = s.staff_id AND l.action = 'authenticator_reset' AND l.at > now() - interval '1 hour') >= 10 THEN
        RAISE EXCEPTION 'A staff member resets at most 10 authenticators in an hour' USING ERRCODE = 'program_limit_exceeded';
    END IF;

    SELECT us.id, us.name, us.email, us.mfa_confirmed_at INTO u FROM users us WHERE lower(us.email) = lower(btrim(p_user_email)) FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'No account with that email address' USING ERRCODE = 'no_data_found';
    END IF;
    IF lower(u.email) = lower(s.email) THEN
        RAISE EXCEPTION 'Another staff member resets your own account' USING ERRCODE = 'check_violation';
    END IF;
    IF u.mfa_confirmed_at IS NULL THEN
        RAISE EXCEPTION 'That account has no authenticator to reset' USING ERRCODE = 'check_violation';
    END IF;

    UPDATE users us SET mfa_secret = NULL, mfa_confirmed_at = NULL, mfa_last_step = NULL, remember_token = NULL, updated_at = now() WHERE us.id = u.id;
    DELETE FROM user_recovery_codes rc WHERE rc.user_id = u.id;
    GET DIAGNOSTICS v_codes = ROW_COUNT;
    -- The person's signed-in sessions are the API's tokens, a table the framework's own migration makes in this schema.
    IF to_regclass('{{schema}}.personal_access_tokens') IS NOT NULL THEN
        DELETE FROM {{schema}}.personal_access_tokens t WHERE t.tokenable_id = u.id;
        GET DIAGNOSTICS v_tokens = ROW_COUNT;
    END IF;

    INSERT INTO audit_log (company_id, user_id, actor_type, action, subject_type, subject_id, before, after, reason)
    SELECT m.company_id, NULL::uuid, 'system', 'authenticator_reset', 'membership', m.id,
           jsonb_build_object('authenticator', true),
           jsonb_build_object('authenticator', false, 'member', u.name, 'email', u.email, 'by', 'Evenbooks support'),
           'Evenbooks support reset this member''s authenticator app after checking who they are. They set it up again when they next sign in.'
      FROM memberships m WHERE m.user_id = u.id AND m.status = 'active' ORDER BY m.company_id;
    GET DIAGNOSTICS v_companies = ROW_COUNT;

    INSERT INTO staff_log (staff_id, action, detail, ip)
    VALUES (s.staff_id, 'authenticator_reset',
            jsonb_build_object('user_id', u.id, 'email', u.email, 'reason', v_reason, 'checked', v_checked,
                               'sign_ins_ended', v_tokens, 'recovery_codes_removed', v_codes, 'companies_told', v_companies),
            left(p_ip, 64));

    RETURN QUERY SELECT u.name::text, u.email::text, v_tokens, v_codes, v_companies;
END $$;

REVOKE ALL ON FUNCTION staff_user_find(text, text), staff_reset_authenticator(text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION staff_user_find(text, text), staff_reset_authenticator(text, text, text, text, text) TO {{app_role}};
