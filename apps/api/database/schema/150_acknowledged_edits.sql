-- Evenbooks core schema, part 150: an edit of what the bank's statement agrees with, after a warning.
--
-- The story so far. An entry that is ticked in a completed reconciliation (028) or explains a bank statement line (027)
-- is never edited, voided or reversed, and nothing is posted to an account on or before the date it is reconciled
-- through: "undo the reconciliation first". The owner's decision (11 December 2026): the person is told exactly what
-- the change touches and decides; a change to a reconciled line keeps the reconciliation and flags the change.
--
-- Nothing is switched off for that. Each rule stays, and takes one more case: a change made under an acknowledgement
-- that is on record, written in the same transaction, for that one entry.
--
--   1. edit_overrides: the acknowledgement. Who confirmed what (reconciled, matched, closed_period, closed_year), for
--      which standing entry, why, and in which transaction. Append-only. It opens nothing by being there: each rule
--      below asks for the row of this transaction, of this company, for the entry being replaced or reversed, naming
--      the kind that rule is about. A transaction later it opens nothing.
--   2. reconciliation_changes: what an acknowledged change did to a completed reconciliation, line by line.
--      'carried': the tick went to the line written in the old line's place, same account, same amount, still on or
--      before the statement date; the reconciliation agrees as it did, so this is a trail and not a difference.
--      'released': the tick was taken off; the old and the new amount and date say what changed. Append-only. The
--      amounts and dates are the lines' own: the database fills them in.
--   3. The reconciled period (028, rule 4): a line dated on or before the account's latest statement date is still
--      refused, unless its entry cancels (a reversal, or the mirror of an edit) or replaces (the successor of an edit,
--      142) an entry acknowledged as 'reconciled' in this transaction. A plain new entry is refused as before.
--   4. A completed reconciliation's ticks (028, rule 2): still never added, and changed or removed only two ways,
--      both under an acknowledgement of 'reconciled' for the ticked line's entry: moved from a line of the replaced
--      entry to a line of its successor on the same account for the same amount, dated on or before the statement
--      date; or removed, once that entry is replaced or reversed. Either way its record (2) is there by commit. The
--      reconciliation's own row (dates, balances, the saved report, its status) is untouched by this part.
--   5. A statement line's match (027, rule 3): moved without going back to review only from a line of the replaced
--      entry to a line of its successor on the same account for the same amount, under an acknowledgement of
--      'matched'. A reconciled statement line goes back to review (the one new transition, reconciled -> imported)
--      only once the entry behind it is replaced or reversed under such an acknowledgement.
--
-- Why releasing a tick trips nothing. A reconciliation's difference is checked when it is completed (028:
-- reconciliations_valid, the draft's last save) and never again; its opening and ending balance and its report are
-- frozen, and the next reconciliation starts from the frozen ending balance, not from a sum of ticks. So a released
-- tick leaves every stored figure as it was, and the released line is simply open again for the next statement. What
-- must not be lost is that it happened: that is rule 4's record, enforced here rather than left to the caller.
--
-- Closed books are not part of this file: an owner or admin reopens and closes them again around the edit, as before
-- (008), and that is already on record.

INSERT INTO state_transitions (machine, from_state, to_state, action) VALUES
    ('bank_transaction', 'reconciled', 'imported', 'ReleaseAfterEdit');

-- 1. The acknowledgement.
CREATE TABLE edit_overrides (
    id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id       uuid        NOT NULL REFERENCES companies (id),
    journal_entry_id uuid        NOT NULL,   -- the entry being replaced or reversed
    kinds            text[]      NOT NULL
                     CHECK (cardinality(kinds) >= 1 AND kinds <@ ARRAY['reconciled', 'matched', 'closed_period', 'closed_year']::text[]),
    reason           text        NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 500),
    user_id          uuid        NOT NULL REFERENCES users (id),
    created_at       timestamptz NOT NULL DEFAULT now(),
    txid             bigint      NOT NULL DEFAULT txid_current(),
    FOREIGN KEY (company_id, journal_entry_id) REFERENCES journal_entries (company_id, id)
);
CREATE INDEX edit_overrides_entry_idx ON edit_overrides (company_id, journal_entry_id);

