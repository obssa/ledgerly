-- Evenbooks core schema, part 179: withholding as lines of a document (2 Jan 2027).
--
-- 172 kept one amount of tax withheld on an expense or a cash sale. It is now entered as lines, as the document's other
-- lines are: each names the withholding tax, what it was worked out on and the amount, so two taxes on one document are
-- two lines, and the withholding report can say which tax each amount is. documents.withholding stays what the ledger
-- posts (the whole amount, to withholding payable or receivable): the lines say what it is made of.
--
--   document_withholdings
--     tax_rate_id  the withholding tax, the company's own or its country's; none for an amount with no tax named (what
--                  was typed before this part, or a certificate at a rate the company does not list)
--     name, rate   the tax's name and rate as they were when the line was saved: a rate changed later leaves them
--     base         what the tax was worked out on (the lines before VAT); none when only the amount is known
--     amount       the tax withheld, above zero and less than its base, in the document's currency
--
-- Rules, for every caller, the owner role included:
--   1. A line belongs to a document of its own company and stays on it, and only an expense or a cash sale has any (as
--      172's rule 1 has it for the amount).
--   2. The tax a line names is a withholding tax of its company, or of its company's country.
--   3. A document's lines add up to its withholding. Checked when the saving transaction commits, because the document
--      and its lines are written one after the other. A document with no lines keeps the amount it has: it was saved
--      before this part.
--   4. The lines of a posted document are frozen with it, as its other lines are (005): they change only after the
--      current version is saved to history.
-- No rule before this one changes, and no row already in the books is read again or changed.

CREATE TABLE document_withholdings (
    id          uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id  uuid          NOT NULL REFERENCES companies (id),
    document_id uuid          NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
    line_no     integer       NOT NULL CHECK (line_no >= 1),
    tax_rate_id uuid          REFERENCES tax_rates (id),
    name        text          NOT NULL CHECK (length(name) BETWEEN 1 AND 120 AND name = btrim(name)),
    rate        numeric(9,6)  CHECK (rate >= 0 AND rate < 1),   -- 0.03 = 3%
    base        numeric(20,2) CHECK (base > 0),
    amount      numeric(20,2) NOT NULL CHECK (amount > 0),
    UNIQUE (document_id, line_no),
    CONSTRAINT document_withholdings_below_base CHECK (base IS NULL OR amount < base),   -- a part of what it is worked out on
    -- The rate is the named tax's: a line with a tax has one, a line without has none.
    CONSTRAINT document_withholdings_rate_of_tax CHECK ((tax_rate_id IS NULL) = (rate IS NULL))
);
CREATE INDEX document_withholdings_tax_idx ON document_withholdings (company_id, tax_rate_id);

ALTER TABLE document_withholdings ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON document_withholdings
    USING (company_id = (SELECT app_company_id()))
    WITH CHECK (company_id = (SELECT app_company_id()));
REVOKE ALL ON document_withholdings FROM {{app_role}};
GRANT SELECT, INSERT, UPDATE, DELETE ON document_withholdings TO {{app_role}};   -- a draft's lines are written again on each save

-- Rules 1 and 2. Read as the definer, so a caller never needs more than its own company's rows to be refused.
CREATE FUNCTION document_withholdings_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    doc record;
BEGIN
    IF TG_OP = 'UPDATE' AND (NEW.document_id <> OLD.document_id OR NEW.company_id <> OLD.company_id) THEN
        RAISE EXCEPTION 'A withholding line stays on its document' USING ERRCODE = 'check_violation';
    END IF;
    SELECT d.company_id, d.type INTO doc FROM documents d WHERE d.id = NEW.document_id;
    IF NOT FOUND OR doc.company_id <> NEW.company_id THEN
        RAISE EXCEPTION 'A withholding line belongs to a document of its own company' USING ERRCODE = 'check_violation';
    END IF;
    IF doc.type NOT IN ('expense', 'sales_receipt') THEN
        RAISE EXCEPTION 'Only an expense or a cash sale carries withholding lines' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.tax_rate_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM tax_rates r JOIN companies c ON c.id = NEW.company_id
         WHERE r.id = NEW.tax_rate_id AND r.kind = 'withholding'
           AND (r.company_id = c.id OR (r.company_id IS NULL AND r.country_code = c.country_code))) THEN
        RAISE EXCEPTION 'A withholding line names a withholding tax of this company or of its country'
            USING ERRCODE = 'foreign_key_violation';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION document_withholdings_valid() FROM PUBLIC;

CREATE TRIGGER document_withholdings_valid BEFORE INSERT OR UPDATE ON document_withholdings
    FOR EACH ROW EXECUTE FUNCTION document_withholdings_valid();

-- Rule 4, as 005 has it for a document's other lines.
CREATE FUNCTION document_withholdings_guard_posted() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    doc record;
BEGIN
    SELECT company_id, id, status, journal_entry_id, number INTO doc
      FROM documents WHERE id = CASE WHEN TG_OP = 'INSERT' THEN NEW.document_id ELSE OLD.document_id END;

    IF doc.status IN ('posted', 'part_paid', 'paid', 'void')
       AND NOT document_version_saved(doc.company_id, doc.id, doc.journal_entry_id) THEN
        RAISE EXCEPTION 'The withholding of posted document % can only change after its current version is saved to history', doc.number
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

CREATE TRIGGER document_withholdings_frozen_when_posted
    BEFORE INSERT OR UPDATE OR DELETE ON document_withholdings
    FOR EACH ROW EXECUTE FUNCTION document_withholdings_guard_posted();

-- Rule 3. One check for both tables, run when the transaction commits. The two trigger functions below run as the
-- definer too, so the application role needs no right to call the check itself.
CREATE FUNCTION document_withholdings_checked(p_document_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    kept       numeric(20,2);
    doc_number text;
    added      numeric(20,2);
    n          integer;
BEGIN
    SELECT d.withholding, d.number INTO kept, doc_number FROM documents d WHERE d.id = p_document_id;
    IF NOT FOUND THEN
        RETURN;   -- a draft deleted with its lines
    END IF;
    SELECT count(*), coalesce(sum(w.amount), 0) INTO n, added FROM document_withholdings w WHERE w.document_id = p_document_id;
    IF n > 0 AND added <> kept THEN
        RAISE EXCEPTION 'The withholding lines of % add up to %, not to the % withheld on it', coalesce(doc_number, 'a draft'), added, kept
            USING ERRCODE = 'check_violation';
    END IF;
END $$;
REVOKE ALL ON FUNCTION document_withholdings_checked(uuid) FROM PUBLIC;

CREATE FUNCTION document_withholdings_add_up() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM document_withholdings_checked(OLD.document_id);
    ELSE
        PERFORM document_withholdings_checked(NEW.document_id);
    END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION document_withholdings_add_up() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER document_withholdings_add_up AFTER INSERT OR UPDATE OR DELETE ON document_withholdings
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION document_withholdings_add_up();

-- And the amount on the document does not move away from its lines.
CREATE FUNCTION documents_withholding_adds_up() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
BEGIN
    PERFORM document_withholdings_checked(NEW.id);
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION documents_withholding_adds_up() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER documents_withholding_adds_up AFTER UPDATE OF withholding ON documents
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION documents_withholding_adds_up();
