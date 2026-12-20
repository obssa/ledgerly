-- Evenbooks core schema, part 158: an expense's edit takes back the goods it bought, marked, as a bill's does.
--
-- An expense now buys stock items as a bill does (feature step 10): a line with a stock item goes to inventory and brings
-- the goods in. When a posted bill is edited, 143 marks the move that takes its goods back (stock_moves.undoes_id), so
-- the stock card lists the edited bill once instead of a purchase, a "return" and a purchase. An expense's goods could
-- not be marked, so an edited expense still showed as a return of goods to the supplier.
--
-- This part changes one condition of stock_moves_undo_valid (copied whole from 155): a move that takes back goods bought
-- may name a purchase of a posted expense as well as of a posted bill. Every other rule holds: the same company,
-- document, item, warehouse, batch and date, the exact opposite quantity, a move that is not itself a taking-back, taken
-- back once, and only while the document is posted. As in 143, nothing changes a quantity, a cost or a value; no table,
-- column, policy or grant changes, and the stock moves stay append-only.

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
       OR NOT (CASE was.kind WHEN 'sale' THEN doc.type IN ('invoice', 'sales_receipt') WHEN 'purchase' THEN doc.type IN ('bill', 'expense') ELSE doc.type = 'credit_note' END) THEN
        RAISE EXCEPTION 'Only the edit of a posted invoice, cash sale, bill, expense or credit note takes back its stock moves' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