-- Written by the person signed in, for an entry of the company that stands, stamped by the database with this
-- transaction: neither the time nor the transaction is the caller's to say.
CREATE FUNCTION edit_overrides_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
BEGIN
    IF app_user_id() IS NOT NULL AND NEW.user_id IS DISTINCT FROM app_user_id() THEN
        RAISE EXCEPTION 'A change is confirmed by the person signed in' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.journal_entry_id AND status = 'posted') THEN
        RAISE EXCEPTION 'A change is confirmed for an entry of the company that stands, before it is edited or reversed'
            USING ERRCODE = 'check_violation';
    END IF;
    NEW.created_at := now();
    NEW.txid := txid_current();
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION edit_overrides_valid() FROM PUBLIC;
CREATE TRIGGER edit_overrides_valid BEFORE INSERT ON edit_overrides FOR EACH ROW EXECUTE FUNCTION edit_overrides_valid();

CREATE FUNCTION edit_records_kept() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% is history: what was confirmed and what it changed is never rewritten or removed', TG_TABLE_NAME
        USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER edit_overrides_kept BEFORE UPDATE OR DELETE ON edit_overrides FOR EACH ROW EXECUTE FUNCTION edit_records_kept();
CREATE TRIGGER edit_overrides_not_emptied BEFORE TRUNCATE ON edit_overrides FOR EACH STATEMENT EXECUTE FUNCTION edit_records_kept();

-- Whether this entry's change was confirmed for this kind, in this transaction. The only question the rules below ask.
CREATE FUNCTION edit_acknowledged(p_company uuid, p_entry uuid, p_kind text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM edit_overrides o
                    WHERE o.company_id = p_company AND o.journal_entry_id = p_entry
                      AND p_kind = ANY (o.kinds) AND o.txid = txid_current())
$$;
REVOKE ALL ON FUNCTION edit_acknowledged(uuid, uuid, text) FROM PUBLIC;

-- Whether p_new_line is written in the place of p_old_line by an edit confirmed for this kind in this transaction:
-- the old line's entry is replaced, the new line's entry is the one that replaces it and stands, both lines are on
-- one account for the same amount in that account's currency (the amount 027 and 028 compare).
CREATE FUNCTION edit_line_succeeds(p_company uuid, p_old_line uuid, p_new_line uuid, p_kind text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1
          FROM journal_lines o
          JOIN journal_entries oe ON oe.company_id = o.company_id AND oe.id = o.journal_entry_id
          JOIN journal_entries ne ON ne.company_id = oe.company_id AND ne.replaces_id = oe.id
          JOIN journal_lines n ON n.company_id = ne.company_id AND n.journal_entry_id = ne.id
          JOIN accounts a ON a.id = o.account_id
          JOIN companies c ON c.id = o.company_id
         WHERE o.company_id = p_company AND o.id = p_old_line AND n.id = p_new_line
           AND oe.status = 'replaced' AND ne.status = 'posted'
           AND n.account_id = o.account_id
           AND (CASE WHEN nullif(a.currency, c.base_currency) IS NULL THEN n.debit - n.credit ELSE n.amount_txn END)
             = (CASE WHEN nullif(a.currency, c.base_currency) IS NULL THEN o.debit - o.credit ELSE o.amount_txn END)
           AND edit_acknowledged(p_company, oe.id, p_kind))
$$;
REVOKE ALL ON FUNCTION edit_line_succeeds(uuid, uuid, uuid, text) FROM PUBLIC;

