-- Evenbooks core schema, part 148: transfers between accounts get a record of their own.
--
-- The story so far. Money moved between two of the company's bank, wallet or cash accounts was a journal entry of
-- source 'transfer' and nothing else: no number of its own, no list, no page, and nothing to edit or void. Between two
-- foreign currencies it was two entries (one out, one in, joined through "Money between currencies") that only their
-- consecutive entry numbers held together.
--
-- 1. transfers: one row per transfer as posted, numbered per company (1, 2, 3 ..., shown TRF-1). Its entry is posted
--    first, with the transfer as its source, and the row names it; between two different foreign currencies it names
--    two (the entry out and the entry in). A posted transfer is never changed: it is voided (its entries reversed) or
--    replaced by an edit (its entries replaced in place, 142, and a new row, the next version under the same number,
--    names the one it replaces with the reason). Only the status moves, along transfer's transitions. This is how a
--    bank deposit is kept (131).
-- 2. A transfer agrees with its entries, checked when the transaction that made it commits: the account it left moved
--    by the amount sent and the fee, the account it reached by the amount received, each in its own currency.
-- 3. Transfers posted before this part are filled in once, here: one row per entry, or per pair of entries between two
--    foreign currencies (the entry out, and the entry in dated the same day under the next entry number, whose line on
--    "Money between currencies" is the opposite of the first's). Their numbers follow the entry date, then the entry
--    number. Each entry is given its transfer as its source: the only change made to an entry, never a line, an
--    amount, a date, a number or a status. The fill ends by checking its own work and stops the migration if any
--    transfer entry is left without its transfer.
-- Row-level security and an explicit grant, as for every table; the application role is not the owner.

INSERT INTO state_transitions (machine, from_state, to_state, action) VALUES
    ('transfer', '',       'posted',   'MakeTransfer'),
    ('transfer', 'posted', 'voided',   'VoidTransfer'),
    ('transfer', 'posted', 'replaced', 'EditTransfer');

-- 1. The transfer
CREATE TABLE transfers (
    id                uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id        uuid          NOT NULL REFERENCES companies (id),
    number            integer       NOT NULL CHECK (number >= 1),
    version           integer       NOT NULL DEFAULT 1 CHECK (version >= 1),
    replaces_id       uuid          UNIQUE REFERENCES transfers (id),          -- an edit: the version it replaced
    edit_reason       text          CHECK (edit_reason IS NULL OR length(btrim(edit_reason)) BETWEEN 3 AND 500),
    transfer_date     date          NOT NULL,
    from_account_id   uuid          NOT NULL REFERENCES accounts (id),
    to_account_id     uuid          NOT NULL REFERENCES accounts (id),
    currency          char(3)       NOT NULL,                                  -- of the account it left
    received_currency char(3)       NOT NULL,                                  -- of the account it reached
    amount            numeric(20,2) NOT NULL CHECK (amount > 0),               -- sent, in currency
    amount_received   numeric(20,2) NOT NULL CHECK (amount_received > 0),      -- arrived, in received_currency
    fx_rate           numeric(18,6) CHECK (fx_rate IS NULL OR fx_rate > 0),    -- the company's currency per unit of the foreign one
    fx_rate_to        numeric(18,6) CHECK (fx_rate_to IS NULL OR fx_rate_to > 0),  -- between two foreign currencies: the second's
    fee               numeric(20,2) NOT NULL DEFAULT 0 CHECK (fee >= 0),       -- in currency
    memo              text          CHECK (memo IS NULL OR length(memo) <= 4000),
    status            text          NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'voided', 'replaced')),
    journal_entry_id  uuid          NOT NULL,                                  -- its entry; between two foreign currencies, the entry in
    out_entry_id      uuid,                                                    -- between two foreign currencies: the entry out
    created_by        uuid          REFERENCES users (id),
    created_at        timestamptz   NOT NULL DEFAULT now(),
    voided_at         timestamptz,
    voided_by         uuid          REFERENCES users (id),
    void_reason       text          CHECK (void_reason IS NULL OR length(btrim(void_reason)) BETWEEN 3 AND 500),
    UNIQUE (company_id, id),
    UNIQUE (company_id, journal_entry_id),
    UNIQUE (company_id, out_entry_id),
    FOREIGN KEY (company_id, journal_entry_id) REFERENCES journal_entries (company_id, id),
    FOREIGN KEY (company_id, out_entry_id) REFERENCES journal_entries (company_id, id),
    CHECK (from_account_id <> to_account_id),
    CHECK (out_entry_id IS NULL OR out_entry_id <> journal_entry_id),
    CHECK (currency <> received_currency OR amount_received = amount),
    CHECK (fx_rate_to IS NULL OR out_entry_id IS NOT NULL),
    CHECK ((replaces_id IS NULL) = (edit_reason IS NULL)),
    CHECK ((replaces_id IS NULL) = (version = 1)),
    CHECK ((status = 'voided') = (voided_at IS NOT NULL AND void_reason IS NOT NULL))
);
-- One standing transfer per number; its earlier versions and a voided one keep theirs.
CREATE UNIQUE INDEX transfers_number_idx ON transfers (company_id, number) WHERE status = 'posted';
CREATE INDEX transfers_date_idx ON transfers (company_id, transfer_date DESC, number DESC);
CREATE INDEX transfers_from_idx ON transfers (company_id, from_account_id);
CREATE INDEX transfers_to_idx ON transfers (company_id, to_account_id);

