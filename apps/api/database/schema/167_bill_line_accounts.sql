-- Evenbooks core schema, part 167: a supplier's usual account follows what a bill's line may use (25 Dec 2026).
--
-- A bill's line may now go to a liability, such as Accrued expenses or a loan, or to equity, as well as to a cost
-- (App\Domain\Purchases\LineAccounts). A supplier's usual account, the one their bills start with, follows the same
-- list, and keeps the inventory account as before. It replaces the rule of part 19, which took any expense or asset
-- account: now a bank, cash or wallet account and the accounts the documents and the tax returns keep are refused,
-- and so is an income account. Rules here:
--   1. The account is one of the company's own (as before).
--   2. It is not an income account.
--   3. It is not one the documents keep (receivables, payables, goods received not invoiced, customer deposits,
--      retention), a money account (bank, cash, mobile money, undeposited funds, money between currencies), a tax
--      account the returns keep (VAT, withholding, turnover tax), an account that only reduces another asset, or the
--      year-end or opening balance equity.
-- A supplier saved before keeps the account it has: the rule is checked only when the account is set or changed.
-- Bill lines themselves were never checked by account type here; the application checks them (LineAccounts), and
-- posting checks every entry as before. No ledger rule changes.

CREATE OR REPLACE FUNCTION contacts_default_account_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    acc record;
BEGIN
    IF NEW.default_expense_account_id IS NULL THEN
        RETURN NEW;
    END IF;
    -- Rule 1.
    SELECT type, subtype, system_key INTO acc FROM accounts WHERE id = NEW.default_expense_account_id AND company_id = NEW.company_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'A supplier''s default account is one of the company''s own accounts' USING ERRCODE = 'check_violation';
    END IF;
    -- Rule 2.
    IF acc.type = 'income' THEN
        RAISE EXCEPTION 'A supplier''s default account is not an income account' USING ERRCODE = 'check_violation';
    END IF;
    -- Rule 3.
    IF coalesce(acc.system_key, '') IN ('accounts_receivable', 'accounts_payable', 'grni', 'undeposited_funds', 'retained_earnings',
            'opening_balance_equity', 'customer_deposits', 'retention_receivable', 'currency_transit', 'vat_payable', 'vat_receivable',
            'tot_payable', 'withholding_payable', 'withholding_receivable')
       OR coalesce(acc.subtype, '') IN ('receivable', 'payable', 'bank', 'cash', 'mobile_money', 'contra_asset', 'retained_earnings', 'opening_balance') THEN
        RAISE EXCEPTION 'A supplier''s default account is one a bill''s line may use: not %', coalesce(acc.system_key, acc.subtype)
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
