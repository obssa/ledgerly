-- Evenbooks core schema, part 180: withholding as lines of a bill, an invoice and their credits (2 Jan 2027).
--
-- The story so far. Tax withheld was kept on a payment (020, 025), and on an expense or a cash sale, which are paid on
-- the spot (172), as lines since 179. A bill and an invoice had none: it was typed when the bill was paid or the
-- customer paid. It is now entered on the bill or the invoice itself, as a line, on the document's date: the payable or
-- the receivable is what is left after it, and the withholding account takes the rest in the same entry. Tax withheld
-- on a payment stays, for a company that withholds only when it pays.
--
-- Rules, for every caller, the owner role included:
--   1. An expense, a cash sale, a bill, an invoice, a credit note and a supplier credit may carry withholding, its
--      certificate number and withholding lines. A quote, a sales order and a purchase order keep none: nothing is in
--      the books for them. This is 172's rule 1 and 179's rule 1 with four document types more, and nothing else.
--   2. No tax is withheld on an expense or a bill from a supplier holding a withholding exemption certificate (172's
--      rule 3, now for a bill too). A supplier credit is not refused: it gives back what its bill withheld.
--   3. What is due on a bill, an invoice or a credit is never more than its total less the tax withheld. An expense and
--      a cash sale are not held by this: a draft of one keeps its total, and nothing is due once it is posted (021, 070).
--   4. The paid states follow what is due, as before (006, 149, 155), counted from the total less the tax withheld: a
--      document in the books with all of that still due is 'posted', with none of it due 'paid', else 'part_paid'. With
--      no tax withheld that is the rule exactly as it was, so no document already in the books changes its state.
--
-- Everything else holds as it stands: the amount is never below zero and less than the total (172), the lines add up to
-- it and are frozen with a posted document (179), and a posted document's withholding changes only with an edit that
-- saves its version and posts another entry (005, 117), because withholding is not one of the columns that move.
-- The three functions are copied whole from their latest definitions (172, 179, 155), each with one condition changed.
-- No new table or column; row-level security and grants are unchanged; no row already in the books is changed.

-- Rules 1 and 3. Every row already stored passes both: only an expense or a cash sale has had withholding, and what is
-- due was never more than the total (003).
ALTER TABLE documents
    DROP CONSTRAINT documents_withholding_paid_on_the_spot,
    ADD CONSTRAINT documents_withholding_in_the_books
        CHECK (type IN ('expense', 'sales_receipt', 'bill', 'invoice', 'credit_note', 'vendor_credit')
               OR (withholding = 0 AND withholding_certificate IS NULL)),
    ADD CONSTRAINT documents_due_after_withholding
        CHECK (type IN ('expense', 'sales_receipt') OR amount_due <= total - withholding);

-- Rule 2. As 172, with the one change: a bill is held as an expense is.
CREATE OR REPLACE FUNCTION documents_withholding_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
BEGIN
    IF NEW.type NOT IN ('expense', 'bill') OR NEW.withholding = 0 THEN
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

-- Rule 1, for the lines. As 179, with the one change: the four document types more.
CREATE OR REPLACE FUNCTION document_withholdings_valid() RETURNS trigger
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
    IF doc.type NOT IN ('expense', 'sales_receipt', 'bill', 'invoice', 'credit_note', 'vendor_credit') THEN
        RAISE EXCEPTION 'A quote or an order carries no withholding lines' USING ERRCODE = 'check_violation';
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

-- Rule 4. As 155, with the one change: all still due is the total less the tax withheld.
CREATE OR REPLACE FUNCTION documents_state_machine() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    machine    text := CASE WHEN NEW.type IN ('quote', 'sales_order', 'purchase_order') THEN 'quote' ELSE 'invoice' END;
    from_state text := CASE WHEN TG_OP = 'INSERT' THEN '' ELSE OLD.status END;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        NEW.lock_version := OLD.lock_version + 1;

        IF OLD.status IN ('posted', 'part_paid', 'paid') AND NEW.status IN ('posted', 'part_paid', 'paid') THEN
            NEW.status := CASE WHEN NEW.type IN ('expense', 'sales_receipt') THEN 'posted'   -- paid on the spot (021, 070): no payment to follow
                               WHEN NEW.amount_due = NEW.total - NEW.withholding THEN 'posted'   -- 180: what was withheld is never due
                               WHEN NEW.amount_due = 0          THEN 'paid'
                               ELSE 'part_paid' END;
        END IF;

        -- A document cleared by the tax authority is corrected by credit note, never edited or voided.
        IF (NEW.status = 'void' OR NEW.journal_entry_id IS DISTINCT FROM OLD.journal_entry_id)
           AND OLD.status IN ('posted', 'part_paid', 'paid')
           AND EXISTS (SELECT 1 FROM einvoice_submissions s
                        WHERE s.company_id = OLD.company_id AND s.document_id = OLD.id AND s.status = 'cleared') THEN
            RAISE EXCEPTION 'Document % is cleared by the tax authority; correct it with a credit note', OLD.number
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;

    IF from_state IS DISTINCT FROM NEW.status AND NOT state_transition_allowed(machine, from_state, NEW.status) THEN
        RAISE EXCEPTION '% % cannot move from % to %', NEW.type, NEW.number, coalesce(nullif(from_state, ''), '(new)'), NEW.status
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