-- 2. What a confirmed change did to a completed reconciliation.
CREATE TABLE reconciliation_changes (
    id                  uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id          uuid          NOT NULL REFERENCES companies (id),
    reconciliation_id   uuid          NOT NULL,
    account_id          uuid          NOT NULL REFERENCES accounts (id),
    kind                text          NOT NULL CHECK (kind IN ('carried', 'released')),
    old_journal_line_id uuid          NOT NULL,
    new_journal_line_id uuid,          -- the line written in its place on the same account; none when there is none
    old_amount          numeric(20,2) NOT NULL,   -- in the account's currency, + in, - out
    new_amount          numeric(20,2),
    old_date            date          NOT NULL,
    new_date            date,
    reason              text          NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 500),
    user_id             uuid          NOT NULL REFERENCES users (id),
    created_at          timestamptz   NOT NULL DEFAULT now(),
    FOREIGN KEY (company_id, reconciliation_id) REFERENCES reconciliations (company_id, id),
    FOREIGN KEY (company_id, old_journal_line_id) REFERENCES journal_lines (company_id, id),
    FOREIGN KEY (company_id, new_journal_line_id) REFERENCES journal_lines (company_id, id),
    CHECK ((new_journal_line_id IS NULL) = (new_amount IS NULL)),
    CHECK ((new_journal_line_id IS NULL) = (new_date IS NULL)),
    CHECK (kind <> 'carried' OR (new_journal_line_id IS NOT NULL AND new_amount = old_amount))
);
CREATE INDEX reconciliation_changes_reconciliation_idx ON reconciliation_changes (company_id, reconciliation_id, created_at);
CREATE INDEX reconciliation_changes_account_idx ON reconciliation_changes (company_id, account_id, created_at);
CREATE INDEX reconciliation_changes_old_line_idx ON reconciliation_changes (company_id, old_journal_line_id);

-- A change is recorded by the person signed in, for a completed reconciliation of that account, for a line of an entry
-- whose change was confirmed in this transaction. The new line, when there is one, is on the same account in the entry
-- written in the old one's place. The amounts and dates are read from the lines here, not taken from the caller.
CREATE FUNCTION reconciliation_changes_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    rec record;
    was record;
    now_is record;
BEGIN
    IF app_user_id() IS NOT NULL AND NEW.user_id IS DISTINCT FROM app_user_id() THEN
        RAISE EXCEPTION 'A change to a reconciliation is recorded by the person signed in' USING ERRCODE = 'check_violation';
    END IF;
    SELECT account_id, statement_date, status INTO rec FROM reconciliations
     WHERE company_id = NEW.company_id AND id = NEW.reconciliation_id;
    IF NOT FOUND OR rec.status <> 'completed' OR rec.account_id <> NEW.account_id THEN
        RAISE EXCEPTION 'A change is recorded for a completed reconciliation, on its account' USING ERRCODE = 'check_violation';
    END IF;
    SELECT l.journal_entry_id, l.account_id, l.entry_date,
           CASE WHEN nullif(a.currency, c.base_currency) IS NULL THEN l.debit - l.credit ELSE l.amount_txn END AS amount
      INTO was
      FROM journal_lines l JOIN accounts a ON a.id = l.account_id JOIN companies c ON c.id = l.company_id
     WHERE l.company_id = NEW.company_id AND l.id = NEW.old_journal_line_id;
    IF NOT FOUND OR was.account_id <> NEW.account_id OR NOT edit_acknowledged(NEW.company_id, was.journal_entry_id, 'reconciled') THEN
        RAISE EXCEPTION 'A change to a reconciliation is recorded with the confirmed edit or reversal that made it'
            USING ERRCODE = 'check_violation';
    END IF;
    NEW.old_amount := was.amount;
    NEW.old_date := was.entry_date;
    NEW.new_amount := NULL;
    NEW.new_date := NULL;
    IF NEW.new_journal_line_id IS NOT NULL THEN
        SELECT l.account_id, l.entry_date,
               CASE WHEN nullif(a.currency, c.base_currency) IS NULL THEN l.debit - l.credit ELSE l.amount_txn END AS amount
          INTO now_is
          FROM journal_lines l
          JOIN journal_entries e ON e.company_id = l.company_id AND e.id = l.journal_entry_id
          JOIN accounts a ON a.id = l.account_id JOIN companies c ON c.id = l.company_id
         WHERE l.company_id = NEW.company_id AND l.id = NEW.new_journal_line_id AND e.replaces_id = was.journal_entry_id;
        IF NOT FOUND OR now_is.account_id <> NEW.account_id THEN
            RAISE EXCEPTION 'The new line of a change is on the same account, in the entry written in the old one''s place'
                USING ERRCODE = 'check_violation';
        END IF;
        NEW.new_amount := now_is.amount;
        NEW.new_date := now_is.entry_date;
    END IF;
    IF NEW.kind = 'carried' AND (NEW.new_journal_line_id IS NULL OR NEW.new_amount <> NEW.old_amount OR NEW.new_date > rec.statement_date) THEN
        RAISE EXCEPTION 'A tick is carried only to a line for the same amount, dated on or before the statement date'
            USING ERRCODE = 'check_violation';
    END IF;
    NEW.created_at := now();
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION reconciliation_changes_valid() FROM PUBLIC;
CREATE TRIGGER reconciliation_changes_valid BEFORE INSERT ON reconciliation_changes
    FOR EACH ROW EXECUTE FUNCTION reconciliation_changes_valid();
