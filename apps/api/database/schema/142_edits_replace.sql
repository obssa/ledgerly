-- Evenbooks core schema, part 142: an edit is not a reversal.
--
-- The story so far. A posted journal, invoice, credit note, bill, bank deposit or the opening balances is edited by
-- cancelling its entry on its own date and posting the corrected one (005, 130, 131). Until now the cancelling was an
-- ordinary reversal: the books ended with the old entry marked 'reversed', a "Reversal of ..." entry and a new entry
-- under a new entry number, and nothing in the ledger told a reversal the edit needed from one a person asked for.
--
-- The owner's decision (9 December 2026): an edit is made in place and its history is kept. The edited entry keeps its
-- entry number and shows the new figures; a reversal appears only when someone reverses or voids. Underneath nothing
-- is loosened: lines are never changed, the ledger is append-only, and the old version stays in the books untouched.
--
--   1. A third entry status, 'replaced', and journal_entries.replaces_id. An edit leaves three rows under one number:
--        the old entry     posted -> replaced (the only new move a posted entry may make)
--        its mirror        written 'replaced': source 'reversal' of the old entry, on the old entry's date
--        the successor     written 'posted', replaces_id = the old entry, of the same kind
--      Everything that lists entries or lines leaves out status 'replaced'; sums need nothing, because the old entry
--      and its mirror cancel on one date for every account, name and dimension (checked here, at commit).
--   2. An entry number is unique among the entries that stand (status <> 'replaced'); an edit takes no new number, so
--      the sequence stays gapless.
--   3. An entry is written 'posted' or, as a mirror, 'replaced'; never 'reversed'. A mirror names a replaced entry that
--      is not itself a reversal, with its date and number. A successor names a replaced entry of its company and kind,
--      with its number. One mirror and one successor per replaced entry; by commit a replaced entry has both, and it
--      and its mirror cancel exactly.
--   4. What follows: a journal version (130) is a replaced manual journal and the standing one that replaces it; a
--      deposit (131) is replaced with its entry replaced and voided with its entry reversed; a replaced journal leaves
--      no open item open (140), as a reversed one.
--   5. Edits made before this part are restated once, here: status and replaces_id only, never a line, an amount, a
--      date or a number (numbers already printed are kept, so an old edit's entries keep the different numbers they
--      have). Only pairs whose cancelling entry is on the old entry's date and cancels it exactly; anything else stays
--      as it is. The restatement ends by checking every replaced entry in the books.
-- Row-level security and grants are unchanged: no new table, and the application role gains nothing (the guard below
-- lets it move a status along the two allowed moves and change no other column, replaces_id included).

-- 1. The status, the link and the number.
ALTER TABLE journal_entries DROP CONSTRAINT journal_entries_status_check;
ALTER TABLE journal_entries ADD CONSTRAINT journal_entries_status_check CHECK (status IN ('posted', 'reversed', 'replaced'));
ALTER TABLE journal_entries
    ADD COLUMN replaces_id uuid,
    ADD CONSTRAINT journal_entries_replaces_fk FOREIGN KEY (company_id, replaces_id) REFERENCES journal_entries (company_id, id),
    ADD CONSTRAINT journal_entries_replaces_other CHECK (replaces_id IS NULL OR replaces_id <> id);

INSERT INTO state_transitions (machine, from_state, to_state, action) VALUES
    ('journal_entry', 'posted', 'replaced', 'EditEntry'),
    ('journal_entry', '',       'replaced', 'EditEntry');

-- 2. One standing entry per number. The plain index keeps "newest first" reads as they were.
ALTER TABLE journal_entries DROP CONSTRAINT journal_entries_company_id_number_key;
CREATE UNIQUE INDEX journal_entries_number_standing ON journal_entries (company_id, number) WHERE status <> 'replaced';
CREATE INDEX journal_entries_number_idx ON journal_entries (company_id, number);
-- One successor and one mirror per replaced entry.
CREATE UNIQUE INDEX journal_entries_one_successor ON journal_entries (company_id, replaces_id) WHERE replaces_id IS NOT NULL;
CREATE UNIQUE INDEX journal_entries_one_mirror ON journal_entries (company_id, source_id)
    WHERE source_type = 'reversal' AND status = 'replaced';

