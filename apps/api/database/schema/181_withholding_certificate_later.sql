-- Evenbooks core schema, part 181: the certificate number of tax withheld, entered after the document is posted (2 Jan 2027).
--
-- 180 put tax withheld on the bill or the invoice itself. A customer's withholding certificate arrives with their
-- payment or after it, and the receipt given to a supplier is often written when the bill is paid. By then the
-- document can no longer be edited (005: a posted document changes only while unpaid, and only with a new entry), so
-- the number had nowhere to go. It is a reference, not an amount: nothing in the ledger moves with it.
--
-- So, on the terms of a renumber (117), a posted document takes its certificate number:
--
--   - only an invoice, a bill, an expense or a cash sale that is in the books (posted, part paid or paid) and has tax
--     withheld on it. Nothing else keeps a certificate (172, 180), and a credit's part is under the certificate of the
--     document it corrects;
--   - only withholding_certificate, and the row's version stamp, differ in that statement;
--   - the document as it stood is saved to document_versions first, in the same transaction, holding the certificate
--     number being replaced: the number it had is never lost.
--
-- A draft takes its certificate number where it is edited, as before; a void document keeps what it had. The ledger
-- is not touched: no entry is written, changed or replaced. documents_guard_posted is copied whole from its latest
-- definition (155) with the one branch more. Row-level security and grants are unchanged; no new table or column.

-- Whether the document's version holding this certificate number (or none) was saved to history in this transaction.
CREATE FUNCTION document_certificate_saved(p_company_id uuid, p_document_id uuid, p_certificate text) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM document_versions
         WHERE company_id = p_company_id AND document_id = p_document_id
           AND created_at = now()
           AND snapshot ? 'withholding_certificate'
           AND snapshot->>'withholding_certificate' IS NOT DISTINCT FROM p_certificate
    )
$$;

-- Whether this update is a certificate number as above: only it (and the row's version stamp) differs.
CREATE FUNCTION document_is_certificate_number(o documents, n documents) RETURNS boolean LANGUAGE plpgsql STABLE AS $$
DECLARE
    stamp constant text[] := ARRAY['withholding_certificate', 'lock_version', 'updated_at'];
BEGIN
    RETURN o.type IN ('invoice', 'bill', 'expense', 'sales_receipt')
       AND o.status IN ('posted', 'part_paid', 'paid')
       AND o.withholding > 0
       AND n.withholding_certificate IS DISTINCT FROM o.withholding_certificate
       AND (to_jsonb(n) - stamp) = (to_jsonb(o) - stamp)
       AND document_certificate_saved(o.company_id, o.id, o.withholding_certificate);
END $$;

-- As 155, with the certificate number as the one more change a posted document may take.
CREATE OR REPLACE FUNCTION documents_guard_posted() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    moving constant text[] := ARRAY['status', 'amount_due', 'lock_version', 'updated_at'];
BEGIN
    IF OLD.status NOT IN ('posted', 'part_paid', 'paid', 'void') THEN
        RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
    END IF;

    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Posted documents cannot be deleted; void them instead' USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF (to_jsonb(NEW) - moving) = (to_jsonb(OLD) - moving) THEN
        RETURN NEW;
    END IF;

    IF (OLD.status = 'posted' OR (OLD.type IN ('expense', 'sales_receipt') AND NEW.type = OLD.type AND OLD.status = 'paid'))
       AND document_version_saved(OLD.company_id, OLD.id, OLD.journal_entry_id)
       AND NEW.journal_entry_id IS DISTINCT FROM OLD.journal_entry_id THEN
        RETURN NEW;
    END IF;

    IF document_is_renumber(OLD, NEW) THEN
        RETURN NEW;
    END IF;

    IF document_is_certificate_number(OLD, NEW) THEN
        RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Posted document % can only be edited while unpaid and after its current version is saved to history', OLD.number
        USING ERRCODE = 'insufficient_privilege';
END $$;
