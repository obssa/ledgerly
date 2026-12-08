-- Evenbooks core schema, part 140: a manual journal line on accounts receivable or payable, as an open item of the
-- customer or supplier it names.
--
-- The story so far. 032 (and 037 for audit adjustments) keeps manual journals off every account its documents keep,
-- the receivable and the payable among them. So an accountant who paid a supplier by journal, or wrote a customer's
-- balance off by journal, put the line on a sub-account or another account instead, where the customer and supplier
-- ledgers never read it: the ageing still showed the bill fully open.
--
-- The owner's decision (7 December 2026):
--   1. A line of a manual journal or an audit adjustment is allowed on the receivable control account when it names an
--      active customer of the company, and on the payable control account when it names an active supplier. Without
--      one it is refused, as before. Every other account kept by its documents (stock, goods received not invoiced,
--      undeposited funds, retained earnings, and any account of the receivable, payable or inventory kind that is not
--      the control account itself, such as a sub-account under it) stays closed to manual journals exactly as it was.
--   2. Such a line is an open item on that customer's or supplier's account (journal_open_items), one per line. It
--      does not settle any invoice or bill by itself. A debit on the receivable, or a credit on the payable, is 'owed'
--      (it raises what the customer owes, or what the company owes the supplier); the other way round is 'credit' (it
--      lowers it). In another currency the item is in the journal's currency, with its value in the company's.
--   3. The line and its item are one: at commit, a manual line on a control account without its item is refused, and
--      an item is refused unless it says exactly what its line says. Neither is ever removed.
--   4. When the journal is reversed, the mirrored lines make no items: the item is closed on the reversal's date. So it
--      is open on every day from its own date to the day before the reversal, and on no day from the reversal's date
--      (an edit reverses a journal on its own date, so its old item is open on no day and the corrected journal has its
--      own). A reversed journal's items are all closed by commit; an item is closed only by its journal's reversal,
--      only while nothing of it is applied, and a closed item never changes again.
-- Nothing here changes a row already in the books.

-- Rule 1 (032, 037): the two control accounts take a line that names the right kind of name; the rest as before.
CREATE OR REPLACE FUNCTION journal_lines_manual_accounts() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    acc record;
    who record;
    word text;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.journal_entry_id AND source_type IN ('manual', 'adjustment')) THEN
        RETURN NEW;
    END IF;
    SELECT code, name, subtype, system_key INTO acc FROM accounts WHERE id = NEW.account_id;
    IF coalesce(acc.system_key, '') IN ('accounts_receivable', 'accounts_payable') THEN
        word := CASE acc.system_key WHEN 'accounts_receivable' THEN 'customer' ELSE 'supplier' END;
        IF NEW.contact_id IS NULL THEN
            RAISE EXCEPTION 'A journal line on % % names the % it is for: choose the %', acc.code, acc.name, word, word
                USING ERRCODE = 'check_violation';
        END IF;
        SELECT is_active, is_customer, is_vendor INTO who FROM contacts WHERE id = NEW.contact_id AND company_id = NEW.company_id;
        IF NOT FOUND OR NOT who.is_active OR NOT (CASE acc.system_key WHEN 'accounts_receivable' THEN who.is_customer ELSE who.is_vendor END) THEN
            RAISE EXCEPTION 'A journal line on % % names an active % of the company', acc.code, acc.name, word
                USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF coalesce(acc.subtype, '') IN ('receivable', 'payable', 'inventory')
       OR coalesce(acc.system_key, '') IN ('inventory', 'grni', 'undeposited_funds', 'retained_earnings') THEN
        RAISE EXCEPTION 'Account % % is kept by its documents: correct it through them, not with a manual journal', acc.code, acc.name
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