-- Whether an entry and the entry that cancels it come to nothing for every account, name and dimension, in the
-- company's currency and in the entry's own.
CREATE FUNCTION journal_entries_cancel_out(p_company_id uuid, p_entry_id uuid, p_mirror_id uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT NOT EXISTS (
        SELECT 1 FROM journal_lines
         WHERE company_id = p_company_id AND journal_entry_id IN (p_entry_id, p_mirror_id)
         GROUP BY account_id, contact_id, location_id, class_id, project_id
        HAVING sum(debit - credit) <> 0 OR sum(amount_txn) <> 0)
$$;

-- The guard of 002, with the one new move: posted -> replaced, for an entry that is not a reversal. No other column
-- changes with either move, and a reversed or replaced entry never changes again.
CREATE OR REPLACE FUNCTION ledger_guard_entry_changes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Posted journal entries cannot be deleted' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF OLD.status = 'posted'
       AND (NEW.status = 'reversed' OR (NEW.status = 'replaced' AND OLD.source_type <> 'reversal'))
       AND (to_jsonb(NEW) - 'status') = (to_jsonb(OLD) - 'status') THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Posted journal entries are immutable; post a reversing entry instead'
        USING ERRCODE = 'insufficient_privilege';
END $$;

-- 3. What an entry may be written as.
CREATE FUNCTION journal_entries_replace_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    was record;
BEGIN
    IF NEW.status NOT IN ('posted', 'replaced') THEN
        RAISE EXCEPTION 'An entry is written posted: it is reversed or replaced afterwards' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'replaced' THEN
        IF NEW.source_type <> 'reversal' OR NEW.source_id IS NULL OR NEW.replaces_id IS NOT NULL THEN
            RAISE EXCEPTION 'Only the entry that cancels an edited entry is written as replaced' USING ERRCODE = 'check_violation';
        END IF;
        SELECT status, source_type, entry_date, number INTO was
          FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.source_id;
        IF NOT FOUND OR was.status <> 'replaced' OR was.source_type = 'reversal'
           OR was.entry_date <> NEW.entry_date OR was.number <> NEW.number THEN
            RAISE EXCEPTION 'The entry that cancels an edited entry names that entry, replaced, with its date and its number'
                USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.replaces_id IS NOT NULL THEN
        SELECT status, source_type, number INTO was
          FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.replaces_id;
        IF NOT FOUND OR was.status <> 'replaced' OR was.source_type = 'reversal'
           OR was.source_type <> NEW.source_type OR was.number <> NEW.number THEN
            RAISE EXCEPTION 'An edited entry replaces a replaced entry of its company and kind, under its number'
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION journal_entries_replace_valid() FROM PUBLIC;
CREATE TRIGGER journal_entries_replace_valid BEFORE INSERT ON journal_entries
    FOR EACH ROW EXECUTE FUNCTION journal_entries_replace_valid();

-- By commit, a replaced entry has its mirror and its successor, and it and its mirror cancel exactly. (The numbers are
-- checked as the rows are written, above: entries edited before this part keep the numbers they had.)
CREATE FUNCTION journal_entries_replaced_complete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    mirrors integer;
    mirror uuid;
    successors integer;
BEGIN
    IF NEW.status <> 'replaced' OR NEW.source_type = 'reversal' THEN
        RETURN NULL;
    END IF;
    SELECT count(*), (array_agg(id))[1] INTO mirrors, mirror FROM journal_entries
     WHERE company_id = NEW.company_id AND source_type = 'reversal' AND source_id = NEW.id
       AND status = 'replaced' AND entry_date = NEW.entry_date;
    SELECT count(*) INTO successors FROM journal_entries
     WHERE company_id = NEW.company_id AND replaces_id = NEW.id AND source_type = NEW.source_type;
    IF mirrors <> 1 OR successors <> 1 THEN
        RAISE EXCEPTION 'A replaced entry has the entry that cancels it on its date, and the entry that replaces it: entry % has % and %',
            NEW.number, mirrors, successors USING ERRCODE = 'check_violation';
    END IF;
    IF NOT journal_entries_cancel_out(NEW.company_id, NEW.id, mirror) THEN
        RAISE EXCEPTION 'A replaced entry and the entry that cancels it come to nothing on every account: entry % does not', NEW.number
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION journal_entries_replaced_complete() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER journal_entries_replaced_complete AFTER UPDATE OF status ON journal_entries
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION journal_entries_replaced_complete();

-- 4. What follows.
-- 130: a version is a manual journal the edit replaced, and the standing manual journal written in its place.
CREATE OR REPLACE FUNCTION journal_versions_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    chain uuid;
    next_version int;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.journal_entry_id
                    AND source_type = 'manual' AND status = 'replaced') THEN
        RAISE EXCEPTION 'A journal version is a manual journal that the edit replaced' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.replaced_by
                    AND source_type = 'manual' AND status = 'posted' AND replaces_id = NEW.journal_entry_id) THEN
        RAISE EXCEPTION 'An edited journal is replaced by the standing manual journal written in its place' USING ERRCODE = 'check_violation';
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

