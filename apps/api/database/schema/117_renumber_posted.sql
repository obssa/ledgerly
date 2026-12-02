-- Evenbooks core schema, part 117: changing the number of a posted document, kept in its history.
--
-- QuickBooks lets a posted invoice or bill take another number. Until now a posted number never changed (013) and a
-- posted document changed only through a full edit that re-posts it (005). A renumber is narrower than an edit: on a
-- posted, part-paid or paid invoice, credit note, bill or supplier credit, only `number` (ours) and `reference` (the
-- supplier's, shown as a bill's Bill no.) change, and only after the document as it stood is saved to
-- document_versions in the same transaction, with the old number and reference in that snapshot. Nothing else on the
-- row may change with it, the ledger is not touched (the journal entry is the same), a void document keeps its number,
-- and other types (quotes, orders, cash sales, expenses) keep the rule of 013. Uniqueness stays with the existing
-- case-insensitive index (108). Row-level security and grants are unchanged; no new table.

-- The version saved for this renumber: written in this transaction, for this document, holding the old values.
CREATE FUNCTION document_renumber_saved(p_company_id uuid, p_document_id uuid, p_number text, p_reference text) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM document_versions
         WHERE company_id = p_company_id AND document_id = p_document_id
           AND created_at = now()
           AND snapshot->>'number' IS NOT DISTINCT FROM p_number
           AND snapshot->>'reference' IS NOT DISTINCT FROM p_reference
    )
$$;

-- Whether this update is a renumber as above: only number/reference (and the row's version stamp) differ.
CREATE FUNCTION document_is_renumber(o documents, n documents) RETURNS boolean LANGUAGE plpgsql STABLE AS $$
DECLARE
    stamp constant text[] := ARRAY['number', 'reference', 'lock_version', 'updated_at'];
BEGIN
    RETURN o.type IN ('invoice', 'credit_note', 'bill', 'vendor_credit')
       AND o.status IN ('posted', 'part_paid', 'paid')
       AND n.number IS NOT NULL
       AND (to_jsonb(n) - stamp) = (to_jsonb(o) - stamp)
       AND document_renumber_saved(o.company_id, o.id, o.number, o.reference);
END $$;

CREATE OR REPLACE FUNCTION documents_keep_posted_number() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.number IS NOT NULL AND NEW.number IS DISTINCT FROM OLD.number
       AND OLD.status NOT IN ('draft', 'awaiting_approval')
       AND NOT document_is_renumber(OLD, NEW) THEN
        RAISE EXCEPTION 'Document % is posted; its number cannot change', OLD.number USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

-- As 005, with the renumber as the one more change a posted document may take.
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

    IF OLD.status = 'posted'
       AND document_version_saved(OLD.company_id, OLD.id, OLD.journal_entry_id)
       AND NEW.journal_entry_id IS DISTINCT FROM OLD.journal_entry_id THEN
        RETURN NEW;
    END IF;

    IF document_is_renumber(OLD, NEW) THEN
        RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Posted document % can only be edited while unpaid and after its current version is saved to history', OLD.number
        USING ERRCODE = 'insufficient_privilege';
END $$;
