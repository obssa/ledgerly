-- Evenbooks core schema, part 133: a sub-account of a bank, wallet or cash account is one of the same kind.
--
-- A savings account under the current account, a second till under the cash box: money kept in an account of that
-- kind. Every place money is paid from or into (payments, deposits, transfers, reconciliation, statements) knows a
-- money account by its kind (026), so a sub-account that kept an ordinary asset kind was left out of all of them.
--   - an account placed under a bank, wallet or cash account takes that kind; one of another kind is refused;
--   - a bank, wallet or cash account sits at the top of the chart or under one of its own kind, never under an
--     ordinary account;
--   - a money account with sub-accounts keeps its kind (026 already keeps the kind of an account with entries).
-- Sub-accounts already in the chart under a money account, with no entries yet, take their parent's kind now; one with
-- entries keeps its kind (026) and stays as it is until it is replaced. The rule applies when an account is added,
-- moved or given another kind.

DO $$
DECLARE
    changed int;
BEGIN
    LOOP   -- a level at a time, so a sub-account's own sub-accounts follow it
        UPDATE accounts child SET subtype = parent.subtype
          FROM accounts parent
         WHERE parent.id = child.parent_id AND parent.company_id = child.company_id
           AND parent.subtype IN ('bank', 'mobile_money', 'cash')
           AND child.type = parent.type AND child.system_key IS NULL
           AND child.subtype IS DISTINCT FROM parent.subtype
           AND NOT EXISTS (SELECT 1 FROM journal_lines jl WHERE jl.company_id = child.company_id AND jl.account_id = child.id);
        GET DIAGNOSTICS changed = ROW_COUNT;
        EXIT WHEN changed = 0;
    END LOOP;
END $$;

CREATE FUNCTION accounts_money_kind_follows_parent() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    parent record;
    money constant text[] := ARRAY['bank', 'mobile_money', 'cash'];
BEGIN
    IF NEW.parent_id IS NOT NULL THEN
        SELECT code, subtype INTO parent FROM accounts WHERE id = NEW.parent_id AND company_id = NEW.company_id;
        IF FOUND AND (parent.subtype = ANY (money) OR NEW.subtype = ANY (money))
           AND NEW.subtype IS DISTINCT FROM parent.subtype THEN
            RAISE EXCEPTION 'A sub-account of a bank, wallet or cash account is of its kind (% is %, this one %)',
                parent.code, coalesce(parent.subtype, 'no kind'), coalesce(NEW.subtype, 'no kind')
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.subtype = ANY (money) AND NEW.subtype IS DISTINCT FROM OLD.subtype
       AND EXISTS (SELECT 1 FROM accounts WHERE company_id = OLD.company_id AND parent_id = OLD.id) THEN
        RAISE EXCEPTION 'Account % has sub-accounts of its kind: move them first', OLD.code USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER accounts_money_kind_follows_parent BEFORE INSERT OR UPDATE OF parent_id, subtype ON accounts
    FOR EACH ROW EXECUTE FUNCTION accounts_money_kind_follows_parent();
