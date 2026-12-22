-- Evenbooks core schema, part 165: what the assistant was used for (assist events).
--
-- The assistant can open a form already filled in from what a person typed; the person checks it and saves it
-- themselves. Once saved, the record is logged here as prepared with the assistant, and its history says so (the audit
-- log). What the person typed is never kept: an event names a record, never words. The same table will hold, as their
-- steps land, a suggestion used or dismissed, a notice put aside, and that a person switched on the help that runs in
-- their own browser; those kinds are allowed now so the table does not change then. Rules here:
--   1. An event is its company's (row-level security) and is logged in the name of the person signed in.
--   2. Its kind is one of the five below. Its subject, when it has one, is one of the kinds of record listed; an event
--      of kind prepared always names its record, by type and id. The id is checked by the application, which loads the
--      record through its company-scoped model before logging it: records of different kinds live in different tables.
--   3. One record is logged as prepared at most once.
--   4. Its detail is a JSON object, at most 1000 bytes as text.
--   5. Events are add-only: never changed, removed or emptied. The application role reads and adds, nothing more.
-- Nothing in the ledger reads this table.

CREATE TABLE assist_events (
    id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id   uuid        NOT NULL REFERENCES companies (id),
    user_id      uuid        NOT NULL REFERENCES users (id),
    kind         text        NOT NULL CHECK (kind IN ('prepared', 'suggestion_used', 'suggestion_dismissed', 'insight_dismissed', 'on_device_on')),
    subject_type text        CHECK (subject_type IN ('invoice', 'bill', 'expense', 'quote', 'sales_order', 'journal_entry', 'customer', 'supplier',
                                                     'product', 'contact', 'insight')),
    subject_id   uuid,
    detail       jsonb       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(detail) = 'object' AND octet_length(detail::text) <= 1000),
    created_at   timestamptz NOT NULL DEFAULT now(),
    -- Rule 2.
    CONSTRAINT assist_events_prepared_names_its_record CHECK (kind <> 'prepared' OR (subject_type IS NOT NULL AND subject_id IS NOT NULL))
);
-- Rule 3.
CREATE UNIQUE INDEX assist_events_prepared_once ON assist_events (company_id, subject_type, subject_id) WHERE kind = 'prepared';
-- A person's own events of a kind, newest first.
CREATE INDEX assist_events_person_idx ON assist_events (company_id, user_id, kind, created_at DESC);

-- Rule 1, the person: an event is never logged in someone else's name.
CREATE FUNCTION assist_events_valid() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF app_user_id() IS NOT NULL AND NEW.user_id IS DISTINCT FROM app_user_id() THEN
        RAISE EXCEPTION 'An assist event is logged by the person signed in' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER assist_events_valid BEFORE INSERT ON assist_events FOR EACH ROW EXECUTE FUNCTION assist_events_valid();

-- Rule 5.
CREATE FUNCTION assist_events_kept() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'An assist event is kept as logged: never changed or removed' USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER assist_events_kept BEFORE UPDATE OR DELETE ON assist_events
    FOR EACH ROW EXECUTE FUNCTION assist_events_kept();
CREATE TRIGGER assist_events_not_emptied BEFORE TRUNCATE ON assist_events
    FOR EACH STATEMENT EXECUTE FUNCTION assist_events_kept();

-- Rule 1, the company.
ALTER TABLE assist_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON assist_events
    USING (company_id = (SELECT app_company_id())) WITH CHECK (company_id = (SELECT app_company_id()));
REVOKE ALL ON assist_events FROM {{app_role}};
GRANT SELECT, INSERT ON assist_events TO {{app_role}};
