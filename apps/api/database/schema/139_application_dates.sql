-- Evenbooks core schema, part 139: settlements dated, and a log of them (open items as at a date).
--
-- What an invoice or bill still owed on a past date is its amount due now, plus what was taken off it after that date.
-- Payment allocations (006) and credit applications (017, 022) had no date of their own, so a payment applied later, or
-- a payment reversed, could not be placed in time. This part adds:
--   1. payment_allocations.applied_on and credit_applications.applied_on: the day the settlement counts from. Never
--      before the later of the two dates it joins (the payment's date or the credit's, and the date of the document it
--      settles). When not given: the payment's (or credit's) own date if it was recorded or posted in this same
--      transaction, otherwise today; never earlier than those dates. Existing rows: the later of those dates (an
--      allocation made later by "apply" takes the day its audit record was written; a credit applied when it was
--      posted takes the credit's date).
--   2. application_log: one row per event, written only by the triggers here. An allocation or application made is a
--      row 'applied' (+amount on applied_on); an allocation removed (a payment reversed) or an application reversed (a
--      supplier credit voided, 124) is a row 'removed' (-amount on the day it was removed). The day removed is the
--      transaction-local setting ledgerly.removed_on when the application sets it (the reversal's date), otherwise
--      the date of the payment's reversal entry, otherwise today (for a credit application reversed: the day it was
--      reversed). Rows are never changed or removed; the application role only reads them.
--   3. Existing rows are logged as they stand. Allocations removed before this part (payments already reversed) are
--      gone and are not rebuilt: before their reversal those payments read as not applied.
-- Nothing here changes an amount due, a status or the ledger.

ALTER TABLE payment_allocations ADD COLUMN applied_on date;
UPDATE payment_allocations a SET applied_on = greatest(p.payment_date, d.issue_date)
  FROM payments p, documents d
 WHERE p.id = a.payment_id AND d.id = a.document_id;
-- Applied later from the payment's page (AllocatePayment): its audit record names the document by number.
UPDATE payment_allocations a SET applied_on = greatest(a.applied_on, x.on_day)
  FROM (SELECT al.company_id, al.subject_id AS payment_id, coalesce(e->>'invoice', e->>'bill') AS number, min(al.created_at)::date AS on_day
          FROM audit_log al CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(al.after->'allocations') = 'array' THEN al.after->'allocations' ELSE '[]'::jsonb END) e
         WHERE al.action = 'payment_allocated' AND al.subject_type = 'payment'
         GROUP BY al.company_id, al.subject_id, coalesce(e->>'invoice', e->>'bill')) x,
       documents d
 WHERE x.company_id = a.company_id AND x.payment_id = a.payment_id AND d.id = a.document_id AND d.number = x.number;
ALTER TABLE payment_allocations ALTER COLUMN applied_on SET NOT NULL;

ALTER TABLE credit_applications ADD COLUMN applied_on date;
UPDATE credit_applications ca SET applied_on = CASE
         -- Applied in the transaction that posted the credit: from the credit's own date.
         WHEN e.posted_at = ca.created_at THEN greatest(c.issue_date, t.issue_date)
         ELSE greatest(ca.created_at::date, c.issue_date, t.issue_date) END
  FROM documents c
  JOIN documents t ON true
  LEFT JOIN journal_entries e ON e.company_id = c.company_id AND e.id = c.journal_entry_id
 WHERE c.id = ca.credit_note_id AND t.id = ca.invoice_id;
UPDATE credit_applications SET applied_on = created_at::date WHERE applied_on IS NULL;
ALTER TABLE credit_applications ALTER COLUMN applied_on SET NOT NULL;

-- Rule 1. Named to run after the checks of 006, 016 and 017 (triggers fire in name order), so those speak first.
CREATE FUNCTION payment_allocations_when() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    pay record;
    earliest date;
BEGIN
    SELECT payment_date, created_at INTO pay FROM payments WHERE id = NEW.payment_id AND company_id = NEW.company_id;
    earliest := greatest(pay.payment_date, (SELECT issue_date FROM documents WHERE id = NEW.document_id AND company_id = NEW.company_id));
    IF NEW.applied_on IS NULL THEN
        NEW.applied_on := CASE WHEN pay.created_at = now() THEN coalesce(earliest, current_date) ELSE greatest(current_date, earliest) END;
    ELSIF NEW.applied_on < earliest THEN
        RAISE EXCEPTION 'A payment is applied on or after its own date and the date of what it settles (%)', earliest USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION payment_allocations_when() FROM PUBLIC;
