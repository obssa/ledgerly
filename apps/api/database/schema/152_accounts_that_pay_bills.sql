-- Evenbooks core schema, part 152: other balance sheet accounts that can pay bills.
--
-- The story so far. A supplier's bill is paid from a bank, wallet or cash account, and only the application said so.
-- Some bills are paid with money that never passes through those: an owner pays from their own pocket (credited to
-- Owner's capital), a lender pays the supplier directly (credited to the loan), a deposit held by someone is used up.
-- Until now that took a journal entry, which lowers Accounts payable but leaves the bill itself open.
--
-- The owner's decision (11 December 2026): an owner or admin marks which other balance sheet accounts can pay bills;
-- those are then offered beside the bank, wallet and cash accounts when bills are paid.
--
-- What changes:
--   1. accounts.pays_bills, off for every account. It is for a General, prepayment, deposit, accrual, loan, capital or
--      drawings account only: never an income or expense account, never a system account, and never one that is kept
--      by its documents or its own register (receivable, payable, inventory, tax, payroll, fixed assets, reserves). A
--      bank, wallet or cash account pays bills without it, so it does not carry it.
--   2. An account that becomes one of those other kinds (it was made a bank account, or took the kind of the main
--      account it sits under) loses the mark in the same statement; the change of kind is never refused for it.
--   3. A payment made to a supplier comes out of a bank, wallet or cash account of the company, or an active account
--      with the mark, and never by cheque from the latter. The database now says so itself. Refunds and money received
--      are not affected, nor any payment already recorded. A payment edited to another account or method (where editing is
--      allowed at all) answers to the same rule.
--
-- Nothing is loosened: the ledger stays append-only and a payment posts the same entry as before, with the account
-- chosen on its credit side. No new table: row-level security and the grants on accounts and payments cover this.

ALTER TABLE accounts ADD COLUMN pays_bills boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN accounts.pays_bills IS 'Offered, beside the bank, wallet and cash accounts, when suppliers'' bills are paid (152)';

CREATE FUNCTION accounts_pays_bills() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    kinds constant text[] := ARRAY['prepayment', 'deposit', 'accrual', 'loan', 'capital', 'drawings'];
BEGIN
    IF NOT NEW.pays_bills THEN
        RETURN NEW;
    END IF;
    IF NEW.type IN ('asset', 'liability', 'equity') AND NEW.system_key IS NULL
       AND (NEW.subtype IS NULL OR NEW.subtype = ANY (kinds)) THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.pays_bills THEN
        NEW.pays_bills := false;   -- it became another kind of account: the mark goes with the old one
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Account % cannot be one that pays bills: only a General, prepayment, deposit, accrual, loan, capital or drawings account can', NEW.code
        USING ERRCODE = 'check_violation';
END $$;

-- Last of the accounts' own checks by name (after accounts_kind_follows_parent), on every change: it sees the kind as saved.
CREATE TRIGGER accounts_pays_bills BEFORE INSERT OR UPDATE ON accounts
    FOR EACH ROW EXECUTE FUNCTION accounts_pays_bills();

CREATE FUNCTION payments_paid_from() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    paid_from record;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.account_id = OLD.account_id AND NEW.method = OLD.method THEN
        RETURN NEW;   -- as it was recorded
    END IF;
    SELECT code, subtype, is_active, pays_bills INTO paid_from FROM accounts WHERE id = NEW.account_id AND company_id = NEW.company_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'A payment comes out of one of the company''s own accounts' USING ERRCODE = 'check_violation';
    END IF;
    IF paid_from.subtype IN ('bank', 'mobile_money', 'cash') THEN
        RETURN NEW;
    END IF;
    IF NOT (paid_from.pays_bills AND paid_from.is_active) THEN
        RAISE EXCEPTION 'A supplier is paid from a bank, wallet or cash account, or an account marked as one that can pay bills, not %', paid_from.code
            USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.method = 'cheque' THEN
        RAISE EXCEPTION 'A cheque is written on a bank account, not %', paid_from.code USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER payments_paid_from BEFORE INSERT OR UPDATE OF account_id, method ON payments
    FOR EACH ROW WHEN (NEW.direction = 'out' AND NEW.kind = 'payment') EXECUTE FUNCTION payments_paid_from();

REVOKE ALL ON FUNCTION accounts_pays_bills() FROM PUBLIC;
REVOKE ALL ON FUNCTION payments_paid_from() FROM PUBLIC;
