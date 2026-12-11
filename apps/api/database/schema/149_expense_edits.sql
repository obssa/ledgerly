-- Evenbooks core schema, part 149: a posted expense is edited more than once.
--
-- The story so far. A posted document is edited in place only while it is 'posted': its version is saved to
-- document_versions first and it is re-posted with a new entry (005, 117, 142). The paid states follow amount_due and
-- are never set by hand (006): saved again with nothing due on a total that is not nothing, a document is 'paid'. For
-- an invoice or a bill that means payments, and a paid one is not edited. An expense is different (021): it is paid on
-- the spot, nothing is ever due on it and no payment is ever allocated to it. Until now nothing saved a posted expense
-- again, so it stayed 'posted'. Editing one saves it again: the first edit turned it 'paid', and after that it could
-- be neither edited a second time (005 asks for 'posted') nor voided (the state machine has no move from paid to void).
--
-- This part puts that right, for expenses only:
--
--   1. The state machine leaves an expense that is in the books 'posted'. Its paid states meant nothing: there is no
--      payment behind them. Every other type follows amount_due exactly as before.
--   2. The guard on posted documents lets the edit through for an expense that is 'posted' or, from before this part,
--      'paid'. Every other condition is unchanged: its current version is saved for the entry it has, and it is
--      re-posted with another entry. An invoice, credit note, bill or any other type is still edited only while 'posted'.
--   3. Expenses already 'paid' are stated 'posted' again, once, here: the status only (the row's version stamp moves
--      with it, as on every save). No amount, date, number or entry changes.
--
-- Both functions are copied whole from their latest definitions (006 and 117), each with one condition changed.
-- Nothing is loosened for any other document type, the ledger and the history stay append-only, and the application
-- role gains nothing: no new table or column; row-level security and grants are unchanged.

-- 1. As 006, with the one change: an expense in the books stays 'posted'.
CREATE OR REPLACE FUNCTION documents_state_machine() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    machine    text := CASE WHEN NEW.type IN ('quote', 'sales_order', 'purchase_order') THEN 'quote' ELSE 'invoice' END;
    from_state text := CASE WHEN TG_OP = 'INSERT' THEN '' ELSE OLD.status END;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        NEW.lock_version := OLD.lock_version + 1;

        IF OLD.status IN ('posted', 'part_paid', 'paid') AND NEW.status IN ('posted', 'part_paid', 'paid') THEN
            NEW.status := CASE WHEN NEW.type = 'expense'        THEN 'posted'   -- paid on the spot (021): no payment to follow
                               WHEN NEW.amount_due = NEW.total  THEN 'posted'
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

-- 2. As 117, with the one change: the edit of an expense is let through from 'paid' as well as from 'posted'.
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

    IF (OLD.status = 'posted' OR (OLD.type = 'expense' AND NEW.type = 'expense' AND OLD.status = 'paid'))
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

-- 3. Expenses an edit left 'paid' before this part: 'posted' again. Only the status moves (the guard above lets a
-- status move through; the state machine above states it, and paid -> posted is a move it has always had).
UPDATE documents SET status = 'posted' WHERE type = 'expense' AND status = 'paid';
