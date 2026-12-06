-- Evenbooks core schema, part 132: purchase requisitions as a purchase document (084 extended).
--
-- A requisition now has a number, an optional supplier, a currency and tax mode, a class and location, notes, and lines
-- like a purchase order's (an account or an item, quantity, estimated price, tax, project, class, location) with its
-- totals. It starts as a draft its requester may change; once submitted, what was asked for is kept as it was. Rules:
--   1. A requisition is asked for by a member of the company, for themselves. It starts as a draft (lines follow), or,
--      as before 132, as a request carrying its lines in `lines` (jsonb).
--   2. Its number, its requester and its company never change. While a draft, only its requester changes what it asks
--      for; once submitted, nothing it asks for changes.
--   3. It moves draft -> requested or withdrawn; requested -> approved, rejected or withdrawn; approved -> ordered.
--      Submitted, it has a line or more, and its totals are its lines' totals.
--   4. Approved or rejected by someone other than the person who asked, who is the one recorded; withdrawn only by the
--      person who asked. Ordered, it names the purchase order of the company it became.
--   5. Its supplier is a supplier of the company; its class and location the company's of that kind.
--   6. Lines are added and removed only while their requisition is a draft, by its requester; never changed. Each names
--      only its company's item, account, tax rate, project, class and location.

INSERT INTO state_transitions (machine, from_state, to_state, action) VALUES
    ('purchase_requisition', '',          'draft',     'SaveRequisition'),
    ('purchase_requisition', '',          'requested', 'RequestPurchase'),
    ('purchase_requisition', 'draft',     'requested', 'SubmitRequisition'),
    ('purchase_requisition', 'draft',     'withdrawn', 'WithdrawRequisition'),
    ('purchase_requisition', 'requested', 'approved',  'ApproveRequisition'),
    ('purchase_requisition', 'requested', 'rejected',  'RejectRequisition'),
    ('purchase_requisition', 'requested', 'withdrawn', 'WithdrawRequisition'),
    ('purchase_requisition', 'approved',  'ordered',   'OrderRequisition');

ALTER TABLE document_numbering DROP CONSTRAINT document_numbering_doc_type_check,
    ADD CONSTRAINT document_numbering_doc_type_check CHECK (doc_type IN ('invoice', 'credit_note', 'bill', 'vendor_credit',
        'sales_receipt', 'quote', 'sales_order', 'purchase_order', 'expense', 'purchase_requisition'));

DROP TRIGGER purchase_requisitions_valid ON purchase_requisitions;

ALTER TABLE purchase_requisitions
    ADD COLUMN number      text,
    ADD COLUMN contact_id  uuid          REFERENCES contacts (id),
    ADD COLUMN currency    char(3),
    ADD COLUMN fx_rate     numeric(20,6) NOT NULL DEFAULT 1 CHECK (fx_rate > 0),
    ADD COLUMN tax_mode    text          NOT NULL DEFAULT 'exclusive' CHECK (tax_mode IN ('exclusive', 'inclusive', 'out_of_scope')),
    ADD COLUMN class_id    uuid          REFERENCES dimensions (id),
    ADD COLUMN location_id uuid          REFERENCES dimensions (id),
    ADD COLUMN notes       text          CHECK (length(notes) <= 2000),
    ADD COLUMN subtotal    numeric(20,2) NOT NULL DEFAULT 0,
    ADD COLUMN tax_total   numeric(20,2) NOT NULL DEFAULT 0,
    ADD COLUMN total       numeric(20,2) NOT NULL DEFAULT 0,
    ALTER COLUMN lines DROP NOT NULL;
ALTER TABLE purchase_requisitions DROP CONSTRAINT purchase_requisitions_status_check,
    ADD CONSTRAINT purchase_requisitions_status_check CHECK (status IN ('draft', 'requested', 'approved', 'rejected', 'withdrawn', 'ordered'));

-- The requisitions asked for before 132: numbered in the order they were asked for, in the company's currency.
UPDATE purchase_requisitions r SET number = n.number, currency = c.base_currency
  FROM (SELECT id, 'PR-' || lpad(row_number() OVER (PARTITION BY company_id ORDER BY created_at, id)::text, 4, '0') AS number FROM purchase_requisitions) n,
       companies c
 WHERE n.id = r.id AND c.id = r.company_id;
