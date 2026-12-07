-- Evenbooks core schema, part 137: an account kept in another currency is money, and its foreign balance holds only
-- that currency.
--
-- The story so far. 002 keeps on every journal line its amount in the entry's currency (amount_txn) beside its value in
-- the company's (debit, credit); an account kept in another currency (a dollar bank account, a loan in euros) shows its
-- balance in that currency as the sum of those amounts. 026 keeps the currency of an account with entries; 129 keeps a
-- sub-account in its main account's currency; 107 sends a payment through an account in its own currency or the
-- company's. The application checks the rest, one screen at a time: a manual journal, a payment, a transfer, a deposit,
-- a statement line and the opening balances each refuse a foreign account in the wrong currency. Bills, expenses,
-- supplier credits and asset postings did not: a birr bill line on a dollar prepayment account put its birr amount into
-- the account's dollar balance, which then read 15,000 "dollars" that were never there.
--
-- The owner's decisions (7 December 2026):
--   1. Only money-like accounts are kept in another currency: bank, wallet, cash, loan, deposit, and General (no kind)
--      asset and liability accounts. A fixed asset, an accumulated depreciation (contra asset), a prepayment and stock
--      are non-monetary: the accounting standard keeps them at their cost in the company's currency on the day, so they
--      are never kept in another one. Income, expenses and equity never were (the chart refuses them). Accounts already
--      kept so are not rewritten: the chart lists them under Needs attention.
--   2. A line on an account kept in another currency carries an amount in that currency, or none at all. So the entry is
--      in the account's currency; or the line carries no foreign amount (a revaluation, the birr left over when the
--      foreign balance is cleared: a change in value only); or it is the opening balances, entered in the company's
--      currency with each foreign account's own balance in its currency (checked where it is made); or it is a reversal
--      that mirrors a line of the entry it reverses (the same account, the opposite amount), so a mistake made before
--      this rule can still be undone.
-- Rows and entries already in the books are not touched: the rules apply when an account is added or changed, and when a
-- line is written.

CREATE FUNCTION accounts_foreign_money_like() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    base text;
    money_like constant text[] := ARRAY['bank', 'mobile_money', 'cash', 'loan', 'deposit'];
BEGIN
    IF TG_OP = 'UPDATE' AND (NEW.type, NEW.subtype, NEW.currency) IS NOT DISTINCT FROM (OLD.type, OLD.subtype, OLD.currency) THEN
        RETURN NEW;   -- renamed, moved or archived: an account already kept so stays as it is
    END IF;
    IF NEW.currency IS NULL THEN
        RETURN NEW;
    END IF;
    SELECT base_currency INTO base FROM companies WHERE id = NEW.company_id;
    IF NEW.currency = base THEN
        RETURN NEW;
    END IF;
    IF NEW.type NOT IN ('asset', 'liability') THEN
        RAISE EXCEPTION 'Only asset and liability accounts are kept in another currency: % is kept in %', NEW.code, base
            USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.subtype IS NOT NULL AND NOT NEW.subtype = ANY (money_like) THEN
        RAISE EXCEPTION 'A % account is kept in the company''s currency (%), not in %: only bank, wallet, cash, loan, deposit and General accounts are kept in another currency',
            replace(NEW.subtype, '_', ' '), base, NEW.currency USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION accounts_foreign_money_like() FROM PUBLIC;

CREATE TRIGGER accounts_foreign_money_like BEFORE INSERT OR UPDATE OF type, subtype, currency ON accounts
    FOR EACH ROW EXECUTE FUNCTION accounts_foreign_money_like();

CREATE FUNCTION journal_lines_foreign_amount() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    acc record;
    entry record;
BEGIN
    IF NEW.amount_txn = 0 THEN
        RETURN NEW;   -- no foreign amount: a change in value only
    END IF;
    SELECT a.code, a.currency, c.base_currency INTO acc
      FROM accounts a JOIN companies c ON c.id = a.company_id
     WHERE a.id = NEW.account_id AND a.company_id = NEW.company_id;
    IF NOT FOUND OR acc.currency IS NULL OR acc.currency = acc.base_currency THEN
        RETURN NEW;   -- kept in the company's currency (another company's account is refused by 002)
    END IF;
    SELECT currency, source_type, source_id INTO entry FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.journal_entry_id;
    IF NOT FOUND OR entry.currency = acc.currency THEN
        RETURN NEW;
    END IF;
    IF entry.source_type = 'opening' AND entry.currency = acc.base_currency THEN
        RETURN NEW;   -- the opening balances: each foreign account's own balance in its currency
    END IF;
    IF entry.source_type = 'reversal' AND EXISTS (
        SELECT 1 FROM journal_lines o
         WHERE o.company_id = NEW.company_id AND o.journal_entry_id = entry.source_id
           AND o.account_id = NEW.account_id AND o.amount_txn = -NEW.amount_txn) THEN
        RETURN NEW;   -- undoes a line already in the books, exactly
    END IF;
    RAISE EXCEPTION 'Account % is kept in %: a line on it carries an amount in % or none, not one in %', acc.code, acc.currency, acc.currency, entry.currency
        USING ERRCODE = 'check_violation';
END $$;
REVOKE ALL ON FUNCTION journal_lines_foreign_amount() FROM PUBLIC;

CREATE TRIGGER journal_lines_foreign_amount BEFORE INSERT ON journal_lines
    FOR EACH ROW EXECUTE FUNCTION journal_lines_foreign_amount();
