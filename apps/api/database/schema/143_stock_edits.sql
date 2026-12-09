-- Evenbooks core schema, part 143: an edit is not a return, on the stock card.
--
-- The story so far. An invoice or bill with stock items moves stock when it is posted (025). When the posted document is
-- edited, its goods go back as they left (or leave as they came) on the document's own date, and move again for the
-- lines as edited: stock moves are append-only (003), so nothing is changed and the edit adds moves. Since 142 the
-- ledger shows an edited entry once; the stock card still showed the first move, a "return" and the new move, and
-- nothing in the data told the return an edit needed from goods a customer or a supplier really sent back.
--
-- This part marks it, as the move is written: stock_moves.undoes_id names the move an edit takes back.
--   1. Only an edit's taking-back carries it: goods sold on an invoice coming back in (sale -> sale_return), goods
--      bought on a bill going out (purchase -> purchase_return), on a posted document.
--   2. It names a move of the same company, document, item, warehouse, batch and date, that is not itself a
--      taking-back, with exactly the opposite quantity. So the two always come to no quantity, on one day, in one place.
--   3. A move is taken back once.
-- What reads the moves one by one (the bin card, the stock movement report) leaves the pair out and shows whatever
-- value the two do not cancel as one line of value only. Every sum is as it was: nothing here changes a quantity, a
-- cost, a value, a layer or a balance, and the moves stay append-only (the column is written with the row and, like
-- every other, never changed). A void and a real return carry no mark and are listed as before.
-- Edits made before this part are left as they are: their moves cannot be marked without changing rows that are
-- never changed. Row-level security and grants are unchanged: no new table, and the application role gains nothing.

ALTER TABLE stock_moves
    ADD COLUMN undoes_id uuid,
    ADD CONSTRAINT stock_moves_undoes_fk FOREIGN KEY (company_id, undoes_id) REFERENCES stock_moves (company_id, id),
    ADD CONSTRAINT stock_moves_undoes_other CHECK (undoes_id IS NULL OR undoes_id <> id);

-- Rule 3, and the way from a move to the move that takes it back.
CREATE UNIQUE INDEX stock_moves_undone_once ON stock_moves (company_id, undoes_id) WHERE undoes_id IS NOT NULL;

-- Rules 1 and 2.
CREATE FUNCTION stock_moves_undo_valid() RETURNS trigger LANGUAGE plpgsql AS $$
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
    IF NOT ((was.kind = 'sale' AND NEW.kind = 'sale_return') OR (was.kind = 'purchase' AND NEW.kind = 'purchase_return')) THEN
        RAISE EXCEPTION 'An edit takes back goods sold or goods bought: a % does not take back a %', NEW.kind, was.kind USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.item_id <> was.item_id OR NEW.warehouse_id <> was.warehouse_id OR NEW.moved_on <> was.moved_on
       OR NEW.batch_id IS DISTINCT FROM was.batch_id OR was.quantity = 0 OR NEW.quantity <> -was.quantity THEN
        RAISE EXCEPTION 'An edit takes back the whole of a move: the same item, warehouse, batch and date, the opposite quantity'
            USING ERRCODE = 'check_violation';
    END IF;
    SELECT type, status INTO doc FROM documents WHERE company_id = NEW.company_id AND id = was.document_id;
    IF NOT FOUND OR doc.status <> 'posted' OR doc.type <> (CASE was.kind WHEN 'sale' THEN 'invoice' ELSE 'bill' END) THEN
        RAISE EXCEPTION 'Only the edit of a posted invoice or bill takes back its stock moves' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER stock_moves_undo_valid BEFORE INSERT ON stock_moves FOR EACH ROW EXECUTE FUNCTION stock_moves_undo_valid();
