-- Evenbooks core schema, part 135: a sub-account follows its main account: its kind, and where it may sit.
--
-- The story so far. 031 keeps a sub-account in its main account's type (and at most four levels deep, counting the
-- accounts above it); 129 in its currency; 133 and 134 in its kind when the main account is a bank, wallet or cash
-- account. Every other kind was free, so a chart could hold "Computers" as a prepayment under "Property and equipment":
-- the balance sheet showed it with the fixed assets (it groups by the top main account) while the asset register, the
-- bills and every other list went by its own kind and left it out. Sub-accounts under the accounts the posting code and
-- the reports read as one account (receivables, payables, stock, tax, undeposited funds) were left out of ageing, tax
-- returns and stock valuation. And moving an account with sub-accounts counted only the accounts above it, so a move
-- could make a fifth level.
--
-- The owner's decisions (7 December 2026): a sub-account always takes its main account's kind, with no choice; the
-- ones already out of line are put right automatically, each with an audit record; no new sub-accounts under those
-- control accounts, the ones already there stay and are shown to the user.
--
-- What changes:
--   1. When the main account has a kind, a sub-account's kind is that kind, when it is added, moved or given a kind.
--      Under a General main account (no kind) the kind is free, never a bank, wallet or cash kind (133). Bank, wallet
--      and cash main accounts stay 133's and 134's rule.
--   2. When a main account's kind changes, its sub-accounts take the new kind in the same statement, each written to the
--      audit log (by the user making the change, or the system). The change is refused when one of them cannot
--      follow: a system account, a bank, wallet or cash account, one of a kind kept by its documents (receivable,
--      payable, inventory), or, when the kind is chosen freely (at the top of the chart, under a General account, or by
--      a move), one that has entries made as another kind: those entries keep their meaning (026).
--   3. 026's lock (replaced again, as in 134): the type and currency of an account with entries stay. Its kind may
--      change only to the kind of the main account it sits under, never for a system account, and either
--        - from no kind (General), where it is or by a move (134 allowed this for bank, wallet and cash; now for any
--          kind but those kept by their documents), or
--        - from another kind, only where it already sits: it comes into line with the account it was always under.
--          Never from or to a bank, wallet or cash kind or a kind kept by its documents.
--      So an account's entries are never re-labelled by moving it, or by moving or changing the account above it.
--   4. No new sub-account, added or moved, under an account the code reads by its single id (the control accounts
--      listed below). The ones already there stay; the chart lists them under Needs attention.
--   5. A move counts the moved account's own sub-accounts too: a branch never goes deeper than four levels.
-- Then, once, accounts_align_kinds() puts the chart in line, top down: every sub-account under a main account with a
-- kind takes that kind, entries or not, one audit row each, by the system. It never gives an account a kind kept by
-- its documents (receivable, payable, inventory) or an equity system kind (retained earnings, opening balance), and
-- leaves bank, wallet and cash main accounts to 133 and 134. One that cannot follow (a system account, a bank, wallet
-- or cash account, a kept kind, or one with sub-accounts that cannot) stays as it is and is listed under Needs
-- attention. The function is the owner's: the application role cannot run it.

CREATE OR REPLACE FUNCTION accounts_keep_meaning() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    held constant text[] := ARRAY['bank', 'mobile_money', 'cash', 'receivable', 'payable', 'inventory'];
    kept constant text[] := ARRAY['receivable', 'payable', 'inventory'];
BEGIN
    IF (NEW.type, NEW.subtype, NEW.currency) IS DISTINCT FROM (OLD.type, OLD.subtype, OLD.currency)
       AND EXISTS (SELECT 1 FROM journal_lines WHERE company_id = OLD.company_id AND account_id = OLD.id) THEN
        -- The exceptions (134, 135): the kind of the main account it sits under, type and currency unchanged.
        IF NEW.type = OLD.type AND NEW.currency IS NOT DISTINCT FROM OLD.currency
           AND OLD.system_key IS NULL AND NEW.system_key IS NULL
           AND NEW.parent_id IS NOT NULL AND NEW.subtype IS NOT NULL
           AND EXISTS (SELECT 1 FROM accounts parent
                        WHERE parent.id = NEW.parent_id AND parent.company_id = NEW.company_id
                          AND parent.subtype = NEW.subtype)
           AND ((OLD.subtype IS NULL AND NOT NEW.subtype = ANY (kept))
                OR (NEW.parent_id IS NOT DISTINCT FROM OLD.parent_id
                    AND NOT OLD.subtype = ANY (held) AND NOT NEW.subtype = ANY (held))) THEN
            RETURN NEW;
        END IF;
        RAISE EXCEPTION 'Account % has entries: its type, kind and currency stay. Open a new account instead.', OLD.code
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