-- What an entry moved on an account, in the account's own currency: the company's currency for an account kept in it
-- (whatever currency the entry is in), else the entry's amounts in the account's currency.
CREATE FUNCTION transfer_entry_moved(p_company_id uuid, p_entry_id uuid, p_account_id uuid) RETURNS numeric
LANGUAGE sql STABLE AS $$
    SELECT coalesce(sum(CASE WHEN coalesce(a.currency, c.base_currency) = c.base_currency THEN l.debit - l.credit ELSE l.amount_txn END), 0)
      FROM journal_lines l
      JOIN accounts a ON a.id = l.account_id
      JOIN companies c ON c.id = l.company_id
     WHERE l.company_id = p_company_id AND l.journal_entry_id = p_entry_id AND l.account_id = p_account_id
$$;

-- 3. Transfers posted before this part, filled in once: transfers_fill() is run here, before the rules below are put on
-- the table, because an old transfer may name an account archived since or be reversed already; it checks its own work
-- instead. The ledger's guard is set aside inside it only, for exactly one change (an entry of source 'transfer' with
-- no source is given one), and put back as it was before it checks its work. One statement: all of it happens, or none.
-- It stays as a function so the database tests run it on planted entries (T192); only the owner role may run it, and
-- run again it finds nothing: every transfer entry has its transfer.
CREATE FUNCTION transfers_fill() RETURNS integer
LANGUAGE plpgsql AS $fill$
DECLARE
    final_guard text := pg_get_functiondef('ledger_guard_entry_changes()'::regprocedure);
    r record;
    new_id uuid;
    filled integer := 0;
    wrong integer;
