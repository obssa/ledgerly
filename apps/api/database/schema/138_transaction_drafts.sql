-- Evenbooks core schema, part 138: transaction drafts (save as draft, part E2).
--
-- A journal entry, bank deposit, payment received, payment of bills, refund or transfer can be saved unfinished and
-- posted later. The tables of those documents hold only what is posted, and their rules stay exactly as they are, so a
-- draft is kept here instead: the form's values as they were saved. Posting a draft goes through the same path as
-- posting the form, in one transaction that also removes the draft. Nothing in the ledger reads this table.
--
-- 1. A draft is its company's (row-level security), saved by the person signed in, an active member of the company.
-- 2. Its kind is one of the six; its kind, company, author and when it was made never change. Every save bumps
--    lock_version and updated_at, so a save can name the version it read.
-- 3. Its payload is a JSON object, at most 256 KB as text.
-- 4. Who besides its author may see a draft is whoever may post that kind. The roles and their permissions live in the
--    API (config/permissions.php, with a custom role's grants on its membership), not in the database, so the API
--    decides that, as it does for every other permission; row-level security keeps each company's drafts apart.

CREATE TABLE transaction_drafts (
    id           uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id   uuid          NOT NULL REFERENCES companies (id),
    kind         text          NOT NULL CHECK (kind IN ('journal', 'deposit', 'receive_payment', 'pay_bills', 'refund', 'transfer')),
    payload      jsonb         NOT NULL CHECK (jsonb_typeof(payload) = 'object' AND octet_length(payload::text) <= 262144),
    label        text          CHECK (label IS NULL OR length(label) <= 200),
    amount       numeric(20,2),
    currency     char(3)       CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$'),
    doc_date     date,
    created_by   uuid          NOT NULL REFERENCES users (id),
    created_at   timestamptz   NOT NULL DEFAULT now(),
    updated_at   timestamptz   NOT NULL DEFAULT now(),
    lock_version integer       NOT NULL DEFAULT 1 CHECK (lock_version >= 1),
    UNIQUE (company_id, id)
);
CREATE INDEX transaction_drafts_kind_idx ON transaction_drafts (company_id, kind, updated_at DESC);
CREATE INDEX transaction_drafts_author_idx ON transaction_drafts (company_id, created_by);

CREATE FUNCTION transaction_drafts_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF (NEW.id, NEW.company_id, NEW.kind, NEW.created_by, NEW.created_at) IS DISTINCT FROM (OLD.id, OLD.company_id, OLD.kind, OLD.created_by, OLD.created_at) THEN
            RAISE EXCEPTION 'A draft keeps its kind, its company and the person who saved it' USING ERRCODE = 'check_violation';
        END IF;
        NEW.lock_version := OLD.lock_version + 1;
        NEW.updated_at := now();
        RETURN NEW;
    END IF;
    IF app_user_id() IS NOT NULL AND NEW.created_by IS DISTINCT FROM app_user_id() THEN
        RAISE EXCEPTION 'A draft is saved by the person signed in' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM memberships WHERE company_id = NEW.company_id AND user_id = NEW.created_by AND status = 'active') THEN
        RAISE EXCEPTION 'A draft is saved by an active member of the company' USING ERRCODE = 'check_violation';
    END IF;
    NEW.lock_version := 1;
    NEW.updated_at := NEW.created_at;
    RETURN NEW;
END $$;
CREATE TRIGGER transaction_drafts_valid BEFORE INSERT OR UPDATE ON transaction_drafts
    FOR EACH ROW EXECUTE FUNCTION transaction_drafts_valid();

ALTER TABLE transaction_drafts ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON transaction_drafts
    USING (company_id = (SELECT app_company_id())) WITH CHECK (company_id = (SELECT app_company_id()));
REVOKE ALL ON transaction_drafts FROM {{app_role}};
GRANT SELECT, INSERT, UPDATE, DELETE ON transaction_drafts TO {{app_role}};
