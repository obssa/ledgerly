-- Evenbooks core schema, part 118: a supplier's bill number is one of a kind per supplier.
--
-- A bill's reference is the number on the supplier's invoice (QuickBooks' "Bill no."). Until now a second bill with
-- the same number only drew a warning, so the same supplier invoice could be entered, and paid, twice. From here no
-- two live bills of one supplier share a number, case and surrounding spaces aside. A void bill frees its number. When
-- a supplier really did reuse one, the bill takes it with a suffix ("1234-2"), which the application suggests.
--
-- Bills entered before this keep their numbers: the rule applies when a bill is inserted or its number or supplier
-- changes, so a duplicate already in the books is not touched until someone changes it. That the number is present
-- at all is the application's rule (the bill form, approval and edits), since bills made from a purchase order and
-- staff expense claims (083) start without one. Row-level security and grants are unchanged; no new table.

CREATE FUNCTION bills_reference_one_of_a_kind() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.type <> 'bill' OR NEW.status = 'void' OR btrim(coalesce(NEW.reference, '')) = '' THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.reference IS NOT DISTINCT FROM OLD.reference AND NEW.contact_id IS NOT DISTINCT FROM OLD.contact_id THEN
        RETURN NEW;
    END IF;
    -- One at a time per supplier: two people entering the same bill at once cannot both get through.
    PERFORM pg_advisory_xact_lock(hashtextextended('bill_reference:' || NEW.company_id::text || ':' || NEW.contact_id::text, 0));
    IF EXISTS (
        SELECT 1 FROM documents d
         WHERE d.company_id = NEW.company_id AND d.contact_id = NEW.contact_id AND d.type = 'bill'
           AND d.status <> 'void' AND d.id <> NEW.id
           AND lower(btrim(d.reference)) = lower(btrim(NEW.reference))
    ) THEN
        RAISE EXCEPTION 'Bill no. % is already on another bill from this supplier', NEW.reference USING ERRCODE = 'unique_violation';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER documents_bill_reference BEFORE INSERT OR UPDATE OF reference, contact_id ON documents
    FOR EACH ROW EXECUTE FUNCTION bills_reference_one_of_a_kind();

-- The lookup above, and the bill form's check as the number is typed, case-blind (019's documents_bill_reference_idx
-- compares the exact text).
CREATE INDEX documents_bill_reference_ci_idx ON documents (company_id, contact_id, lower(btrim(reference)))
    WHERE type = 'bill' AND status <> 'void' AND reference IS NOT NULL;
