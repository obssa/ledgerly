-- Evenbooks core schema, part 134: a sub-account of a bank, wallet or cash account is one of its kind, with entries
-- or without.
--
-- The story so far. 026 keeps the type, kind and currency of an account that has entries, because changing them would
-- rewrite what every past entry meant. 133 made a sub-account of a bank, wallet or cash account take that kind, and
-- turned the ones already in the chart, but left those with entries alone because of 026. So a company that kept each
-- of its bank accounts as an ordinary sub-account of "Bank accounts" (11001 under 1100, with a balance and a year of
-- entries) still had them under the bank and missing from every place money is paid from or into.
--
-- The owner's decision (7 December 2026): an account under a bank account follows the bank's kind, entries or not. An
-- account with no kind of its own (General) says nothing about what its entries meant beyond "an asset"; under a bank
-- account it was money in the bank all along, so giving it the kind says what it already was.
--
-- What changes, and only this:
--   - 026's rule gets one exception. An account with entries may go from no kind to the kind of the bank, wallet or
--     cash account it sits under (same company), when its type and currency stay as they are and it is not a system
--     account.
--   - Everything else in 026 stays. A kind with a meaning (fixed asset, prepayment ...) stays once there are entries;
--     so do the type and the currency; a money account with entries never goes back to no kind or to another kind;
--     an account that is not under a money account never becomes one once it has entries.
--   - 133's rules are untouched: the kind must be the parent's, and a money account with sub-accounts keeps its kind.
-- Sub-accounts with no kind already under a money account take its kind now, a level at a time, those with entries
-- included. Each one is written to its company's audit log as a change by the system (no user), with the reason.

CREATE OR REPLACE FUNCTION accounts_keep_meaning() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
BEGIN
    IF (NEW.type, NEW.subtype, NEW.currency) IS DISTINCT FROM (OLD.type, OLD.subtype, OLD.currency)
       AND EXISTS (SELECT 1 FROM journal_lines WHERE company_id = OLD.company_id AND account_id = OLD.id) THEN
        -- The one exception (134): no kind yet, under a bank, wallet or cash account, taking that account's kind.
        IF NEW.type = OLD.type AND NEW.currency IS NOT DISTINCT FROM OLD.currency
           AND OLD.subtype IS NULL AND OLD.system_key IS NULL AND NEW.system_key IS NULL
           AND NEW.parent_id IS NOT NULL AND NEW.subtype IN ('bank', 'mobile_money', 'cash')
           AND EXISTS (SELECT 1 FROM accounts parent
                        WHERE parent.id = NEW.parent_id AND parent.company_id = NEW.company_id
                          AND parent.subtype = NEW.subtype) THEN
            RETURN NEW;
        END IF;
        RAISE EXCEPTION 'Account % has entries: its type, kind and currency stay. Open a new account instead.', OLD.code
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

DO $$
DECLARE
    changed int;
    r record;
BEGIN
    LOOP   -- a level at a time, so a sub-account's own sub-accounts follow it
        changed := 0;
        FOR r IN
            UPDATE accounts child SET subtype = parent.subtype
              FROM accounts parent
             WHERE parent.id = child.parent_id AND parent.company_id = child.company_id
               AND parent.subtype IN ('bank', 'mobile_money', 'cash')
               AND child.type = parent.type AND child.system_key IS NULL
               AND child.subtype IS NULL
            RETURNING child.id, child.company_id, child.subtype
        LOOP
            INSERT INTO audit_log (company_id, user_id, actor_type, action, subject_type, subject_id, before, after, reason)
            VALUES (r.company_id, NULL, 'system', 'updated', 'account', r.id,
                    jsonb_build_object('kind', NULL), jsonb_build_object('kind', r.subtype),
                    'A sub-account of a bank, wallet or cash account is one of its kind, with entries or without');
            changed := changed + 1;
        END LOOP;
        EXIT WHEN changed = 0;
    END LOOP;
END $$;
