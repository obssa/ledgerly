-- Evenbooks core schema, part 144: an edited credit note takes its returned goods back once, marked.
--
-- The story so far. A credit note that puts goods back into stock writes a sale_return naming the note (058). When the
-- posted note is edited, those goods go out again on the note's date and come back for the lines as edited. 143 marked
-- the move an edit writes to take one back (stock_moves.undoes_id) for invoices and bills only, so an edited credit
-- note's taking-back could not be told from goods sold.
--
-- This part lets the mark say so for a credit note as well: goods that came back on a posted credit note going out
-- again (sale_return -> sale). Every other rule of 143 holds unchanged: the same company, document, item, warehouse,
-- batch and date, the exact opposite quantity, a move that is not itself a taking-back, taken back once. Nothing is
-- loosened for invoices and bills, no quantity, cost, value or balance changes, and the moves stay append-only. No new
-- table or column; row-level security and grants are unchanged.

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
       OR doc.type <> (CASE was.kind WHEN 'sale' THEN 'invoice' WHEN 'purchase' THEN 'bill' ELSE 'credit_note' END) THEN
        RAISE EXCEPTION 'Only the edit of a posted invoice, bill or credit note takes back its stock moves' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
