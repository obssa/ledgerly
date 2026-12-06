-- Evenbooks core schema, part 131: bank deposits.
--
-- A deposit takes money received but not yet banked (payments into undeposited funds) to a bank, wallet or cash account,
-- with other money banked at the same time (a refund from a supplier, a loan, an owner's contribution) and, sometimes,
-- cash kept back from it. Before this part a deposit was a journal entry of typed amounts, tied to no payment; those
-- entries stay as they are.
--
-- 1. bank_deposits: one row per deposit as posted, numbered per company (1, 2, 3 ...). Its journal entry is posted
--    first, with the deposit as its source, and the row names it. A posted deposit is never changed: it is voided (its
--    entry reversed) or replaced by an edit (its entry reversed, and a new row, the next version under the same number,
--    names the one it replaces with the reason). Only the status moves, along bank_deposit's transitions.
-- 2. bank_deposit_lines: what was banked. A payment line names a payment received into undeposited funds, in the
--    deposit's currency, for what it put there (the amount less the fee the bank kept); the line takes the payment's
--    payer, method and reference. A payment is on one standing deposit at most. Another line names the account it is
--    credited to. Lines are written with their deposit, in the same transaction, and never changed.
-- 3. A deposit adds up: its lines less the cash back are what reached the bank (checked when the transaction commits).
-- 4. A payment on a standing deposit is not reversed: take it off the deposit first (edit or void the deposit).

INSERT INTO state_transitions (machine, from_state, to_state, action) VALUES
    ('bank_deposit', '',       'posted',   'MakeDeposit'),
    ('bank_deposit', 'posted', 'voided',   'VoidDeposit'),
    ('bank_deposit', 'posted', 'replaced', 'EditDeposit');

-- 1. The deposit
CREATE TABLE bank_deposits (
    id                   uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id           uuid          NOT NULL REFERENCES companies (id),
    number               integer       NOT NULL CHECK (number >= 1),
    version              integer       NOT NULL DEFAULT 1 CHECK (version >= 1),
    replaces_id          uuid          UNIQUE REFERENCES bank_deposits (id),   -- an edit: the version it replaced
    edit_reason          text          CHECK (edit_reason IS NULL OR length(btrim(edit_reason)) BETWEEN 3 AND 500),
    deposit_date         date          NOT NULL,
    bank_account_id      uuid          NOT NULL REFERENCES accounts (id),
    currency             char(3)       NOT NULL,
    memo                 text          CHECK (memo IS NULL OR length(memo) <= 4000),
    slip_number          text          CHECK (slip_number IS NULL OR (length(slip_number) BETWEEN 1 AND 40 AND slip_number = btrim(slip_number))),
    cash_back_account_id uuid          REFERENCES accounts (id),
    cash_back_amount     numeric(20,2) NOT NULL DEFAULT 0 CHECK (cash_back_amount >= 0),
    cash_back_memo       text          CHECK (cash_back_memo IS NULL OR length(cash_back_memo) <= 255),
    total                numeric(20,2) NOT NULL CHECK (total > 0),               -- what reached the bank
    status               text          NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'voided', 'replaced')),
    journal_entry_id     uuid          NOT NULL,
    created_by           uuid          REFERENCES users (id),
    created_at           timestamptz   NOT NULL DEFAULT now(),
    voided_at            timestamptz,
    voided_by            uuid          REFERENCES users (id),
    void_reason          text          CHECK (void_reason IS NULL OR length(btrim(void_reason)) BETWEEN 3 AND 500),
    UNIQUE (company_id, id),
    UNIQUE (company_id, journal_entry_id),
    FOREIGN KEY (company_id, journal_entry_id) REFERENCES journal_entries (company_id, id),
    CHECK ((replaces_id IS NULL) = (edit_reason IS NULL)),
    CHECK ((replaces_id IS NULL) = (version = 1)),
    CHECK ((cash_back_amount = 0) = (cash_back_account_id IS NULL)),
    CHECK ((status = 'voided') = (voided_at IS NOT NULL AND void_reason IS NOT NULL))
);
-- One standing deposit per number; its earlier versions and a voided one keep theirs.
CREATE UNIQUE INDEX bank_deposits_number_idx ON bank_deposits (company_id, number) WHERE status = 'posted';
CREATE INDEX bank_deposits_date_idx ON bank_deposits (company_id, deposit_date DESC, number DESC);
CREATE INDEX bank_deposits_account_idx ON bank_deposits (company_id, bank_account_id);

