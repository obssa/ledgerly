-- Evenbooks core schema, part 173: payment methods of the company's own (28 Dec 2026).
--
-- The story so far. How money was paid is one of six fixed kinds, kept on the row itself: payments.method (016),
-- documents.payment_method on an expense or a cash sale (021, 070), scheduled_payments.method (103), and a bank
-- deposit's line (131, a payment line taking its payment's). Rules hang on the kind: a cheque written carries its number
-- (029), only a cheque received bounces, a cheque is paid from a bank account (152), cash is held to the country's limit,
-- a bank transfer goes in the bank file.
--
-- The owner's decision (27 Dec 2026): a company keeps its own list of payment methods, each working like one of the six.
--   1. payment_methods: the company's methods. Six built in, one of each kind and named as the kind is ("Bank
--      transfer"), and any of the company's own ("Telebirr business", working like mobile money). A name is used once in a
--      company, whatever its capitals. A method is switched off, never deleted, so a payment made with it still reads it;
--      what it works like never changes, nor a built-in's name, nor its company.
--   2. payment_method_id on payments, documents, scheduled_payments and bank_deposit_lines: which of the company's methods,
--      beside the kind the row has always kept. It is one of the row's own company's, and works like the row's kind. The
--      kind columns and their checks are as they were, so every rule tied to a cheque or to cash holds for a method of
--      the company's own that works like one. Rows written before keep none (they read as their kind's built-in). A
--      deposit's payment line takes its payment's method, as it takes its kind (131).
--   3. A payment edited in place (147) may change its method, as it may change its kind; nothing else about 147 changes.
-- Every company starts with the six built in and its country's own (Ethiopia: Telebirr and CBE Birr; Kenya: M-Pesa and
-- Airtel Money, as the country packs list them, working like mobile money); a new company gets them as it is set up
-- (SetUpCompany). The application refuses a switched-off method on anything new.

-- 1. The methods.
CREATE TABLE payment_methods (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id  uuid        NOT NULL REFERENCES companies (id),
    name        text        NOT NULL CHECK (length(name) BETWEEN 1 AND 40 AND name = btrim(name)),
    works_like  text        NOT NULL CHECK (works_like IN ('cash', 'bank_transfer', 'cheque', 'card', 'mobile_money', 'other')),
    active      boolean     NOT NULL DEFAULT true,
    built_in    boolean     NOT NULL DEFAULT false,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    -- A built-in method is named as its kind is: a row without a method of its own reads the same.
    CONSTRAINT payment_methods_built_in_name CHECK (NOT built_in OR name = CASE works_like
        WHEN 'cash' THEN 'Cash' WHEN 'bank_transfer' THEN 'Bank transfer' WHEN 'cheque' THEN 'Cheque'
        WHEN 'card' THEN 'Card' WHEN 'mobile_money' THEN 'Mobile money' ELSE 'Other' END)
);
CREATE UNIQUE INDEX payment_methods_name ON payment_methods (company_id, lower(name));
CREATE UNIQUE INDEX payment_methods_built_in ON payment_methods (company_id, works_like) WHERE built_in;   -- one of each kind

ALTER TABLE payment_methods ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON payment_methods
    USING (company_id = (SELECT app_company_id()))
    WITH CHECK (company_id = (SELECT app_company_id()));
REVOKE ALL ON payment_methods FROM {{app_role}};
GRANT SELECT, INSERT, UPDATE ON payment_methods TO {{app_role}};   -- switched off, never deleted

-- A method stays in its company, works like what it was made to and is never deleted; a built-in keeps its name.
CREATE FUNCTION payment_methods_kept() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'A payment method is switched off, never deleted' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.company_id <> OLD.company_id OR NEW.created_at <> OLD.created_at THEN
        RAISE EXCEPTION 'A payment method stays in its company' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.works_like <> OLD.works_like OR NEW.built_in <> OLD.built_in THEN
        RAISE EXCEPTION 'Payment method % works like % for good: add another method instead', OLD.name, OLD.works_like
            USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.built_in AND NEW.name <> OLD.name THEN
        RAISE EXCEPTION 'A built-in payment method keeps its name (%): add a method of your own instead', OLD.name
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER payment_methods_kept BEFORE UPDATE OR DELETE ON payment_methods
    FOR EACH ROW EXECUTE FUNCTION payment_methods_kept();

