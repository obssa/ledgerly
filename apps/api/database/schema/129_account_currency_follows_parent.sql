-- Evenbooks core schema, part 129: a sub-account keeps its parent's currency.
--
-- An account may be kept in a foreign currency (a dollar bank account, a loan in euros); its sub-accounts roll up into
-- it on the trial balance and the balance sheet, so they are in the same currency. An empty currency is the company's
-- own (026 keeps NULL for it), so NULL and the base currency are the same here.
--   - an account placed under another, or given a currency, must match the account it sits under;
--   - an account whose currency changes must have no sub-accounts in the old one (026 still keeps the currency of an
--     account that has entries).
-- Rows already in the chart are not rewritten: the rule applies when an account is added, moved or re-currencied.

CREATE FUNCTION accounts_currency_follows_parent() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    base text;
    parent record;
BEGIN
    SELECT base_currency INTO base FROM companies WHERE id = NEW.company_id;
    IF NEW.parent_id IS NOT NULL THEN
        SELECT code, currency INTO parent FROM accounts WHERE id = NEW.parent_id AND company_id = NEW.company_id;
        IF FOUND AND coalesce(NEW.currency, base) IS DISTINCT FROM coalesce(parent.currency, base) THEN
            RAISE EXCEPTION 'A sub-account is kept in the currency of the account it sits under (% is in %)', parent.code, coalesce(parent.currency, base)
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    IF TG_OP = 'UPDATE' AND coalesce(NEW.currency, base) IS DISTINCT FROM coalesce(OLD.currency, base)
       AND EXISTS (SELECT 1 FROM accounts WHERE company_id = OLD.company_id AND parent_id = OLD.id) THEN
        RAISE EXCEPTION 'Account % has sub-accounts in its currency: move them first', OLD.code USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER accounts_currency_follows_parent BEFORE INSERT OR UPDATE OF parent_id, currency ON accounts
    FOR EACH ROW EXECUTE FUNCTION accounts_currency_follows_parent();