-- 131: a deposit is voided once its entry is reversed, and replaced once its entry is replaced by the edit.
CREATE OR REPLACE FUNCTION bank_deposits_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    base char(3);
    acct record;
    old_row record;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF (NEW.id, NEW.company_id, NEW.number, NEW.version, NEW.replaces_id, NEW.edit_reason, NEW.deposit_date, NEW.bank_account_id,
            NEW.currency, NEW.memo, NEW.slip_number, NEW.cash_back_account_id, NEW.cash_back_amount, NEW.cash_back_memo, NEW.total,
            NEW.journal_entry_id, NEW.created_by, NEW.created_at)
           IS DISTINCT FROM
           (OLD.id, OLD.company_id, OLD.number, OLD.version, OLD.replaces_id, OLD.edit_reason, OLD.deposit_date, OLD.bank_account_id,
            OLD.currency, OLD.memo, OLD.slip_number, OLD.cash_back_account_id, OLD.cash_back_amount, OLD.cash_back_memo, OLD.total,
            OLD.journal_entry_id, OLD.created_by, OLD.created_at) THEN
            RAISE EXCEPTION 'A posted deposit is not changed: edit it (a new version) or void it' USING ERRCODE = 'check_violation';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.journal_entry_id
                        AND status = CASE WHEN NEW.status = 'replaced' THEN 'replaced' ELSE 'reversed' END) THEN
            RAISE EXCEPTION 'Deposit % is voided only once its entry is reversed, and replaced only once its entry is replaced', NEW.number
                USING ERRCODE = 'check_violation';
        END IF;
        IF NEW.status = 'voided' AND app_user_id() IS NOT NULL AND NEW.voided_by IS DISTINCT FROM app_user_id() THEN
            RAISE EXCEPTION 'A deposit is voided by the person signed in' USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;

    IF app_user_id() IS NOT NULL AND NEW.created_by IS DISTINCT FROM app_user_id() THEN
        RAISE EXCEPTION 'A deposit is made by the person signed in' USING ERRCODE = 'check_violation';
    END IF;
    SELECT base_currency INTO base FROM companies WHERE id = NEW.company_id;
    SELECT company_id, subtype, system_key, currency, is_active INTO acct FROM accounts WHERE id = NEW.bank_account_id;
    IF acct.company_id IS DISTINCT FROM NEW.company_id OR NOT acct.is_active OR acct.system_key IS NOT DISTINCT FROM 'undeposited_funds'
       OR acct.subtype IS NULL OR acct.subtype NOT IN ('bank', 'mobile_money', 'cash') THEN
        RAISE EXCEPTION 'A deposit goes into an active bank, wallet or cash account of the company' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.currency IS DISTINCT FROM coalesce(acct.currency, base) THEN
        RAISE EXCEPTION 'A deposit is in its account''s currency (%)', coalesce(acct.currency, base) USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.cash_back_account_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM accounts WHERE id = NEW.cash_back_account_id AND company_id = NEW.company_id AND is_active) THEN
        RAISE EXCEPTION 'Cash back goes to an active account of the company' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.journal_entry_id
                    AND source_type = 'deposit' AND source_id = NEW.id AND status = 'posted' AND entry_date = NEW.deposit_date) THEN
        RAISE EXCEPTION 'A deposit names its own posted entry, of its date' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.replaces_id IS NULL THEN
        IF EXISTS (SELECT 1 FROM bank_deposits WHERE company_id = NEW.company_id AND number = NEW.number) THEN
            RAISE EXCEPTION 'Deposit % already exists', NEW.number USING ERRCODE = 'unique_violation';
        END IF;
    ELSE
        SELECT company_id, number, version, status, journal_entry_id INTO old_row FROM bank_deposits WHERE id = NEW.replaces_id;
        IF old_row.company_id IS DISTINCT FROM NEW.company_id OR old_row.status IS DISTINCT FROM 'replaced'
           OR old_row.number <> NEW.number OR NEW.version <> old_row.version + 1 THEN
            RAISE EXCEPTION 'An edited deposit follows the version it replaced, under its number' USING ERRCODE = 'check_violation';
        END IF;
        -- Its entry is the one written in place of that version's entry.
        IF NOT EXISTS (SELECT 1 FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.journal_entry_id
                        AND replaces_id = old_row.journal_entry_id) THEN
            RAISE EXCEPTION 'An edited deposit''s entry replaces the entry of the version before' USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    RETURN NEW;