CREATE TRIGGER payment_allocations_when BEFORE INSERT ON payment_allocations FOR EACH ROW EXECUTE FUNCTION payment_allocations_when();

CREATE FUNCTION credit_applications_when() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    cn record;
    earliest date;
BEGIN
    SELECT d.issue_date, e.posted_at INTO cn
      FROM documents d LEFT JOIN journal_entries e ON e.company_id = d.company_id AND e.id = d.journal_entry_id
     WHERE d.id = NEW.credit_note_id AND d.company_id = NEW.company_id;
    earliest := greatest(cn.issue_date, (SELECT issue_date FROM documents WHERE id = NEW.invoice_id AND company_id = NEW.company_id));
    IF NEW.applied_on IS NULL THEN
        NEW.applied_on := CASE WHEN cn.posted_at = now() THEN coalesce(earliest, current_date) ELSE greatest(current_date, earliest) END;
    ELSIF NEW.applied_on < earliest THEN
        RAISE EXCEPTION 'A credit is applied on or after its own date and the date of what it settles (%)', earliest USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION credit_applications_when() FROM PUBLIC;
CREATE TRIGGER credit_applications_when BEFORE INSERT ON credit_applications FOR EACH ROW EXECUTE FUNCTION credit_applications_when();

-- Rule 2.
CREATE TABLE application_log (
    id             uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id     uuid          NOT NULL REFERENCES companies (id),
    kind           text          NOT NULL CHECK (kind IN ('payment_allocation', 'credit_application')),
    event          text          NOT NULL CHECK (event IN ('applied', 'removed')),
    allocation_id  uuid,          -- payment_allocations.id: no reference, an allocation removed is deleted
    application_id uuid          REFERENCES credit_applications (id),
    payment_id     uuid          REFERENCES payments (id),
    credit_id      uuid          REFERENCES documents (id),   -- the credit note or supplier credit applied
    document_id    uuid          NOT NULL REFERENCES documents (id),   -- what it settles
    amount         numeric(20,2) NOT NULL,   -- + applied, - removed
    event_on       date          NOT NULL,
    recorded_by    uuid,
    recorded_at    timestamptz   NOT NULL DEFAULT now(),
    CHECK ((event = 'applied' AND amount > 0) OR (event = 'removed' AND amount < 0)),
    CHECK ((kind = 'payment_allocation') = (allocation_id IS NOT NULL AND payment_id IS NOT NULL AND application_id IS NULL AND credit_id IS NULL)),
    CHECK ((kind = 'credit_application') = (application_id IS NOT NULL AND credit_id IS NOT NULL AND allocation_id IS NULL AND payment_id IS NULL)),
    UNIQUE (allocation_id, event),
    UNIQUE (application_id, event)
);
CREATE INDEX application_log_document ON application_log (company_id, document_id);
CREATE INDEX application_log_payment ON application_log (company_id, payment_id) WHERE payment_id IS NOT NULL;
CREATE INDEX application_log_credit ON application_log (company_id, credit_id) WHERE credit_id IS NOT NULL;

-- Rule 3: the rows as they stand.
INSERT INTO application_log (company_id, kind, event, allocation_id, payment_id, document_id, amount, event_on)
SELECT company_id, 'payment_allocation', 'applied', id, payment_id, document_id, amount, applied_on FROM payment_allocations;
INSERT INTO application_log (company_id, kind, event, application_id, credit_id, document_id, amount, event_on, recorded_by, recorded_at)
SELECT company_id, 'credit_application', 'applied', id, credit_note_id, invoice_id, amount, applied_on, created_by, created_at FROM credit_applications;
INSERT INTO application_log (company_id, kind, event, application_id, credit_id, document_id, amount, event_on, recorded_by, recorded_at)
SELECT r.company_id, 'credit_application', 'removed', ca.id, ca.credit_note_id, ca.invoice_id, -ca.amount,
       coalesce((SELECT min(v.entry_date) FROM documents c
                   JOIN journal_entries v ON v.company_id = c.company_id AND v.source_type = 'reversal' AND v.source_id = c.journal_entry_id
                  WHERE c.id = ca.credit_note_id AND c.status = 'void'), r.reversed_at::date),
       r.reversed_by, r.reversed_at
  FROM credit_application_reversals r JOIN credit_applications ca ON ca.id = r.application_id;

