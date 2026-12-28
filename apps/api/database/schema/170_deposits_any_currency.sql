-- Evenbooks core schema, part 170: a bank deposit into an account in any currency (27 Dec 2026).
--
-- The story so far. 131 put a deposit in its account's currency and each payment line in the deposit's: a payment
-- received into undeposited funds, in the deposit's currency, keeping no other amount (107's account_amount), for its
-- amount less the fee. Undeposited funds is kept in the company's currency, so a dollar payment put there keeps what it
-- came to in birr (107) and could be deposited nowhere: not into a dollar account (it kept a birr amount), nor into a
-- birr one (another currency). The application posted every deposit in the company's currency at 1.
--
-- The owner's decision (27 Dec 2026): a deposit is in its account's currency, at a rate.
--   1. bank_deposits.fx_rate: units of the company's currency for one of the deposit's; 1 when the deposit is in the
--      company's currency. The deposit's entry is in the deposit's currency at that rate. Like every column of a posted
--      deposit, the rate never changes (an edit is a new version, 142).
--   2. A payment line takes a standing payment received into undeposited funds, not on another standing deposit, and
--        - on a deposit in the payment's own currency, for its amount less the fee: it moves at the value it was booked
--          at, since taking money to the bank is not an exchange; or
--        - when the payment is in another currency, on a deposit in the company's currency, for what the bank gave for
--          it (more than nothing, as every payment line); what that differs from its booked value is the exchange gain
--          or loss on the deposit's entry.
--      A payment in one foreign currency never goes on a deposit in another, nor a payment in the company's currency on
--      a deposit in a foreign one.
-- Everything else 131 and 142 ask is asked as before. No new table: row-level security and grants are unchanged.

ALTER TABLE bank_deposits ADD COLUMN fx_rate numeric(18,6) NOT NULL DEFAULT 1 CHECK (fx_rate > 0);

-- 1. 142's rule, with the rate: kept unchanged, 1 in the company's currency, and the entry's.
CREATE OR REPLACE FUNCTION bank_deposits_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    base char(3);
    acct record;
    old_row record;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF (NEW.id, NEW.company_id, NEW.number, NEW.version, NEW.replaces_id, NEW.edit_reason, NEW.deposit_date, NEW.bank_account_id,
            NEW.currency, NEW.fx_rate, NEW.memo, NEW.slip_number, NEW.cash_back_account_id, NEW.cash_back_amount, NEW.cash_back_memo, NEW.total,
            NEW.journal_entry_id, NEW.created_by, NEW.created_at)
           IS DISTINCT FROM
           (OLD.id, OLD.company_id, OLD.number, OLD.version, OLD.replaces_id, OLD.edit_reason, OLD.deposit_date, OLD.bank_account_id,
            OLD.currency, OLD.fx_rate, OLD.memo, OLD.slip_number, OLD.cash_back_account_id, OLD.cash_back_amount, OLD.cash_back_memo, OLD.total,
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
    IF NEW.currency = base AND NEW.fx_rate <> 1 THEN
        RAISE EXCEPTION 'A deposit in the company''s currency (%) is at the rate 1', base USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.cash_back_account_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM accounts WHERE id = NEW.cash_back_account_id AND company_id = NEW.company_id AND is_active) THEN
        RAISE EXCEPTION 'Cash back goes to an active account of the company' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.journal_entry_id
                    AND source_type = 'deposit' AND source_id = NEW.id AND status = 'posted' AND entry_date = NEW.deposit_date) THEN
        RAISE EXCEPTION 'A deposit names its own posted entry, of its date' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.journal_entry_id
                    AND currency = NEW.currency AND fx_rate = NEW.fx_rate) THEN
        RAISE EXCEPTION 'A deposit''s entry is in the deposit''s currency (%), at its rate (%)', NEW.currency, NEW.fx_rate
            USING ERRCODE = 'check_violation';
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

-- 2. 131's rule for a line, with a payment's currency as above. Everything else is as 131 wrote it.
CREATE OR REPLACE FUNCTION bank_deposit_lines_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    dep record;
    pay record;
    base char(3);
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
    SELECT p.company_id, p.direction, p.status, p.currency, p.amount, p.fee, p.contact_id, p.method, p.reference, a.system_key
      INTO pay
      FROM payments p JOIN accounts a ON a.id = p.account_id
     WHERE p.id = NEW.payment_id;
    IF pay.company_id IS DISTINCT FROM NEW.company_id OR pay.direction <> 'in' OR pay.status <> 'posted'
       OR pay.system_key IS DISTINCT FROM 'undeposited_funds' THEN
        RAISE EXCEPTION 'A deposit takes a standing payment received into undeposited funds' USING ERRCODE = 'check_violation';
    END IF;
    SELECT base_currency INTO base FROM companies WHERE id = NEW.company_id;
    IF pay.currency = dep.currency THEN
        IF NEW.amount <> pay.amount - pay.fee THEN
            RAISE EXCEPTION 'A payment is deposited in its currency for what it put in undeposited funds (% %)', pay.currency, pay.amount - pay.fee
                USING ERRCODE = 'check_violation';
        END IF;
    ELSIF dep.currency IS DISTINCT FROM base THEN
        RAISE EXCEPTION '%', CASE WHEN pay.currency = base
            THEN format('A payment in the company''s currency (%s) goes on a deposit in %s, not in %s', base, base, dep.currency)
            ELSE format('A %s payment goes on a deposit in %s or in the company''s currency (%s), not in %s', pay.currency, pay.currency, base, dep.currency) END
            USING ERRCODE = 'check_violation';
    END IF;
    -- Otherwise a payment in another currency on a deposit in the company's: for what the bank gave for it (above zero,
    -- by the table's own check).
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
