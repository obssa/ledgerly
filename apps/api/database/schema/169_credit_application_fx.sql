-- Evenbooks core schema, part 169: a credit applied across two rates books its exchange difference (27 Dec 2026).
--
-- A credit note (or a supplier credit) and the invoice (or bill) it settles may be in another currency at two rates.
-- Each sits on the receivable (payable) account at its own rate. Applying one to the other took the same amount off
-- both in that currency and nothing in the company's currency, so the ledger kept the gap between the two rates while
-- the open items showed nothing: the aged report and the trial balance disagreed by it. A payment applied later and a
-- journal's open item already book theirs (ExchangeDifference, 141). Rules, for the application role:
--   1. A credit application names the exchange difference posted with it (fx_entry_id): an entry of the same company,
--      made for it (source 'credit_application', the application's own id), standing. In another currency, when the
--      amount at the credit's rate and at the document's rate differ by a cent or more, it must name one; otherwise
--      there is nothing to name.
--   2. One made before this part names none. Its difference is posted later, once, while it stands: fx_entry_id goes
--      from nothing to that entry (the only column the application role may change), and nothing else of it changes.
--   3. The reversal of an application that names one names the reversal of that entry (fx_reversal_entry_id); the
--      reversal of one that names none names nothing.
-- No row already in the books changes here.

ALTER TABLE credit_applications ADD COLUMN fx_entry_id uuid;
ALTER TABLE credit_applications ADD CONSTRAINT credit_applications_fx_entry
    FOREIGN KEY (company_id, fx_entry_id) REFERENCES journal_entries (company_id, id);
ALTER TABLE credit_application_reversals ADD COLUMN fx_reversal_entry_id uuid;
ALTER TABLE credit_application_reversals ADD CONSTRAINT credit_application_reversals_fx_entry
    FOREIGN KEY (company_id, fx_reversal_entry_id) REFERENCES journal_entries (company_id, id);

-- Rules 1 and 2. SECURITY DEFINER: the rule reads the two documents, the company's currency and the entry whatever the
-- caller's row-level security context; everything it reads is the application's own company's.
CREATE FUNCTION credit_applications_fx() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    base   text;
    credit record;
    owed   record;
    entry  record;
    needed boolean;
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
        IF (NEW.company_id, NEW.credit_note_id, NEW.invoice_id, NEW.amount, NEW.applied_on, NEW.created_by, NEW.created_at)
           IS DISTINCT FROM (OLD.company_id, OLD.credit_note_id, OLD.invoice_id, OLD.amount, OLD.applied_on, OLD.created_by, OLD.created_at) THEN
            RAISE EXCEPTION 'Naming its exchange difference changes nothing else of a credit application' USING ERRCODE = 'check_violation';
        END IF;
    END IF;

    SELECT base_currency INTO base FROM companies WHERE id = NEW.company_id;
    SELECT currency, fx_rate INTO credit FROM documents WHERE id = NEW.credit_note_id AND company_id = NEW.company_id;
    SELECT currency, fx_rate INTO owed FROM documents WHERE id = NEW.invoice_id AND company_id = NEW.company_id;
    needed := credit.currency IS DISTINCT FROM base AND round(NEW.amount * credit.fx_rate, 2) <> round(NEW.amount * owed.fx_rate, 2);

    IF NEW.fx_entry_id IS NULL THEN
        IF needed THEN
            RAISE EXCEPTION 'A credit in % at % applied to a document at % is applied with its exchange difference', credit.currency, credit.fx_rate, owed.fx_rate
                USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF NOT needed THEN
        RAISE EXCEPTION 'This credit application has no exchange difference to name: the same amount in % at both rates', base
            USING ERRCODE = 'check_violation';
    END IF;
    SELECT source_type, source_id, status INTO entry FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.fx_entry_id;
    IF NOT FOUND OR entry.source_type <> 'credit_application' OR entry.source_id IS DISTINCT FROM NEW.id OR entry.status <> 'posted' THEN
        RAISE EXCEPTION 'A credit application names the exchange difference posted for it' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION credit_applications_fx() FROM PUBLIC;

-- Inserted: after credit_applications_apply (017), which locks both documents. Updated: only fx_entry_id may change.
CREATE TRIGGER credit_applications_fx BEFORE INSERT OR UPDATE ON credit_applications
    FOR EACH ROW EXECUTE FUNCTION credit_applications_fx();
GRANT UPDATE (fx_entry_id) ON credit_applications TO {{app_role}};

-- Rule 3.
CREATE FUNCTION credit_application_reversals_fx() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    fx uuid;
BEGIN
    SELECT fx_entry_id INTO fx FROM credit_applications WHERE id = NEW.application_id AND company_id = NEW.company_id;
    IF fx IS NULL THEN
        IF NEW.fx_reversal_entry_id IS NOT NULL THEN
            RAISE EXCEPTION 'This credit application booked no exchange difference to reverse' USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.fx_reversal_entry_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.fx_reversal_entry_id AND source_type = 'reversal' AND source_id = fx) THEN
        RAISE EXCEPTION 'A credit application is reversed with the exchange difference it booked' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION credit_application_reversals_fx() FROM PUBLIC;

CREATE TRIGGER credit_application_reversals_fx BEFORE INSERT ON credit_application_reversals
    FOR EACH ROW EXECUTE FUNCTION credit_application_reversals_fx();