-- Rule 2.
CREATE TABLE journal_open_items (
    id               uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id       uuid          NOT NULL REFERENCES companies (id),
    journal_entry_id uuid          NOT NULL,
    journal_line_id  uuid          NOT NULL,
    contact_id       uuid          NOT NULL REFERENCES contacts (id),
    account_id       uuid          NOT NULL REFERENCES accounts (id),
    side             text          NOT NULL CHECK (side IN ('receivable', 'payable')),
    direction        text          NOT NULL CHECK (direction IN ('owed', 'credit')),
    currency         char(3)       NOT NULL,
    fx_rate          numeric(18,6) NOT NULL CHECK (fx_rate > 0),
    amount           numeric(20,2) NOT NULL CHECK (amount > 0),        -- in the item's currency
    base_amount      numeric(20,2) NOT NULL CHECK (base_amount > 0),   -- the line's value in the company's currency
    amount_open      numeric(20,2) NOT NULL,                           -- what is not applied yet, in the item's currency
    item_date        date          NOT NULL,                           -- the journal's date
    due_date         date,
    status           text          NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    closed_on        date,                                             -- the date of the reversal that closed it
    created_by       uuid          REFERENCES users (id),
    created_at       timestamptz   NOT NULL DEFAULT now(),
    UNIQUE (company_id, journal_line_id),   -- one item per line: a request sent twice cannot make two
    FOREIGN KEY (company_id, journal_entry_id) REFERENCES journal_entries (company_id, id),
    FOREIGN KEY (company_id, journal_line_id) REFERENCES journal_lines (company_id, id),
    CHECK (amount_open >= 0 AND amount_open <= amount),
    CHECK (due_date IS NULL OR due_date >= item_date),
    CHECK ((status = 'closed') = (closed_on IS NOT NULL)),
    CHECK (status = 'open' OR amount_open = 0),
    CHECK (closed_on IS NULL OR closed_on >= item_date)
);
CREATE INDEX journal_open_items_contact ON journal_open_items (company_id, side, contact_id);
CREATE INDEX journal_open_items_entry ON journal_open_items (company_id, journal_entry_id);

-- Rule 3, one way: an item says exactly what its line says, and starts open for its whole amount.
CREATE FUNCTION journal_open_items_valid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    line record;
    entry record;
    base text;
    control text;
    line_side text;
    line_direction text;
    line_amount numeric;
BEGIN
    SELECT journal_entry_id, account_id, contact_id, debit, credit, amount_txn, entry_date INTO line
      FROM journal_lines WHERE company_id = NEW.company_id AND id = NEW.journal_line_id;
    IF NOT FOUND OR line.journal_entry_id <> NEW.journal_entry_id THEN
        RAISE EXCEPTION 'An open item belongs to a line of its own journal' USING ERRCODE = 'check_violation';
    END IF;
    SELECT source_type, status, currency, fx_rate INTO entry FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.journal_entry_id;
    IF NOT FOUND OR entry.source_type NOT IN ('manual', 'adjustment') OR entry.status <> 'posted' THEN
        RAISE EXCEPTION 'Only a standing manual journal or audit adjustment has open items: invoices, bills and payments keep their own'
            USING ERRCODE = 'check_violation';
    END IF;
    SELECT system_key INTO control FROM accounts WHERE id = line.account_id AND company_id = NEW.company_id;
    line_side := CASE control WHEN 'accounts_receivable' THEN 'receivable' WHEN 'accounts_payable' THEN 'payable' END;
    IF line_side IS NULL THEN
        RAISE EXCEPTION 'An open item is a line on accounts receivable or accounts payable' USING ERRCODE = 'check_violation';
    END IF;
    line_direction := CASE WHEN (line_side = 'receivable') = (line.debit > 0) THEN 'owed' ELSE 'credit' END;
    SELECT base_currency INTO base FROM companies WHERE id = NEW.company_id;
    line_amount := CASE WHEN entry.currency::text = base THEN line.debit + line.credit ELSE abs(line.amount_txn) END;
    IF NEW.account_id IS DISTINCT FROM line.account_id OR NEW.contact_id IS DISTINCT FROM line.contact_id
       OR NEW.side <> line_side OR NEW.direction <> line_direction
       OR NEW.currency::text <> entry.currency::text OR NEW.fx_rate <> entry.fx_rate
       OR NEW.amount <> line_amount OR NEW.base_amount <> line.debit + line.credit OR NEW.item_date <> line.entry_date THEN
        RAISE EXCEPTION 'An open item says what its journal line says: the account, the name, the side, the amount, the currency and the date'
            USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.amount_open <> NEW.amount OR NEW.status <> 'open' THEN
        RAISE EXCEPTION 'An open item starts open, for its whole amount' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION journal_open_items_valid() FROM PUBLIC;
CREATE TRIGGER journal_open_items_valid BEFORE INSERT ON journal_open_items
    FOR EACH ROW EXECUTE FUNCTION journal_open_items_valid();