CREATE FUNCTION accounts_kind_follows_parent() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    parent record;
    blocker record;
    money constant text[] := ARRAY['bank', 'mobile_money', 'cash'];
    held constant text[] := ARRAY['bank', 'mobile_money', 'cash', 'receivable', 'payable', 'inventory'];
    control constant text[] := ARRAY['accounts_receivable', 'accounts_payable', 'inventory', 'grni', 'vat_payable',
        'vat_receivable', 'withholding_payable', 'withholding_receivable', 'tot_payable', 'undeposited_funds',
        'retained_earnings', 'opening_balance_equity', 'currency_transit', 'retention_receivable'];
    moved boolean := true;
    in_line boolean := false;
    depth int := 1;
    height int;
    cursor_id uuid;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        moved := NEW.parent_id IS DISTINCT FROM OLD.parent_id;
    END IF;
    IF NEW.parent_id IS NOT NULL THEN
        SELECT code, subtype, system_key INTO parent FROM accounts WHERE id = NEW.parent_id AND company_id = NEW.company_id;
        IF FOUND THEN
            IF moved AND parent.system_key = ANY (control) THEN
                RAISE EXCEPTION 'Account % is read as one account by invoices, bills, tax or stock: no sub-account goes under it', parent.code
                    USING ERRCODE = 'check_violation';
            END IF;
            IF parent.subtype IS NOT NULL AND NOT parent.subtype = ANY (money) AND NEW.subtype IS DISTINCT FROM parent.subtype THEN
                RAISE EXCEPTION 'A sub-account takes the kind of the account it sits under (% is %, this one %)',
                    parent.code, parent.subtype, coalesce(NEW.subtype, 'no kind') USING ERRCODE = 'check_violation';
            END IF;
            -- Where it already sits, under a main account with a kind: it comes into line, and so does all below it.
            in_line := parent.subtype IS NOT NULL AND NOT moved;
            IF moved AND TG_OP = 'UPDATE' THEN
                cursor_id := NEW.parent_id;
                WHILE cursor_id IS NOT NULL AND depth <= 10 LOOP
                    depth := depth + 1;
                    SELECT a.parent_id INTO cursor_id FROM accounts a WHERE a.id = cursor_id AND a.company_id = NEW.company_id;
                END LOOP;
                WITH RECURSIVE below (id, n) AS (
                    SELECT a.id, 1 FROM accounts a WHERE a.company_id = NEW.company_id AND a.parent_id = NEW.id
                    UNION ALL
                    SELECT a.id, b.n + 1 FROM accounts a JOIN below b ON a.parent_id = b.id
                     WHERE a.company_id = NEW.company_id AND b.n < 10)
                SELECT coalesce(max(n), 0) INTO height FROM below;
                IF depth + height > 4 THEN
                    RAISE EXCEPTION 'Account % and its sub-accounts would go % levels deep there: accounts go at most four levels deep', NEW.code, depth + height
                        USING ERRCODE = 'check_violation';
                END IF;
            END IF;
        END IF;
    END IF;

    -- A new kind: every account below takes it (accounts_kind_carries_down), unless one cannot.
    IF TG_OP = 'UPDATE' AND NEW.subtype IS NOT NULL AND NEW.subtype IS DISTINCT FROM OLD.subtype THEN
        WITH RECURSIVE tree (id, n) AS (
            SELECT a.id, 1 FROM accounts a WHERE a.company_id = NEW.company_id AND a.parent_id = NEW.id
            UNION ALL
            SELECT a.id, t.n + 1 FROM accounts a JOIN tree t ON a.parent_id = t.id
             WHERE a.company_id = NEW.company_id AND t.n < 10)
        SELECT a.code,
               CASE WHEN a.system_key IS NOT NULL THEN 'it is a system account'
                    WHEN a.subtype = ANY (money) THEN 'it is a bank, wallet or cash account'
                    WHEN a.subtype = ANY (held) THEN 'it is kept by its documents'
                    ELSE 'it has entries as ' || replace(a.subtype, '_', ' ') END AS why
          INTO blocker
          FROM tree JOIN accounts a ON a.id = tree.id AND a.company_id = NEW.company_id
         WHERE a.subtype IS DISTINCT FROM NEW.subtype
           AND (a.system_key IS NOT NULL OR a.subtype = ANY (held)
                OR (NOT in_line AND a.subtype IS NOT NULL
                    AND EXISTS (SELECT 1 FROM journal_lines jl WHERE jl.company_id = a.company_id AND jl.account_id = a.id)))
         ORDER BY a.code
         LIMIT 1;
        IF FOUND THEN
            RAISE EXCEPTION 'Sub-account % cannot take the kind % of account %: %. Move it first', blocker.code,
                replace(NEW.subtype, '_', ' '), NEW.code, blocker.why USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER accounts_kind_follows_parent BEFORE INSERT OR UPDATE OF parent_id, subtype ON accounts
    FOR EACH ROW EXECUTE FUNCTION accounts_kind_follows_parent();

