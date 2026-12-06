-- Evenbooks core schema, part 130: a journal's own number, its currency when asked, and edits that keep every version.
--
-- 1. journal_entries.reference: the journal number the accountant gives a manual journal ("JE-0042"), beside the
--    books' own gapless number. No two standing manual journals of a company share one (letters compared without
--    case); a reversed journal's number is free again, which is how an edited journal keeps its number.
-- 2. journal_requests: a journal waiting for approval keeps its number, currency and rate, and may be the edit of a
--    posted journal (replaces_entry_id, with the reason). Its states move through state_transitions like every other
--    machine: pending, then approved, rejected or withdrawn, each final.
-- 3. journal_versions: a posted manual journal is edited by reversing it and posting the corrected one, never by
--    changing it. Each edit leaves a row here: the journal as it was (snapshot), the entry it was, the entry that
--    replaced it, who, when and why. Rows chain the versions of one journal (chain_id: its first entry). Append-only:
--    the application may add rows, never change or remove them, and a row must describe a real edit.

-- 1. The journal number
ALTER TABLE journal_entries ADD COLUMN reference text
    CHECK (reference IS NULL OR (length(reference) BETWEEN 1 AND 40 AND reference = btrim(reference)));

CREATE FUNCTION journal_entries_reference_free() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    taken bigint;
BEGIN
    IF NEW.reference IS NULL THEN
        RETURN NEW;
    END IF;
    IF NEW.source_type <> 'manual' THEN
        RAISE EXCEPTION 'Only a manual journal has a journal number' USING ERRCODE = 'check_violation';
    END IF;
    -- Two journals given the same number at the same moment: the second waits for the first, then sees it.
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.company_id::text || '/journal-reference/' || lower(NEW.reference), 0));
    SELECT number INTO taken FROM journal_entries
     WHERE company_id = NEW.company_id AND source_type = 'manual' AND status = 'posted' AND lower(reference) = lower(NEW.reference)
     LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'Journal no. % is already used by entry #%', NEW.reference, taken USING ERRCODE = 'unique_violation';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER journal_entries_reference_free BEFORE INSERT ON journal_entries
    FOR EACH ROW EXECUTE FUNCTION journal_entries_reference_free();
CREATE INDEX journal_entries_reference_idx ON journal_entries (company_id, lower(reference)) WHERE reference IS NOT NULL;

-- 2. Requests: what was asked, in full. A memo runs to several lines now (up to 4000 characters, as an entry's may).
ALTER TABLE journal_requests DROP CONSTRAINT journal_requests_memo_check;
ALTER TABLE journal_requests ADD CONSTRAINT journal_requests_memo_check CHECK (length(memo) BETWEEN 3 AND 4000);
ALTER TABLE journal_requests
    ADD COLUMN currency char(3),
    ADD COLUMN fx_rate numeric(18,6) NOT NULL DEFAULT 1 CHECK (fx_rate > 0),
    ADD COLUMN reference text CHECK (reference IS NULL OR (length(reference) BETWEEN 1 AND 40 AND reference = btrim(reference))),
    ADD COLUMN replaces_entry_id uuid,
    ADD COLUMN edit_reason text CHECK (edit_reason IS NULL OR length(btrim(edit_reason)) BETWEEN 3 AND 500),
    ADD CONSTRAINT journal_requests_replaces_fk FOREIGN KEY (company_id, replaces_entry_id) REFERENCES journal_entries (company_id, id),
    ADD CONSTRAINT journal_requests_edit_has_reason CHECK ((replaces_entry_id IS NULL) = (edit_reason IS NULL));

CREATE OR REPLACE FUNCTION journal_requests_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'pending' THEN
            RAISE EXCEPTION 'A request starts waiting for approval' USING ERRCODE = 'check_violation';
        END IF;
        IF app_user_id() IS NOT NULL AND NEW.requested_by IS DISTINCT FROM app_user_id() THEN
            RAISE EXCEPTION 'A request is made by the person signed in' USING ERRCODE = 'check_violation';
        END IF;
        IF NEW.replaces_entry_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.replaces_entry_id AND source_type = 'manual' AND status = 'posted') THEN
            RAISE EXCEPTION 'Only a standing manual journal is edited' USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF OLD.status <> 'pending' THEN
        RAISE EXCEPTION 'This request is already %', OLD.status USING ERRCODE = 'check_violation';
    END IF;
    IF (NEW.company_id, NEW.entry_date, NEW.memo, NEW.lines, NEW.total, NEW.requested_by, NEW.created_at, NEW.reverse_on,
        NEW.currency, NEW.fx_rate, NEW.reference, NEW.replaces_entry_id, NEW.edit_reason)
       IS DISTINCT FROM (OLD.company_id, OLD.entry_date, OLD.memo, OLD.lines, OLD.total, OLD.requested_by, OLD.created_at, OLD.reverse_on,
        OLD.currency, OLD.fx_rate, OLD.reference, OLD.replaces_entry_id, OLD.edit_reason) THEN
        RAISE EXCEPTION 'What was asked does not change: withdraw it and ask again' USING ERRCODE = 'check_violation';
    END IF;
    IF app_user_id() IS NOT NULL AND NEW.decided_by IS DISTINCT FROM app_user_id() THEN
        RAISE EXCEPTION 'A request is decided by the person signed in' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status IN ('approved', 'rejected') AND NEW.decided_by = NEW.requested_by THEN
        RAISE EXCEPTION 'Someone other than the person who asked approves or rejects a journal' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'approved' AND NOT EXISTS (
        SELECT 1 FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.journal_entry_id AND source_type = 'manual' AND source_id = NEW.id) THEN
        RAISE EXCEPTION 'An approved request names the manual journal it posted' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