-- Rules 3 and 4: an item is never removed; only what is open, its due date and its closing ever change; it is closed
-- only by its journal's reversal, on the reversal's date, while nothing of it is applied; closed, it stays as it is.
CREATE FUNCTION journal_open_items_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
BEGIN
    IF TG_OP <> 'UPDATE' THEN
        RAISE EXCEPTION 'An open item of a journal is history: never removed' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF (NEW.id, NEW.company_id, NEW.journal_entry_id, NEW.journal_line_id, NEW.contact_id, NEW.account_id, NEW.side, NEW.direction, NEW.currency,
        NEW.fx_rate, NEW.amount, NEW.base_amount, NEW.item_date, NEW.created_by, NEW.created_at)
       IS DISTINCT FROM
       (OLD.id, OLD.company_id, OLD.journal_entry_id, OLD.journal_line_id, OLD.contact_id, OLD.account_id, OLD.side, OLD.direction, OLD.currency,
        OLD.fx_rate, OLD.amount, OLD.base_amount, OLD.item_date, OLD.created_by, OLD.created_at) THEN
        RAISE EXCEPTION 'An open item keeps what its journal line says: only what is still open, its due date and its closing change'
            USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.status = 'closed' THEN
        RAISE EXCEPTION 'This open item was closed when its journal was reversed: it never changes again' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'closed' THEN
        IF OLD.amount_open <> OLD.amount THEN
            RAISE EXCEPTION 'Part of this open item is applied: un-apply it before its journal is reversed' USING ERRCODE = 'check_violation';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM journal_entries v
                        WHERE v.company_id = NEW.company_id AND v.source_type = 'reversal' AND v.source_id = NEW.journal_entry_id AND v.entry_date = NEW.closed_on) THEN
            RAISE EXCEPTION 'An open item is closed by the reversal of its journal, on the reversal''s date' USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION journal_open_items_guard() FROM PUBLIC;
CREATE TRIGGER journal_open_items_guard BEFORE UPDATE OR DELETE ON journal_open_items
    FOR EACH ROW EXECUTE FUNCTION journal_open_items_guard();
CREATE TRIGGER journal_open_items_not_emptied BEFORE TRUNCATE ON journal_open_items
    FOR EACH STATEMENT EXECUTE FUNCTION journal_open_items_guard();

-- Rule 3, the other way: by commit, a manual line on a control account has its item. (A reversal's lines are not a
-- manual journal's: they make none, and close the original's instead.)
CREATE FUNCTION journal_lines_open_item() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    acc record;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM journal_entries WHERE company_id = NEW.company_id AND id = NEW.journal_entry_id AND source_type IN ('manual', 'adjustment')) THEN
        RETURN NULL;
    END IF;
    SELECT code, name INTO acc FROM accounts
     WHERE id = NEW.account_id AND company_id = NEW.company_id AND system_key IN ('accounts_receivable', 'accounts_payable');
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM journal_open_items WHERE company_id = NEW.company_id AND journal_line_id = NEW.id) THEN
        RAISE EXCEPTION 'A journal line on % % is an open item of the customer or supplier it names: the line was written without its open item', acc.code, acc.name
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION journal_lines_open_item() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER journal_lines_open_item AFTER INSERT ON journal_lines
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION journal_lines_open_item();

-- Rule 4: by commit, a reversed journal has no open item left.
CREATE FUNCTION journal_entries_items_closed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
BEGIN
    IF NEW.status = 'reversed' AND EXISTS (SELECT 1 FROM journal_open_items
                                            WHERE company_id = NEW.company_id AND journal_entry_id = NEW.id AND status = 'open') THEN
        RAISE EXCEPTION 'A reversed journal leaves no open item: its open items close on the reversal''s date' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION journal_entries_items_closed() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER journal_entries_items_closed AFTER UPDATE OF status ON journal_entries
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION journal_entries_items_closed();

ALTER TABLE journal_open_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON journal_open_items
    USING (company_id = (SELECT app_company_id())) WITH CHECK (company_id = (SELECT app_company_id()));
-- The application adds an item with its line and moves only what is open, the due date and the closing.
REVOKE ALL ON journal_open_items FROM {{app_role}};
GRANT SELECT, INSERT ON journal_open_items TO {{app_role}};
GRANT UPDATE (amount_open, status, closed_on, due_date) ON journal_open_items TO {{app_role}};
