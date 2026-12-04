-- Evenbooks core schema, part 124: a posted supplier credit voided.
--
-- A supplier credit is applied to its bill the moment it is posted (022), so a credit entered by mistake could never be
-- voided: its application was history that is never changed or removed (017). Voiding it now undoes its applications
-- first, then reverses its entry (InvoiceWorkflow, through PostingService). An application still stays as made: it is
-- only marked reversed, once, with who did it and when, and both amounts due move back. Rules:
--   1. Only reversed_at and reversed_by change, from empty to set, once; nothing else of an application ever changes,
--      and an application is never removed (no UPDATE of other columns, no DELETE is granted).
--   2. Only the application of a posted supplier credit is reversed (credit notes keep theirs as they are).
--   3. It is reversed only as part of voiding that credit: by the end of the transaction the credit is void.
-- Row-level security and the tenant policy are those of credit_applications (017).

ALTER TABLE credit_applications
    ADD COLUMN reversed_at timestamptz,
    ADD COLUMN reversed_by uuid REFERENCES users (id),
    ADD CONSTRAINT credit_applications_reversal_whole CHECK ((reversed_at IS NULL) = (reversed_by IS NULL));

-- Rules 1 and 2, and both amounts due moved back. Both documents locked in the order the application locked them.
CREATE FUNCTION credit_applications_reverse() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    cn record;
BEGIN
    IF (NEW.id, NEW.company_id, NEW.credit_note_id, NEW.invoice_id, NEW.amount, NEW.created_by, NEW.created_at)
       IS DISTINCT FROM (OLD.id, OLD.company_id, OLD.credit_note_id, OLD.invoice_id, OLD.amount, OLD.created_by, OLD.created_at)
       OR OLD.reversed_at IS NOT NULL OR NEW.reversed_at IS NULL THEN
        RAISE EXCEPTION 'A credit application stays as made: it is only reversed, once' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM 1 FROM documents WHERE id IN (OLD.credit_note_id, OLD.invoice_id) ORDER BY id FOR UPDATE;
    SELECT type, status INTO cn FROM documents WHERE id = OLD.credit_note_id AND company_id = OLD.company_id;
    IF NOT FOUND OR cn.type <> 'vendor_credit' OR cn.status NOT IN ('posted', 'part_paid', 'paid') THEN
        RAISE EXCEPTION 'Only the application of a posted supplier credit is reversed, when the credit is voided' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE documents SET amount_due = amount_due + OLD.amount, updated_at = now() WHERE id IN (OLD.credit_note_id, OLD.invoice_id);
    RETURN NEW;
END $$;
CREATE TRIGGER credit_applications_reverse BEFORE UPDATE ON credit_applications
    FOR EACH ROW EXECUTE FUNCTION credit_applications_reverse();

-- Rule 3, checked when the transaction commits.
CREATE FUNCTION credit_applications_reversed_with_void() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM documents WHERE id = NEW.credit_note_id AND company_id = NEW.company_id AND status = 'void') THEN
        RAISE EXCEPTION 'A credit application is reversed only when its supplier credit is voided' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER credit_applications_reversed_with_void AFTER UPDATE OF reversed_at ON credit_applications
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION credit_applications_reversed_with_void();

GRANT UPDATE (reversed_at, reversed_by) ON credit_applications TO {{app_role}};