BEGIN
    EXECUTE $guard$
        CREATE OR REPLACE FUNCTION ledger_guard_entry_changes() RETURNS trigger LANGUAGE plpgsql AS $body$
        BEGIN
            IF TG_OP = 'UPDATE' AND OLD.source_type = 'transfer' AND OLD.source_id IS NULL AND NEW.source_id IS NOT NULL
               AND (to_jsonb(NEW) - 'source_id') = (to_jsonb(OLD) - 'source_id') THEN
                RETURN NEW;
            END IF;
            RAISE EXCEPTION 'Posted journal entries are immutable; post a reversing entry instead' USING ERRCODE = 'insufficient_privilege';
        END $body$
    $guard$;

    FOR r IN
        WITH t AS (
            SELECT e.company_id, e.id, e.number, e.entry_date, e.status, e.memo, e.currency, e.fx_rate, e.posted_by, e.posted_at,
                   c.base_currency AS base,
                   (SELECT l.account_id FROM journal_lines l
                     WHERE l.company_id = e.company_id AND l.journal_entry_id = e.id AND l.description = 'Transfer out' AND l.credit > 0
                     ORDER BY l.line_no LIMIT 1) AS from_id,
                   (SELECT l.account_id FROM journal_lines l
                     WHERE l.company_id = e.company_id AND l.journal_entry_id = e.id AND l.description = 'Transfer in' AND l.debit > 0
                     ORDER BY l.line_no LIMIT 1) AS to_id,
                   (SELECT sum(l.debit - l.credit) FROM journal_lines l JOIN accounts a ON a.id = l.account_id
                     WHERE l.company_id = e.company_id AND l.journal_entry_id = e.id AND a.system_key = 'currency_transit') AS transit
              FROM journal_entries e JOIN companies c ON c.id = e.company_id
             WHERE e.source_type = 'transfer' AND e.source_id IS NULL AND e.status IN ('posted', 'reversed')
        ), found AS (
            -- One entry: it has the line out and the line in.
            SELECT s.company_id, s.base, s.id AS main_id, NULL::uuid AS out_id, s.number AS first_number, s.entry_date, s.status,
                   s.from_id, s.to_id, s.memo,
                   CASE WHEN s.currency = s.base THEN NULL ELSE s.fx_rate END AS fx_rate, NULL::numeric AS fx_rate_to,
                   s.posted_by, s.posted_at
              FROM t s
             WHERE s.from_id IS NOT NULL AND s.to_id IS NOT NULL
            UNION ALL
            -- Two entries: the one out (it puts the money on "Money between currencies") and the one in, dated the same
            -- day under the next entry number, that takes the same amount off it.
            SELECT o.company_id, o.base, i.id, o.id, o.number, o.entry_date, o.status,
                   o.from_id, i.to_id,
                   CASE WHEN o.memo LIKE '% (' || o.currency || ' out)' THEN left(o.memo, length(o.memo) - length(' (' || o.currency || ' out)')) ELSE o.memo END,
                   o.fx_rate, i.fx_rate,
                   o.posted_by, o.posted_at
              FROM t o JOIN t i ON i.company_id = o.company_id AND i.entry_date = o.entry_date AND i.number = o.number + 1
                               AND i.status = o.status AND i.transit = -o.transit
             WHERE o.from_id IS NOT NULL AND o.to_id IS NULL AND o.transit > 0
               AND i.to_id IS NOT NULL AND i.from_id IS NULL
        )
        SELECT f.*, fa.currency AS from_currency_own, ta.currency AS to_currency_own,
               -- After the company's transfers so far (none, the one time this runs for real).
               coalesce((SELECT max(x.number) FROM transfers x WHERE x.company_id = f.company_id), 0)
                   + row_number() OVER (PARTITION BY f.company_id ORDER BY f.entry_date, f.first_number) AS transfer_number
          FROM found f JOIN accounts fa ON fa.id = f.from_id JOIN accounts ta ON ta.id = f.to_id
         ORDER BY f.company_id, f.entry_date, f.first_number
    LOOP
        DECLARE
            from_currency char(3) := coalesce(r.from_currency_own, r.base);
            to_currency   char(3) := coalesce(r.to_currency_own, r.base);
            leaving_entry uuid := coalesce(r.out_id, r.main_id);
            fee numeric;
            sent numeric;
            received numeric;
            reversed_at timestamptz;
            reversed_by uuid;
        BEGIN
            -- The fee, in the currency of the account it left: its own debit line.
            SELECT coalesce(sum(CASE WHEN from_currency = r.base THEN l.debit ELSE l.amount_txn END), 0) INTO fee
              FROM journal_lines l
             WHERE l.company_id = r.company_id AND l.journal_entry_id = leaving_entry AND l.description = 'Transfer fee' AND l.debit > 0;
            sent := -transfer_entry_moved(r.company_id, leaving_entry, r.from_id) - fee;
            received := transfer_entry_moved(r.company_id, r.main_id, r.to_id);
            IF sent <= 0 OR received <= 0 OR fee < 0 OR r.from_id = r.to_id OR (from_currency = to_currency AND sent <> received) THEN
                RAISE EXCEPTION 'Filling in transfers: entry % of company % does not read as a transfer (sent %, received %, fee %)',
                    r.first_number, r.company_id, sent, received, fee;
            END IF;
            new_id := gen_random_uuid();
            IF r.status = 'reversed' THEN
                SELECT m.posted_at, m.posted_by INTO reversed_at, reversed_by FROM journal_entries m
                 WHERE m.company_id = r.company_id AND m.source_type = 'reversal' AND m.source_id = r.main_id ORDER BY m.number LIMIT 1;
            END IF;
            UPDATE journal_entries SET source_id = new_id WHERE company_id = r.company_id AND id IN (r.main_id, r.out_id);
            INSERT INTO transfers (id, company_id, number, transfer_date, from_account_id, to_account_id, currency, received_currency,
                                   amount, amount_received, fx_rate, fx_rate_to, fee, memo, status, journal_entry_id, out_entry_id,
                                   created_by, created_at, voided_at, voided_by, void_reason)
            VALUES (new_id, r.company_id, r.transfer_number, r.entry_date, r.from_id, r.to_id, from_currency, to_currency,
                    sent, received, r.fx_rate, CASE WHEN r.out_id IS NULL THEN NULL ELSE r.fx_rate_to END, fee, r.memo,
                    CASE WHEN r.status = 'reversed' THEN 'voided' ELSE 'posted' END, r.main_id, r.out_id,
                    r.posted_by, r.posted_at,
                    CASE WHEN r.status = 'reversed' THEN coalesce(reversed_at, now()) END,
                    CASE WHEN r.status = 'reversed' THEN reversed_by END,
                    CASE WHEN r.status = 'reversed' THEN 'Reversed before transfers had a record of their own' END);
            filled := filled + 1;
        END;
    END LOOP;

    -- The next number of each company follows its filled transfers.
    INSERT INTO company_sequences (company_id, key, next_value)
    SELECT company_id, 'transfer', max(number) + 1 FROM transfers GROUP BY company_id
    ON CONFLICT (company_id, key) DO UPDATE SET next_value = greatest(company_sequences.next_value, EXCLUDED.next_value);

    EXECUTE final_guard;

    -- Its own work, checked over every transfer entry in the books.
    SELECT count(*) INTO wrong FROM journal_entries e
     WHERE e.source_type = 'transfer'
       AND (e.source_id IS NULL
            OR NOT EXISTS (SELECT 1 FROM transfers x WHERE x.company_id = e.company_id AND x.id = e.source_id
                            AND e.id IN (x.journal_entry_id, x.out_entry_id) AND x.transfer_date = e.entry_date));
    IF wrong > 0 THEN
        RAISE EXCEPTION 'Filling in transfers: % transfer entries are without their transfer (an entry that does not read as a transfer, or one of a pair without the other)', wrong;
    END IF;
    SELECT count(*) INTO wrong FROM transfers x
      JOIN companies c ON c.id = x.company_id
      JOIN accounts fa ON fa.id = x.from_account_id
      JOIN accounts ta ON ta.id = x.to_account_id
     WHERE fa.company_id <> x.company_id OR ta.company_id <> x.company_id
        OR x.currency <> coalesce(fa.currency, c.base_currency) OR x.received_currency <> coalesce(ta.currency, c.base_currency)
        -- Two entries exactly when it is between two different foreign currencies.
        OR (x.out_entry_id IS NOT NULL) <> (x.currency <> c.base_currency AND x.received_currency <> c.base_currency AND x.currency <> x.received_currency)
        OR -transfer_entry_moved(x.company_id, coalesce(x.out_entry_id, x.journal_entry_id), x.from_account_id) <> x.amount + x.fee
        OR transfer_entry_moved(x.company_id, x.journal_entry_id, x.to_account_id) <> x.amount_received
        -- A pair: next to each other, and "Money between currencies" is left at nothing.
        OR (x.out_entry_id IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM journal_entries o JOIN journal_entries i ON i.company_id = o.company_id AND i.id = x.journal_entry_id
                 WHERE o.company_id = x.company_id AND o.id = x.out_entry_id AND i.number = o.number + 1 AND i.entry_date = o.entry_date
                   AND (SELECT coalesce(sum(l.debit - l.credit), 0) FROM journal_lines l JOIN accounts a ON a.id = l.account_id
                         WHERE l.company_id = x.company_id AND l.journal_entry_id IN (o.id, i.id) AND a.system_key = 'currency_transit') = 0));
    IF wrong > 0 THEN
        RAISE EXCEPTION 'Filling in transfers: % transfers do not agree with their entries', wrong;
    END IF;
    RAISE NOTICE 'Transfers filled in from the entries already posted: %', filled;
    RETURN filled;
