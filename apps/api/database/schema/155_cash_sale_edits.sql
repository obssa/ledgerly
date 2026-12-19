-- Evenbooks core schema, part 155: a posted cash sale is edited in place, more than once, and its goods are taken back
-- marked.
--
-- The story so far. A cash sale (070) is a sale paid on the spot: nothing is ever due on it and no payment is ever
-- allocated to it, as for an expense (021). A posted document is edited in place only while 'posted' (005, 117, 142),
-- and the paid states follow amount_due (006): saved again with nothing due, a document turns 'paid', from which it is
-- neither edited (005) nor voided (no move from paid to void). 149 put this right for expenses only. Cash sales were
-- never edited, so nothing needed it; anything that saved one again (an e-invoice answer, a renumbering) left it 'paid'.
-- An edit also takes back the goods the sale took out; 143 and 144 mark such a taking-back (stock_moves.undoes_id) for
-- an invoice's goods sold, a bill's bought and a credit note's returned, so a cash sale's could not be marked.
--
-- This part extends those rules to cash sales, and changes nothing else:
--
--   1. The state machine leaves a cash sale that is in the books 'posted', as 149 does an expense. Every other type
--      follows amount_due exactly as before.
--   2. The guard on posted documents lets the edit through for a cash sale that is 'posted' or, from before this part,
--      'paid': its current version saved for the entry it has, and re-posted with another entry, as for every edit.
--   3. A move that takes back goods sold may name a sale of a posted cash sale as well as of a posted invoice. Every
--      other rule of 143 and 144 holds: the same company, document, item, warehouse, batch and date, the exact opposite
--      quantity, a move that is not itself a taking-back, taken back once.
--   4. Cash sales already 'paid' are stated 'posted' again, once, here: the status only.
--
-- A cash sale registered with the tax authority stays corrected only by credit note (149's refusal is kept whole). The
-- three functions are copied whole from their latest definitions (149, 149, 144), each with one condition changed.
-- Nothing is loosened for any other document type, the ledger, the stock moves and the history stay append-only, and
-- the application role gains nothing: no new table or column; row-level security and grants are unchanged.

-- 1. As 149, with the one change: a cash sale in the books stays 'posted', as an expense does.
CREATE OR REPLACE FUNCTION documents_state_machine() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    machine    text := CASE WHEN NEW.type IN ('quote', 'sales_order', 'purchase_order') THEN 'quote' ELSE 'invoice' END;
    from_state text := CASE WHEN TG_OP = 'INSERT' THEN '' ELSE OLD.status END;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        NEW.lock_version := OLD.lock_version + 1;

        IF OLD.status IN ('posted', 'part_paid', 'paid') AND NEW.status IN ('posted', 'part_paid', 'paid') THEN
            NEW.status := CASE WHEN NEW.type IN ('expense', 'sales_receipt') THEN 'posted'   -- paid on the spot (021, 070): no payment to follow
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

-- 2. As 149, with the one change: the edit of a cash sale is let through from 'paid' as well, as an expense's is.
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

    RAISE EXCEPTION 'Posted document % can only be edited while unpaid and after its current version is saved to history', OLD.number
        USING ERRCODE = 'insufficient_privilege';
END $$;

-- 3. As 144, with the one change: a cash sale's goods sold are taken back by its edit, marked, as an invoice's are.
CREATE OR REPLACE FUNCTION stock_moves_undo_valid() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    was record;
    doc record;
BEGIN
    IF NEW.undoes_id IS NULL THEN
        RETURN NEW;
    END IF;
    SELECT kind, quantity, item_id, warehouse_id, moved_on, document_id, batch_id, undoes_id INTO was
      FROM stock_moves WHERE company_id = NEW.company_id AND id = NEW.undoes_id;
    IF NOT FOUND OR was.undoes_id IS NOT NULL OR was.document_id IS NULL OR NEW.document_id IS DISTINCT FROM was.document_id THEN
        RAISE EXCEPTION 'An edit takes back a move of its own document, one that is not itself taken back' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT ((was.kind = 'sale' AND NEW.kind = 'sale_return') OR (was.kind = 'purchase' AND NEW.kind = 'purchase_return')
            OR (was.kind = 'sale_return' AND NEW.kind = 'sale')) THEN
        RAISE EXCEPTION 'An edit takes back goods sold, goods bought or goods returned: a % does not take back a %', NEW.kind, was.kind
            USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.item_id <> was.item_id OR NEW.warehouse_id <> was.warehouse_id OR NEW.moved_on <> was.moved_on
       OR NEW.batch_id IS DISTINCT FROM was.batch_id OR was.quantity = 0 OR NEW.quantity <> -was.quantity THEN
        RAISE EXCEPTION 'An edit takes back the whole of a move: the same item, warehouse, batch and date, the opposite quantity'
            USING ERRCODE = 'check_violation';
    END IF;
    SELECT type, status INTO doc FROM documents WHERE company_id = NEW.company_id AND id = was.document_id;
    IF NOT FOUND OR doc.status <> 'posted'
       OR NOT (CASE was.kind WHEN 'sale' THEN doc.type IN ('invoice', 'sales_receipt') WHEN 'purchase' THEN doc.type = 'bill' ELSE doc.type = 'credit_note' END) THEN
        RAISE EXCEPTION 'Only the edit of a posted invoice, cash sale, bill or credit note takes back its stock moves' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

-- 4. Cash sales left 'paid' before this part: 'posted' again. Only the status moves (the guard above lets a status move
-- through; the state machine above states it, and paid -> posted is a move it has always had).
UPDATE documents SET status = 'posted' WHERE type = 'sales_receipt' AND status = 'paid';
