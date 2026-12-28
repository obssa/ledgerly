-- Evenbooks core schema, part 176: a line's tax rate is the company's own, or one of its own country's (28 Dec 2026).
--
-- A tax rate is a company's own (company_id set) or a country's (company_id NULL, as a country pack would ship it).
-- Four kinds of line name one: a document's line (invoices, bills, credits, quotes, orders, cash sales, expenses and
-- claims), a requisition's line, a manual journal's line and a deposit's other-money line. Until now:
--   - a document's line had no rule at all: a foreign key does not see row-level security, so the database alone took
--     another company's rate by its id (only the application's own checks stood in the way);
--   - the other three took a rate of no company from any country, so a company in Ethiopia could name Kenya's VAT.
-- Rule: a line that names a rate names one of its company's own, or one with no company whose country is the
-- company's. It is checked when the line is written and when its rate or company changes; journal lines are never
-- changed (002), so they are checked when written. The rules each table already has stay as they are: this adds one,
-- and takes nothing away. No line already in the books is read again, and none is changed. No new table.

CREATE FUNCTION line_tax_rate_of_company() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
BEGIN
    IF NEW.tax_rate_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM tax_rates r JOIN companies c ON c.id = NEW.company_id
         WHERE r.id = NEW.tax_rate_id
           AND (r.company_id = c.id OR (r.company_id IS NULL AND r.country_code = c.country_code))) THEN
        RAISE EXCEPTION 'A line names a tax rate that is neither its company''s own nor one of its company''s country'
            USING ERRCODE = 'foreign_key_violation';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION line_tax_rate_of_company() FROM PUBLIC;

CREATE TRIGGER document_lines_tax_rate_of_company BEFORE INSERT OR UPDATE OF tax_rate_id, company_id ON document_lines
    FOR EACH ROW EXECUTE FUNCTION line_tax_rate_of_company();
CREATE TRIGGER purchase_requisition_lines_tax_rate_of_company BEFORE INSERT OR UPDATE OF tax_rate_id, company_id ON purchase_requisition_lines
    FOR EACH ROW EXECUTE FUNCTION line_tax_rate_of_company();
CREATE TRIGGER journal_lines_tax_rate_of_company BEFORE INSERT ON journal_lines
    FOR EACH ROW EXECUTE FUNCTION line_tax_rate_of_company();
CREATE TRIGGER bank_deposit_lines_tax_rate_of_company BEFORE INSERT OR UPDATE OF tax_rate_id, company_id ON bank_deposit_lines
    FOR EACH ROW EXECUTE FUNCTION line_tax_rate_of_company();
