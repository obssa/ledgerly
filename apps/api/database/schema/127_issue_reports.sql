-- Evenbooks core schema, part 127: issue reports (Report an issue, the testing phase's feedback tool).
--
-- Anyone signed in to a company may report what looks wrong on the page in front of them: a screenshot (marked up in the
-- browser), a voice message, a typed note, and the page's address with its tab. Evenbooks' own support staff work the
-- reports from the staff console and answer; the reporter then confirms the fix or reopens the report. Rules here:
--   1. A report is its reporter's own: under row-level security a user sees and makes only their own reports in the
--      company they are working in. Nobody else in the company sees them.
--   2. A report's status follows the issue_report machine below (006). The application never sets a status itself: the
--      reporter's answers (confirm, reopen, withdraw, close) go through issue_report_answer, which checks it is the
--      reporter's own report and an answer of theirs; staff moves (in progress, fixed, declined) only through
--      staff_issue_update, for a valid staff token (066).
--   3. Files (one screenshot and one voice message per report, and per reopening) and the thread of events are
--      append-only. A file is on a report of the same company, made by its reporter.
--   4. The page is a path inside the app (it starts with one "/"), never another site's address.
-- The files themselves are on the API's private disk, like attachments (063); the database records what they are.

INSERT INTO state_transitions (machine, from_state, to_state, action) VALUES
    ('issue_report', '',            'new',         'ReportIssue'),
    ('issue_report', 'new',         'in_progress', 'StartWork'),
    ('issue_report', 'new',         'fixed',       'MarkFixed'),
    ('issue_report', 'new',         'declined',    'DeclineIssue'),
    ('issue_report', 'new',         'withdrawn',   'WithdrawIssue'),
    ('issue_report', 'in_progress', 'fixed',       'MarkFixed'),
    ('issue_report', 'in_progress', 'declined',    'DeclineIssue'),
    ('issue_report', 'fixed',       'in_progress', 'StartWork'),
    ('issue_report', 'fixed',       'confirmed',   'ConfirmFix'),
    ('issue_report', 'fixed',       'reopened',    'ReopenIssue'),
    ('issue_report', 'declined',    'closed',      'AcceptDecline'),
    ('issue_report', 'declined',    'reopened',    'ReopenIssue'),
    ('issue_report', 'reopened',    'in_progress', 'StartWork'),
    ('issue_report', 'reopened',    'fixed',       'MarkFixed'),
    ('issue_report', 'reopened',    'declined',    'DeclineIssue');

CREATE TABLE issue_reports (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    number      bigint      GENERATED ALWAYS AS IDENTITY UNIQUE,   -- R-1, R-2…: one series for everyone, so staff and reporter say the same
    company_id  uuid        NOT NULL REFERENCES companies (id),
    reporter_id uuid        NOT NULL REFERENCES users (id),
    status      text        NOT NULL DEFAULT 'new'
                            CHECK (status IN ('new', 'in_progress', 'fixed', 'declined', 'reopened', 'confirmed', 'closed', 'withdrawn')),
    -- Rule 4.
    page_path   text        NOT NULL CHECK (length(page_path) BETWEEN 1 AND 2000 AND page_path ~ '^/' AND left(page_path, 2) <> '//'
                                            AND page_path !~ '[[:cntrl:][:space:]\\]'),
    page_title  text        CHECK (length(page_title) <= 200),
    tab_label   text        CHECK (length(tab_label) <= 100),
    note        text        CHECK (length(note) <= 2000),
    context     jsonb       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(context) = 'object' AND length(context::text) <= 8192),
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX issue_reports_reporter ON issue_reports (company_id, reporter_id, created_at DESC);
CREATE INDEX issue_reports_status ON issue_reports (status, updated_at DESC);

CREATE TRIGGER issue_reports_state_machine BEFORE INSERT OR UPDATE ON issue_reports
    FOR EACH ROW EXECUTE FUNCTION enforce_state_machine('issue_report');

-- What a report keeps from the moment it is made: only its status (and when it changed) ever moves.
CREATE FUNCTION issue_reports_valid() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND (NEW.id, NEW.number, NEW.company_id, NEW.reporter_id, NEW.page_path, NEW.page_title, NEW.tab_label, NEW.note, NEW.context, NEW.created_at)
        IS DISTINCT FROM (OLD.id, OLD.number, OLD.company_id, OLD.reporter_id, OLD.page_path, OLD.page_title, OLD.tab_label, OLD.note, OLD.context, OLD.created_at) THEN
        RAISE EXCEPTION 'A report keeps what was reported: only its status moves' USING ERRCODE = 'check_violation';
    END IF;
    IF TG_OP = 'INSERT' AND NEW.status <> 'new' THEN
        RAISE EXCEPTION 'A report starts as new' USING ERRCODE = 'check_violation';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
END $$;
CREATE TRIGGER issue_reports_valid BEFORE INSERT OR UPDATE ON issue_reports FOR EACH ROW EXECUTE FUNCTION issue_reports_valid();

CREATE FUNCTION issue_reports_kept() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Issue reports, their files and their threads are kept as made' USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER issue_reports_no_delete BEFORE DELETE ON issue_reports FOR EACH ROW EXECUTE FUNCTION issue_reports_kept();

-- The thread: every status change and every reply, by the reporter or by staff. Written only by the functions below.
CREATE TABLE issue_report_events (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id  uuid        NOT NULL REFERENCES companies (id),
    report_id   uuid        NOT NULL REFERENCES issue_reports (id),
    actor       text        NOT NULL CHECK (actor IN ('reporter', 'staff')),
    user_id     uuid        REFERENCES users (id),
    staff_id    uuid        REFERENCES staff_users (id),
    author_name text        NOT NULL CHECK (length(author_name) BETWEEN 1 AND 200),
    from_status text,
    to_status   text,
    body        text        CHECK (length(body) <= 2000),
    created_at  timestamptz NOT NULL DEFAULT now(),
    CHECK ((actor = 'reporter' AND user_id IS NOT NULL AND staff_id IS NULL) OR (actor = 'staff' AND staff_id IS NOT NULL AND user_id IS NULL)),
    CHECK (to_status IS NOT NULL OR length(btrim(coalesce(body, ''))) > 0)   -- a status change, a reply, or both
);
CREATE INDEX issue_report_events_report ON issue_report_events (report_id, created_at);

-- One screenshot and one voice message with the report, and again with each reopening (event_id).
CREATE TABLE issue_report_files (
    id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id   uuid        NOT NULL REFERENCES companies (id),
    report_id    uuid        NOT NULL REFERENCES issue_reports (id),
    event_id     uuid        REFERENCES issue_report_events (id),
    kind         text        NOT NULL CHECK (kind IN ('screenshot', 'voice')),
    content_type text        NOT NULL CHECK (content_type IN ('image/png', 'image/jpeg', 'image/webp', 'audio/webm', 'audio/ogg', 'audio/mp4')),
    size_bytes   integer     NOT NULL CHECK (size_bytes BETWEEN 1 AND 5242880),
    sha256       text        NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    storage_key  text        NOT NULL UNIQUE CHECK (storage_key ~ '^[0-9a-f]{40}$'),
    duration_ms  integer     CHECK (duration_ms BETWEEN 0 AND 600000),
    created_by   uuid        NOT NULL REFERENCES users (id),
    created_at   timestamptz NOT NULL DEFAULT now(),
    CHECK ((kind = 'screenshot') = (content_type LIKE 'image/%')),
    CHECK (kind = 'voice' OR duration_ms IS NULL)
);
CREATE UNIQUE INDEX issue_report_files_one ON issue_report_files (report_id, coalesce(event_id, '00000000-0000-0000-0000-000000000000'::uuid), kind);

-- Rule 3. Looked up under row-level security: the report must be the writer's own, in the same company.
CREATE FUNCTION issue_report_files_valid() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM issue_reports WHERE id = NEW.report_id AND company_id = NEW.company_id AND reporter_id = NEW.created_by) THEN
        RAISE EXCEPTION 'A file goes with a report of the company, by its reporter' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.event_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM issue_report_events WHERE id = NEW.event_id AND report_id = NEW.report_id AND actor = 'reporter') THEN
        RAISE EXCEPTION 'A file goes with an answer of the reporter on the same report' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER issue_report_files_valid BEFORE INSERT ON issue_report_files FOR EACH ROW EXECUTE FUNCTION issue_report_files_valid();
