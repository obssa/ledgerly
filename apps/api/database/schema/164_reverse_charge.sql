-- Evenbooks core schema, part 164: VAT reverse charge on imported services (Release 1, switched off until the
-- company's tax adviser confirms the rule; config tax.reverse_charge).
--
-- A service bought from a supplier abroad carries no VAT on its invoice. The buyer accounts for the VAT itself: it owes
-- the VAT to the authority (output VAT) and, when it is registered for VAT on the bill's date, reclaims the same amount
-- (input VAT); when it is not, the VAT is part of the cost. The supplier is owed the price only.
--
-- A VAT rate marked reverse_charge is used on bill, expense, supplier-credit and purchase-order lines only. On such a line the document
-- charges no tax (line_tax is 0: the supplier is owed the net); posting adds the VAT worked out at the rate as a pair of
-- lines that leave the amount owed to the supplier untouched (ApproveInvoice). Rules:
--   1. Only a VAT rate is a reverse-charge rate. Rates are never edited (no update policy), so a rate stays what it was.
--   2. A line with a reverse-charge rate is a purchase line (bill, expense, supplier credit, purchase order) and charges no tax.
--   3. A manual journal never names a reverse-charge rate: it is accounted for from the bill.

ALTER TABLE tax_rates ADD COLUMN reverse_charge boolean NOT NULL DEFAULT false;
ALTER TABLE tax_rates ADD CONSTRAINT tax_rates_reverse_charge_vat CHECK (NOT reverse_charge OR kind = 'vat');

CREATE FUNCTION document_lines_reverse_charge() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.tax_rate_id IS NULL OR NOT EXISTS (SELECT 1 FROM tax_rates r WHERE r.id = NEW.tax_rate_id AND r.reverse_charge) THEN
        RETURN NEW;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM documents d WHERE d.id = NEW.document_id AND d.company_id = NEW.company_id
                                              AND d.type IN ('bill', 'expense', 'vendor_credit', 'purchase_order')) THEN
        RAISE EXCEPTION 'A reverse-charge rate is used on purchases only' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.line_tax <> 0 THEN
        RAISE EXCEPTION 'A reverse-charge line charges no tax: the buyer accounts for it' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER document_lines_reverse_charge BEFORE INSERT OR UPDATE OF tax_rate_id, line_tax, document_id ON document_lines
    FOR EACH ROW EXECUTE FUNCTION document_lines_reverse_charge();

CREATE FUNCTION journal_lines_reverse_charge() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
BEGIN
    IF NEW.tax_rate_id IS NOT NULL AND EXISTS (SELECT 1 FROM tax_rates r WHERE r.id = NEW.tax_rate_id AND r.reverse_charge) THEN
        RAISE EXCEPTION 'A reverse-charge rate is accounted for from the bill, not on a journal' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION journal_lines_reverse_charge() FROM PUBLIC;
CREATE TRIGGER journal_lines_reverse_charge BEFORE INSERT ON journal_lines
    FOR EACH ROW EXECUTE FUNCTION journal_lines_reverse_charge();