END $fill$;
REVOKE ALL ON FUNCTION transfers_fill() FROM PUBLIC;
DO $$ BEGIN PERFORM transfers_fill(); END $$;

-- The rules, for every transfer from here on.
CREATE TRIGGER transfers_state_machine BEFORE INSERT OR UPDATE ON transfers
    FOR EACH ROW EXECUTE FUNCTION enforce_state_machine('transfer');

CREATE FUNCTION transfers_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    base char(3);
    acct record;
    old_row record;
    two boolean;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF (to_jsonb(NEW) - 'status' - 'voided_at' - 'voided_by' - 'void_reason') IS DISTINCT FROM
           (to_jsonb(OLD) - 'status' - 'voided_at' - 'voided_by' - 'void_reason') THEN
            RAISE EXCEPTION 'A posted transfer is not changed: edit it (a new version) or void it' USING ERRCODE = 'check_violation';
        END IF;
        -- Its entries have gone the same way first: replaced by the edit, or reversed by the void.
        IF (SELECT count(*) FROM journal_entries WHERE company_id = NEW.company_id AND id IN (NEW.journal_entry_id, NEW.out_entry_id)
               AND status = CASE WHEN NEW.status = 'replaced' THEN 'replaced' ELSE 'reversed' END)
           <> (CASE WHEN NEW.out_entry_id IS NULL THEN 1 ELSE 2 END) THEN
            RAISE EXCEPTION 'Transfer % is voided only once its entries are reversed, and replaced only once they are replaced', NEW.number
                USING ERRCODE = 'check_violation';
        END IF;
        IF NEW.status = 'voided' AND app_user_id() IS NOT NULL AND NEW.voided_by IS DISTINCT FROM app_user_id() THEN
            RAISE EXCEPTION 'A transfer is voided by the person signed in' USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;

    IF app_user_id() IS NOT NULL AND NEW.created_by IS DISTINCT FROM app_user_id() THEN
        RAISE EXCEPTION 'A transfer is made by the person signed in' USING ERRCODE = 'check_violation';
    END IF;
    SELECT base_currency INTO base FROM companies WHERE id = NEW.company_id;
    SELECT company_id, subtype, currency, is_active INTO acct FROM accounts WHERE id = NEW.from_account_id;
    IF acct.company_id IS DISTINCT FROM NEW.company_id OR NOT acct.is_active
       OR acct.subtype IS NULL OR acct.subtype NOT IN ('bank', 'mobile_money', 'cash') THEN
        RAISE EXCEPTION 'A transfer leaves an active bank, wallet or cash account of the company' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.currency IS DISTINCT FROM coalesce(acct.currency, base) THEN
        RAISE EXCEPTION 'The amount sent is in the currency of the account it leaves (%)', coalesce(acct.currency, base) USING ERRCODE = 'check_violation';
    END IF;
    SELECT company_id, subtype, currency, is_active INTO acct FROM accounts WHERE id = NEW.to_account_id;
    IF acct.company_id IS DISTINCT FROM NEW.company_id OR NOT acct.is_active
       OR acct.subtype IS NULL OR acct.subtype NOT IN ('bank', 'mobile_money', 'cash') THEN
        RAISE EXCEPTION 'A transfer goes into an active bank, wallet or cash account of the company' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.received_currency IS DISTINCT FROM coalesce(acct.currency, base) THEN
        RAISE EXCEPTION 'The amount received is in the currency of the account it reaches (%)', coalesce(acct.currency, base) USING ERRCODE = 'check_violation';
    END IF;

    -- One entry, or two between two different foreign currencies; each its own, posted, of its date.
    two := NEW.currency <> base AND NEW.received_currency <> base AND NEW.currency <> NEW.received_currency;
    IF two <> (NEW.out_entry_id IS NOT NULL) THEN
        RAISE EXCEPTION 'A transfer has one entry, or two between two different foreign currencies' USING ERRCODE = 'check_violation';
    END IF;
    IF (SELECT count(*) FROM journal_entries WHERE company_id = NEW.company_id AND id IN (NEW.journal_entry_id, NEW.out_entry_id)
           AND source_type = 'transfer' AND source_id = NEW.id AND status = 'posted' AND entry_date = NEW.transfer_date)
       <> (CASE WHEN two THEN 2 ELSE 1 END) THEN
        RAISE EXCEPTION 'A transfer names its own posted entries, of its date' USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.replaces_id IS NULL THEN
        IF EXISTS (SELECT 1 FROM transfers WHERE company_id = NEW.company_id AND number = NEW.number) THEN
            RAISE EXCEPTION 'Transfer % already exists', NEW.number USING ERRCODE = 'unique_violation';
        END IF;
    ELSE
        SELECT company_id, number, version, status, journal_entry_id, out_entry_id INTO old_row FROM transfers WHERE id = NEW.replaces_id;
        IF old_row.company_id IS DISTINCT FROM NEW.company_id OR old_row.status IS DISTINCT FROM 'replaced'
           OR old_row.number <> NEW.number OR NEW.version <> old_row.version + 1 THEN
            RAISE EXCEPTION 'An edited transfer follows the version it replaced, under its number' USING ERRCODE = 'check_violation';
        END IF;
        -- Its entries are the ones written in place of that version's entries: an edit keeps one entry one, and two two.
        IF (old_row.out_entry_id IS NULL) <> (NEW.out_entry_id IS NULL)
           OR NOT EXISTS (SELECT 1 FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.journal_entry_id
                           AND replaces_id = old_row.journal_entry_id)
           OR (NEW.out_entry_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM journal_entries WHERE company_id = NEW.company_id
                           AND id = NEW.out_entry_id AND replaces_id = old_row.out_entry_id)) THEN
            RAISE EXCEPTION 'An edited transfer''s entries replace the entries of the version before, one for one' USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION transfers_valid() FROM PUBLIC;