CREATE TRIGGER bank_deposits_state_machine BEFORE INSERT OR UPDATE ON bank_deposits
    FOR EACH ROW EXECUTE FUNCTION enforce_state_machine('bank_deposit');

CREATE FUNCTION bank_deposits_valid() RETURNS trigger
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
        IF NOT EXISTS (SELECT 1 FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.journal_entry_id AND status = 'reversed') THEN
            RAISE EXCEPTION 'Deposit % is voided or replaced only once its entry is reversed', NEW.number USING ERRCODE = 'check_violation';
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
        SELECT company_id, number, version, status INTO old_row FROM bank_deposits WHERE id = NEW.replaces_id;
        IF old_row.company_id IS DISTINCT FROM NEW.company_id OR old_row.status IS DISTINCT FROM 'replaced'
           OR old_row.number <> NEW.number OR NEW.version <> old_row.version + 1 THEN
            RAISE EXCEPTION 'An edited deposit follows the version it replaced, under its number' USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER bank_deposits_valid BEFORE INSERT OR UPDATE ON bank_deposits FOR EACH ROW EXECUTE FUNCTION bank_deposits_valid();

CREATE FUNCTION bank_deposits_kept() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% is kept: a deposit and its lines are voided or replaced, never removed or rewritten', TG_TABLE_NAME
        USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER bank_deposits_no_delete BEFORE DELETE ON bank_deposits FOR EACH ROW EXECUTE FUNCTION bank_deposits_kept();

-- 2. The lines
CREATE TABLE bank_deposit_lines (
    id          uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id  uuid          NOT NULL REFERENCES companies (id),
    deposit_id  uuid          NOT NULL,
    line_no     integer       NOT NULL CHECK (line_no >= 1),
    kind        text          NOT NULL CHECK (kind IN ('payment', 'other')),
    payment_id  uuid          REFERENCES payments (id),
    contact_id  uuid          REFERENCES contacts (id),    -- received from
    account_id  uuid          REFERENCES accounts (id),    -- another line: the account credited
    description text          CHECK (description IS NULL OR length(description) <= 500),
    method      text          CHECK (method IS NULL OR length(method) <= 40),
    reference   text          CHECK (reference IS NULL OR length(reference) <= 60),
    amount      numeric(20,2) NOT NULL CHECK (amount <> 0),
    location_id uuid,
    class_id    uuid,
    project_id  uuid,
    created_at  timestamptz   NOT NULL DEFAULT now(),
    UNIQUE (company_id, deposit_id, line_no),
    FOREIGN KEY (company_id, deposit_id) REFERENCES bank_deposits (company_id, id),
    CHECK ((kind = 'payment') = (payment_id IS NOT NULL)),
    CHECK ((kind = 'other') = (account_id IS NOT NULL)),
    CHECK (kind = 'other' OR amount > 0)
);
CREATE INDEX bank_deposit_lines_payment_idx ON bank_deposit_lines (company_id, payment_id) WHERE payment_id IS NOT NULL;

CREATE FUNCTION bank_deposit_lines_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    dep record;
    pay record;
    on_deposit integer;
BEGIN
    SELECT company_id, status, currency, created_at INTO dep FROM bank_deposits WHERE id = NEW.deposit_id;
    -- now() is the transaction's start: a line is written in the transaction that made its deposit, never later.
    IF dep.company_id IS DISTINCT FROM NEW.company_id OR dep.status IS DISTINCT FROM 'posted' OR dep.created_at <> now() THEN
        RAISE EXCEPTION 'Deposit lines are written with their deposit, never added later' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.contact_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM contacts WHERE id = NEW.contact_id AND company_id = NEW.company_id) THEN
        RAISE EXCEPTION 'Received from a contact of another company' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.kind = 'other' THEN
        IF NOT EXISTS (SELECT 1 FROM accounts WHERE id = NEW.account_id AND company_id = NEW.company_id AND is_active) THEN
            RAISE EXCEPTION 'A deposit line goes to an active account of the company' USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;

    -- A payment line: two deposits taking one payment at the same moment, the second waits for the first, then sees it.
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.company_id::text || '/deposit-payment/' || NEW.payment_id::text, 0));
    SELECT p.company_id, p.direction, p.status, p.currency, p.amount, p.fee, p.account_amount, p.contact_id, p.method, p.reference,
           a.system_key
      INTO pay
      FROM payments p JOIN accounts a ON a.id = p.account_id
     WHERE p.id = NEW.payment_id;
    IF pay.company_id IS DISTINCT FROM NEW.company_id OR pay.direction <> 'in' OR pay.status <> 'posted'
       OR pay.system_key IS DISTINCT FROM 'undeposited_funds' THEN
        RAISE EXCEPTION 'A deposit takes a standing payment received into undeposited funds' USING ERRCODE = 'check_violation';
    END IF;
    IF pay.currency <> dep.currency OR pay.account_amount IS NOT NULL OR NEW.amount <> pay.amount - pay.fee THEN
        RAISE EXCEPTION 'A payment is deposited in its currency, for what it put in undeposited funds (%)', pay.amount - pay.fee
            USING ERRCODE = 'check_violation';
    END IF;
    SELECT d.number INTO on_deposit
      FROM bank_deposit_lines l JOIN bank_deposits d ON d.id = l.deposit_id
     WHERE l.company_id = NEW.company_id AND l.payment_id = NEW.payment_id AND d.status = 'posted' AND d.id <> NEW.deposit_id
     LIMIT 1;
    IF on_deposit IS NOT NULL OR EXISTS (SELECT 1 FROM bank_deposit_lines WHERE deposit_id = NEW.deposit_id AND payment_id = NEW.payment_id) THEN
        RAISE EXCEPTION 'This payment is already on deposit %', coalesce(on_deposit::text, 'this deposit') USING ERRCODE = 'unique_violation';
    END IF;
    NEW.contact_id := pay.contact_id;
    NEW.method := pay.method;
    NEW.reference := left(pay.reference, 60);
    RETURN NEW;