ALTER TABLE purchase_requisitions ALTER COLUMN number SET NOT NULL, ALTER COLUMN currency SET NOT NULL;
CREATE UNIQUE INDEX purchase_requisitions_number ON purchase_requisitions (company_id, lower(number));

CREATE TABLE purchase_requisition_lines (
    id             uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id     uuid          NOT NULL REFERENCES companies (id),
    requisition_id uuid          NOT NULL REFERENCES purchase_requisitions (id),
    line_no        integer       NOT NULL CHECK (line_no > 0),
    item_id        uuid          REFERENCES items (id),
    account_id     uuid          REFERENCES accounts (id),   -- none on a line asked for before 132: the order chooses it
    description    text          NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 500),
    quantity       numeric(18,2) NOT NULL CHECK (quantity <> 0),
    unit_price     numeric(20,2) NOT NULL,
    tax_rate_id    uuid          REFERENCES tax_rates (id),
    project_id     uuid          REFERENCES dimensions (id),
    class_id       uuid          REFERENCES dimensions (id),
    location_id    uuid          REFERENCES dimensions (id),
    line_subtotal  numeric(20,2) NOT NULL,
    line_tax       numeric(20,2) NOT NULL DEFAULT 0,
    UNIQUE (requisition_id, line_no)
);
CREATE INDEX purchase_requisition_lines_requisition ON purchase_requisition_lines (company_id, requisition_id);

-- The lines asked for before 132, from `lines`, with what they come to at their estimated price (no tax).
INSERT INTO purchase_requisition_lines (company_id, requisition_id, line_no, item_id, description, quantity, unit_price, line_subtotal)
SELECT r.company_id, r.id, l.n::int,
       CASE WHEN (l.v ->> 'item_id') ~ '^[0-9a-f-]{36}$' AND EXISTS (SELECT 1 FROM items i WHERE i.id = (l.v ->> 'item_id')::uuid AND i.company_id = r.company_id)
            THEN (l.v ->> 'item_id')::uuid END,
       left(coalesce(nullif(btrim(l.v ->> 'description'), ''), 'Item'), 500),
       coalesce(nullif(l.v ->> 'quantity', '')::numeric, 1),
       coalesce(nullif(l.v ->> 'estimated_price', '')::numeric, 0),
       round(coalesce(nullif(l.v ->> 'quantity', '')::numeric, 1) * coalesce(nullif(l.v ->> 'estimated_price', '')::numeric, 0), 2)
  FROM purchase_requisitions r, jsonb_array_elements(r.lines) WITH ORDINALITY AS l(v, n)
 WHERE r.lines IS NOT NULL;
UPDATE purchase_requisitions r SET subtotal = t.s, total = t.s
  FROM (SELECT requisition_id, sum(line_subtotal) AS s FROM purchase_requisition_lines GROUP BY requisition_id) t
 WHERE t.requisition_id = r.id;

