-- Evenbooks core schema, part 141: open items of journals applied, and any one settlement un-applied.
--
-- The story so far. 140 made a manual journal's line on accounts receivable or payable an open item of the customer or
-- supplier it names, but nothing could use it: a supplier paid by journal still showed the bill fully open, next to a
-- credit "not applied". And a settlement once made (a payment allocated, a credit applied) could only be undone by
-- reversing the whole payment or voiding the supplier credit.
--
-- This part adds:
--   1. open_item_applications: one row is one settlement a journal's open item takes part in. Four shapes:
--        a. a 'credit' item to an invoice or a bill: the document's amount due and the item's open amount go down;
--        b. a payment to an 'owed' item: the payment's unused part and the item's open amount go down (an owed item is
--           paid like a bill);
--        c. a 'credit' item to an 'owed' item;
--        d. a credit note or supplier credit to an 'owed' item: the credit left and the item's open amount go down.
--      (A payment to a document stays a payment allocation, 006; a credit note or supplier credit to a document stays a
--      credit application, 017.) Both things are of one company, one customer or supplier, one side (receivable with
--      invoices, credit notes and payments received; payable with bills, supplier credits and payments made) and one
--      currency; both are standing and still open; never more than either has open; applied on or after the later of
--      their two dates, and never inside closed books. The rows involved are locked in a fixed order (documents by id,
--      then items by id, then the payment), so two applications never deadlock.
--   2. An application is never removed or changed. It is un-applied once, by setting the day (reversed_on): both sides
--      get their amounts back. Not before the day it was applied, and not inside closed books.
--   3. What is open on an item moves only here: the application role no longer updates journal_open_items.amount_open
--      (140 let it), and a closing (the journal's reversal) sets it to nothing by itself.
--   4. payment_unused (023) also takes off what the payment paid of owed items, so allocations and refunds see it.
--   5. A payment with a live application to an item is not reversed: its applications are un-applied first.
--   6. Every application made and un-applied is a row of the application log (139), kind 'item_application'.
--   7. One credit application (017, 022) is un-applied on its own: 124 let a supplier credit's applications be reversed
--      only as it was voided. Now an application of a credit note or a supplier credit is reversed while both documents
--      stand (or, as before, as the supplier credit is voided): both amounts due go back up. A reversed application is
--      marked (credit_applications.reversed_at), and the rule "one application per credit and document" counts live
--      applications only, so the same pair can be applied again.
-- Nothing here posts to the ledger or changes a row already in the books.

-- Rule 1.
CREATE TABLE open_item_applications (
    id                   uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id           uuid          NOT NULL REFERENCES companies (id),
    -- The credit: exactly one.
    credit_item_id       uuid          REFERENCES journal_open_items (id),
    payment_id           uuid          REFERENCES payments (id),
    credit_document_id   uuid          REFERENCES documents (id),
    -- What it settles: exactly one.
    document_id          uuid          REFERENCES documents (id),
    owed_item_id         uuid          REFERENCES journal_open_items (id),
    amount               numeric(20,2) NOT NULL CHECK (amount > 0),   -- in the currency both share
    applied_on           date          NOT NULL,
    fx_entry_id          uuid,          -- the exchange difference posted with it, in another currency at another rate
    created_by           uuid          REFERENCES users (id),
    created_at           timestamptz   NOT NULL DEFAULT now(),
    reversed_on          date,          -- un-applied: set once
    reversed_by          uuid          REFERENCES users (id),
    reversed_at          timestamptz,
    fx_reversal_entry_id uuid,          -- the reversal of that exchange difference
    CHECK (num_nonnulls(credit_item_id, payment_id, credit_document_id) = 1),
    CHECK (num_nonnulls(document_id, owed_item_id) = 1),
    CHECK (document_id IS NULL OR credit_item_id IS NOT NULL),
    CHECK (credit_item_id IS NULL OR owed_item_id IS NULL OR credit_item_id <> owed_item_id),
    CHECK ((reversed_at IS NULL) = (reversed_on IS NULL)),
    CHECK (reversed_at IS NOT NULL OR reversed_by IS NULL),
    CHECK (reversed_on IS NULL OR reversed_on >= applied_on),
    CHECK (fx_reversal_entry_id IS NULL OR (fx_entry_id IS NOT NULL AND reversed_at IS NOT NULL)),
    FOREIGN KEY (company_id, fx_entry_id) REFERENCES journal_entries (company_id, id),
    FOREIGN KEY (company_id, fx_reversal_entry_id) REFERENCES journal_entries (company_id, id)
);
CREATE INDEX open_item_applications_credit_item ON open_item_applications (company_id, credit_item_id) WHERE credit_item_id IS NOT NULL;
CREATE INDEX open_item_applications_owed_item ON open_item_applications (company_id, owed_item_id) WHERE owed_item_id IS NOT NULL;
CREATE INDEX open_item_applications_document ON open_item_applications (company_id, document_id) WHERE document_id IS NOT NULL;
CREATE INDEX open_item_applications_payment ON open_item_applications (company_id, payment_id) WHERE payment_id IS NOT NULL;
CREATE INDEX open_item_applications_credit_document ON open_item_applications (company_id, credit_document_id) WHERE credit_document_id IS NOT NULL;

-- Rule 4. What a payment brought and has not used: less its allocations, its standing refunds and what it paid of items.
CREATE OR REPLACE FUNCTION payment_unused(p_payment_id uuid) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
    SELECT p.amount + p.withholding
         - coalesce((SELECT sum(a.amount) FROM payment_allocations a WHERE a.payment_id = p.id), 0)
         - coalesce((SELECT sum(r.amount) FROM payments r WHERE r.refunds_payment_id = p.id AND r.status = 'posted'), 0)
         - coalesce((SELECT sum(x.amount) FROM open_item_applications x WHERE x.payment_id = p.id AND x.reversed_at IS NULL), 0)
      FROM payments p WHERE p.id = p_payment_id
$$;

-- Rule 3 (140's guard, again): what is open moves only from inside the triggers below; a closing leaves nothing open.
CREATE OR REPLACE FUNCTION journal_open_items_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
BEGIN
    IF TG_OP <> 'UPDATE' THEN
        RAISE EXCEPTION 'An open item of a journal is history: never removed' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF (NEW.id, NEW.company_id, NEW.journal_entry_id, NEW.journal_line_id, NEW.contact_id, NEW.account_id, NEW.side, NEW.direction, NEW.currency,
        NEW.fx_rate, NEW.amount, NEW.base_amount, NEW.item_date, NEW.created_by, NEW.created_at)
       IS DISTINCT FROM
       (OLD.id, OLD.company_id, OLD.journal_entry_id, OLD.journal_line_id, OLD.contact_id, OLD.account_id, OLD.side, OLD.direction, OLD.currency,
        OLD.fx_rate, OLD.amount, OLD.base_amount, OLD.item_date, OLD.created_by, OLD.created_at) THEN
        RAISE EXCEPTION 'An open item keeps what its journal line says: only what is still open, its due date and its closing change'
            USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.status = 'closed' THEN
        RAISE EXCEPTION 'This open item was closed when its journal was reversed: it never changes again' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'closed' THEN
        IF OLD.amount_open <> OLD.amount THEN
            RAISE EXCEPTION 'Part of this open item is applied: un-apply it before its journal is reversed' USING ERRCODE = 'check_violation';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM journal_entries v
                        WHERE v.company_id = NEW.company_id AND v.source_type = 'reversal' AND v.source_id = NEW.journal_entry_id AND v.entry_date = NEW.closed_on) THEN
            RAISE EXCEPTION 'An open item is closed by the reversal of its journal, on the reversal''s date' USING ERRCODE = 'check_violation';
        END IF;
        NEW.amount_open := 0;
    ELSIF NEW.amount_open IS DISTINCT FROM OLD.amount_open AND pg_trigger_depth() < 2 THEN
        RAISE EXCEPTION 'What is open on an item moves only as it is applied or un-applied' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
END $$;
REVOKE UPDATE (amount_open) ON journal_open_items FROM {{app_role}};

-- Rule 1, as an application is added. SECURITY DEFINER: it moves amounts the application role cannot, and must count
-- everything already applied whatever the caller can see; every row it reads is checked to be the application's company's.
CREATE FUNCTION open_item_applications_apply() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    c_company  uuid;
    c_side     text;
    c_contact  uuid;
    c_currency text;
    c_open     numeric;
    c_date     date;
    c_ok       boolean;
    o_company  uuid;
    o_side     text;
    o_contact  uuid;
    o_currency text;
    o_open     numeric;
    o_date     date;
    o_ok       boolean;
    earliest     date;
    closed_until date;
BEGIN
    IF NEW.amount IS NULL OR NEW.amount <= 0
       OR num_nonnulls(NEW.credit_item_id, NEW.payment_id, NEW.credit_document_id) <> 1 OR num_nonnulls(NEW.document_id, NEW.owed_item_id) <> 1
       OR (NEW.document_id IS NOT NULL AND NEW.credit_item_id IS NULL) THEN
        RAISE EXCEPTION 'An application joins one credit (a journal''s open item, a payment or a credit) to one thing owed, and an invoice or bill only with a journal''s open item'
            USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.reversed_on IS NOT NULL OR NEW.reversed_at IS NOT NULL OR NEW.reversed_by IS NOT NULL OR NEW.fx_reversal_entry_id IS NOT NULL THEN
        RAISE EXCEPTION 'An application starts applied' USING ERRCODE = 'check_violation';
    END IF;

    -- A fixed order: documents by id, then items by id, then the payment.
    PERFORM 1 FROM documents WHERE id IN (NEW.credit_document_id, NEW.document_id) ORDER BY id FOR UPDATE;
    PERFORM 1 FROM journal_open_items WHERE id IN (NEW.credit_item_id, NEW.owed_item_id) ORDER BY id FOR UPDATE;
    PERFORM 1 FROM payments WHERE id = NEW.payment_id FOR UPDATE;

    IF NEW.credit_item_id IS NOT NULL THEN
        SELECT company_id, side, contact_id, trim(currency::text), amount_open, item_date, (direction = 'credit' AND status = 'open')
          INTO c_company, c_side, c_contact, c_currency, c_open, c_date, c_ok FROM journal_open_items WHERE id = NEW.credit_item_id;
    ELSIF NEW.payment_id IS NOT NULL THEN
        SELECT company_id, CASE direction WHEN 'in' THEN 'receivable' ELSE 'payable' END, contact_id, trim(currency::text), payment_date,
               (kind = 'payment' AND status = 'posted' AND contact_id IS NOT NULL)
          INTO c_company, c_side, c_contact, c_currency, c_date, c_ok FROM payments WHERE id = NEW.payment_id;
        c_open := payment_unused(NEW.payment_id);
    ELSE
        SELECT company_id, CASE type WHEN 'credit_note' THEN 'receivable' WHEN 'vendor_credit' THEN 'payable' END, contact_id, trim(currency::text),
               amount_due, issue_date, (type IN ('credit_note', 'vendor_credit') AND status IN ('posted', 'part_paid'))
          INTO c_company, c_side, c_contact, c_currency, c_open, c_date, c_ok FROM documents WHERE id = NEW.credit_document_id;
    END IF;
    IF NEW.document_id IS NOT NULL THEN
        SELECT company_id, CASE type WHEN 'invoice' THEN 'receivable' WHEN 'bill' THEN 'payable' END, contact_id, trim(currency::text),
               amount_due, issue_date, (type IN ('invoice', 'bill') AND status IN ('posted', 'part_paid'))
          INTO o_company, o_side, o_contact, o_currency, o_open, o_date, o_ok FROM documents WHERE id = NEW.document_id;
    ELSE
        SELECT company_id, side, contact_id, trim(currency::text), amount_open, item_date, (direction = 'owed' AND status = 'open')
          INTO o_company, o_side, o_contact, o_currency, o_open, o_date, o_ok FROM journal_open_items WHERE id = NEW.owed_item_id;
    END IF;

    IF c_company IS DISTINCT FROM NEW.company_id OR o_company IS DISTINCT FROM NEW.company_id THEN
        RAISE EXCEPTION 'An application and the two things it joins belong to one company' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT coalesce(c_ok, false) THEN
        RAISE EXCEPTION 'The credit applied is an open credit of a journal, a standing payment, or a posted credit note or supplier credit with credit left'
            USING ERRCODE = 'check_violation';
    END IF;
    IF NOT coalesce(o_ok, false) THEN
        RAISE EXCEPTION 'What is settled is a posted invoice or bill that still owes, or an open item of a journal that is owed'
            USING ERRCODE = 'check_violation';
    END IF;
    IF c_side IS DISTINCT FROM o_side OR c_contact IS DISTINCT FROM o_contact OR c_currency IS DISTINCT FROM o_currency THEN
        RAISE EXCEPTION 'A credit settles what the same customer or supplier owes, on the same side and in the same currency'
            USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.amount > c_open OR NEW.amount > o_open THEN
        RAISE EXCEPTION 'Applied % is more than the credit left (%) or what is still owed (%)', NEW.amount, c_open, o_open
            USING ERRCODE = 'check_violation';
    END IF;

    earliest := greatest(c_date, o_date);
    IF NEW.applied_on IS NULL THEN
        NEW.applied_on := greatest(current_date, earliest);
    ELSIF NEW.applied_on < earliest THEN
        RAISE EXCEPTION 'A credit is applied on or after its own date and the date of what it settles (%)', earliest USING ERRCODE = 'check_violation';
    END IF;
    -- With the postings (002): a close waits for an application in flight, and one that arrives during a close sees it.
    PERFORM pg_advisory_xact_lock_shared(ledger_period_lock_key(NEW.company_id));
    SELECT books_closed_until INTO closed_until FROM companies WHERE id = NEW.company_id;
    IF closed_until IS NOT NULL AND NEW.applied_on <= closed_until THEN
        RAISE EXCEPTION 'Books are closed until %; nothing is applied on %', closed_until, NEW.applied_on USING ERRCODE = 'check_violation';
    END IF;

    UPDATE documents SET amount_due = amount_due - NEW.amount, updated_at = now()
     WHERE company_id = NEW.company_id AND id IN (NEW.credit_document_id, NEW.document_id);
    UPDATE journal_open_items SET amount_open = amount_open - NEW.amount
     WHERE company_id = NEW.company_id AND id IN (NEW.credit_item_id, NEW.owed_item_id);
    NEW.created_by := coalesce(NEW.created_by, app_user_id());
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION open_item_applications_apply() FROM PUBLIC;
CREATE TRIGGER open_item_applications_apply BEFORE INSERT ON open_item_applications
    FOR EACH ROW EXECUTE FUNCTION open_item_applications_apply();

-- Rule 2: never removed; un-applied once, on a day, and both sides get their amounts back.
CREATE FUNCTION open_item_applications_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    closed_until date;
BEGIN
    IF TG_OP <> 'UPDATE' THEN
        RAISE EXCEPTION 'An application is history: un-applied, never removed' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF OLD.reversed_at IS NOT NULL THEN
        RAISE EXCEPTION 'This application was un-applied: it never changes again' USING ERRCODE = 'check_violation';
    END IF;
    IF (to_jsonb(NEW) - 'reversed_on' - 'reversed_by' - 'reversed_at' - 'fx_reversal_entry_id')
       <> (to_jsonb(OLD) - 'reversed_on' - 'reversed_by' - 'reversed_at' - 'fx_reversal_entry_id') THEN
        RAISE EXCEPTION 'An application does not change: un-apply it and apply again' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.reversed_on IS NULL THEN
        RAISE EXCEPTION 'An application is un-applied on a day' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.reversed_on < OLD.applied_on THEN
        RAISE EXCEPTION 'An application is un-applied on or after the day it was applied (%)', OLD.applied_on USING ERRCODE = 'check_violation';
    END IF;
    PERFORM pg_advisory_xact_lock_shared(ledger_period_lock_key(OLD.company_id));
    SELECT books_closed_until INTO closed_until FROM companies WHERE id = OLD.company_id;
    IF closed_until IS NOT NULL AND NEW.reversed_on <= closed_until THEN
        RAISE EXCEPTION 'Books are closed until %; nothing is un-applied on %', closed_until, NEW.reversed_on USING ERRCODE = 'check_violation';
    END IF;
    NEW.reversed_at := now();
    NEW.reversed_by := coalesce(NEW.reversed_by, app_user_id());

    -- The order they were locked in when it was applied.
    PERFORM 1 FROM documents WHERE id IN (OLD.credit_document_id, OLD.document_id) ORDER BY id FOR UPDATE;
    PERFORM 1 FROM journal_open_items WHERE id IN (OLD.credit_item_id, OLD.owed_item_id) ORDER BY id FOR UPDATE;
    PERFORM 1 FROM payments WHERE id = OLD.payment_id FOR UPDATE;
    IF EXISTS (SELECT 1 FROM documents WHERE id IN (OLD.credit_document_id, OLD.document_id) AND status NOT IN ('posted', 'part_paid', 'paid'))
       OR EXISTS (SELECT 1 FROM journal_open_items WHERE id IN (OLD.credit_item_id, OLD.owed_item_id) AND status <> 'open')
       OR EXISTS (SELECT 1 FROM payments WHERE id = OLD.payment_id AND status <> 'posted') THEN
        RAISE EXCEPTION 'An application is un-applied while both things it joins stand' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE documents SET amount_due = amount_due + OLD.amount, updated_at = now()
     WHERE company_id = OLD.company_id AND id IN (OLD.credit_document_id, OLD.document_id);
    UPDATE journal_open_items SET amount_open = amount_open + OLD.amount
     WHERE company_id = OLD.company_id AND id IN (OLD.credit_item_id, OLD.owed_item_id);
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION open_item_applications_guard() FROM PUBLIC;
CREATE TRIGGER open_item_applications_guard BEFORE UPDATE OR DELETE ON open_item_applications
    FOR EACH ROW EXECUTE FUNCTION open_item_applications_guard();
CREATE TRIGGER open_item_applications_not_emptied BEFORE TRUNCATE ON open_item_applications
    FOR EACH STATEMENT EXECUTE FUNCTION open_item_applications_guard();

-- Rule 5.
CREATE FUNCTION payments_item_applications_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
BEGIN
    IF NEW.status <> 'posted' AND OLD.status = 'posted'
       AND EXISTS (SELECT 1 FROM open_item_applications x WHERE x.company_id = NEW.company_id AND x.payment_id = NEW.id AND x.reversed_at IS NULL) THEN
        RAISE EXCEPTION 'This payment pays an open item of a journal: un-apply it first' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION payments_item_applications_guard() FROM PUBLIC;
CREATE TRIGGER payments_item_applications_guard BEFORE UPDATE OF status ON payments
    FOR EACH ROW EXECUTE FUNCTION payments_item_applications_guard();

-- Rule 6: the log (139) takes a third kind. A row names the application and whichever of the payment, the credit, the
-- document and the two items it joins; item to item, and payment or credit to item, name no document.
ALTER TABLE application_log DROP CONSTRAINT application_log_kind_check;
ALTER TABLE application_log ADD CONSTRAINT application_log_kind_check CHECK (kind IN ('payment_allocation', 'credit_application', 'item_application'));
ALTER TABLE application_log ALTER COLUMN document_id DROP NOT NULL;
ALTER TABLE application_log
    ADD COLUMN item_application_id uuid REFERENCES open_item_applications (id),
    ADD COLUMN credit_item_id      uuid REFERENCES journal_open_items (id),
    ADD COLUMN owed_item_id        uuid REFERENCES journal_open_items (id),
    ADD CONSTRAINT application_log_item_application CHECK ((kind = 'item_application') = (item_application_id IS NOT NULL)),
    ADD CONSTRAINT application_log_items_only_there CHECK (kind = 'item_application' OR (credit_item_id IS NULL AND owed_item_id IS NULL)),
    ADD CONSTRAINT application_log_names_its_document CHECK (kind = 'item_application' OR document_id IS NOT NULL),
    ADD CONSTRAINT application_log_item_application_once UNIQUE (item_application_id, event);
CREATE INDEX application_log_credit_item ON application_log (company_id, credit_item_id) WHERE credit_item_id IS NOT NULL;
CREATE INDEX application_log_owed_item ON application_log (company_id, owed_item_id) WHERE owed_item_id IS NOT NULL;

CREATE FUNCTION open_item_applications_logged() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO application_log (company_id, kind, event, item_application_id, payment_id, credit_id, document_id, credit_item_id, owed_item_id, amount, event_on, recorded_by)
        VALUES (NEW.company_id, 'item_application', 'applied', NEW.id, NEW.payment_id, NEW.credit_document_id, NEW.document_id, NEW.credit_item_id, NEW.owed_item_id,
                NEW.amount, NEW.applied_on, coalesce(NEW.created_by, app_user_id()));
    ELSIF OLD.reversed_at IS NULL AND NEW.reversed_at IS NOT NULL THEN
        INSERT INTO application_log (company_id, kind, event, item_application_id, payment_id, credit_id, document_id, credit_item_id, owed_item_id, amount, event_on, recorded_by)
        VALUES (NEW.company_id, 'item_application', 'removed', NEW.id, NEW.payment_id, NEW.credit_document_id, NEW.document_id, NEW.credit_item_id, NEW.owed_item_id,
                -NEW.amount, NEW.reversed_on, coalesce(NEW.reversed_by, app_user_id()));
    END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION open_item_applications_logged() FROM PUBLIC;
CREATE TRIGGER open_item_applications_logged AFTER INSERT OR UPDATE ON open_item_applications
    FOR EACH ROW EXECUTE FUNCTION open_item_applications_logged();

ALTER TABLE open_item_applications ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON open_item_applications
    USING (company_id = (SELECT app_company_id())) WITH CHECK (company_id = (SELECT app_company_id()));
-- The application adds an application and un-applies it; nothing else.
REVOKE ALL ON open_item_applications FROM {{app_role}};
GRANT SELECT, INSERT ON open_item_applications TO {{app_role}};
GRANT UPDATE (reversed_on, reversed_by, fx_reversal_entry_id) ON open_item_applications TO {{app_role}};

-- Rule 7. A reversed application is marked, and one credit has one live application per document.
ALTER TABLE credit_applications ADD COLUMN reversed_at timestamptz;
UPDATE credit_applications ca SET reversed_at = r.reversed_at FROM credit_application_reversals r WHERE r.application_id = ca.id;
ALTER TABLE credit_applications DROP CONSTRAINT credit_applications_credit_note_id_invoice_id_key;
CREATE UNIQUE INDEX credit_applications_live_pair ON credit_applications (credit_note_id, invoice_id) WHERE reversed_at IS NULL;

CREATE FUNCTION credit_applications_start_live() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.reversed_at := NULL;   -- set only by its reversal
    RETURN NEW;
END $$;
CREATE TRIGGER credit_applications_start_live BEFORE INSERT ON credit_applications
    FOR EACH ROW EXECUTE FUNCTION credit_applications_start_live();

-- 124's rules 1 and 2, wider: the application of a credit note or a supplier credit, while both documents stand.
-- SECURITY DEFINER: it marks the application, which the application role never changes; the application is checked to
-- be the reversal's company's, and the reversal's company is the caller's by its row-level security.
CREATE OR REPLACE FUNCTION credit_application_reversals_apply() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    ca record;
BEGIN
    SELECT company_id, credit_note_id, invoice_id, amount, reversed_at INTO ca FROM credit_applications WHERE id = NEW.application_id;
    IF NOT FOUND OR ca.company_id IS DISTINCT FROM NEW.company_id OR NEW.company_id IS DISTINCT FROM app_company_id() THEN
        RAISE EXCEPTION 'A reversal is of a credit application of the same company' USING ERRCODE = 'check_violation';
    END IF;
    IF ca.reversed_at IS NOT NULL THEN
        RAISE EXCEPTION 'This credit application is already reversed' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM 1 FROM documents WHERE id IN (ca.credit_note_id, ca.invoice_id) ORDER BY id FOR UPDATE;
    IF (SELECT count(*) FROM documents WHERE company_id = NEW.company_id AND id IN (ca.credit_note_id, ca.invoice_id)
           AND status IN ('posted', 'part_paid', 'paid')) <> 2 THEN
        RAISE EXCEPTION 'A credit application is reversed while the credit and the document it settles are both posted' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE documents SET amount_due = amount_due + ca.amount, updated_at = now()
     WHERE company_id = NEW.company_id AND id IN (ca.credit_note_id, ca.invoice_id);
    UPDATE credit_applications SET reversed_at = coalesce(NEW.reversed_at, now()) WHERE id = NEW.application_id;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION credit_application_reversals_apply() FROM PUBLIC;

-- 124's rule 3, wider: by the end of the transaction the credit is void (voided, as before), or the credit and the
-- document both still stand (one application un-applied on its own).
CREATE OR REPLACE FUNCTION credit_application_reversals_with_void() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM credit_applications ca
                     JOIN documents c ON c.id = ca.credit_note_id
                     JOIN documents t ON t.id = ca.invoice_id
                    WHERE ca.id = NEW.application_id AND c.company_id = NEW.company_id
                      AND (c.status = 'void' OR (c.status IN ('posted', 'part_paid', 'paid') AND t.status IN ('posted', 'part_paid', 'paid')))) THEN
        RAISE EXCEPTION 'A credit application is reversed while both documents stand, or as its supplier credit is voided' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END $$;
