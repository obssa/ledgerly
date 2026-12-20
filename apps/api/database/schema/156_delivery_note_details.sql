-- Evenbooks core schema, part 156: a delivery note carries what the paper copy needs (Module 2).
--
-- A delivery note (071) goes with the goods and comes back signed. The usual paper copy says where the goods go, how
-- many packages they are in, what they weigh, and who drives them in which vehicle. Until now the note took the address
-- from its sales order when printed, so an order's address changed later changed the copies printed after; and the
-- rest was written by hand.
--
-- This part adds five columns to delivery_notes, all optional, each with its limit:
--
--   delivery_address  where the goods went, kept on the note as it was recorded (the order's, unless typed);
--   packages          how many packages, cartons or bags, a whole number from 1;
--   weight_kg         their gross weight in kilograms, more than nothing, to three decimals;
--   driver            the driver's name;
--   vehicle           the vehicle's plate number.
--
-- A note does not change once recorded (071, rule 1): it is voided and another recorded. The guard is copied whole
-- from 071 with the five new columns added to those that never change. Nothing else of 071 changes. The table keeps
-- its row-level security policy and its grants (SELECT, INSERT, UPDATE for the void), which cover the new columns.

ALTER TABLE delivery_notes
    ADD COLUMN delivery_address text          CHECK (length(delivery_address) <= 500),
    ADD COLUMN packages         integer       CHECK (packages BETWEEN 1 AND 100000),
    ADD COLUMN weight_kg        numeric(14,3) CHECK (weight_kg > 0),
    ADD COLUMN driver           text          CHECK (length(driver) <= 100),
    ADD COLUMN vehicle          text          CHECK (length(vehicle) <= 40);

-- As 071, with the five columns among those a recorded note never changes.
CREATE OR REPLACE FUNCTION delivery_notes_valid() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    line record;
    delivered numeric;
    matched numeric;
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'A delivery note is kept: void it instead' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'posted' THEN
            RAISE EXCEPTION 'A delivery note is recorded as posted' USING ERRCODE = 'check_violation';
        END IF;
        PERFORM 1 FROM documents WHERE id = NEW.sales_order_id AND company_id = NEW.company_id
                                   AND type = 'sales_order' AND status = 'accepted' FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Goods are delivered against a confirmed sales order of the company' USING ERRCODE = 'check_violation';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM warehouses WHERE id = NEW.warehouse_id AND company_id = NEW.company_id) THEN
            RAISE EXCEPTION 'Goods leave from the company''s own warehouse' USING ERRCODE = 'foreign_key_violation';
        END IF;
        RETURN NEW;
    END IF;

    IF (NEW.id, NEW.company_id, NEW.sales_order_id, NEW.number, NEW.delivered_on, NEW.warehouse_id, NEW.reference, NEW.note, NEW.created_by, NEW.created_at,
        NEW.delivery_address, NEW.packages, NEW.weight_kg, NEW.driver, NEW.vehicle)
       IS DISTINCT FROM (OLD.id, OLD.company_id, OLD.sales_order_id, OLD.number, OLD.delivered_on, OLD.warehouse_id, OLD.reference, OLD.note, OLD.created_by, OLD.created_at,
        OLD.delivery_address, OLD.packages, OLD.weight_kg, OLD.driver, OLD.vehicle)
       OR (OLD.journal_entry_id IS NOT NULL AND NEW.journal_entry_id IS DISTINCT FROM OLD.journal_entry_id)
       OR OLD.status = 'void' THEN
        RAISE EXCEPTION 'A delivery note does not change: void it and record another' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'void' THEN
        -- Rule 4: what its goods' invoices matched must still be delivered without it.
        FOR line IN SELECT DISTINCT order_line_id FROM delivery_note_lines WHERE company_id = NEW.company_id AND delivery_note_id = NEW.id LOOP
            PERFORM 1 FROM document_lines WHERE id = line.order_line_id FOR UPDATE;
            SELECT coalesce(sum(dl.quantity), 0) INTO delivered
              FROM delivery_note_lines dl JOIN delivery_notes d ON d.id = dl.delivery_note_id
             WHERE dl.company_id = NEW.company_id AND dl.order_line_id = line.order_line_id AND d.status = 'posted' AND d.id <> NEW.id;
            SELECT coalesce(sum(m.quantity), 0) INTO matched
              FROM invoice_delivery_matches m JOIN documents i ON i.id = m.invoice_id
             WHERE m.company_id = NEW.company_id AND m.order_line_id = line.order_line_id AND i.status <> 'void';
            IF matched > delivered THEN
                RAISE EXCEPTION 'The goods on this note are invoiced (% invoiced, % delivered without it): void the invoice first', matched, delivered
                    USING ERRCODE = 'check_violation';
            END IF;
        END LOOP;
    END IF;
    RETURN NEW;
END $$;
