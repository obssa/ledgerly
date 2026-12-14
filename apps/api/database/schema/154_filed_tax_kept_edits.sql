-- 154: an edit that leaves a filed tax return's figures as they were.
--
-- 039 locks a filed return's period for that tax's accounts: no line on VAT payable or receivable (or withholding
-- payable or receivable) dated in it. An edit (142) cancels the entry with a mirror dated as it was and writes the
-- entry in its place, so even an edit of the memo, the customer's address or the income account was refused when the
-- document had tax in a filed period.
--
-- The rule is extended, not loosened. A line on a tax account in a filed period is still refused, except a line of the
-- mirror or of the successor of an edit (the old entry already marked replaced, in this transaction). Those are taken
-- on one condition, checked when the transaction commits, when every line is in: for each tax account and each filed
-- return of its kind, what the mirrors and successors of that edit put into the return's period adds up to nothing.
-- The return's figures are then the same; any other edit (the tax changed, or moved into or out of the period) is
-- refused at commit as 039 refused it. A reversal (a void) is refused as ever: it takes the tax out of the period.

-- The entry an edit replaces, when this entry is that edit's mirror (a reversal written 'replaced', naming it as its
-- source) or its successor (naming it as the entry it replaces); null for any other entry. The replaced entry is
-- marked so before either is written (PostingService::replace).
CREATE FUNCTION filed_tax_edit_of(p_company uuid, p_source_type text, p_source_id uuid, p_replaces uuid, p_status text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
    SELECT o.id FROM journal_entries o
     WHERE o.company_id = p_company AND o.status = 'replaced'
       AND o.id = CASE WHEN p_replaces IS NOT NULL THEN p_replaces
                       WHEN p_source_type = 'reversal' AND p_status = 'replaced' THEN p_source_id END
$$;
REVOKE ALL ON FUNCTION filed_tax_edit_of(uuid, text, uuid, uuid, text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION journal_lines_tax_period_open() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    tax_kind text;
    entry record;
    filed record;
BEGIN
    SELECT tax_return_kind_of_account(a.system_key) INTO tax_kind FROM accounts a WHERE a.id = NEW.account_id;
    IF tax_kind IS NULL THEN
        RETURN NEW;
    END IF;
    SELECT e.entry_date, e.source_type, e.source_id, e.replaces_id, e.status INTO entry
      FROM journal_entries e WHERE e.company_id = NEW.company_id AND e.id = NEW.journal_entry_id;
    SELECT r.period_start, r.period_end, r.filed_on INTO filed FROM tax_returns r
     WHERE r.company_id = NEW.company_id AND r.kind = tax_kind AND entry.entry_date BETWEEN r.period_start AND r.period_end LIMIT 1;
    IF NOT FOUND THEN
        RETURN NEW;
    END IF;
    -- The mirror or the successor of an edit of a replaced entry: journal_lines_filed_tax_kept decides at commit.
    IF filed_tax_edit_of(NEW.company_id, entry.source_type, entry.source_id, entry.replaces_id, entry.status) IS NOT NULL THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'The % return for % to % is filed (%): date the entry after the period, or correct it in a later return',
        tax_kind, filed.period_start, filed.period_end, filed.filed_on USING ERRCODE = 'check_violation';
END $$;
REVOKE ALL ON FUNCTION journal_lines_tax_period_open() FROM PUBLIC;

-- At commit: an edit's lines on a tax account leave every filed return of that tax as it was, in the company's own
-- currency (the figures a return is built from; an edit may change the document's currency).
CREATE FUNCTION journal_lines_filed_tax_kept() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    tax_kind text;
    entry record;
    edited uuid;
    moved record;
BEGIN
    SELECT tax_return_kind_of_account(a.system_key) INTO tax_kind FROM accounts a WHERE a.id = NEW.account_id;
    IF tax_kind IS NULL THEN
        RETURN NULL;
    END IF;
    SELECT e.source_type, e.source_id, e.replaces_id, e.status INTO entry
      FROM journal_entries e WHERE e.company_id = NEW.company_id AND e.id = NEW.journal_entry_id;
    edited := filed_tax_edit_of(NEW.company_id, entry.source_type, entry.source_id, entry.replaces_id, entry.status);
    IF edited IS NULL THEN
        RETURN NULL;   -- not an edit: 039's own check took it or refused it
    END IF;
    -- What the edit's mirrors and successors put on this account inside each filed return of its tax.
    SELECT r.period_start, r.period_end, r.filed_on INTO moved
      FROM tax_returns r
      JOIN journal_entries e ON e.company_id = r.company_id AND e.entry_date BETWEEN r.period_start AND r.period_end
       AND (e.replaces_id = edited OR (e.source_type = 'reversal' AND e.status = 'replaced' AND e.source_id = edited))
      JOIN journal_lines l ON l.company_id = e.company_id AND l.journal_entry_id = e.id AND l.account_id = NEW.account_id
     WHERE r.company_id = NEW.company_id AND r.kind = tax_kind
     GROUP BY r.period_start, r.period_end, r.filed_on
    HAVING sum(l.debit) <> sum(l.credit)
     LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'The % return for % to % is filed (%): this edit changes its tax; leave the tax as it was, or correct it in a later return',
            tax_kind, moved.period_start, moved.period_end, moved.filed_on USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION journal_lines_filed_tax_kept() FROM PUBLIC;

CREATE CONSTRAINT TRIGGER journal_lines_filed_tax_kept AFTER INSERT ON journal_lines
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION journal_lines_filed_tax_kept();