CREATE TRIGGER reconciliation_changes_kept BEFORE UPDATE OR DELETE ON reconciliation_changes
    FOR EACH ROW EXECUTE FUNCTION edit_records_kept();
CREATE TRIGGER reconciliation_changes_not_emptied BEFORE TRUNCATE ON reconciliation_changes
    FOR EACH STATEMENT EXECUTE FUNCTION edit_records_kept();

-- 3. The reconciled period, as 028 with the one case added. Named to fire after journal_lines_same_company, which
-- sets entry_date.
CREATE OR REPLACE FUNCTION journal_lines_unreconciled_dates() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    through date;
    entry record;
BEGIN
    SELECT max(statement_date) INTO through FROM reconciliations
     WHERE company_id = NEW.company_id AND account_id = NEW.account_id AND status = 'completed';
    IF through IS NOT NULL AND NEW.entry_date <= through THEN
        -- The entry that cancels (a reversal, or the mirror of an edit: both name the entry as their source) or
        -- replaces an entry whose change was confirmed as touching a reconciliation, in this transaction.
        SELECT source_type, source_id, replaces_id INTO entry FROM journal_entries
         WHERE company_id = NEW.company_id AND id = NEW.journal_entry_id;
        IF (entry.source_type = 'reversal' AND entry.source_id IS NOT NULL
            AND edit_acknowledged(NEW.company_id, entry.source_id, 'reconciled'))
           OR (entry.replaces_id IS NOT NULL AND edit_acknowledged(NEW.company_id, entry.replaces_id, 'reconciled')) THEN
            RETURN NEW;
        END IF;
        RAISE EXCEPTION 'This account is reconciled through %: date the entry after that, or undo the reconciliation', through
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

-- 4. A completed reconciliation's ticks, as 028 with the two cases added.
CREATE OR REPLACE FUNCTION reconciliation_lines_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    rec record;
    jl record;
    was record;