INSERT INTO state_transitions (machine, from_state, to_state, action) VALUES
    ('journal_request', '',        'pending',   'RequestJournal'),
    ('journal_request', 'pending', 'approved',  'ApproveJournal'),
    ('journal_request', 'pending', 'rejected',  'RejectJournal'),
    ('journal_request', 'pending', 'withdrawn', 'WithdrawJournal');
CREATE TRIGGER journal_requests_state_machine BEFORE INSERT OR UPDATE ON journal_requests
    FOR EACH ROW EXECUTE FUNCTION enforce_state_machine('journal_request');

-- 3. Versions of an edited journal
CREATE TABLE journal_versions (
    id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id       uuid        NOT NULL REFERENCES companies (id),
    chain_id         uuid        NOT NULL,                 -- the journal's first entry: every version of it shares this
    version          integer     NOT NULL CHECK (version >= 1),
    journal_entry_id uuid        NOT NULL,                 -- the entry this version was (reversed by the edit)
    replaced_by      uuid        NOT NULL,                 -- the corrected entry posted in its place
    snapshot         jsonb       NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
    reason           text        NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 500),
    edited_by        uuid        REFERENCES users (id),
    created_at       timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, chain_id, version),
    UNIQUE (company_id, journal_entry_id),
    UNIQUE (company_id, replaced_by),
    CHECK (journal_entry_id <> replaced_by),
    FOREIGN KEY (company_id, journal_entry_id) REFERENCES journal_entries (company_id, id),
    FOREIGN KEY (company_id, replaced_by) REFERENCES journal_entries (company_id, id)
);
CREATE INDEX journal_versions_chain_idx ON journal_versions (company_id, chain_id, version);

CREATE FUNCTION journal_versions_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    chain uuid;
    next_version int;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.journal_entry_id
                    AND source_type = 'manual' AND status = 'reversed') THEN
        RAISE EXCEPTION 'A journal version is a manual journal that the edit reversed' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.replaced_by
                    AND source_type = 'manual' AND status = 'posted') THEN
        RAISE EXCEPTION 'An edited journal is replaced by a standing manual journal' USING ERRCODE = 'check_violation';
    END IF;
    IF app_user_id() IS NOT NULL AND NEW.edited_by IS DISTINCT FROM app_user_id() THEN
        RAISE EXCEPTION 'A journal is edited by the person signed in' USING ERRCODE = 'check_violation';
    END IF;
    SELECT chain_id INTO chain FROM journal_versions WHERE company_id = NEW.company_id AND replaced_by = NEW.journal_entry_id;
    chain := coalesce(chain, NEW.journal_entry_id);
    SELECT coalesce(max(version), 0) + 1 INTO next_version FROM journal_versions WHERE company_id = NEW.company_id AND chain_id = chain;
    IF NEW.chain_id IS DISTINCT FROM chain OR NEW.version IS DISTINCT FROM next_version THEN
        RAISE EXCEPTION 'Journal versions follow one another: this is version % of %', next_version, chain USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER journal_versions_valid BEFORE INSERT ON journal_versions
    FOR EACH ROW EXECUTE FUNCTION journal_versions_valid();

ALTER TABLE journal_versions ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON journal_versions
    USING (company_id = (SELECT app_company_id())) WITH CHECK (company_id = (SELECT app_company_id()));
REVOKE ALL ON journal_versions FROM {{app_role}};
GRANT SELECT, INSERT ON journal_versions TO {{app_role}};
