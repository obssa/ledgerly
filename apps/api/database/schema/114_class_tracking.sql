-- Evenbooks core schema, part 114: QuickBooks' class tracking where it was still missing.
--
-- 111 put classes (and locations) on invoices and bills. QuickBooks also lets a bank rule name the class a statement
-- line is categorised to, and a recurring invoice template keep the class and location of the invoice it repeats.
-- Each is one of the company's own dimensions of the right kind (014's dimension_belongs). The tables keep their
-- row-level security and grants (076, 077): no new table.

ALTER TABLE bank_rules ADD COLUMN class_id uuid;
ALTER TABLE recurring_invoices ADD COLUMN class_id uuid, ADD COLUMN location_id uuid;

CREATE FUNCTION bank_rules_class() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT dimension_belongs(NEW.company_id, 'class', NEW.class_id) THEN
        RAISE EXCEPTION 'A bank rule names a class that is not one of this company''s' USING ERRCODE = 'foreign_key_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER bank_rules_class BEFORE INSERT OR UPDATE OF class_id ON bank_rules
    FOR EACH ROW EXECUTE FUNCTION bank_rules_class();

CREATE FUNCTION recurring_invoices_dimensions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT (dimension_belongs(NEW.company_id, 'class', NEW.class_id) AND dimension_belongs(NEW.company_id, 'location', NEW.location_id)) THEN
        RAISE EXCEPTION 'A recurring invoice names a class or location that is not one of this company''s' USING ERRCODE = 'foreign_key_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER recurring_invoices_dimensions BEFORE INSERT OR UPDATE OF class_id, location_id ON recurring_invoices
    FOR EACH ROW EXECUTE FUNCTION recurring_invoices_dimensions();
