-- Evenbooks core schema, part 136: a bank account opened by mistake as an ordinary (General) asset account becomes the
-- bank, wallet or cash account it always was, with its entries.
--
-- The story so far. 026 keeps the type, kind and currency of an account with entries. 134 and 135 let an account with
-- no kind (General) take the kind of the main account it sits under, so a General account moved under a bank account
-- becomes a bank account with its history. One case was still missing: a company that opened "CBE current account" in
-- the chart as a top-level General asset, and has a year of entries on it, could not make it a bank account at all. It
-- was left out of every place money is paid from or into, reconciliation and statements, and the only way out was a new
-- account and a transfer of the balance, which splits the account's history in two.
--
-- The owner's decision (7 December 2026): such an account can be made a bank, wallet or cash account, with its history,
-- by the "This is a bank, wallet or cash account" action on its page (banking.manage, audited). A General asset says
-- nothing about its entries beyond "an asset"; money in a bank is an asset, so giving it the kind says what it was.
--
-- What changes, and only this: 026's lock (replaced again, as in 134 and 135) gets one more exception. An account with
-- entries may go from no kind to a bank, wallet or cash kind at the top of the chart, when it is an asset, its type and
-- currency stay as they are, and it is not a system account. Under a main account of that same kind 135 already allows
-- it. Every other case of 134 and 135 is kept exactly: the type and currency of an account with entries stay; a kind
-- with a meaning stays; a money account never goes back to no kind or to another kind; nothing becomes a money account
-- under an account of another kind (133 and 135 still refuse that, and they allow this result: a money account at the
-- top of the chart, or under one of its own kind).

CREATE OR REPLACE FUNCTION accounts_keep_meaning() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    held constant text[] := ARRAY['bank', 'mobile_money', 'cash', 'receivable', 'payable', 'inventory'];
    kept constant text[] := ARRAY['receivable', 'payable', 'inventory'];
BEGIN
    IF (NEW.type, NEW.subtype, NEW.currency) IS DISTINCT FROM (OLD.type, OLD.subtype, OLD.currency)
       AND EXISTS (SELECT 1 FROM journal_lines WHERE company_id = OLD.company_id AND account_id = OLD.id) THEN
        -- The exceptions (134, 135): the kind of the main account it sits under, type and currency unchanged.
        IF NEW.type = OLD.type AND NEW.currency IS NOT DISTINCT FROM OLD.currency
           AND OLD.system_key IS NULL AND NEW.system_key IS NULL
           AND NEW.parent_id IS NOT NULL AND NEW.subtype IS NOT NULL
           AND EXISTS (SELECT 1 FROM accounts parent
                        WHERE parent.id = NEW.parent_id AND parent.company_id = NEW.company_id
                          AND parent.subtype = NEW.subtype)
           AND ((OLD.subtype IS NULL AND NOT NEW.subtype = ANY (kept))
                OR (NEW.parent_id IS NOT DISTINCT FROM OLD.parent_id
                    AND NOT OLD.subtype = ANY (held) AND NOT NEW.subtype = ANY (held))) THEN
            RETURN NEW;
        END IF;
        -- The exception of 136: a General asset becomes a bank, wallet or cash account at the top of the chart.
        IF NEW.type = OLD.type AND NEW.type = 'asset' AND NEW.currency IS NOT DISTINCT FROM OLD.currency
           AND OLD.system_key IS NULL AND NEW.system_key IS NULL
           AND OLD.subtype IS NULL AND NEW.subtype IN ('bank', 'mobile_money', 'cash')
           AND NEW.parent_id IS NULL THEN
            RETURN NEW;
        END IF;
        RAISE EXCEPTION 'Account % has entries: its type, kind and currency stay. Open a new account instead.', OLD.code
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
