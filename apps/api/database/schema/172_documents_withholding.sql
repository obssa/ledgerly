-- Evenbooks core schema, part 172: withholding tax on expenses and cash sales (31 Dec 2026).
--
-- Withholding is taken when a bill is paid and when a customer pays an invoice (020, 025). An expense and a cash sale
-- are paid on the spot, so their withholding is kept on the document itself: the tax withheld from the supplier on an
-- expense (owed to the tax authority), and the tax a customer withheld from a cash sale (claimed back from it). Rules
-- here, for every caller, the owner role included:
--   1. Only an expense or a cash sale carries withholding or a withholding certificate number; every other document
--      keeps none.
--   2. The amount is never below zero and, when there is one, less than the document's total: something is always
--      paid or received.
--   3. No tax is withheld on an expense from a supplier holding a withholding exemption certificate, as 020 rules for
--      payments made.
--   4. A posted expense or cash sale keeps its withholding as it keeps its amounts: it changes only with an edit that
--      saves the current version and posts a new entry (155), which is the documents guard as it stands, and needs no
--      change here.
-- No rule before this one changes.

ALTER TABLE documents
    ADD COLUMN withholding numeric(20,2) NOT NULL DEFAULT 0,
    ADD COLUMN withholding_certificate text,
    ADD CONSTRAINT documents_withholding_not_negative CHECK (withholding >= 0),
    ADD CONSTRAINT documents_withholding_certificate_length CHECK (length(withholding_certificate) BETWEEN 1 AND 60),
    ADD CONSTRAINT documents_withholding_paid_on_the_spot
        CHECK (type IN ('expense', 'sales_receipt') OR (withholding = 0 AND withholding_certificate IS NULL)),
    ADD CONSTRAINT documents_withholding_below_total CHECK (withholding = 0 OR withholding < total);

-- Rule 3. Read as the definer, so a caller never needs more than its own company's contacts to be refused.
CREATE FUNCTION documents_withholding_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
BEGIN
    IF NEW.type <> 'expense' OR NEW.withholding = 0 THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.withholding = OLD.withholding AND NEW.contact_id = OLD.contact_id AND NEW.type = OLD.type THEN
        RETURN NEW;
    END IF;
    IF EXISTS (SELECT 1 FROM contacts WHERE id = NEW.contact_id AND company_id = NEW.company_id AND withholding_exempt) THEN
        RAISE EXCEPTION 'This supplier holds a withholding exemption certificate: no tax is withheld' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION documents_withholding_valid() FROM PUBLIC;

CREATE TRIGGER documents_withholding_valid BEFORE INSERT OR UPDATE OF withholding, contact_id, type ON documents
    FOR EACH ROW EXECUTE FUNCTION documents_withholding_valid();