-- The sub-accounts of an account whose kind changed take it, one level at a time (each one's own change carries on
-- down), with an audit row each.
CREATE FUNCTION accounts_kind_carries_down() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    r record;
    actor uuid;
BEGIN
    IF NEW.subtype IS NULL OR NEW.subtype IS NOT DISTINCT FROM OLD.subtype THEN
        RETURN NULL;
    END IF;
    SELECT id INTO actor FROM users WHERE id = app_user_id();
    FOR r IN SELECT id, subtype FROM accounts
              WHERE company_id = NEW.company_id AND parent_id = NEW.id AND subtype IS DISTINCT FROM NEW.subtype
              ORDER BY code
    LOOP
        UPDATE accounts SET subtype = NEW.subtype WHERE id = r.id AND company_id = NEW.company_id;
        INSERT INTO audit_log (company_id, user_id, actor_type, action, subject_type, subject_id, before, after, reason)
        VALUES (NEW.company_id, actor, CASE WHEN actor IS NULL THEN 'system' ELSE 'user' END, 'updated', 'account', r.id,
                jsonb_build_object('kind', r.subtype), jsonb_build_object('kind', NEW.subtype),
                'A sub-account takes the kind of its main account, ' || NEW.code);
    END LOOP;
    RETURN NULL;
END $$;

CREATE TRIGGER accounts_kind_carries_down AFTER UPDATE OF subtype ON accounts
    FOR EACH ROW EXECUTE FUNCTION accounts_kind_carries_down();

-- Puts every company's chart in line, top down; returns how many accounts it changed directly (the ones below them
-- follow through accounts_kind_carries_down, with their own audit rows).
CREATE FUNCTION accounts_align_kinds() RETURNS int
LANGUAGE plpgsql SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    r record;
    changed int;
    total int := 0;
BEGIN
    LOOP
        changed := 0;
        FOR r IN
            WITH RECURSIVE tier (id, n) AS (
                SELECT id, 0 FROM accounts WHERE parent_id IS NULL
                UNION ALL
                SELECT a.id, t.n + 1 FROM accounts a JOIN tier t ON a.parent_id = t.id WHERE t.n < 10)
            SELECT child.id, child.company_id, child.subtype AS was, parent.subtype AS kind
              FROM accounts child
              JOIN accounts parent ON parent.id = child.parent_id AND parent.company_id = child.company_id
              JOIN tier ON tier.id = child.id
             WHERE parent.subtype IS NOT NULL
               AND NOT parent.subtype = ANY (ARRAY['bank', 'mobile_money', 'cash', 'receivable', 'payable', 'inventory',
                                                   'retained_earnings', 'opening_balance'])
               AND child.subtype IS DISTINCT FROM parent.subtype
               AND child.system_key IS NULL
               AND (child.subtype IS NULL OR NOT child.subtype = ANY (ARRAY['bank', 'mobile_money', 'cash', 'receivable', 'payable', 'inventory']))
             ORDER BY tier.n, child.company_id, child.code
        LOOP
            BEGIN
                -- Skipped when an account above it already carried a kind down to it in this pass.
                UPDATE accounts SET subtype = r.kind
                 WHERE id = r.id AND company_id = r.company_id AND subtype IS NOT DISTINCT FROM r.was;
                IF FOUND THEN
                    INSERT INTO audit_log (company_id, user_id, actor_type, action, subject_type, subject_id, before, after, reason)
                    VALUES (r.company_id, NULL, 'system', 'updated', 'account', r.id,
                            jsonb_build_object('kind', r.was), jsonb_build_object('kind', r.kind),
                            'A sub-account takes the kind of the main account it sits under');
                    changed := changed + 1;
                END IF;
            EXCEPTION WHEN check_violation THEN
                NULL;   -- it cannot follow: left as it is, and listed under Needs attention
            END;
        END LOOP;
        total := total + changed;
        EXIT WHEN changed = 0;
    END LOOP;
    RETURN total;
END $$;

REVOKE ALL ON FUNCTION accounts_kind_follows_parent() FROM PUBLIC;
REVOKE ALL ON FUNCTION accounts_kind_carries_down() FROM PUBLIC;
REVOKE ALL ON FUNCTION accounts_align_kinds() FROM PUBLIC;

SELECT accounts_align_kinds();
