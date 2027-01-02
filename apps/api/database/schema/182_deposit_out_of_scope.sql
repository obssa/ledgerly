-- Evenbooks core schema, part 182: a bank deposit out of scope of tax (2 Jan 2027).
--
-- A deposit's other money is typed before tax or including it (171). Money that is outside tax altogether (a loan
-- received, money the owner put in, a transfer slip, a refund of a deposit paid) is the third choice a document has had
-- since 110: out of scope of tax. No line of such a deposit names a tax rate, so none carries tax, its entry names no
-- rate, and the VAT return never counts it.
--
--   bank_deposits.amounts_are  also 'out_of_scope': every line is the amount typed, with no tax code and no tax.
--
-- 1. The check on amounts_are takes the third value. It still never changes on a posted deposit (171's
--    bank_deposits_valid, untouched): an edit writes a new version that says its own.
-- 2. bank_deposit_lines_valid (171's): a line of a deposit out of scope of tax names no tax rate. Everything else is as
--    171 wrote it. A line without a rate has no tax (171's bank_deposit_lines_tax_has_rate), and the deposit's entry
--    names a rate only for what its lines say at it (171's bank_deposits_add_up), so such a deposit's entry names none.
-- Deposits made before this part keep what they say. No new table or column: row-level security and the grants on both
-- tables are unchanged.

-- 1. The third value.
ALTER TABLE bank_deposits DROP CONSTRAINT bank_deposits_amounts_are_check,
    ADD CONSTRAINT bank_deposits_amounts_are_check CHECK (amounts_are IN ('exclusive', 'inclusive', 'out_of_scope'));

-- 2. 171's rule for a line, with the one branch more.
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
            -- 182: out of scope of tax, no line names a rate (so none carries tax: bank_deposit_lines_tax_has_rate).
            IF dep.amounts_are = 'out_of_scope' THEN
                RAISE EXCEPTION 'A deposit out of scope of tax has no tax code on its lines' USING ERRCODE = 'check_violation';
            END IF;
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