CREATE TRIGGER transfers_valid BEFORE INSERT OR UPDATE ON transfers FOR EACH ROW EXECUTE FUNCTION transfers_valid();

CREATE FUNCTION transfers_kept() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'transfers is kept: a transfer is voided or replaced, never removed' USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER transfers_no_delete BEFORE DELETE ON transfers FOR EACH ROW EXECUTE FUNCTION transfers_kept();

-- 2. A transfer agrees with its entries, checked when the transaction that made it commits.
CREATE FUNCTION transfers_add_up() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    sent numeric := -transfer_entry_moved(NEW.company_id, coalesce(NEW.out_entry_id, NEW.journal_entry_id), NEW.from_account_id);
    received numeric := transfer_entry_moved(NEW.company_id, NEW.journal_entry_id, NEW.to_account_id);
BEGIN
    IF sent <> NEW.amount + NEW.fee THEN
        RAISE EXCEPTION 'Transfer %: its entry takes % out of the account it leaves, not the amount sent and the fee (%)', NEW.number, sent, NEW.amount + NEW.fee
            USING ERRCODE = 'check_violation';
    END IF;
    IF received <> NEW.amount_received THEN
        RAISE EXCEPTION 'Transfer %: its entry puts % in the account it reaches, not the amount received (%)', NEW.number, received, NEW.amount_received
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION transfers_add_up() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER transfers_add_up AFTER INSERT ON transfers
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION transfers_add_up();

ALTER TABLE transfers ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON transfers
    USING (company_id = (SELECT app_company_id())) WITH CHECK (company_id = (SELECT app_company_id()));
REVOKE ALL ON transfers FROM {{app_role}};
GRANT SELECT, INSERT, UPDATE ON transfers TO {{app_role}};
