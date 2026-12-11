-- Evenbooks core schema, part 147: a posted payment or refund is edited in place.
--
-- The story so far. A payment is recorded once and only ever reversed (016): no column but its status changes, its
-- entry is set once, and a bounce is dated as it is reversed (029). A wrong date, account, amount or invoice meant
-- reversing the payment and recording it again, under a new entry number. Invoices, bills, credit notes, journals,
-- deposits and expenses are edited in place since 142: the entry is replaced, never reversed, and keeps its number.
--
-- The owner's decision (10 December 2026): payments and refunds are edited in place too. This part lets exactly that
-- happen and nothing else:
--   1. payment_versions: the payment as it stood before each edit (its fields and what it settled), the entry it had,
--      who, when and why. Written before the payment changes, one per edit, numbered 1, 2, 3 ... Never changed, removed
--      or emptied. A version names the payment's own entry as it stands, and is saved by the person signed in.
--   2. payments_frozen (016, 029) keeps every rule it had. One more change is let through, the edit: a posted payment
--      that stays posted, whose entry changes from one entry to another, and on which only the date, the account, the
--      method, the reference, the rate, the amount, the fee, the tax withheld, the amount the account moved, the cheque
--      number and the withholding certificate differ. Its company, direction, kind, contact, currency, status, provider
--      id, the payment a refund gives back, the invoice a deposit was taken with, the day it bounced and when it was
--      recorded never change. Any other update is refused as before.
--   3. payments_edit_valid: what must be true of an edit. Its new entry is the one written in place of the entry it had
--      (142), a payment's entry of this payment, standing, on the payment's new date. The version before is saved. It is
--      not on a standing bank deposit (131: the line says what it put in undeposited funds), and is not a deposit taken
--      with an invoice (113: the invoice says its amount). The payment a presented post-dated cheque became keeps the
--      cheque's account, number, amount and day (062); the payment a scheduled payment became keeps its account and day
--      (103). What it brings still covers what it has settled, refunded and paid of journals' items (023, 141); a refund
--      gives back no more than its payment has unused; nothing is withheld from a supplier who holds an exemption (023);
--      and nothing it settles is dated before its new date (139).
--   4. The account rule of 107 (an account in the payment's currency or in the company's, with what it moved) is
--      checked when the account or that amount changes, as it is when the payment is recorded.
-- Nothing here changes a row already in the books. Allocations stay as they were: never updated (016), removed and
-- made again by the application as the edit needs, each logged (139).

-- 1. The versions.
CREATE TABLE payment_versions (
    id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id       uuid        NOT NULL REFERENCES companies (id),
    payment_id       uuid        NOT NULL REFERENCES payments (id),
    version          integer     NOT NULL CHECK (version >= 1),
    journal_entry_id uuid        NOT NULL,                 -- the entry this version was posted with (replaced by the edit)
    snapshot         jsonb       NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
    reason           text        NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 500),
    edited_by        uuid        REFERENCES users (id),
    created_at       timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, payment_id, version),
    UNIQUE (company_id, journal_entry_id),
    FOREIGN KEY (company_id, journal_entry_id) REFERENCES journal_entries (company_id, id)
);

CREATE FUNCTION payment_versions_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    pay record;
    next_version int;
BEGIN
    SELECT company_id, status, journal_entry_id INTO pay FROM payments WHERE id = NEW.payment_id FOR UPDATE;
    IF NOT FOUND OR pay.company_id IS DISTINCT FROM NEW.company_id THEN
        RAISE EXCEPTION 'A payment version is of one of the company''s own payments' USING ERRCODE = 'foreign_key_violation';
    END IF;
    IF pay.status <> 'posted' OR pay.journal_entry_id IS DISTINCT FROM NEW.journal_entry_id THEN
        RAISE EXCEPTION 'A payment version is a standing payment as it is, with the entry it has, saved before it is edited'
            USING ERRCODE = 'check_violation';
    END IF;
    IF app_user_id() IS NOT NULL AND NEW.edited_by IS DISTINCT FROM app_user_id() THEN
        RAISE EXCEPTION 'A payment is edited by the person signed in' USING ERRCODE = 'check_violation';
    END IF;
    SELECT coalesce(max(version), 0) + 1 INTO next_version FROM payment_versions WHERE company_id = NEW.company_id AND payment_id = NEW.payment_id;
    IF NEW.version IS DISTINCT FROM next_version THEN
        RAISE EXCEPTION 'Payment versions follow one another: this is version %', next_version USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION payment_versions_valid() FROM PUBLIC;
CREATE TRIGGER payment_versions_valid BEFORE INSERT ON payment_versions FOR EACH ROW EXECUTE FUNCTION payment_versions_valid();

CREATE FUNCTION payment_versions_kept() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'A payment version is history: never changed or removed' USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER payment_versions_kept BEFORE UPDATE OR DELETE ON payment_versions
    FOR EACH ROW EXECUTE FUNCTION payment_versions_kept();
CREATE TRIGGER payment_versions_not_emptied BEFORE TRUNCATE ON payment_versions
    FOR EACH STATEMENT EXECUTE FUNCTION payment_versions_kept();

ALTER TABLE payment_versions ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON payment_versions
    USING (company_id = (SELECT app_company_id())) WITH CHECK (company_id = (SELECT app_company_id()));
REVOKE ALL ON payment_versions FROM {{app_role}};
GRANT SELECT, INSERT ON payment_versions TO {{app_role}};