END $$;
CREATE TRIGGER bank_deposit_lines_valid BEFORE INSERT ON bank_deposit_lines FOR EACH ROW EXECUTE FUNCTION bank_deposit_lines_valid();
CREATE TRIGGER bank_deposit_lines_kept BEFORE UPDATE OR DELETE ON bank_deposit_lines FOR EACH ROW EXECUTE FUNCTION bank_deposits_kept();

-- 3. A deposit adds up, checked when the transaction that made it commits (its lines are written after it).
CREATE FUNCTION bank_deposits_add_up() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    lines_total numeric;
    line_count integer;
    banked numeric;
BEGIN
    SELECT coalesce(sum(amount), 0), count(*) INTO lines_total, line_count FROM bank_deposit_lines WHERE deposit_id = NEW.id;
    IF line_count = 0 OR lines_total - NEW.cash_back_amount <> NEW.total THEN
        RAISE EXCEPTION 'Deposit %: its lines (%) less the cash back (%) are not its total (%)', NEW.number, lines_total, NEW.cash_back_amount, NEW.total
            USING ERRCODE = 'check_violation';
    END IF;
    SELECT coalesce(sum(amount_txn), 0) INTO banked FROM journal_lines
     WHERE company_id = NEW.company_id AND journal_entry_id = NEW.journal_entry_id AND account_id = NEW.bank_account_id;
    IF banked <> NEW.total THEN
        RAISE EXCEPTION 'Deposit %: its entry puts % in the account, not its total %', NEW.number, banked, NEW.total
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER bank_deposits_add_up AFTER INSERT ON bank_deposits
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION bank_deposits_add_up();

-- 4. A deposited payment stays until its deposit lets it go.
CREATE FUNCTION payments_deposited_stay() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    on_deposit integer;
BEGIN
    IF NEW.status = 'reversed' AND OLD.status = 'posted' THEN
        SELECT d.number INTO on_deposit
          FROM bank_deposit_lines l JOIN bank_deposits d ON d.id = l.deposit_id
         WHERE l.company_id = NEW.company_id AND l.payment_id = NEW.id AND d.status = 'posted' LIMIT 1;
        IF on_deposit IS NOT NULL THEN
            RAISE EXCEPTION 'This payment is on bank deposit %: take it off the deposit (edit or void it) first', on_deposit
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER payments_deposited_stay BEFORE UPDATE OF status ON payments FOR EACH ROW EXECUTE FUNCTION payments_deposited_stay();

ALTER TABLE bank_deposits ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON bank_deposits
    USING (company_id = (SELECT app_company_id())) WITH CHECK (company_id = (SELECT app_company_id()));
ALTER TABLE bank_deposit_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON bank_deposit_lines
    USING (company_id = (SELECT app_company_id())) WITH CHECK (company_id = (SELECT app_company_id()));
REVOKE ALL ON bank_deposits, bank_deposit_lines FROM {{app_role}};
GRANT SELECT, INSERT, UPDATE ON bank_deposits TO {{app_role}};
GRANT SELECT, INSERT ON bank_deposit_lines TO {{app_role}};