BEGIN
    SELECT account_id, statement_date, status INTO rec FROM reconciliations
     WHERE company_id = coalesce(NEW.company_id, OLD.company_id) AND id = coalesce(NEW.reconciliation_id, OLD.reconciliation_id);
    IF TG_OP = 'DELETE' THEN
        -- Unticked in a draft; the triggers of 028 release the entries of a discarded or undone reconciliation.
        IF rec.status = 'completed' THEN
            -- Released: the ticked line's entry is replaced or reversed, and that change was confirmed.
            SELECT e.id, e.status INTO was
              FROM journal_lines l JOIN journal_entries e ON e.company_id = l.company_id AND e.id = l.journal_entry_id
             WHERE l.company_id = OLD.company_id AND l.id = OLD.journal_line_id;
            IF was.status IN ('replaced', 'reversed') AND edit_acknowledged(OLD.company_id, was.id, 'reconciled') THEN
                RETURN OLD;
            END IF;
            RAISE EXCEPTION 'A completed reconciliation keeps its entries: undo it, with a reason' USING ERRCODE = 'check_violation';
        END IF;
        RETURN OLD;
    END IF;
    IF TG_OP = 'UPDATE' THEN
        -- Carried: within the one completed reconciliation, from a line of the replaced entry to the line written in
        -- its place (same account, same amount), which the statement's date still covers.
        IF rec.status = 'completed'
           AND NEW.company_id = OLD.company_id AND NEW.reconciliation_id = OLD.reconciliation_id
           AND NEW.journal_line_id <> OLD.journal_line_id
           AND edit_line_succeeds(OLD.company_id, OLD.journal_line_id, NEW.journal_line_id, 'reconciled') THEN
            SELECT entry_date INTO jl FROM journal_lines WHERE company_id = NEW.company_id AND id = NEW.journal_line_id;
            IF jl.entry_date > rec.statement_date THEN
                RAISE EXCEPTION 'An entry dated after the statement cannot be on it' USING ERRCODE = 'check_violation';
            END IF;
            RETURN NEW;
        END IF;
        RAISE EXCEPTION 'A cleared entry is unticked and ticked again, not changed' USING ERRCODE = 'check_violation';
    END IF;
    IF rec.status IS DISTINCT FROM 'draft' THEN
        RAISE EXCEPTION 'Entries are ticked only on a reconciliation in progress' USING ERRCODE = 'check_violation';
    END IF;
    SELECT account_id, entry_date INTO jl FROM journal_lines WHERE company_id = NEW.company_id AND id = NEW.journal_line_id;
    IF NOT FOUND OR jl.account_id <> rec.account_id THEN
        RAISE EXCEPTION 'Only entries on the account being reconciled are ticked' USING ERRCODE = 'check_violation';
    END IF;
    IF jl.entry_date > rec.statement_date THEN
        RAISE EXCEPTION 'An entry dated after the statement cannot be on it' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

-- By commit, a tick carried or released on a reconciliation that still stands completed has its record (2). A draft's
-- ticks and the ticks of a reconciliation being undone or discarded leave none: they are not changes to a statement
-- the books agreed with.
CREATE FUNCTION reconciliation_lines_change_recorded() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM reconciliations
                    WHERE company_id = OLD.company_id AND id = OLD.reconciliation_id AND status = 'completed') THEN
        RETURN NULL;
    END IF;
    IF TG_OP = 'DELETE' THEN
        IF NOT EXISTS (SELECT 1 FROM reconciliation_changes
                        WHERE company_id = OLD.company_id AND reconciliation_id = OLD.reconciliation_id
                          AND old_journal_line_id = OLD.journal_line_id AND kind = 'released') THEN
            RAISE EXCEPTION 'A tick taken off a completed reconciliation is recorded among its changes' USING ERRCODE = 'check_violation';
        END IF;
    ELSIF NEW.journal_line_id <> OLD.journal_line_id THEN
        IF NOT EXISTS (SELECT 1 FROM reconciliation_changes
                        WHERE company_id = OLD.company_id AND reconciliation_id = OLD.reconciliation_id
                          AND old_journal_line_id = OLD.journal_line_id AND new_journal_line_id = NEW.journal_line_id
                          AND kind = 'carried') THEN
            RAISE EXCEPTION 'A tick moved on a completed reconciliation is recorded among its changes' USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION reconciliation_lines_change_recorded() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER reconciliation_lines_change_recorded AFTER UPDATE OR DELETE ON reconciliation_lines
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reconciliation_lines_change_recorded();

