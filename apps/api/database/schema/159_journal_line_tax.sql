-- Evenbooks core schema, part 159: a tax code on a manual journal's line (step 12).
--
-- A journal line may name a tax rate. The line it is typed on is the amount before tax (its "taxable" amount); the
-- journal then carries one more line, written with it, for the tax itself on the rate's tax account (VAT payable for a
-- credit, VAT receivable for a debit by a VAT-registered company, turnover tax payable for a turnover tax rate), and
-- that line is marked tax_line. Both name the rate, so the VAT return counts a journal's taxable amount and its tax by
-- rate as it counts an invoice's or a bill's. The application works the tax out (ManualJournal); the database keeps
-- the rate one this company may use.
--
--   tax_rate_id  a rate of this company, or one of the country's (a rate with no company); never a withholding rate,
--                which is recorded on payments, not on journals.
--   tax_line     true only on the line that is the tax, and then it names its rate.
--
-- journal_lines stays append-only (002): a line's rate is set when it is written and never changed. Existing lines
-- have neither. Row-level security and the grants on journal_lines cover the new columns; nothing else is granted.

ALTER TABLE journal_lines ADD COLUMN tax_rate_id uuid REFERENCES tax_rates (id);
ALTER TABLE journal_lines ADD COLUMN tax_line boolean NOT NULL DEFAULT false;
ALTER TABLE journal_lines ADD CONSTRAINT journal_lines_tax_line_rate CHECK (NOT tax_line OR tax_rate_id IS NOT NULL);
CREATE INDEX journal_lines_tax_rate_idx ON journal_lines (company_id, entry_date) WHERE tax_rate_id IS NOT NULL;

CREATE FUNCTION journal_lines_tax_rate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
BEGIN
    IF NEW.tax_rate_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM tax_rates r
         WHERE r.id = NEW.tax_rate_id AND (r.company_id IS NULL OR r.company_id = NEW.company_id) AND r.kind <> 'withholding') THEN
        RAISE EXCEPTION 'A journal line names a tax rate that is not one of this company''s, or a withholding rate'
            USING ERRCODE = 'foreign_key_violation';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION journal_lines_tax_rate() FROM PUBLIC;
CREATE TRIGGER journal_lines_tax_rate BEFORE INSERT ON journal_lines
    FOR EACH ROW EXECUTE FUNCTION journal_lines_tax_rate();
