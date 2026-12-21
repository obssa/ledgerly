-- Evenbooks core schema, part 162: proof of delivery on a delivery note (Release 1).
--
-- A delivery note (071) goes with the goods and comes back signed. The company now records that it came back: who
-- received the goods, when, a note (short, damaged, signed by the guard), and the photo or scan of the signed copy.
--
--   received_by           the name of whoever signed for the goods;
--   received_at           when they received them;
--   received_note         anything said on receipt;
--   received_recorded_by  the member who recorded it.
--
-- The four are given together (a name with a time, and who recorded them) or not at all. They are recorded, and may be
-- corrected, while the note stands; never on a void note, nor in the same change as its void. Every other column stays
-- as 156 left it: the guard is copied whole from 156 with this one rule added. Each change is in the audit log
-- (DeliveryNoteController), so a correction keeps what was there before.
--
-- The signed copy is an attachment (063) that belongs to the delivery note, as 086 let one belong to a journal entry:
-- attachments.delivery_note_id names the company's own note, an attachment still belongs to exactly one thing, and one
-- thing keeps at most 20. The tables keep their row-level security policies and grants, which cover the new columns.

ALTER TABLE delivery_notes
    ADD COLUMN received_by          text        CHECK (length(received_by) BETWEEN 1 AND 100),
    ADD COLUMN received_at          timestamptz,
    ADD COLUMN received_note        text        CHECK (length(received_note) <= 500),
    ADD COLUMN received_recorded_by uuid        REFERENCES users (id),
    ADD CONSTRAINT delivery_notes_received_whole CHECK (
        (received_by IS NULL) = (received_at IS NULL) AND (received_by IS NULL) = (received_recorded_by IS NULL)
        AND (received_note IS NULL OR received_by IS NOT NULL));

-- As 156, with proof of delivery recorded only while the note stands.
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
    -- 162: who received the goods, when, and a note, recorded (or corrected) while the note stands, never with its void.
    IF (NEW.received_by, NEW.received_at, NEW.received_note, NEW.received_recorded_by)
       IS DISTINCT FROM (OLD.received_by, OLD.received_at, OLD.received_note, OLD.received_recorded_by)
       AND (OLD.status <> 'posted' OR NEW.status <> 'posted') THEN
        RAISE EXCEPTION 'Proof of delivery is recorded on a delivery note that stands, not with its void' USING ERRCODE = 'check_violation';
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

ALTER TABLE attachments
    ADD COLUMN delivery_note_id uuid,
    -- Delivery notes are kept per company (071): the company's own note, by key.
    ADD CONSTRAINT attachments_delivery_note_fk FOREIGN KEY (company_id, delivery_note_id) REFERENCES delivery_notes (company_id, id),
    DROP CONSTRAINT attachments_one_owner,
    ADD CONSTRAINT attachments_one_owner CHECK (num_nonnulls(document_id, journal_entry_id, delivery_note_id) = 1);
CREATE INDEX attachments_delivery_note ON attachments (company_id, delivery_note_id) WHERE removed_at IS NULL AND delivery_note_id IS NOT NULL;

-- As 086, with a delivery note as the third thing an attachment can belong to.
CREATE OR REPLACE FUNCTION attachments_valid() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.removed_at IS NOT NULL THEN
            RAISE EXCEPTION 'An attachment is added, then removed' USING ERRCODE = 'check_violation';
        END IF;
        IF NEW.document_id IS NOT NULL THEN
            PERFORM 1 FROM documents WHERE id = NEW.document_id AND company_id = NEW.company_id FOR UPDATE;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'An attachment belongs to one of the company''s own documents' USING ERRCODE = 'check_violation';
            END IF;
        ELSIF NEW.delivery_note_id IS NOT NULL THEN
            PERFORM 1 FROM delivery_notes WHERE id = NEW.delivery_note_id AND company_id = NEW.company_id FOR UPDATE;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'An attachment belongs to one of the company''s own delivery notes' USING ERRCODE = 'check_violation';
            END IF;
        ELSE
            -- Journal entries are append-only (the application cannot lock their rows): wait on the entry's id instead.
            PERFORM pg_advisory_xact_lock(hashtextextended('attachments:' || NEW.journal_entry_id::text, 0));
            IF NOT EXISTS (SELECT 1 FROM journal_entries WHERE id = NEW.journal_entry_id AND company_id = NEW.company_id) THEN
                RAISE EXCEPTION 'An attachment belongs to one of the company''s own journal entries' USING ERRCODE = 'check_violation';
            END IF;
        END IF;
        IF (SELECT count(*) FROM attachments WHERE company_id = NEW.company_id AND removed_at IS NULL
              AND (document_id = NEW.document_id OR journal_entry_id = NEW.journal_entry_id OR delivery_note_id = NEW.delivery_note_id)) >= 20 THEN
            RAISE EXCEPTION 'A document keeps at most 20 attachments' USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF (to_jsonb(NEW) - 'removed_at' - 'removed_by') <> (to_jsonb(OLD) - 'removed_at' - 'removed_by') OR OLD.removed_at IS NOT NULL THEN
        RAISE EXCEPTION 'An attachment stays as it was added; it can only be removed, once' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