-- 2. Which method, on the rows that say how money was paid.
ALTER TABLE payments ADD COLUMN payment_method_id uuid REFERENCES payment_methods (id);
ALTER TABLE documents ADD COLUMN payment_method_id uuid REFERENCES payment_methods (id);
ALTER TABLE scheduled_payments ADD COLUMN payment_method_id uuid REFERENCES payment_methods (id);
ALTER TABLE bank_deposit_lines ADD COLUMN payment_method_id uuid REFERENCES payment_methods (id);

-- A row's method is one of its own company's and works like the row's kind. Security invoker: under row-level security
-- another company's method is not there to be named.
CREATE FUNCTION payment_method_fits(p_company uuid, p_method uuid, p_kind text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    m record;
BEGIN
    IF p_method IS NULL THEN
        RETURN;
    END IF;
    SELECT company_id, name, works_like INTO m FROM payment_methods WHERE id = p_method;
    IF NOT FOUND OR m.company_id <> p_company THEN
        RAISE EXCEPTION 'The payment method is not one of this company''s' USING ERRCODE = 'foreign_key_violation';
    END IF;
    IF p_kind IS DISTINCT FROM m.works_like THEN
        RAISE EXCEPTION 'Payment method % works like %, not %', m.name, m.works_like, coalesce(p_kind, 'no method')
            USING ERRCODE = 'check_violation';
    END IF;
END $$;

-- On a payment, a scheduled payment and a document: the kind is the column named by the trigger (method, or an expense's
-- and a cash sale's payment_method).
CREATE FUNCTION payment_method_matches() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM payment_method_fits(NEW.company_id, NEW.payment_method_id, to_jsonb(NEW) ->> TG_ARGV[0]);
    RETURN NEW;
END $$;
CREATE TRIGGER payments_payment_method BEFORE INSERT OR UPDATE OF payment_method_id, method, company_id ON payments
    FOR EACH ROW EXECUTE FUNCTION payment_method_matches('method');
CREATE TRIGGER documents_payment_method BEFORE INSERT OR UPDATE OF payment_method_id, payment_method, company_id ON documents
    FOR EACH ROW EXECUTE FUNCTION payment_method_matches('payment_method');
CREATE TRIGGER scheduled_payments_payment_method BEFORE INSERT OR UPDATE OF payment_method_id, method, company_id ON scheduled_payments
    FOR EACH ROW EXECUTE FUNCTION payment_method_matches('method');

-- On a deposit's line: a payment line takes its payment's method with its kind (as 131 has it take the kind), whatever
-- was sent; another line's method fits its kind. Lines are written once and never changed (131). Fires before
-- bank_deposit_lines_valid (by name), which takes the payment's kind again, the same.
CREATE FUNCTION bank_deposit_lines_payment_method() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    pay record;
BEGIN
    IF NEW.kind = 'payment' THEN
        SELECT method, payment_method_id INTO pay FROM payments WHERE id = NEW.payment_id AND company_id = NEW.company_id;
        IF FOUND THEN
            NEW.method := pay.method;
            NEW.payment_method_id := pay.payment_method_id;
        END IF;
    END IF;
    PERFORM payment_method_fits(NEW.company_id, NEW.payment_method_id, NEW.method);
    RETURN NEW;
END $$;
CREATE TRIGGER bank_deposit_lines_payment_method BEFORE INSERT ON bank_deposit_lines
    FOR EACH ROW EXECUTE FUNCTION bank_deposit_lines_payment_method();

-- 3. 147's guard, with the method among what an edit may change, beside the kind. Everything else is as 147 wrote it.
CREATE OR REPLACE FUNCTION payments_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    edited constant text[] := ARRAY['journal_entry_id', 'payment_date', 'account_id', 'method', 'payment_method_id', 'reference', 'fx_rate', 'amount',
                                    'fee', 'withholding', 'account_amount', 'cheque_number', 'withholding_certificate'];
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

-- Every company's methods: the six built in, and its country's own as the country packs list them today.
INSERT INTO payment_methods (company_id, name, works_like, built_in)
SELECT c.id, m.name, m.works_like, true
  FROM companies c
 CROSS JOIN (VALUES ('Bank transfer', 'bank_transfer'), ('Cash', 'cash'), ('Cheque', 'cheque'), ('Card', 'card'),
                    ('Mobile money', 'mobile_money'), ('Other', 'other')) AS m (name, works_like);

INSERT INTO payment_methods (company_id, name, works_like)
SELECT c.id, m.name, 'mobile_money'
  FROM companies c
  JOIN (VALUES ('ET', 'Telebirr'), ('ET', 'CBE Birr'), ('KE', 'M-Pesa'), ('KE', 'Airtel Money')) AS m (country, name) ON m.country = c.country_code;