-- 2. The guard of 016 and 029, with the one new change. The first test is the rule as it was: nothing but the status,
-- an entry set once and a bounce dated as it is reversed. The second is the edit, column by column; payments_edit_valid
-- below checks what the edit must be. Everything else is refused, as before.
CREATE OR REPLACE FUNCTION payments_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    edited constant text[] := ARRAY['journal_entry_id', 'payment_date', 'account_id', 'method', 'reference', 'fx_rate', 'amount', 'fee',
                                    'withholding', 'account_amount', 'cheque_number', 'withholding_certificate'];
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Payments are reversed, never deleted' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF (to_jsonb(NEW) - 'status' - 'journal_entry_id' - 'bounced_on') = (to_jsonb(OLD) - 'status' - 'journal_entry_id' - 'bounced_on')
       AND NOT (OLD.journal_entry_id IS NOT NULL AND NEW.journal_entry_id IS DISTINCT FROM OLD.journal_entry_id)
       AND NOT (NEW.bounced_on IS DISTINCT FROM OLD.bounced_on AND NOT (OLD.bounced_on IS NULL AND OLD.status = 'posted' AND NEW.status = 'reversed')) THEN
        RETURN NEW;
    END IF;
    IF OLD.status = 'posted' AND NEW.status = 'posted'
       AND OLD.journal_entry_id IS NOT NULL AND NEW.journal_entry_id IS NOT NULL AND NEW.journal_entry_id <> OLD.journal_entry_id
       AND (to_jsonb(NEW) - edited) = (to_jsonb(OLD) - edited) THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'A recorded payment does not change; edit it with a reason, or reverse it and record it again' USING ERRCODE = 'check_violation';
END $$;

-- 3. What an edit must be. SECURITY DEFINER: what the payment has used counts every row, whatever the caller can see.
CREATE FUNCTION payments_edit_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    used numeric;
    on_deposit bigint;
BEGIN
    IF OLD.journal_entry_id IS NULL OR NEW.journal_entry_id IS NOT DISTINCT FROM OLD.journal_entry_id THEN
        RETURN NEW;   -- not an edit: payments_frozen decides
    END IF;
    IF NOT EXISTS (SELECT 1 FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.journal_entry_id AND status = 'posted'
                    AND replaces_id = OLD.journal_entry_id AND source_type = 'payment' AND source_id = NEW.id AND entry_date = NEW.payment_date) THEN
        RAISE EXCEPTION 'An edited payment names the entry written in place of the one it had, its own, on its date' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM payment_versions WHERE company_id = NEW.company_id AND payment_id = NEW.id AND journal_entry_id = OLD.journal_entry_id) THEN
        RAISE EXCEPTION 'A payment is edited only once the version before is saved' USING ERRCODE = 'check_violation';
    END IF;
    SELECT d.number INTO on_deposit
      FROM bank_deposit_lines l JOIN bank_deposits d ON d.id = l.deposit_id
     WHERE l.company_id = NEW.company_id AND l.payment_id = NEW.id AND d.status = 'posted'
     LIMIT 1;
    IF on_deposit IS NOT NULL THEN
        RAISE EXCEPTION 'This payment is on bank deposit %: take it off the deposit first', on_deposit USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.deposit_document_id IS NOT NULL THEN
        RAISE EXCEPTION 'A deposit taken with an invoice is the amount its invoice says: it is not edited' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM post_dated_cheques c
                WHERE c.company_id = NEW.company_id AND c.payment_id = NEW.id
                  AND (c.account_id <> NEW.account_id OR NEW.method <> 'cheque' OR NEW.cheque_number IS DISTINCT FROM c.cheque_number
                       OR c.amount <> NEW.amount OR c.closed_on <> NEW.payment_date)) THEN
        RAISE EXCEPTION 'The payment a post-dated cheque became keeps the cheque''s account, number, amount and day' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM scheduled_payments s
                WHERE s.company_id = NEW.company_id AND s.payment_id = NEW.id
                  AND (s.account_id <> NEW.account_id OR s.closed_on <> NEW.payment_date)) THEN
        RAISE EXCEPTION 'The payment a scheduled payment became keeps its account and its day' USING ERRCODE = 'check_violation';
    END IF;
    -- The row still reads as it was: what it had used is what it brought less what was unused.
    used := OLD.amount + OLD.withholding - payment_unused(OLD.id);
    IF NEW.amount + NEW.withholding < used THEN
        RAISE EXCEPTION 'A payment cannot be edited below what it has settled, refunded or paid (%)', used USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.refunds_payment_id IS NOT NULL AND NEW.amount > payment_unused(NEW.refunds_payment_id) + OLD.amount THEN
        RAISE EXCEPTION 'A refund cannot give back more than is still unused of the payment' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.direction = 'out' AND NEW.kind = 'payment' AND NEW.withholding > 0
       AND EXISTS (SELECT 1 FROM contacts WHERE id = NEW.contact_id AND company_id = NEW.company_id AND withholding_exempt) THEN
        RAISE EXCEPTION 'This supplier holds a withholding exemption certificate: no tax is withheld' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM payment_allocations WHERE company_id = NEW.company_id AND payment_id = NEW.id AND applied_on < NEW.payment_date)
       OR EXISTS (SELECT 1 FROM open_item_applications WHERE company_id = NEW.company_id AND payment_id = NEW.id AND reversed_at IS NULL AND applied_on < NEW.payment_date) THEN
        RAISE EXCEPTION 'A payment is applied on or after its own date: what it settles is taken off before its date moves later' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION payments_edit_valid() FROM PUBLIC;
CREATE TRIGGER payments_edit_valid BEFORE UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION payments_edit_valid();

-- 4. The account's currency (107), checked again when the account or what it moved changes.
DROP TRIGGER payments_account_currency ON payments;
CREATE TRIGGER payments_account_currency BEFORE INSERT OR UPDATE OF account_id, account_amount ON payments
    FOR EACH ROW EXECUTE FUNCTION payments_account_currency();