END $$;

-- 140: by commit, a reversed or replaced journal has no open item left.
CREATE OR REPLACE FUNCTION journal_entries_items_closed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
BEGIN
    IF NEW.status IN ('reversed', 'replaced') AND EXISTS (SELECT 1 FROM journal_open_items
                                            WHERE company_id = NEW.company_id AND journal_entry_id = NEW.id AND status = 'open') THEN
        RAISE EXCEPTION 'A reversed or edited journal leaves no open item: its open items close on the date it is cancelled' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END $$;

-- 5. Edits made before this part, restated once. The guard above is set aside for this block only, for exactly the
-- two changes the restatement makes (a status to 'replaced', a replaces_id filled in), and put back as it is written
-- above before the block checks its own work. One statement: all of it happens, or none.
DO $$
DECLARE
    final_guard text := pg_get_functiondef('ledger_guard_entry_changes()'::regprocedure);
    p record;
    restated integer := 0;
    wrong integer;
BEGIN
    EXECUTE $guard$
        CREATE OR REPLACE FUNCTION ledger_guard_entry_changes() RETURNS trigger LANGUAGE plpgsql AS $body$
        BEGIN
            IF TG_OP = 'UPDATE'
               AND (to_jsonb(NEW) - 'status' - 'replaces_id') = (to_jsonb(OLD) - 'status' - 'replaces_id')
               AND ((OLD.status IN ('posted', 'reversed') AND NEW.status = 'replaced' AND NEW.replaces_id IS NOT DISTINCT FROM OLD.replaces_id)
                    OR (NEW.status = OLD.status AND OLD.replaces_id IS NULL AND NEW.replaces_id IS NOT NULL)) THEN
                RETURN NEW;
            END IF;
            RAISE EXCEPTION 'Posted journal entries are immutable; post a reversing entry instead' USING ERRCODE = 'insufficient_privilege';
        END $body$
    $guard$;

    FOR p IN
        WITH candidates AS (
            -- Manual journals (130): the entry each version was, and the entry written in its place.
            SELECT v.company_id, v.journal_entry_id AS old_id, v.replaced_by AS new_id FROM journal_versions v
            UNION
            -- Documents (005): an entry a version was posted with that is no longer the document's own (a version saved
            -- for a change of number keeps the document's entry, and is left out); in its place came the next version's
            -- entry, or the document's entry as it stands.
            SELECT v.company_id, v.journal_entry_id,
                   coalesce((SELECT n.journal_entry_id FROM document_versions n
                              WHERE n.company_id = v.company_id AND n.document_id = v.document_id AND n.version > v.version
                                AND n.journal_entry_id IS NOT NULL AND n.journal_entry_id <> v.journal_entry_id
                              ORDER BY n.version LIMIT 1), d.journal_entry_id)
              FROM document_versions v JOIN documents d ON d.company_id = v.company_id AND d.id = v.document_id
             WHERE v.journal_entry_id IS NOT NULL AND v.journal_entry_id IS DISTINCT FROM d.journal_entry_id
            UNION
            -- Bank deposits (131): a replaced version's entry, and the entry of the version that replaced it.
            SELECT n.company_id, o.journal_entry_id, n.journal_entry_id
              FROM bank_deposits n JOIN bank_deposits o ON o.id = n.replaces_id AND o.company_id = n.company_id
             WHERE o.status = 'replaced'
            UNION
            -- Opening balances entered again: the opening entry written in the transaction that cancelled the one before.
            SELECT o.company_id, o.id,
                   (SELECT s.id FROM journal_entries s
                     WHERE s.company_id = o.company_id AND s.source_type = 'opening' AND s.source_id IS NULL
                       AND s.posted_at = m.posted_at AND s.id <> o.id
                     ORDER BY s.number LIMIT 1)
              FROM journal_entries o
              JOIN journal_entries m ON m.company_id = o.company_id AND m.source_type = 'reversal' AND m.source_id = o.id
             WHERE o.source_type = 'opening' AND o.source_id IS NULL AND o.status = 'reversed'
        ), pairs AS (
            SELECT c.company_id, c.old_id, c.new_id, m.id AS mirror_id,
                   count(*) OVER (PARTITION BY c.company_id, c.old_id) AS per_old,
                   count(*) OVER (PARTITION BY c.company_id, c.new_id) AS per_new
              FROM candidates c
              JOIN journal_entries o ON o.company_id = c.company_id AND o.id = c.old_id
              JOIN journal_entries s ON s.company_id = c.company_id AND s.id = c.new_id
              JOIN journal_entries m ON m.company_id = c.company_id AND m.source_type = 'reversal' AND m.source_id = c.old_id
             WHERE c.new_id <> c.old_id
               AND o.status = 'reversed' AND o.source_type <> 'reversal'
               AND m.status = 'posted' AND m.entry_date = o.entry_date
               AND s.source_type = o.source_type AND s.replaces_id IS NULL
               AND journal_entries_cancel_out(c.company_id, o.id, m.id)
        )
        SELECT company_id, old_id, new_id, mirror_id FROM pairs WHERE per_old = 1 AND per_new = 1
    LOOP
        UPDATE journal_entries SET status = 'replaced' WHERE company_id = p.company_id AND id = p.old_id;
        UPDATE journal_entries SET status = 'replaced' WHERE company_id = p.company_id AND id = p.mirror_id;
        UPDATE journal_entries SET replaces_id = p.old_id WHERE company_id = p.company_id AND id = p.new_id;
        restated := restated + 1;
    END LOOP;

    EXECUTE final_guard;

    -- Its own work, checked over every entry in the books: a replaced entry has one mirror on its date that cancels it
    -- exactly and one successor of its kind; a mirror and a successor each name a replaced entry.
    SELECT count(*) INTO wrong FROM journal_entries o
     WHERE o.status = 'replaced' AND o.source_type <> 'reversal'
       AND ((SELECT count(*) FROM journal_entries m
              WHERE m.company_id = o.company_id AND m.source_type = 'reversal' AND m.source_id = o.id
                AND m.status = 'replaced' AND m.entry_date = o.entry_date
                AND journal_entries_cancel_out(o.company_id, o.id, m.id)) <> 1
            OR (SELECT count(*) FROM journal_entries s
                 WHERE s.company_id = o.company_id AND s.replaces_id = o.id AND s.source_type = o.source_type) <> 1);
    IF wrong > 0 THEN
        RAISE EXCEPTION 'Restating earlier edits: % replaced entries are without their cancelling entry or their successor', wrong;
    END IF;
    SELECT count(*) INTO wrong FROM journal_entries e
     WHERE (e.status = 'replaced' AND e.source_type = 'reversal'
            AND NOT EXISTS (SELECT 1 FROM journal_entries o WHERE o.company_id = e.company_id AND o.id = e.source_id
                             AND o.status = 'replaced' AND o.source_type <> 'reversal'))
        OR (e.replaces_id IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM journal_entries o WHERE o.company_id = e.company_id AND o.id = e.replaces_id
                             AND o.status = 'replaced' AND o.source_type = e.source_type));
    IF wrong > 0 THEN
        RAISE EXCEPTION 'Restating earlier edits: % entries cancel or replace an entry that is not replaced', wrong;
    END IF;
    RAISE NOTICE 'Earlier edits restated: % entries now replaced in place', restated;
END $$;
