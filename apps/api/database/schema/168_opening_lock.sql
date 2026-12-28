-- Evenbooks core schema, part 168: the opening balances are locked once, for good (26 Dec 2026).
--
-- The opening balances are what the old books said on the conversion date: the trial balance (source 'opening'),
-- the open invoices and bills (057), the customers' credits and suppliers' advances (140) and the stock on hand.
-- Once someone has checked them against the old books and locked them, the books before Evenbooks are closed for
-- good, as closing the old books at the start date is meant to be. Rules here, for every caller, the owner role
-- included:
--   1. The lock is set once, with a conversion date and the person who set it; it never changes or clears, and the
--      conversion date never changes after it. A company is never created locked.
--   2. Nothing is posted on or before the conversion date once it is locked, by any source (the opening entry, an
--      open invoice, a journal, a void dated back), and no entry dated on or before it is reversed, replaced or
--      voided.
--   3. No stock moves on or before the conversion date once it is locked.
--   4. No invoice or bill from the old books is added once it is locked, and one already there keeps its customer or
--      supplier, currency, rate, number, reference, dates and amounts, and is never voided. Payments still settle it
--      (its amount due and status move as before).
-- Correcting a mistake found later is an ordinary entry dated after the conversion date. No rule before this one
-- changes.

ALTER TABLE companies
    ADD COLUMN opening_locked_at timestamptz,
    ADD COLUMN opening_locked_by uuid REFERENCES users (id);

-- Rule 1. Setting the lock takes the exclusive period lock (002), so a posting in flight finishes first and a posting
-- that arrives during the lock waits and then sees it.
CREATE FUNCTION companies_opening_lock() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.opening_locked_at IS NOT NULL OR NEW.opening_locked_by IS NOT NULL THEN
            RAISE EXCEPTION 'A company is not created with its opening balances locked' USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF OLD.opening_locked_at IS NOT NULL THEN
        IF NEW.opening_locked_at IS DISTINCT FROM OLD.opening_locked_at OR NEW.opening_locked_by IS DISTINCT FROM OLD.opening_locked_by THEN
            RAISE EXCEPTION 'The opening balances are locked for good' USING ERRCODE = 'check_violation';
        END IF;
        IF NEW.conversion_date IS DISTINCT FROM OLD.conversion_date THEN
            RAISE EXCEPTION 'The conversion date is locked with the opening balances' USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.opening_locked_at IS NULL AND NEW.opening_locked_by IS NULL THEN
        RETURN NEW;
    END IF;
    IF NEW.opening_locked_at IS NULL OR NEW.opening_locked_by IS NULL THEN
        RAISE EXCEPTION 'The opening balances are locked with when and by whom' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.conversion_date IS NULL THEN
        RAISE EXCEPTION 'The opening balances are locked as at the conversion date: set it first' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM pg_advisory_xact_lock(ledger_period_lock_key(NEW.id));
    RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION companies_opening_lock() FROM PUBLIC;

CREATE TRIGGER companies_opening_lock BEFORE INSERT OR UPDATE ON companies
    FOR EACH ROW EXECUTE FUNCTION companies_opening_lock();

-- The conversion date of a company whose opening balances are locked; null while they are open. SECURITY DEFINER:
-- the rules below must see the company row whatever the caller's row-level security context.
CREATE FUNCTION opening_locked_until(p_company_id uuid) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
    SELECT conversion_date FROM companies WHERE id = p_company_id AND opening_locked_at IS NOT NULL
$$;

REVOKE ALL ON FUNCTION opening_locked_until(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION opening_locked_until(uuid) TO {{app_role}};

-- Rule 2. Named to fire after journal_entries_can_post (002), which takes the shared period lock first.
CREATE FUNCTION journal_entries_opening_locked() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    locked_until date;
BEGIN
    IF TG_OP = 'INSERT' THEN
        locked_until := opening_locked_until(NEW.company_id);
        IF locked_until IS NOT NULL AND NEW.entry_date <= locked_until THEN
            RAISE EXCEPTION 'The opening balances are locked as at %: nothing is posted on or before it', locked_until
                USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status THEN
        locked_until := opening_locked_until(OLD.company_id);
        IF locked_until IS NOT NULL AND OLD.entry_date <= locked_until THEN
            RAISE EXCEPTION 'The opening balances are locked as at %: an entry dated on or before it is never reversed, replaced or voided', locked_until
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION journal_entries_opening_locked() FROM PUBLIC;

CREATE TRIGGER journal_entries_opening_locked BEFORE INSERT OR UPDATE ON journal_entries
    FOR EACH ROW EXECUTE FUNCTION journal_entries_opening_locked();

-- Rule 3.
CREATE FUNCTION stock_moves_opening_locked() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    locked_until date := opening_locked_until(NEW.company_id);
BEGIN
    IF locked_until IS NOT NULL AND NEW.moved_on <= locked_until THEN
        RAISE EXCEPTION 'The opening balances are locked as at %: no stock moves on or before it', locked_until
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION stock_moves_opening_locked() FROM PUBLIC;

CREATE TRIGGER stock_moves_opening_locked BEFORE INSERT ON stock_moves
    FOR EACH ROW EXECUTE FUNCTION stock_moves_opening_locked();

-- Rule 4.
CREATE FUNCTION documents_opening_locked() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    locked_until date;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.opening THEN
            locked_until := opening_locked_until(NEW.company_id);
            IF locked_until IS NOT NULL THEN
                RAISE EXCEPTION 'The opening balances are locked as at %: no invoice or bill from the old books is added', locked_until
                    USING ERRCODE = 'check_violation';
            END IF;
        END IF;
        RETURN NEW;
    END IF;
    IF NOT OLD.opening THEN
        RETURN NEW;
    END IF;
    locked_until := opening_locked_until(OLD.company_id);
    IF locked_until IS NULL THEN
        RETURN NEW;
    END IF;
    IF (NEW.contact_id, NEW.currency, NEW.fx_rate, NEW.number, NEW.reference, NEW.issue_date, NEW.due_date, NEW.subtotal, NEW.tax_total, NEW.total)
       IS DISTINCT FROM
       (OLD.contact_id, OLD.currency, OLD.fx_rate, OLD.number, OLD.reference, OLD.issue_date, OLD.due_date, OLD.subtotal, OLD.tax_total, OLD.total) THEN
        RAISE EXCEPTION 'The opening balances are locked as at %: an invoice or bill from the old books keeps what it was brought in with', locked_until
            USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'void' AND OLD.status <> 'void' THEN
        RAISE EXCEPTION 'The opening balances are locked as at %: an invoice or bill from the old books is never voided; issue a credit note', locked_until
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION documents_opening_locked() FROM PUBLIC;

CREATE TRIGGER documents_opening_locked BEFORE INSERT OR UPDATE ON documents
    FOR EACH ROW EXECUTE FUNCTION documents_opening_locked();