-- 5. A statement line's match, as 027 with the two cases added.
CREATE OR REPLACE FUNCTION bank_transactions_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    acc record;
    jl record;
    was record;
BEGIN
    IF TG_OP = 'UPDATE' AND (NEW.company_id, NEW.account_id, NEW.posted_on, NEW.amount, NEW.description, NEW.external_id, NEW.reference)
        IS DISTINCT FROM (OLD.company_id, OLD.account_id, OLD.posted_on, OLD.amount, OLD.description, OLD.external_id, OLD.reference) THEN
        RAISE EXCEPTION 'What the bank said does not change: exclude the line and import it again' USING ERRCODE = 'check_violation';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.journal_line_id IS DISTINCT FROM OLD.journal_line_id AND 'imported' NOT IN (OLD.status, NEW.status) THEN
        -- Carried: the line stays explained as it was, by the line written in the old one's place by a confirmed edit
        -- (the same account and amount are checked there, and again below as for any match).
        IF NOT (NEW.status = OLD.status AND OLD.journal_line_id IS NOT NULL AND NEW.journal_line_id IS NOT NULL
                AND edit_line_succeeds(NEW.company_id, OLD.journal_line_id, NEW.journal_line_id, 'matched')) THEN
            RAISE EXCEPTION 'Undo the match before explaining the line another way' USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.status = 'reconciled' AND NEW.status = 'imported' THEN
        -- Released: a reconciled line goes back to review only once the entry behind it is replaced or reversed, and
        -- that change was confirmed. Otherwise the reconciliation is undone first, as before.
        SELECT e.id, e.status INTO was
          FROM journal_lines l JOIN journal_entries e ON e.company_id = l.company_id AND e.id = l.journal_entry_id
         WHERE l.company_id = OLD.company_id AND l.id = OLD.journal_line_id;
        IF NOT coalesce(was.status IN ('replaced', 'reversed') AND edit_acknowledged(OLD.company_id, was.id, 'matched'), false) THEN
            RAISE EXCEPTION 'This statement line is reconciled: undo the reconciliation before the match' USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    SELECT a.company_id, a.subtype, nullif(a.currency, c.base_currency) AS foreign_currency INTO acc
      FROM accounts a JOIN companies c ON c.id = a.company_id WHERE a.id = NEW.account_id;
    IF acc.company_id IS DISTINCT FROM NEW.company_id OR coalesce(acc.subtype, '') NOT IN ('bank', 'mobile_money', 'cash') THEN
        RAISE EXCEPTION 'A statement line belongs to one of the company''s bank, wallet or cash accounts' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.journal_line_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.journal_line_id IS DISTINCT FROM OLD.journal_line_id) THEN
        SELECT account_id, CASE WHEN acc.foreign_currency IS NULL THEN debit - credit ELSE amount_txn END AS amount INTO jl
          FROM journal_lines WHERE company_id = NEW.company_id AND id = NEW.journal_line_id;
        IF NOT FOUND OR jl.account_id <> NEW.account_id OR jl.amount <> NEW.amount THEN
            RAISE EXCEPTION 'A statement line is explained by an entry on the same account for the same amount' USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    RETURN NEW;
END $$;

ALTER TABLE edit_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE reconciliation_changes ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON edit_overrides
    USING (company_id = (SELECT app_company_id())) WITH CHECK (company_id = (SELECT app_company_id()));
CREATE POLICY tenant_isolation ON reconciliation_changes
    USING (company_id = (SELECT app_company_id())) WITH CHECK (company_id = (SELECT app_company_id()));
-- The application adds a row and reads its company's rows; it changes and removes none, and owns neither table.
REVOKE ALL ON edit_overrides, reconciliation_changes FROM {{app_role}};
GRANT SELECT, INSERT ON edit_overrides, reconciliation_changes TO {{app_role}};
-- Carrying a tick is one statement on the tick's line, and the trigger above lets it through for that one case only.
GRANT UPDATE (journal_line_id) ON reconciliation_lines TO {{app_role}};
