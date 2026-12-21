-- Evenbooks core schema, part 163: mileage and daily allowance on expense claims (Release 1).
--
-- An expense claim (083) is a bill payable to the member who paid; each receipt is a line at what was paid. Two other
-- kinds of line are paid at a rate the company sets (Settings, Expense claims), not from a receipt:
--
--   mileage   kilometres driven in the member's own vehicle, times the rate per kilometre;
--   per_diem  days away, times the daily allowance.
--
-- The line keeps what was claimed as its quantity and the rate it was paid at as its unit price, so a later change of
-- the rate never changes a claim already made. document_lines.claim_kind says which kind a line is; a receipt's is
-- empty, as is every other document's. Rules:
--   1. A line of a kind belongs to an expense claim (a bill made for a member who paid, documents.claimed_by).
--   2. It carries no tax: an allowance is not a purchase with VAT on it.
--   3. Its quantity and rate are more than nothing.

ALTER TABLE document_lines ADD COLUMN claim_kind text CHECK (claim_kind IN ('mileage', 'per_diem'));

CREATE FUNCTION document_lines_claim_kind() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.claim_kind IS NULL THEN
        RETURN NEW;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM documents d WHERE d.id = NEW.document_id AND d.company_id = NEW.company_id
                                              AND d.type = 'bill' AND d.claimed_by IS NOT NULL) THEN
        RAISE EXCEPTION 'Mileage and daily allowance are lines of an expense claim' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.tax_rate_id IS NOT NULL OR NEW.line_tax <> 0 THEN
        RAISE EXCEPTION 'Mileage and daily allowance carry no tax' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.quantity <= 0 OR NEW.unit_price <= 0 THEN
        RAISE EXCEPTION 'Mileage and daily allowance are more than nothing, at a rate more than nothing' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER document_lines_claim_kind BEFORE INSERT OR UPDATE OF claim_kind, tax_rate_id, line_tax, quantity, unit_price, document_id ON document_lines
    FOR EACH ROW EXECUTE FUNCTION document_lines_claim_kind();
