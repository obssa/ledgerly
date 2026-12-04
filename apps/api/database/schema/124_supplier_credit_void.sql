-- Evenbooks core schema, part 124: a posted supplier credit voided.
--
-- A supplier credit is applied to its bill the moment it is posted (022), so a credit entered by mistake could never be
-- voided: its application is history that is never changed or removed (017). Voiding it now reverses its applications
-- first, then reverses its entry (InvoiceWorkflow, through PostingService). credit_applications stays as it is: a
-- reversal is a row of its own, appended here, never changed or removed. Rules:
--   1. An application is reversed once, by a reversal of the same company; reversals are only added (SELECT, INSERT).
--   2. Only the application of a posted supplier credit is reversed (credit notes keep theirs as they are); both
--      amounts due move back as the reversal is added.
--   3. It is reversed only as part of voiding that credit: by the end of the transaction the credit is void.

CREATE TABLE credit_application_reversals (
    id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id     uuid        NOT NULL REFERENCES companies (id),
    application_id uuid        NOT NULL UNIQUE REFERENCES credit_applications (id),
    reversed_by    uuid        NOT NULL REFERENCES users (id),
    reversed_at    timestamptz NOT NULL DEFAULT now()
);

-- Rules 1 and 2. Both documents locked in the order the application locked them (by id).
CREATE FUNCTION credit_application_reversals_apply() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    ca record;
    cn record;
BEGIN
    SELECT company_id, credit_note_id, invoice_id, amount INTO ca FROM credit_applications WHERE id = NEW.application_id;
    IF NOT FOUND OR ca.company_id IS DISTINCT FROM NEW.company_id THEN
        RAISE EXCEPTION 'A reversal is of a credit application of the same company' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM 1 FROM documents WHERE id IN (ca.credit_note_id, ca.invoice_id) ORDER BY id FOR UPDATE;
    SELECT type, status INTO cn FROM documents WHERE id = ca.credit_note_id AND company_id = NEW.company_id;
    IF NOT FOUND OR cn.type <> 'vendor_credit' OR cn.status NOT IN ('posted', 'part_paid', 'paid') THEN
        RAISE EXCEPTION 'Only the application of a posted supplier credit is reversed, when the credit is voided' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE documents SET amount_due = amount_due + ca.amount, updated_at = now() WHERE id IN (ca.credit_note_id, ca.invoice_id);
    RETURN NEW;
END $$;
CREATE TRIGGER credit_application_reversals_apply BEFORE INSERT ON credit_application_reversals
    FOR EACH ROW EXECUTE FUNCTION credit_application_reversals_apply();

-- Rule 3, checked when the transaction commits.
CREATE FUNCTION credit_application_reversals_with_void() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM credit_applications ca JOIN documents d ON d.id = ca.credit_note_id
                    WHERE ca.id = NEW.application_id AND d.company_id = NEW.company_id AND d.status = 'void') THEN
        RAISE EXCEPTION 'A credit application is reversed only when its supplier credit is voided' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER credit_application_reversals_with_void AFTER INSERT ON credit_application_reversals
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION credit_application_reversals_with_void();

ALTER TABLE credit_application_reversals ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON credit_application_reversals
    USING (company_id = (SELECT app_company_id())) WITH CHECK (company_id = (SELECT app_company_id()));
-- A reversal is history: never changed or removed.
REVOKE ALL ON credit_application_reversals FROM {{app_role}};
GRANT SELECT, INSERT ON credit_application_reversals TO {{app_role}};