CREATE OR REPLACE FUNCTION purchase_requisitions_valid() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    n int;
BEGIN
    IF TG_OP = 'INSERT' THEN
        -- Rule 1.
        IF NOT EXISTS (SELECT 1 FROM memberships WHERE company_id = NEW.company_id AND user_id = NEW.requested_by AND status = 'active')
           OR (app_user_id() IS NOT NULL AND NEW.requested_by <> app_user_id()) THEN
            RAISE EXCEPTION 'A requisition is asked for by the member asking' USING ERRCODE = 'check_violation';
        END IF;
        IF NEW.status = 'requested' THEN
            IF NEW.lines IS NULL OR jsonb_typeof(NEW.lines) <> 'array' OR jsonb_array_length(NEW.lines) = 0 THEN
                RAISE EXCEPTION 'A requisition starts as a draft, its lines added before it is submitted' USING ERRCODE = 'check_violation';
            END IF;
        ELSIF NEW.status <> 'draft' THEN
            RAISE EXCEPTION 'A requisition starts as a draft or a request' USING ERRCODE = 'check_violation';
        END IF;
        -- A requisition written straight into the table (as before 132) is numbered and in the company's currency.
        IF NEW.currency IS NULL THEN
            NEW.currency := (SELECT base_currency FROM companies WHERE id = NEW.company_id);
        END IF;
        IF NEW.number IS NULL THEN
            n := (SELECT count(*) FROM purchase_requisitions WHERE company_id = NEW.company_id) + 1;
            WHILE EXISTS (SELECT 1 FROM purchase_requisitions WHERE company_id = NEW.company_id AND lower(number) = lower('PR-' || lpad(n::text, 4, '0'))) LOOP
                n := n + 1;
            END LOOP;
            NEW.number := 'PR-' || lpad(n::text, 4, '0');
        END IF;
    ELSE
        -- Rule 2.
        IF NEW.number IS DISTINCT FROM OLD.number OR NEW.requested_by IS DISTINCT FROM OLD.requested_by OR NEW.company_id IS DISTINCT FROM OLD.company_id THEN
            RAISE EXCEPTION 'A requisition''s number, requester and company never change' USING ERRCODE = 'check_violation';
        END IF;
        IF NEW.lines IS DISTINCT FROM OLD.lines OR NEW.reason IS DISTINCT FROM OLD.reason OR NEW.needed_by IS DISTINCT FROM OLD.needed_by
           OR NEW.contact_id IS DISTINCT FROM OLD.contact_id OR NEW.currency IS DISTINCT FROM OLD.currency OR NEW.fx_rate IS DISTINCT FROM OLD.fx_rate
           OR NEW.tax_mode IS DISTINCT FROM OLD.tax_mode OR NEW.class_id IS DISTINCT FROM OLD.class_id OR NEW.location_id IS DISTINCT FROM OLD.location_id
           OR NEW.notes IS DISTINCT FROM OLD.notes OR NEW.subtotal IS DISTINCT FROM OLD.subtotal OR NEW.tax_total IS DISTINCT FROM OLD.tax_total
           OR NEW.total IS DISTINCT FROM OLD.total THEN
            IF OLD.status <> 'draft' THEN
                RAISE EXCEPTION 'What a requisition asked for never changes' USING ERRCODE = 'check_violation';
            END IF;
            IF app_user_id() IS NOT NULL AND app_user_id() <> OLD.requested_by THEN
                RAISE EXCEPTION 'A draft requisition is changed by the person asking' USING ERRCODE = 'check_violation';
            END IF;
        END IF;
        IF NEW.status IS DISTINCT FROM OLD.status THEN
            -- Rule 3.
            IF NOT ((OLD.status = 'draft' AND NEW.status IN ('requested', 'withdrawn'))
                    OR (OLD.status = 'requested' AND NEW.status IN ('approved', 'rejected', 'withdrawn'))
                    OR (OLD.status = 'approved' AND NEW.status = 'ordered')) THEN
                RAISE EXCEPTION 'A requisition does not go from % to %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
            END IF;
            IF OLD.status = 'draft' AND NEW.status = 'requested' THEN
                IF NOT EXISTS (SELECT 1 FROM purchase_requisition_lines WHERE requisition_id = NEW.id) THEN
                    RAISE EXCEPTION 'A requisition is submitted with a line or more' USING ERRCODE = 'check_violation';
                END IF;
                IF (SELECT sum(line_subtotal) FROM purchase_requisition_lines WHERE requisition_id = NEW.id) <> NEW.subtotal
                   OR (SELECT sum(line_tax) FROM purchase_requisition_lines WHERE requisition_id = NEW.id) <> NEW.tax_total
                   OR NEW.total <> NEW.subtotal + NEW.tax_total THEN
                    RAISE EXCEPTION 'A requisition''s totals are its lines''' USING ERRCODE = 'check_violation';
                END IF;
                IF app_user_id() IS NOT NULL AND app_user_id() <> NEW.requested_by THEN
                    RAISE EXCEPTION 'A requisition is submitted by the person asking' USING ERRCODE = 'check_violation';
                END IF;
            END IF;
            -- Rule 4.
            IF NEW.status IN ('approved', 'rejected') AND (NEW.decided_by IS NULL OR NEW.decided_by = NEW.requested_by
               OR (app_user_id() IS NOT NULL AND NEW.decided_by <> app_user_id())) THEN
                RAISE EXCEPTION 'A requisition is approved or rejected by someone other than the person who asked' USING ERRCODE = 'check_violation';
            END IF;
            IF NEW.status = 'withdrawn' AND app_user_id() IS NOT NULL AND app_user_id() <> NEW.requested_by THEN
                RAISE EXCEPTION 'A requisition is withdrawn by the person who asked' USING ERRCODE = 'check_violation';
            END IF;
            IF NEW.status = 'ordered' AND NOT EXISTS (SELECT 1 FROM documents WHERE id = NEW.purchase_order_id AND company_id = NEW.company_id AND type = 'purchase_order') THEN
                RAISE EXCEPTION 'An ordered requisition names the purchase order of the company it became' USING ERRCODE = 'check_violation';
            END IF;
        ELSIF NEW.decided_by IS DISTINCT FROM OLD.decided_by OR NEW.purchase_order_id IS DISTINCT FROM OLD.purchase_order_id THEN
            RAISE EXCEPTION 'A requisition''s decision and order change only with its status' USING ERRCODE = 'check_violation';
        END IF;
        NEW.updated_at := now();
    END IF;
    -- Rule 5.
    IF NEW.contact_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM contacts WHERE id = NEW.contact_id AND company_id = NEW.company_id AND is_vendor) THEN
        RAISE EXCEPTION 'A requisition''s supplier is a supplier of the company' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.class_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dimensions WHERE id = NEW.class_id AND company_id = NEW.company_id AND kind = 'class')
       OR NEW.location_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dimensions WHERE id = NEW.location_id AND company_id = NEW.company_id AND kind = 'location') THEN
        RAISE EXCEPTION 'A requisition''s class and location are the company''s' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION purchase_requisitions_valid() FROM PUBLIC;