-- The writers. Owner rights: the application role only reads the log.
CREATE FUNCTION payment_allocations_logged() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    removed date;
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO application_log (company_id, kind, event, allocation_id, payment_id, document_id, amount, event_on, recorded_by)
        VALUES (NEW.company_id, 'payment_allocation', 'applied', NEW.id, NEW.payment_id, NEW.document_id, NEW.amount, NEW.applied_on, app_user_id());
        RETURN NULL;
    END IF;
    removed := nullif(current_setting('ledgerly.removed_on', true), '')::date;
    IF removed IS NULL THEN
        SELECT min(v.entry_date) INTO removed
          FROM payments p JOIN journal_entries v ON v.company_id = p.company_id AND v.source_type = 'reversal' AND v.source_id = p.journal_entry_id
         WHERE p.id = OLD.payment_id AND p.company_id = OLD.company_id;
    END IF;
    INSERT INTO application_log (company_id, kind, event, allocation_id, payment_id, document_id, amount, event_on, recorded_by)
    VALUES (OLD.company_id, 'payment_allocation', 'removed', OLD.id, OLD.payment_id, OLD.document_id, -OLD.amount, coalesce(removed, current_date), app_user_id());
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION payment_allocations_logged() FROM PUBLIC;
CREATE TRIGGER payment_allocations_logged AFTER INSERT OR DELETE ON payment_allocations FOR EACH ROW EXECUTE FUNCTION payment_allocations_logged();

CREATE FUNCTION credit_applications_logged() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
BEGIN
    INSERT INTO application_log (company_id, kind, event, application_id, credit_id, document_id, amount, event_on, recorded_by)
    VALUES (NEW.company_id, 'credit_application', 'applied', NEW.id, NEW.credit_note_id, NEW.invoice_id, NEW.amount, NEW.applied_on, coalesce(NEW.created_by, app_user_id()));
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION credit_applications_logged() FROM PUBLIC;
CREATE TRIGGER credit_applications_logged AFTER INSERT ON credit_applications FOR EACH ROW EXECUTE FUNCTION credit_applications_logged();

CREATE FUNCTION credit_application_reversals_logged() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    ca record;
BEGIN
    SELECT id, credit_note_id, invoice_id, amount INTO ca FROM credit_applications WHERE id = NEW.application_id AND company_id = NEW.company_id;
    INSERT INTO application_log (company_id, kind, event, application_id, credit_id, document_id, amount, event_on, recorded_by)
    VALUES (NEW.company_id, 'credit_application', 'removed', ca.id, ca.credit_note_id, ca.invoice_id, -ca.amount,
            coalesce(nullif(current_setting('ledgerly.removed_on', true), '')::date, NEW.reversed_at::date), NEW.reversed_by);
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION credit_application_reversals_logged() FROM PUBLIC;
CREATE TRIGGER credit_application_reversals_logged AFTER INSERT ON credit_application_reversals
    FOR EACH ROW EXECUTE FUNCTION credit_application_reversals_logged();

-- The log is history: added to only from inside the triggers above, never changed, removed or emptied.
CREATE FUNCTION application_log_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF pg_trigger_depth() < 2 THEN
            RAISE EXCEPTION 'The application log is written only by the database, as settlements are made and removed' USING ERRCODE = 'insufficient_privilege';
        END IF;
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'The application log is history: never changed or removed' USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER application_log_append_only BEFORE INSERT OR UPDATE OR DELETE ON application_log
    FOR EACH ROW EXECUTE FUNCTION application_log_append_only();
CREATE TRIGGER application_log_not_emptied BEFORE TRUNCATE ON application_log
    FOR EACH STATEMENT EXECUTE FUNCTION application_log_append_only();

ALTER TABLE application_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON application_log
    USING (company_id = (SELECT app_company_id())) WITH CHECK (company_id = (SELECT app_company_id()));
REVOKE ALL ON application_log FROM {{app_role}};
GRANT SELECT ON application_log TO {{app_role}};