CREATE TRIGGER issue_report_files_no_changes BEFORE UPDATE OR DELETE ON issue_report_files FOR EACH ROW EXECUTE FUNCTION issue_reports_kept();
CREATE TRIGGER issue_report_events_no_changes BEFORE UPDATE OR DELETE ON issue_report_events FOR EACH ROW EXECUTE FUNCTION issue_reports_kept();

-- Rule 1.
ALTER TABLE issue_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_reports ON issue_reports
    USING (company_id = (SELECT app_company_id()) AND reporter_id = (SELECT app_user_id()))
    WITH CHECK (company_id = (SELECT app_company_id()) AND reporter_id = (SELECT app_user_id()));
ALTER TABLE issue_report_files ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_report_files ON issue_report_files
    USING (company_id = (SELECT app_company_id()) AND created_by = (SELECT app_user_id()))
    WITH CHECK (company_id = (SELECT app_company_id()) AND created_by = (SELECT app_user_id()));
ALTER TABLE issue_report_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_report_events ON issue_report_events FOR SELECT
    USING (company_id = (SELECT app_company_id()) AND report_id IN (SELECT id FROM issue_reports));
REVOKE ALL ON issue_reports, issue_report_files, issue_report_events FROM {{app_role}};
GRANT SELECT, INSERT ON issue_reports, issue_report_files TO {{app_role}};
GRANT SELECT ON issue_report_events TO {{app_role}};

