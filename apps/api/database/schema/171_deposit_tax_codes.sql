-- Evenbooks core schema, part 171: a tax code on a bank deposit's other money (27 Dec 2026).
--
-- Money banked that is not a waiting payment (takings banked the same day, a refund from a supplier, a bank fee) may carry
-- VAT or turnover tax, as a manual journal's line may (159). The line is kept before tax, with its tax beside it. The
-- deposit's entry carries the line and, right after it, one more line for the tax on the rate's tax account; both name
-- the rate (journal_lines.tax_rate_id, the second marked tax_line), so the VAT return counts the deposit by rate as it
-- counts a journal. The application works the tax out with the code journals use (LineTax); the database keeps it right.
--
--   bank_deposits.amounts_are       exclusive: the amounts typed are before tax, and the tax is added to them;
--                                   inclusive: they include the tax, and each is split as a document's line is.
--   bank_deposit_lines.tax_rate_id  only on an other-money line: a rate of the company or of the country (a rate with no
--                                   company), VAT or turnover tax, in force on the deposit's date; never withholding,
--                                   which is recorded on payments, nor a reverse charge, accounted for from the bill
--                                   (164). A payment line never has one (its tax was on its invoice), nor has cash back.
--   bank_deposit_lines.tax_amount   the line's tax in the deposit's currency, of the line's sign: exclusive, the amount at
--                                   the rate, rounded half up to the cent; inclusive, what the amount typed (the amount
--                                   plus its tax) holds of tax, the amount being that typed amount over (1 + rate),
--                                   rounded the same way. Nothing without a rate.
--
-- 1. bank_deposits_valid (170's): amounts_are is never changed either; everything else as 170 wrote it.
-- 2. bank_deposit_lines_valid (170's): the rate and the tax as above; everything else as 170 wrote it.
-- 3. bank_deposits_add_up (131's): the lines and their tax, less the cash back, are the total; and the entry names each
--    rate for what the lines are at it before tax and for their tax, so the VAT return reads what the deposit says.
-- Deposits made before this part are before tax and carry none: nothing changes for them. No new table: row-level
-- security and the grants on both tables cover the new columns.

ALTER TABLE bank_deposits ADD COLUMN amounts_are text NOT NULL DEFAULT 'exclusive' CHECK (amounts_are IN ('exclusive', 'inclusive'));

ALTER TABLE bank_deposit_lines ADD COLUMN tax_rate_id uuid REFERENCES tax_rates (id);
ALTER TABLE bank_deposit_lines ADD COLUMN tax_amount numeric(20,2) NOT NULL DEFAULT 0;
ALTER TABLE bank_deposit_lines ADD CONSTRAINT bank_deposit_lines_tax_on_other CHECK (kind = 'other' OR tax_rate_id IS NULL);
ALTER TABLE bank_deposit_lines ADD CONSTRAINT bank_deposit_lines_tax_has_rate CHECK (tax_rate_id IS NOT NULL OR tax_amount = 0);
ALTER TABLE bank_deposit_lines ADD CONSTRAINT bank_deposit_lines_tax_sign CHECK (tax_amount = 0 OR (tax_amount > 0) = (amount > 0));

-- 1. 170's rule, with amounts_are kept unchanged.
CREATE OR REPLACE FUNCTION bank_deposits_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    base char(3);
    acct record;
    old_row record;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF (NEW.id, NEW.company_id, NEW.number, NEW.version, NEW.replaces_id, NEW.edit_reason, NEW.deposit_date, NEW.bank_account_id,
            NEW.currency, NEW.fx_rate, NEW.amounts_are, NEW.memo, NEW.slip_number, NEW.cash_back_account_id, NEW.cash_back_amount, NEW.cash_back_memo,
            NEW.total, NEW.journal_entry_id, NEW.created_by, NEW.created_at)
           IS DISTINCT FROM
           (OLD.id, OLD.company_id, OLD.number, OLD.version, OLD.replaces_id, OLD.edit_reason, OLD.deposit_date, OLD.bank_account_id,
            OLD.currency, OLD.fx_rate, OLD.amounts_are, OLD.memo, OLD.slip_number, OLD.cash_back_account_id, OLD.cash_back_amount, OLD.cash_back_memo,
            OLD.total, OLD.journal_entry_id, OLD.created_by, OLD.created_at) THEN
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

-- 2. 170's rule for a line, with an other-money line's tax code. Everything else is as 170 wrote it.
CREATE OR REPLACE FUNCTION bank_deposit_lines_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    dep record;
    pay record;
    tax record;
    base char(3);
    on_deposit integer;
BEGIN
    SELECT company_id, status, currency, created_at, deposit_date, amounts_are INTO dep FROM bank_deposits WHERE id = NEW.deposit_id;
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
        IF NEW.tax_rate_id IS NOT NULL THEN
            SELECT company_id, code, kind, rate, reverse_charge, effective_from, effective_to INTO tax FROM tax_rates WHERE id = NEW.tax_rate_id;
            IF NOT FOUND OR (tax.company_id IS NOT NULL AND tax.company_id <> NEW.company_id) THEN
                RAISE EXCEPTION 'A deposit line names a tax rate that is not this company''s or its country''s' USING ERRCODE = 'foreign_key_violation';
            END IF;
            IF tax.kind NOT IN ('vat', 'tot') OR tax.reverse_charge THEN
                RAISE EXCEPTION 'A deposit line takes a VAT or turnover tax rate, not %: withholding is recorded on payments, a reverse charge from the bill', tax.code
                    USING ERRCODE = 'check_violation';
            END IF;
            IF tax.effective_from > dep.deposit_date OR (tax.effective_to IS NOT NULL AND tax.effective_to <= dep.deposit_date) THEN
                RAISE EXCEPTION 'Tax rate % is not in force on the deposit''s date (%)', tax.code, dep.deposit_date USING ERRCODE = 'check_violation';
            END IF;
            -- The tax at the rate. Inclusive: the amount typed over (1 + rate), worked out to 18 places before it is
            -- rounded, so it is rounded once, as the application rounds it.
            IF (dep.amounts_are = 'exclusive' AND NEW.tax_amount <> round(NEW.amount * tax.rate, 2))
               OR (dep.amounts_are = 'inclusive' AND round((NEW.amount + NEW.tax_amount)::numeric(38,18) / (1 + tax.rate), 2) <> NEW.amount) THEN
                RAISE EXCEPTION 'A deposit line''s tax (%) is not its amount (%) at % (%), its amounts %', NEW.tax_amount, NEW.amount, tax.code, tax.rate,
                    CASE WHEN dep.amounts_are = 'inclusive' THEN 'including tax' ELSE 'before tax' END
                    USING ERRCODE = 'check_violation';
            END IF;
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

-- 3. 131's sum, with the tax; and the entry names each rate for what the deposit says, before tax and in tax.
CREATE OR REPLACE FUNCTION bank_deposits_add_up() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    lines_total numeric;
    tax_total numeric;
    line_count integer;
    banked numeric;
BEGIN
    SELECT coalesce(sum(amount), 0), coalesce(sum(tax_amount), 0), count(*) INTO lines_total, tax_total, line_count
      FROM bank_deposit_lines WHERE deposit_id = NEW.id;
    IF line_count = 0 OR lines_total + tax_total - NEW.cash_back_amount <> NEW.total THEN
        RAISE EXCEPTION 'Deposit %: its lines (%) and their tax (%) less the cash back (%) are not its total (%)', NEW.number, lines_total, tax_total,
            NEW.cash_back_amount, NEW.total
            USING ERRCODE = 'check_violation';
    END IF;
    SELECT coalesce(sum(amount_txn), 0) INTO banked FROM journal_lines
     WHERE company_id = NEW.company_id AND journal_entry_id = NEW.journal_entry_id AND account_id = NEW.bank_account_id;
    IF banked <> NEW.total THEN
        RAISE EXCEPTION 'Deposit %: its entry puts % in the account, not its total %', NEW.number, banked, NEW.total
            USING ERRCODE = 'check_violation';
    END IF;
    -- In the deposit's currency: a line of money in is a credit in the entry, so its amount there is the line's, negated.
    IF EXISTS (
        SELECT 1
          FROM (SELECT tax_rate_id, sum(amount) AS taxable, sum(tax_amount) AS tax FROM bank_deposit_lines
                 WHERE deposit_id = NEW.id AND tax_rate_id IS NOT NULL GROUP BY tax_rate_id) d
          FULL JOIN (SELECT tax_rate_id, sum(CASE WHEN tax_line THEN 0 ELSE -amount_txn END) AS taxable, sum(CASE WHEN tax_line THEN -amount_txn ELSE 0 END) AS tax
                       FROM journal_lines
                      WHERE company_id = NEW.company_id AND journal_entry_id = NEW.journal_entry_id AND tax_rate_id IS NOT NULL GROUP BY tax_rate_id) j
            USING (tax_rate_id)
         WHERE coalesce(d.taxable, 0) <> coalesce(j.taxable, 0) OR coalesce(d.tax, 0) <> coalesce(j.tax, 0)) THEN
        RAISE EXCEPTION 'Deposit %: its entry does not name each tax rate for what its lines are before tax and for their tax', NEW.number
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END $$;
