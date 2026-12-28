-- Evenbooks core schema, part 175: each part that settles a document keeps what it moved in the company's currency
-- (27 Dec 2026).
--
-- A document in another currency sits on its control account at what it posted, in the company's currency. Each part
-- that settled it (a payment's allocation, a credit applied, a journal's item applied, a bad debt written off) took off
-- the part at the document's rate, rounded to the cent, so a document settled in parts could be paid in full and still
-- leave a cent or two on the ledger: the aged reports and the trial balance disagreed by it. Now the part that leaves
-- nothing due moves exactly what the ledger still holds for the document (the cent of rounding goes to exchange gain or
-- loss), every part keeps what it moved, and taking a part back moves exactly that back. Rules:
--   1. What a part moved, in the company's currency: payment_allocations.base_amount, open_item_applications.base_amount
--      (the document's side: only an application with a document on it keeps one), invoice_write_offs.base_amount, and
--      credit_applications.owed_base (the invoice's or bill's side) with credit_base (the credit's side), both or
--      neither. Never below zero. A part made before this keeps none, and reads as the part at its document's rate,
--      which is what it moved.
--   2. An allocation removed is deleted, so the application log (139) keeps what it moved with it: + when applied,
--      - when removed. Only an allocation's log row carries one.
--   3. A credit applied across two amounts in the company's currency books its exchange difference (169, rule 1), now
--      read from what each side moved: when the credit's side and the document's differ by a cent or more it names
--      its entry, otherwise none. Kept none, a side is the amount at its document's rate, as before.
--   4. What a part moved never changes. The application role cannot change it on an allocation (016), a credit
--      application (169 grants fx_entry_id alone) or an open item's application (141 compares the whole row); a
--      write-off, which it may mark reversed (078), keeps its own as made.
-- No row already in the books changes here.

-- Rule 1.
ALTER TABLE payment_allocations ADD COLUMN base_amount numeric(20,2),
    ADD CONSTRAINT payment_allocations_base_amount CHECK (base_amount IS NULL OR base_amount >= 0);
ALTER TABLE credit_applications ADD COLUMN owed_base numeric(20,2), ADD COLUMN credit_base numeric(20,2),
    ADD CONSTRAINT credit_applications_bases CHECK ((owed_base IS NULL) = (credit_base IS NULL) AND (owed_base IS NULL OR (owed_base >= 0 AND credit_base >= 0)));
ALTER TABLE open_item_applications ADD COLUMN base_amount numeric(20,2),
    ADD CONSTRAINT open_item_applications_base_amount CHECK (base_amount IS NULL OR (base_amount >= 0 AND (document_id IS NOT NULL OR credit_document_id IS NOT NULL)));
ALTER TABLE invoice_write_offs ADD COLUMN base_amount numeric(20,2),
    ADD CONSTRAINT invoice_write_offs_base_amount CHECK (base_amount IS NULL OR base_amount >= 0);

-- Rule 2.
ALTER TABLE application_log ADD COLUMN base_amount numeric(20,2),   -- a payment allocation's: + applied, - removed
    ADD CONSTRAINT application_log_base_amount CHECK (base_amount IS NULL OR (kind = 'payment_allocation'
        AND ((event = 'applied' AND base_amount >= 0) OR (event = 'removed' AND base_amount <= 0))));

-- 139's writer, now with what the allocation moved.
CREATE OR REPLACE FUNCTION payment_allocations_logged() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    removed date;
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO application_log (company_id, kind, event, allocation_id, payment_id, document_id, amount, base_amount, event_on, recorded_by)
        VALUES (NEW.company_id, 'payment_allocation', 'applied', NEW.id, NEW.payment_id, NEW.document_id, NEW.amount, NEW.base_amount, NEW.applied_on, app_user_id());
        RETURN NULL;
    END IF;
    removed := nullif(current_setting('ledgerly.removed_on', true), '')::date;
    IF removed IS NULL THEN
        SELECT min(v.entry_date) INTO removed
          FROM payments p JOIN journal_entries v ON v.company_id = p.company_id AND v.source_type = 'reversal' AND v.source_id = p.journal_entry_id
         WHERE p.id = OLD.payment_id AND p.company_id = OLD.company_id;
    END IF;
    INSERT INTO application_log (company_id, kind, event, allocation_id, payment_id, document_id, amount, base_amount, event_on, recorded_by)
    VALUES (OLD.company_id, 'payment_allocation', 'removed', OLD.id, OLD.payment_id, OLD.document_id, -OLD.amount, -OLD.base_amount,
            coalesce(removed, current_date), app_user_id());
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION payment_allocations_logged() FROM PUBLIC;

-- Rule 3: 169's rule, reading what each side moved. SECURITY DEFINER as before: it reads the two documents, the
-- company's currency and the entry whatever the caller's row-level security context; all of them the application's own
-- company's.
CREATE OR REPLACE FUNCTION credit_applications_fx() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    base     text;
    credit   record;
    owed     record;
    entry    record;
    on_owed  numeric;
    on_credit numeric;
    needed   boolean;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.fx_entry_id IS NOT DISTINCT FROM OLD.fx_entry_id THEN
            RETURN NEW;   -- the reversal marking it (141): not this rule's
        END IF;
        IF OLD.fx_entry_id IS NOT NULL THEN
            RAISE EXCEPTION 'A credit application names its exchange difference once' USING ERRCODE = 'check_violation';
        END IF;
        IF OLD.reversed_at IS NOT NULL OR NEW.reversed_at IS NOT NULL THEN
            RAISE EXCEPTION 'The exchange difference of a credit application is posted while the application stands' USING ERRCODE = 'check_violation';
        END IF;
        IF (NEW.company_id, NEW.credit_note_id, NEW.invoice_id, NEW.amount, NEW.applied_on, NEW.created_by, NEW.created_at, NEW.owed_base, NEW.credit_base)
           IS DISTINCT FROM (OLD.company_id, OLD.credit_note_id, OLD.invoice_id, OLD.amount, OLD.applied_on, OLD.created_by, OLD.created_at, OLD.owed_base, OLD.credit_base) THEN
            RAISE EXCEPTION 'Naming its exchange difference changes nothing else of a credit application' USING ERRCODE = 'check_violation';
        END IF;
    END IF;

    SELECT base_currency INTO base FROM companies WHERE id = NEW.company_id;
    SELECT currency, fx_rate INTO credit FROM documents WHERE id = NEW.credit_note_id AND company_id = NEW.company_id;
    SELECT currency, fx_rate INTO owed FROM documents WHERE id = NEW.invoice_id AND company_id = NEW.company_id;
    -- What each side moved: as kept, or, kept none, the amount at that side's rate.
    on_credit := coalesce(NEW.credit_base, round(NEW.amount * credit.fx_rate, 2));
    on_owed := coalesce(NEW.owed_base, round(NEW.amount * owed.fx_rate, 2));
    needed := credit.currency IS DISTINCT FROM base AND on_credit <> on_owed;

    IF NEW.fx_entry_id IS NULL THEN
        IF needed THEN
            RAISE EXCEPTION 'A credit in % moving % in % off the credit and % off what it settles is applied with its exchange difference',
                credit.currency, on_credit, base, on_owed USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF NOT needed THEN
        RAISE EXCEPTION 'This credit application has no exchange difference to name: the same amount in % on both sides', base
            USING ERRCODE = 'check_violation';
    END IF;
    SELECT source_type, source_id, status INTO entry FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.fx_entry_id;
    IF NOT FOUND OR entry.source_type <> 'credit_application' OR entry.source_id IS DISTINCT FROM NEW.id OR entry.status <> 'posted' THEN
        RAISE EXCEPTION 'A credit application names the exchange difference posted for it' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION credit_applications_fx() FROM PUBLIC;

-- Rule 4, for a write-off.
CREATE FUNCTION invoice_write_offs_base_kept() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.base_amount IS DISTINCT FROM OLD.base_amount THEN
        RAISE EXCEPTION 'A write-off keeps what it moved in the company''s currency as made' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER invoice_write_offs_base_kept BEFORE UPDATE ON invoice_write_offs
    FOR EACH ROW EXECUTE FUNCTION invoice_write_offs_base_kept();