CREATE TRIGGER purchase_requisitions_valid BEFORE INSERT OR UPDATE ON purchase_requisitions
    FOR EACH ROW EXECUTE FUNCTION purchase_requisitions_valid();

-- Rule 6.
CREATE FUNCTION purchase_requisition_lines_valid() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    r record;
    l purchase_requisition_lines;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'A requisition line is not changed: the draft''s lines are replaced' USING ERRCODE = 'check_violation';
    END IF;
    IF TG_OP = 'DELETE' THEN
        l := OLD;
    ELSE
        l := NEW;
    END IF;
    SELECT company_id, status, requested_by INTO r FROM purchase_requisitions WHERE id = l.requisition_id;
    IF r.company_id IS DISTINCT FROM l.company_id THEN
        RAISE EXCEPTION 'A requisition line is its requisition''s company''s' USING ERRCODE = 'check_violation';
    END IF;
    IF r.status <> 'draft' OR (app_user_id() IS NOT NULL AND app_user_id() <> r.requested_by) THEN
        RAISE EXCEPTION 'Lines are added and removed only while a requisition is a draft, by the person asking' USING ERRCODE = 'check_violation';
    END IF;
    IF TG_OP = 'INSERT' AND (
           (NEW.item_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM items WHERE id = NEW.item_id AND company_id = NEW.company_id))
        OR (NEW.account_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM accounts WHERE id = NEW.account_id AND company_id = NEW.company_id))
        OR (NEW.tax_rate_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM tax_rates WHERE id = NEW.tax_rate_id AND (company_id IS NULL OR company_id = NEW.company_id)))
        OR (NEW.project_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dimensions WHERE id = NEW.project_id AND company_id = NEW.company_id AND kind = 'project'))
        OR (NEW.class_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dimensions WHERE id = NEW.class_id AND company_id = NEW.company_id AND kind = 'class'))
        OR (NEW.location_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dimensions WHERE id = NEW.location_id AND company_id = NEW.company_id AND kind = 'location'))) THEN
        RAISE EXCEPTION 'A requisition line names only its company''s item, account, tax rate, project, class and location' USING ERRCODE = 'check_violation';
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION purchase_requisition_lines_valid() FROM PUBLIC;
CREATE TRIGGER purchase_requisition_lines_valid BEFORE INSERT OR UPDATE OR DELETE ON purchase_requisition_lines
    FOR EACH ROW EXECUTE FUNCTION purchase_requisition_lines_valid();

ALTER TABLE purchase_requisition_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON purchase_requisition_lines
    USING (company_id = (SELECT app_company_id()))
    WITH CHECK (company_id = (SELECT app_company_id()));
REVOKE ALL ON purchase_requisition_lines FROM {{app_role}};
GRANT SELECT, INSERT, DELETE ON purchase_requisition_lines TO {{app_role}};