-- Rule 2, the reporter's side: confirm a fix, accept a decline (closed), reopen (a reason is needed), or withdraw a new
-- report. Only the signed-in reporter's own report in the company they work in; returns the event, for files sent with it.
CREATE FUNCTION issue_report_answer(p_report uuid, p_to text, p_body text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    r issue_reports;
    who text;
    made uuid;
BEGIN
    SELECT * INTO r FROM issue_reports WHERE id = p_report AND company_id = app_company_id() AND reporter_id = app_user_id() FOR UPDATE;
    IF NOT FOUND OR app_user_id() IS NULL THEN
        RAISE EXCEPTION 'No such report' USING ERRCODE = 'no_data_found';
    END IF;
    IF p_to NOT IN ('confirmed', 'closed', 'reopened', 'withdrawn') THEN
        RAISE EXCEPTION 'A reporter confirms, closes, reopens or withdraws' USING ERRCODE = 'check_violation';
    END IF;
    IF p_to = r.status THEN
        RAISE EXCEPTION 'The report is % already', r.status USING ERRCODE = 'check_violation';
    END IF;
    IF p_to = 'reopened' AND length(btrim(coalesce(p_body, ''))) < 3 THEN
        RAISE EXCEPTION 'Say what is still wrong' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE issue_reports SET status = p_to WHERE id = r.id;   -- the state machine refuses any other move
    SELECT name INTO who FROM users WHERE id = r.reporter_id;
    INSERT INTO issue_report_events (company_id, report_id, actor, user_id, author_name, from_status, to_status, body)
    VALUES (r.company_id, r.id, 'reporter', r.reporter_id, coalesce(nullif(btrim(who), ''), 'Reporter'), r.status, p_to, nullif(btrim(coalesce(p_body, '')), ''))
    RETURNING id INTO made;
    RETURN made;
END $$;

-- Rule 2, the staff side. Every function works only for a valid staff token (staff_token_check, 066).
CREATE FUNCTION staff_issue_reports(p_token_hash text, p_group text, p_search text, p_limit integer, p_offset integer)
RETURNS TABLE (id uuid, number bigint, company_id uuid, company_name text, reporter_name text, status text, page_path text, page_title text,
               tab_label text, note text, has_screenshot boolean, has_voice boolean, created_at timestamptz, updated_at timestamptz, total bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
    SELECT r.id, r.number, r.company_id, coalesce(c.trading_name, c.legal_name), u.name, r.status, r.page_path, r.page_title, r.tab_label,
           left(r.note, 300),
           EXISTS (SELECT 1 FROM issue_report_files f WHERE f.report_id = r.id AND f.kind = 'screenshot'),
           EXISTS (SELECT 1 FROM issue_report_files f WHERE f.report_id = r.id AND f.kind = 'voice'),
           r.created_at, r.updated_at, count(*) OVER ()
      FROM issue_reports r JOIN companies c ON c.id = r.company_id JOIN users u ON u.id = r.reporter_id
     WHERE EXISTS (SELECT 1 FROM staff_token_check(p_token_hash))
       AND CASE coalesce(p_group, 'open')
             WHEN 'open' THEN r.status IN ('new', 'reopened', 'in_progress')
             WHEN 'waiting' THEN r.status IN ('fixed', 'declined')
             WHEN 'closed' THEN r.status IN ('confirmed', 'closed', 'withdrawn')
             ELSE true END
       AND (coalesce(p_search, '') = ''
            OR upper(btrim(p_search)) IN ('R-' || r.number, r.number::text)
            OR coalesce(r.note, '') || ' ' || r.page_path || ' ' || coalesce(r.page_title, '') || ' ' || coalesce(c.trading_name, '') || ' ' || c.legal_name
               ILIKE '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%')
     ORDER BY CASE r.status WHEN 'reopened' THEN 0 WHEN 'new' THEN 1 ELSE 2 END, r.updated_at DESC
     LIMIT least(greatest(coalesce(p_limit, 50), 1), 100) OFFSET greatest(coalesce(p_offset, 0), 0)
$$;

CREATE FUNCTION staff_issue_report(p_token_hash text, p_report uuid)
RETURNS TABLE (id uuid, number bigint, company_id uuid, company_name text, reporter_name text, status text, page_path text, page_title text,
               tab_label text, note text, context jsonb, created_at timestamptz, updated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
    SELECT r.id, r.number, r.company_id, coalesce(c.trading_name, c.legal_name), u.name, r.status, r.page_path, r.page_title, r.tab_label,
           r.note, r.context, r.created_at, r.updated_at
      FROM issue_reports r JOIN companies c ON c.id = r.company_id JOIN users u ON u.id = r.reporter_id
     WHERE r.id = p_report AND EXISTS (SELECT 1 FROM staff_token_check(p_token_hash))
$$;

CREATE FUNCTION staff_issue_events(p_token_hash text, p_report uuid)
RETURNS TABLE (id uuid, actor text, author_name text, from_status text, to_status text, body text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
    SELECT e.id, e.actor, e.author_name, e.from_status, e.to_status, e.body, e.created_at FROM issue_report_events e
     WHERE e.report_id = p_report AND EXISTS (SELECT 1 FROM staff_token_check(p_token_hash))
     ORDER BY e.created_at, e.id
$$;

CREATE FUNCTION staff_issue_files(p_token_hash text, p_report uuid)
RETURNS TABLE (id uuid, event_id uuid, kind text, content_type text, size_bytes integer, duration_ms integer, company_id uuid, storage_key text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
    SELECT f.id, f.event_id, f.kind, f.content_type, f.size_bytes, f.duration_ms, f.company_id, f.storage_key, f.created_at FROM issue_report_files f
     WHERE f.report_id = p_report AND EXISTS (SELECT 1 FROM staff_token_check(p_token_hash))
     ORDER BY f.created_at, f.kind
$$;

-- Staff move a report (in progress, fixed, declined) and/or reply. Returns who to tell, and the report's number.
CREATE FUNCTION staff_issue_update(p_token_hash text, p_report uuid, p_to text, p_body text)
RETURNS TABLE (reporter_email text, reporter_name text, number bigint, company_id uuid, status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    s record;
    r issue_reports;
BEGIN
    SELECT * INTO s FROM staff_token_check(p_token_hash);
    IF s.staff_id IS NULL THEN
        RAISE EXCEPTION 'Sign in as staff first' USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT * INTO r FROM issue_reports ir WHERE ir.id = p_report FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'No such report' USING ERRCODE = 'no_data_found';
    END IF;
    IF p_to IS NOT NULL AND p_to NOT IN ('in_progress', 'fixed', 'declined') THEN
        RAISE EXCEPTION 'Staff mark a report in progress, fixed or declined' USING ERRCODE = 'check_violation';
    END IF;
    IF p_to = 'declined' AND length(btrim(coalesce(p_body, ''))) < 3 THEN
        RAISE EXCEPTION 'Say why it is declined' USING ERRCODE = 'check_violation';
    END IF;
    IF p_to IS NULL AND length(btrim(coalesce(p_body, ''))) = 0 THEN
        RAISE EXCEPTION 'Write a reply or choose a status' USING ERRCODE = 'check_violation';
    END IF;
    IF p_to IS NOT NULL AND p_to <> r.status THEN
        UPDATE issue_reports ir SET status = p_to WHERE ir.id = r.id;   -- the state machine refuses any other move
    END IF;
    INSERT INTO issue_report_events (company_id, report_id, actor, staff_id, author_name, from_status, to_status, body)
    VALUES (r.company_id, r.id, 'staff', s.staff_id, s.name, CASE WHEN p_to IS NOT NULL AND p_to <> r.status THEN r.status END,
            CASE WHEN p_to IS NOT NULL AND p_to <> r.status THEN p_to END, nullif(btrim(coalesce(p_body, '')), ''));
    RETURN QUERY SELECT u.email, u.name, r.number, r.company_id, coalesce(CASE WHEN p_to IS NOT NULL THEN p_to END, r.status)
                   FROM users u WHERE u.id = r.reporter_id;
END $$;

REVOKE ALL ON FUNCTION issue_report_answer(uuid, text, text), staff_issue_reports(text, text, text, integer, integer), staff_issue_report(text, uuid),
    staff_issue_events(text, uuid), staff_issue_files(text, uuid), staff_issue_update(text, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION issue_report_answer(uuid, text, text), staff_issue_reports(text, text, text, integer, integer), staff_issue_report(text, uuid),
    staff_issue_events(text, uuid), staff_issue_files(text, uuid), staff_issue_update(text, uuid, text, text) TO {{app_role}};
