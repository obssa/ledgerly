-- Evenbooks core schema, part 119: budgets (QuickBooks' Budgeting; Module 10, budget reports).
--
-- A budget is a plan for one fiscal year: an amount per income or expense account for each of the year's twelve
-- periods (the company's calendar; Pagume goes with Nehase, as in FiscalCalendar). It may be subdivided, as QuickBooks
-- does, by location, class or project: then each line is for one of them. Budget vs actuals reads the actual figures
-- from the ledger, so nothing posted is stored here, and a budget never touches the books. Rules:
--   1. A budget keeps its company, fiscal year and subdivision; its name is one of a kind in the company, any case.
--   2. A line is a budget of the company, an income or expense account of the company, and a period of 1 to 12; on a
--      subdivided budget it names a location, class or project of the company of that kind, otherwise none.
--   3. One amount per account, subdivision and period; a zero is not stored.
-- The application keeps the audit record of every change.

CREATE TABLE budgets (
    id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id        uuid        NOT NULL REFERENCES companies (id),
    name              text        NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
    fiscal_year_start date        NOT NULL,   -- the first day of the fiscal year, in the company's calendar
    subdivide         text        NOT NULL DEFAULT 'none' CHECK (subdivide IN ('none', 'location', 'class', 'project')),
    created_by        uuid        REFERENCES users (id),
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX budgets_name ON budgets (company_id, lower(btrim(name)));

CREATE TABLE budget_lines (
    id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id    uuid          NOT NULL REFERENCES companies (id),
    budget_id     uuid          NOT NULL REFERENCES budgets (id) ON DELETE CASCADE,
    account_id    uuid          NOT NULL REFERENCES accounts (id),
    dimension_id  uuid          REFERENCES dimensions (id),
    period        smallint      NOT NULL CHECK (period BETWEEN 1 AND 12),
    amount        numeric(20,2) NOT NULL CHECK (amount <> 0)
);
-- Rule 3 (a budget that is not subdivided has no dimension: one key for "none").
CREATE UNIQUE INDEX budget_lines_one ON budget_lines (budget_id, account_id, coalesce(dimension_id, '00000000-0000-0000-0000-000000000000'::uuid), period);
CREATE INDEX budget_lines_company ON budget_lines (company_id, budget_id);

-- Rule 1.
CREATE FUNCTION budgets_valid() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND (NEW.company_id, NEW.fiscal_year_start, NEW.subdivide) IS DISTINCT FROM (OLD.company_id, OLD.fiscal_year_start, OLD.subdivide) THEN
        RAISE EXCEPTION 'A budget keeps its company, fiscal year and subdivision' USING ERRCODE = 'check_violation';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
END $$;
CREATE TRIGGER budgets_valid BEFORE INSERT OR UPDATE ON budgets FOR EACH ROW EXECUTE FUNCTION budgets_valid();

-- Rule 2. Looked up under row-level security, so another company's budget, account or dimension is never found.
CREATE FUNCTION budget_lines_valid() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    sub text;
BEGIN
    SELECT subdivide INTO sub FROM budgets WHERE id = NEW.budget_id AND company_id = NEW.company_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'A budget line is on a budget of the company' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM accounts WHERE id = NEW.account_id AND company_id = NEW.company_id AND type IN ('income', 'expense')) THEN
        RAISE EXCEPTION 'A budget is for income and expense accounts of the company' USING ERRCODE = 'check_violation';
    END IF;
    IF sub = 'none' AND NEW.dimension_id IS NOT NULL THEN
        RAISE EXCEPTION 'This budget is not subdivided: its lines name no location, class or project' USING ERRCODE = 'check_violation';
    END IF;
    IF sub <> 'none' AND NOT EXISTS (SELECT 1 FROM dimensions d WHERE d.id = NEW.dimension_id AND d.company_id = NEW.company_id AND d.kind = sub) THEN
        RAISE EXCEPTION 'This budget is subdivided by %: each line names one of the company''s', sub USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER budget_lines_valid BEFORE INSERT OR UPDATE ON budget_lines FOR EACH ROW EXECUTE FUNCTION budget_lines_valid();

ALTER TABLE budgets ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON budgets
    USING (company_id = (SELECT app_company_id()))
    WITH CHECK (company_id = (SELECT app_company_id()));
ALTER TABLE budget_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON budget_lines
    USING (company_id = (SELECT app_company_id()))
    WITH CHECK (company_id = (SELECT app_company_id()));
REVOKE ALL ON budgets, budget_lines FROM {{app_role}};
GRANT SELECT, INSERT, UPDATE, DELETE ON budgets, budget_lines TO {{app_role}};
