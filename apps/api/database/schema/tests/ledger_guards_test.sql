-- Self-checking tests for the database-level ledger guards and tenant isolation.
-- Run against an EMPTY database that has 001..007 applied, as the owner/superuser:
--   psql -v ON_ERROR_STOP=1 -f tests/ledger_guards_test.sql
-- Every block raises (and psql stops) if a guard does not behave as expected. Prints PASS lines.

\set QUIET on
SET client_min_messages = notice;

-- ---------- fixtures (as owner, bypassing RLS) ----------
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ledgerly_web') THEN
    CREATE ROLE ledgerly_web LOGIN IN ROLE ledgerly_app;
  END IF;
END $$;

INSERT INTO organisations (id, name) VALUES ('00000000-0000-0000-0000-0000000000a0', 'Test Org'), ('00000000-0000-0000-0000-0000000000a9', 'Unrelated Org');
INSERT INTO users (id, name, email, password) VALUES
  ('00000000-0000-0000-0000-0000000000f1', 'Hana', 'hana@example.test', 'x'),
  ('00000000-0000-0000-0000-0000000000f2', 'Other', 'other@example.test', 'x');
INSERT INTO companies (id, organisation_id, legal_name, country_code, base_currency) VALUES
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a0', 'Company A', 'ET', 'ETB'),
  ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000a0', 'Company B', 'KE', 'KES');
INSERT INTO memberships (company_id, user_id, role) VALUES
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000f1', 'owner'),
  ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000f2', 'owner');
INSERT INTO accounts (id, company_id, code, name, type, system_key) VALUES
  ('00000000-0000-0000-0000-000000000a11', '00000000-0000-0000-0000-00000000000a', '1200', 'Accounts receivable', 'asset', 'accounts_receivable'),
  ('00000000-0000-0000-0000-000000000a40', '00000000-0000-0000-0000-00000000000a', '4000', 'Sales', 'income', 'sales'),
  ('00000000-0000-0000-0000-000000000a22', '00000000-0000-0000-0000-00000000000a', '2300', 'VAT payable', 'liability', 'vat_payable'),
  ('00000000-0000-0000-0000-000000000b11', '00000000-0000-0000-0000-00000000000b', '1200', 'Accounts receivable', 'asset', 'accounts_receivable');

-- ---------- act as the application ----------
SET ROLE ledgerly_web;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false);
SELECT set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', false);

-- T1: a balanced entry posts
DO $$ BEGIN
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type)
    VALUES ('00000000-0000-0000-0000-00000000e001', app_company_id(), 1, '2026-11-02', 'ETB', 'invoice');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e001', 1, '00000000-0000-0000-0000-000000000a11', 501745, 0, 501745),
    (app_company_id(), '00000000-0000-0000-0000-00000000e001', 2, '00000000-0000-0000-0000-000000000a40', 0, 436300, -436300),
    (app_company_id(), '00000000-0000-0000-0000-00000000e001', 3, '00000000-0000-0000-0000-000000000a22', 0, 65445, -65445);
  SET CONSTRAINTS ALL IMMEDIATE;
  RAISE NOTICE 'PASS T1 balanced entry posts';
END $$;

-- T2: an unbalanced entry is refused
DO $$ BEGIN
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type)
      VALUES ('00000000-0000-0000-0000-00000000e002', app_company_id(), 2, '2026-11-02', 'ETB', 'test');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
      (app_company_id(), '00000000-0000-0000-0000-00000000e002', 1, '00000000-0000-0000-0000-000000000a11', 100, 0),
      (app_company_id(), '00000000-0000-0000-0000-00000000e002', 2, '00000000-0000-0000-0000-000000000a40', 0, 99.99);
    SET CONSTRAINTS ALL IMMEDIATE;
    RAISE EXCEPTION 'FAIL T2: unbalanced entry was accepted';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'PASS T2 unbalanced entry refused (%)', SQLERRM;
  END;
END $$;

-- T3: a single-line entry is refused
DO $$ BEGIN
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type)
      VALUES ('00000000-0000-0000-0000-00000000e003', app_company_id(), 3, '2026-11-02', 'ETB', 'test');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
      (app_company_id(), '00000000-0000-0000-0000-00000000e003', 1, '00000000-0000-0000-0000-000000000a11', 100, 0);
    SET CONSTRAINTS ALL IMMEDIATE;
    RAISE EXCEPTION 'FAIL T3: single-line entry was accepted';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'PASS T3 single-line entry refused';
  END;
END $$;

-- T4: an entry with no lines is refused
DO $$ BEGIN
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type)
      VALUES ('00000000-0000-0000-0000-00000000e004', app_company_id(), 4, '2026-11-02', 'ETB', 'test');
    SET CONSTRAINTS ALL IMMEDIATE;
    RAISE EXCEPTION 'FAIL T4: entry without lines was accepted';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'PASS T4 entry without lines refused';
  END;
END $$;

-- T5: posted lines and entries are immutable; only posted -> reversed is allowed (and posted -> replaced by an edit: T186)
DO $$ BEGIN
  BEGIN
    UPDATE journal_lines SET debit = 1 WHERE journal_entry_id = '00000000-0000-0000-0000-00000000e001' AND line_no = 1;
    RAISE EXCEPTION 'FAIL T5a: line update accepted';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS T5a line update refused'; END;
  BEGIN
    DELETE FROM journal_entries WHERE id = '00000000-0000-0000-0000-00000000e001';
    RAISE EXCEPTION 'FAIL T5b: entry delete accepted';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS T5b entry delete refused'; END;
  BEGIN
    UPDATE journal_entries SET memo = 'edited' WHERE id = '00000000-0000-0000-0000-00000000e001';
    RAISE EXCEPTION 'FAIL T5c: entry memo edit accepted';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS T5c entry edit refused'; END;
  UPDATE journal_entries SET status = 'reversed' WHERE id = '00000000-0000-0000-0000-00000000e001';
  RAISE NOTICE 'PASS T5d marking an entry reversed is allowed';
END $$;

-- T6: nothing posts into a closed period
RESET ROLE;
UPDATE companies SET books_closed_until = '2026-09-30' WHERE id = '00000000-0000-0000-0000-00000000000a';
SET ROLE ledgerly_web;
DO $$ BEGIN
  BEGIN
    INSERT INTO journal_entries (company_id, number, entry_date, currency, source_type)
      VALUES (app_company_id(), 6, '2026-09-15', 'ETB', 'test');
    RAISE EXCEPTION 'FAIL T6: entry in closed period accepted';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'PASS T6 closed period refused';
  END;
END $$;

-- T7: a line cannot use another company's account
DO $$ BEGIN
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type)
      VALUES ('00000000-0000-0000-0000-00000000e007', app_company_id(), 7, '2026-11-02', 'ETB', 'test');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
      (app_company_id(), '00000000-0000-0000-0000-00000000e007', 1, '00000000-0000-0000-0000-000000000b11', 10, 0);
    RAISE EXCEPTION 'FAIL T7: cross-company account accepted';
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE NOTICE 'PASS T7 cross-company account refused';
  END;
END $$;

-- T8: row-level security isolates tenants
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM accounts;
  IF n <> 3 THEN RAISE EXCEPTION 'FAIL T8a: expected 3 visible accounts, saw %', n; END IF;
  SELECT count(*) INTO n FROM accounts WHERE company_id = '00000000-0000-0000-0000-00000000000b';
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL T8b: company B accounts visible'; END IF;
  SELECT count(*) INTO n FROM companies;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL T8c: expected 1 visible company, saw %', n; END IF;
  BEGIN
    INSERT INTO contacts (company_id, name, is_customer) VALUES ('00000000-0000-0000-0000-00000000000b', 'Sneaky', true);
    RAISE EXCEPTION 'FAIL T8d: wrote into another company';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T8 tenant isolation (reads and writes)';
END $$;

-- T8e: with no company selected, the user still sees only companies they belong to
SELECT set_config('app.company_id', '', false);
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM companies;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL T8e: expected 1 company in switcher, saw %', n; END IF;
  SELECT count(*) INTO n FROM journal_entries;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL T8f: ledger visible without a selected company'; END IF;
  RAISE NOTICE 'PASS T8e company switcher shows only own companies; no ledger without a company';
END $$;
SELECT set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', false);

-- T9: a posted document is frozen except status and amount_due; paid states follow amount_due
DO $$
DECLARE st text; v integer;
BEGIN
  INSERT INTO contacts (id, company_id, name, is_customer, phone, email, website)
    VALUES ('00000000-0000-0000-0000-0000000000c1', app_company_id(), 'Sheger Grand Hotel', true, '+251911000000', 'ap@sheger.example', 'https://sheger.example');
  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due)
    VALUES ('00000000-0000-0000-0000-0000000000d1', app_company_id(), 'invoice', 'INV-0001', '00000000-0000-0000-0000-0000000000c1',
            '2026-11-02', 'ETB', 501745, 501745);
  UPDATE documents SET status = 'posted', journal_entry_id = '00000000-0000-0000-0000-00000000e001'
   WHERE id = '00000000-0000-0000-0000-0000000000d1';
  UPDATE documents SET amount_due = 100000 WHERE id = '00000000-0000-0000-0000-0000000000d1' RETURNING status, lock_version INTO st, v;
  IF st <> 'part_paid' THEN RAISE EXCEPTION 'FAIL T9a: expected part_paid, got %', st; END IF;
  IF v <> 3 THEN RAISE EXCEPTION 'FAIL T9b: lock_version should be 3 after two saves, got %', v; END IF;
  BEGIN
    UPDATE documents SET total = 1 WHERE id = '00000000-0000-0000-0000-0000000000d1';
    RAISE EXCEPTION 'FAIL T9: posted document total changed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE documents SET amount_due = total WHERE id = '00000000-0000-0000-0000-0000000000d1' RETURNING status INTO st;
  IF st <> 'posted' THEN RAISE EXCEPTION 'FAIL T9c: expected posted again, got %', st; END IF;
  RAISE NOTICE 'PASS T9 posted document frozen; status follows amount_due; every save bumps lock_version';
END $$;

-- T10: the audit log is append-only
DO $$ BEGIN
  INSERT INTO audit_log (company_id, action, subject_type) VALUES (app_company_id(), 'posted', 'invoice');
  BEGIN
    DELETE FROM audit_log;
    RAISE EXCEPTION 'FAIL T10: audit log row deleted';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS T10 audit log append-only';
  END;
END $$;

-- T11: stock moves (the bin card) are append-only
DO $$ BEGIN
  INSERT INTO items (id, company_id, sku, name, type) VALUES ('00000000-0000-0000-0000-0000000000b1', app_company_id(), 'RC-YRG-1K', 'Roasted coffee 1 kg', 'inventory');
  INSERT INTO warehouses (id, company_id, name) VALUES ('00000000-0000-0000-0000-0000000000a1', app_company_id(), 'Bole warehouse');
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, reference) VALUES
    (app_company_id(), '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', '2026-10-01', 'opening', 300, 700, 'Opening'),
    (app_company_id(), '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', '2026-10-20', 'purchase', 200, 720, 'GRN-0091'),
    (app_company_id(), '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', '2026-11-02', 'sale', -240, 708, 'INV-2019-0419');
  BEGIN
    UPDATE stock_moves SET quantity = 1;
    RAISE EXCEPTION 'FAIL T11: stock move edited';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS T11 stock moves append-only';
  END;
END $$;

-- T12: a posted document cannot change until its current version is saved to history
DO $$ BEGIN
  INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal)
  VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000d1', 1, 'Coffee', 1, 100, '00000000-0000-0000-0000-000000000a40', 100);
  RAISE EXCEPTION 'FAIL T12a: line added to posted document without a saved version';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'PASS T12a lines of a posted document frozen until version saved';
END $$;

DO $$ BEGIN
  -- the corrected entry the edit re-posts with
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type)
    VALUES ('00000000-0000-0000-0000-00000000e012', app_company_id(), 12, '2026-11-02', 'ETB', 'invoice');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e012', 1, '00000000-0000-0000-0000-000000000a11', 400000, 0),
    (app_company_id(), '00000000-0000-0000-0000-00000000e012', 2, '00000000-0000-0000-0000-000000000a40', 0, 400000);
  BEGIN
    UPDATE documents SET total = 400000, amount_due = 400000, journal_entry_id = '00000000-0000-0000-0000-00000000e012'
     WHERE id = '00000000-0000-0000-0000-0000000000d1';
    RAISE EXCEPTION 'FAIL T12b: posted document edited without a saved version';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS T12b edit refused without a saved version';
  END;

  INSERT INTO document_versions (company_id, document_id, version, journal_entry_id, snapshot, reason, edited_by)
  SELECT app_company_id(), d.id, 1, d.journal_entry_id, to_jsonb(d), 'Customer agreed a lower price', '00000000-0000-0000-0000-0000000000f1'
    FROM documents d WHERE d.id = '00000000-0000-0000-0000-0000000000d1';
  INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal)
  VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000d1', 1, 'Coffee', 1, 400000, '00000000-0000-0000-0000-000000000a40', 400000);
  UPDATE documents SET total = 400000, amount_due = 400000, journal_entry_id = '00000000-0000-0000-0000-00000000e012'
   WHERE id = '00000000-0000-0000-0000-0000000000d1';
  RAISE NOTICE 'PASS T12c edit allowed once version 1 is saved and re-posted';

  BEGIN
    UPDATE documents SET notes = 'second edit, no new version' WHERE id = '00000000-0000-0000-0000-0000000000d1';
    RAISE EXCEPTION 'FAIL T12d: second edit skipped history';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS T12d every further edit needs its own saved version';
  END;
END $$;

-- T13: document history cannot be changed or deleted
DO $$ BEGIN
  BEGIN
    UPDATE document_versions SET reason = 'rewritten';
    RAISE EXCEPTION 'FAIL T13a: history rewritten';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM document_versions;
    RAISE EXCEPTION 'FAIL T13b: history deleted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T13 document history append-only';
END $$;

-- T14: the audit log is hash-chained and verifies
DO $$
DECLARE broken bigint;
BEGIN
  INSERT INTO audit_log (company_id, user_id, action, subject_type, before, after, reason)
  VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000f1', 'edited', 'invoice',
          '{"total":"501745.0000"}', '{"total":"400000.0000"}', 'Customer agreed a lower price');
  SELECT audit_log_verify(app_company_id()) INTO broken;
  IF broken IS NOT NULL THEN RAISE EXCEPTION 'FAIL T14a: intact chain reported broken at %', broken; END IF;
  IF EXISTS (SELECT 1 FROM audit_log WHERE company_id = app_company_id() AND row_hash IS NULL) THEN
    RAISE EXCEPTION 'FAIL T14b: audit row without hash';
  END IF;
  RAISE NOTICE 'PASS T14 audit log hash chain intact';
END $$;

-- T16: partitions are reachable only through the parent table (where row-level security applies)
DO $$ BEGIN
  PERFORM 1 FROM journal_lines_p00 LIMIT 1;
  RAISE EXCEPTION 'FAIL T16: a partition was readable directly';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'PASS T16 partitions not readable directly';
END $$;

-- T17: account_balances equals the ledger lines; the trial balance balances; the app cannot write balances
DO $$
DECLARE n integer; d numeric; c numeric; d2 numeric;
BEGIN
  SELECT count(*) INTO n FROM ledger_verify(app_company_id());
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL T17a: ledger_verify reported % problems', n; END IF;
  SELECT sum(debit), sum(credit) INTO d, c FROM trial_balance(app_company_id(), '2026-11-30');
  IF d IS NULL OR d <> c THEN RAISE EXCEPTION 'FAIL T17b: trial balance does not balance (% vs %)', d, c; END IF;
  SELECT sum(debit) INTO d2 FROM journal_lines;
  IF d <> d2 THEN RAISE EXCEPTION 'FAIL T17c: trial balance % differs from ledger lines %', d, d2; END IF;
  -- part month: nothing is dated before 2 Nov, everything by 2 Nov
  SELECT coalesce(sum(debit), 0) INTO d FROM trial_balance(app_company_id(), '2026-11-01');
  IF d <> 0 THEN RAISE EXCEPTION 'FAIL T17d: as-at 1 Nov should be empty, got %', d; END IF;
  SELECT sum(debit) INTO d FROM trial_balance(app_company_id(), '2026-11-02');
  IF d <> d2 THEN RAISE EXCEPTION 'FAIL T17e: as-at 2 Nov should include every line'; END IF;
  BEGIN
    UPDATE account_balances SET debit = debit + 1;
    RAISE EXCEPTION 'FAIL T17f: application changed account_balances';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T17 balances table equals ledger; trial balance balances at month end and mid month';
END $$;

-- T18: lines cannot be added to an entry posted in an earlier transaction
DO $$ BEGIN
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e012', 3, '00000000-0000-0000-0000-000000000a11', 5, 0),
    (app_company_id(), '00000000-0000-0000-0000-00000000e012', 4, '00000000-0000-0000-0000-000000000a40', 0, 5);
  RAISE EXCEPTION 'FAIL T18: lines added to an already posted entry';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'PASS T18 posted entries accept no further lines';
END $$;

-- T19: state machines refuse illegal moves
DO $$ BEGIN
  BEGIN
    INSERT INTO documents (company_id, type, number, contact_id, issue_date, currency, status, total, amount_due)
      VALUES (app_company_id(), 'invoice', 'INV-BAD', '00000000-0000-0000-0000-0000000000c1', '2026-11-02', 'ETB', 'paid', 10, 0);
    RAISE EXCEPTION 'FAIL T19a: invoice created as paid';
  EXCEPTION WHEN check_violation THEN NULL; END;

  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due)
    VALUES ('00000000-0000-0000-0000-0000000000d2', app_company_id(), 'invoice', 'INV-0002', '00000000-0000-0000-0000-0000000000c1', '2026-11-02', 'ETB', 1000, 1000);
  BEGIN
    UPDATE documents SET status = 'paid' WHERE id = '00000000-0000-0000-0000-0000000000d2';
    RAISE EXCEPTION 'FAIL T19b: draft jumped to paid';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE documents SET status = 'sent' WHERE id = '00000000-0000-0000-0000-0000000000d2';
    RAISE EXCEPTION 'FAIL T19c: invoice used a quote state';
  EXCEPTION WHEN check_violation THEN NULL; END;

  UPDATE documents SET status = 'void' WHERE id = '00000000-0000-0000-0000-0000000000d2';
  BEGIN
    UPDATE documents SET status = 'draft' WHERE id = '00000000-0000-0000-0000-0000000000d2';
    RAISE EXCEPTION 'FAIL T19d: void document revived';
  EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;

  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due)
    VALUES ('00000000-0000-0000-0000-0000000000d3', app_company_id(), 'quote', 'QUO-0001', '00000000-0000-0000-0000-0000000000c1', '2026-11-02', 'ETB', 1000, 0);   -- a quote owes nothing (056)
  UPDATE documents SET status = 'sent' WHERE id = '00000000-0000-0000-0000-0000000000d3';
  BEGIN
    UPDATE documents SET status = 'posted' WHERE id = '00000000-0000-0000-0000-0000000000d3';
    RAISE EXCEPTION 'FAIL T19e: quote was posted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS T19 document state machines refuse illegal moves (5 cases)';
END $$;

-- T20: payments follow the invoice state machine: allocation, over-allocation, void while paid, reversal
DO $$
DECLARE st text; due numeric;
BEGIN
  INSERT INTO accounts (id, company_id, code, name, type, subtype) VALUES
    ('00000000-0000-0000-0000-000000000a10', app_company_id(), '1000', 'Bank', 'asset', 'bank');
  INSERT INTO payments (id, company_id, direction, contact_id, account_id, payment_date, method, currency, amount)
    VALUES ('00000000-0000-0000-0000-0000000000e1', app_company_id(), 'in', '00000000-0000-0000-0000-0000000000c1',
            '00000000-0000-0000-0000-000000000a10', '2026-11-05', 'bank_transfer', 'ETB', 400000);
  BEGIN
    INSERT INTO payment_allocations (company_id, payment_id, document_id, amount)
      VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', 400000.01);
    RAISE EXCEPTION 'FAIL T20a: allocation above the open amount accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO payment_allocations (company_id, payment_id, document_id, amount)
      VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d2', 10);
    RAISE EXCEPTION 'FAIL T20b: payment allocated to a void invoice';
  EXCEPTION WHEN check_violation THEN NULL; END;

  INSERT INTO payment_allocations (company_id, payment_id, document_id, amount)
    VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', 150000);
  SELECT status, amount_due INTO st, due FROM documents WHERE id = '00000000-0000-0000-0000-0000000000d1';
  IF st <> 'part_paid' OR due <> 250000 THEN RAISE EXCEPTION 'FAIL T20c: expected part_paid 250000, got % %', st, due; END IF;
  BEGIN
    UPDATE documents SET status = 'void' WHERE id = '00000000-0000-0000-0000-0000000000d1';
    RAISE EXCEPTION 'FAIL T20d: invoice voided while a payment is allocated';
  EXCEPTION WHEN check_violation THEN NULL; END;

  DELETE FROM payment_allocations WHERE payment_id = '00000000-0000-0000-0000-0000000000e1';
  UPDATE payments SET status = 'reversed' WHERE id = '00000000-0000-0000-0000-0000000000e1';
  SELECT status INTO st FROM documents WHERE id = '00000000-0000-0000-0000-0000000000d1';
  IF st <> 'posted' THEN RAISE EXCEPTION 'FAIL T20e: reversing the payment should reopen the invoice, got %', st; END IF;
  BEGIN
    UPDATE payments SET status = 'posted' WHERE id = '00000000-0000-0000-0000-0000000000e1';
    RAISE EXCEPTION 'FAIL T20f: reversed payment revived';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS T20 payment allocation guards (over-allocation, void invoice, void while paid, reversal reopens)';
END $$;

-- T21: an invoice cleared by the tax authority cannot be voided or edited; cleared is final
DO $$ BEGIN
  INSERT INTO einvoice_submissions (id, company_id, document_id, authority)
    VALUES ('00000000-0000-0000-0000-0000000000e9', app_company_id(), '00000000-0000-0000-0000-0000000000d1', 'SANDBOX');
  UPDATE einvoice_submissions SET status = 'cleared', clearance_number = 'IRN-1' WHERE id = '00000000-0000-0000-0000-0000000000e9';
  BEGIN
    UPDATE einvoice_submissions SET status = 'queued' WHERE id = '00000000-0000-0000-0000-0000000000e9';
    RAISE EXCEPTION 'FAIL T21a: cleared e-invoice re-queued';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE documents SET status = 'void' WHERE id = '00000000-0000-0000-0000-0000000000d1';
    RAISE EXCEPTION 'FAIL T21b: cleared invoice voided';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS T21 cleared e-invoice is final; cleared invoice cannot be voided';
END $$;

-- T22: organisations are isolated, and the application cannot change its own subscription status
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM organisations;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL T22a: expected 1 visible organisation, saw %', n; END IF;
  BEGIN
    UPDATE organisations SET status = 'active';
    RAISE EXCEPTION 'FAIL T22b: application changed the subscription status';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T22 organisations isolated; subscription status is not writable by the application';
END $$;

-- T23: a suspended subscription or an archived company is read-only
RESET ROLE;
UPDATE organisations SET status = 'active'    WHERE id = '00000000-0000-0000-0000-0000000000a0';
UPDATE organisations SET status = 'past_due'  WHERE id = '00000000-0000-0000-0000-0000000000a0';
UPDATE organisations SET status = 'suspended' WHERE id = '00000000-0000-0000-0000-0000000000a0';
DO $$ BEGIN
  UPDATE organisations SET status = 'trial' WHERE id = '00000000-0000-0000-0000-0000000000a0';
  RAISE EXCEPTION 'FAIL T23a: suspended subscription went back to trial';
EXCEPTION WHEN check_violation THEN NULL; END $$;
SET ROLE ledgerly_web;
DO $$
DECLARE n integer;
BEGIN
  BEGIN
    INSERT INTO journal_entries (company_id, number, entry_date, currency, source_type) VALUES (app_company_id(), 23, '2026-11-10', 'ETB', 'test');
    RAISE EXCEPTION 'FAIL T23b: posting accepted while suspended';
  EXCEPTION WHEN check_violation THEN NULL; END;
  SELECT count(*) INTO n FROM journal_lines;
  IF n = 0 THEN RAISE EXCEPTION 'FAIL T23c: a suspended company must still be able to read its books'; END IF;
END $$;
RESET ROLE;
UPDATE organisations SET status = 'active' WHERE id = '00000000-0000-0000-0000-0000000000a0';
UPDATE companies SET status = 'live'     WHERE id = '00000000-0000-0000-0000-00000000000a';
UPDATE companies SET status = 'archived' WHERE id = '00000000-0000-0000-0000-00000000000a';
SET ROLE ledgerly_web;
DO $$ BEGIN
  INSERT INTO journal_entries (company_id, number, entry_date, currency, source_type) VALUES (app_company_id(), 23, '2026-11-10', 'ETB', 'test');
  RAISE EXCEPTION 'FAIL T23d: posting accepted in an archived company';
EXCEPTION WHEN check_violation THEN
  RAISE NOTICE 'PASS T23 suspended subscription and archived company are read-only (reads still work)';
END $$;
RESET ROLE;
UPDATE companies SET status = 'live' WHERE id = '00000000-0000-0000-0000-00000000000a';
SET ROLE ledgerly_web;

-- T24: tenant context set for one transaction is gone after it (safe behind a connection pooler)
SELECT set_config('app.user_id', '', false), set_config('app.company_id', '', false) \gset ignore_
BEGIN;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$ BEGIN
  IF (SELECT count(*) FROM journal_lines) = 0 THEN RAISE EXCEPTION 'FAIL T24a: no rows inside the tenant transaction'; END IF;
END $$;
COMMIT;
DO $$ BEGIN
  IF app_company_id() IS NOT NULL OR app_user_id() IS NOT NULL THEN RAISE EXCEPTION 'FAIL T24b: tenant context survived the transaction'; END IF;
  IF (SELECT count(*) FROM journal_lines) + (SELECT count(*) FROM companies) + (SELECT count(*) FROM documents) <> 0 THEN
    RAISE EXCEPTION 'FAIL T24c: rows visible with no tenant context';
  END IF;
  RAISE NOTICE 'PASS T24 transaction-local tenant context leaves nothing behind';
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', false) \gset ignore_

RESET ROLE;

-- T15: tampering is detected (simulates someone with database superuser access bypassing the triggers)
ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_changes;
UPDATE audit_log SET after = '{"total":"1.0000"}' WHERE action = 'edited';
ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_changes;
DO $$
DECLARE broken bigint;
BEGIN
  SELECT audit_log_verify('00000000-0000-0000-0000-00000000000a') INTO broken;
  IF broken IS NULL THEN RAISE EXCEPTION 'FAIL T15: tampered audit row not detected'; END IF;
  RAISE NOTICE 'PASS T15 tampered audit row detected at id %', broken;
END $$;

-- T25: ledger_verify catches a balances table that has drifted from the ledger
UPDATE account_balances SET debit = debit + 0.01
 WHERE (company_id, account_id, period) = (SELECT company_id, account_id, period FROM account_balances LIMIT 1);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM ledger_verify('00000000-0000-0000-0000-00000000000a') WHERE problem LIKE 'balances differ%') THEN
    RAISE EXCEPTION 'FAIL T25: drifted balance not detected';
  END IF;
  RAISE NOTICE 'PASS T25 ledger_verify detects a drifted balance';
END $$;


-- =====================================================================================================
-- Access rules inside a company (008_access_hardening.sql)
-- =====================================================================================================
INSERT INTO organisations (id, name, created_by) VALUES ('00000000-0000-0000-0000-0000000000c0', 'Access Org', '00000000-0000-0000-0000-0000000000f1');
INSERT INTO users (id, name, email, password, mfa_secret) VALUES
  ('00000000-0000-0000-0000-0000000000c1', 'Owner',      'owner@access.test',      'hash-owner', 'secret-owner'),
  ('00000000-0000-0000-0000-0000000000c2', 'Admin',      'admin@access.test',      'hash-admin', NULL),
  ('00000000-0000-0000-0000-0000000000c3', 'Viewer',     'viewer@access.test',     'hash-viewer', NULL),
  ('00000000-0000-0000-0000-0000000000c4', 'Accountant', 'accountant@access.test', 'hash-acc', NULL),
  ('00000000-0000-0000-0000-0000000000c5', 'Invited',    'invited@access.test',    'hash-inv', NULL),
  ('00000000-0000-0000-0000-0000000000c6', 'Stranger',   'stranger@access.test',   'hash-str', 'secret-stranger');
INSERT INTO companies (id, organisation_id, legal_name, country_code, base_currency, books_closed_until) VALUES
  ('00000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-0000000000c0', 'Access Co', 'ET', 'ETB', '2026-06-30');
INSERT INTO memberships (company_id, user_id, role, status) VALUES
  ('00000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-0000000000c1', 'owner', 'active'),
  ('00000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-0000000000c2', 'admin', 'active'),
  ('00000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-0000000000c3', 'viewer', 'active'),
  ('00000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-0000000000c4', 'accountant', 'active'),
  ('00000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-0000000000c5', 'sales', 'invited');

SET ROLE ledgerly_web;
SELECT set_config('app.company_id', '00000000-0000-0000-0000-00000000000c', false) \gset ignore_

-- T26: a viewer cannot make themselves an owner, add a member, or remove one
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c3', false) \gset ignore_
DO $$
DECLARE n int;
BEGIN
  BEGIN
    UPDATE memberships SET role = 'owner' WHERE user_id = app_user_id() AND company_id = app_company_id();
    RAISE EXCEPTION 'FAIL T26a: a viewer promoted themselves';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO memberships (company_id, user_id, role) VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000c6', 'admin');
    RAISE EXCEPTION 'FAIL T26b: a viewer added a member';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE memberships SET role = 'viewer' WHERE user_id = '00000000-0000-0000-0000-0000000000c2';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL T26c: a viewer changed another member'; END IF;
  DELETE FROM memberships WHERE user_id = '00000000-0000-0000-0000-0000000000c2';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL T26d: a viewer removed a member'; END IF;
  RAISE NOTICE 'PASS T26 a member without admin rights cannot change users or roles';
END $$;

-- T27: an admin manages members but cannot grant, change or remove the owner role
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c2', false) \gset ignore_
DO $$ BEGIN
  UPDATE memberships SET role = 'bookkeeper' WHERE user_id = '00000000-0000-0000-0000-0000000000c3' AND company_id = app_company_id();
  BEGIN
    UPDATE memberships SET role = 'owner' WHERE user_id = app_user_id() AND company_id = app_company_id();
    RAISE EXCEPTION 'FAIL T27a: an admin made themselves owner';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE memberships SET status = 'deactivated' WHERE user_id = '00000000-0000-0000-0000-0000000000c1' AND company_id = app_company_id();
    RAISE EXCEPTION 'FAIL T27b: an admin deactivated the owner';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO memberships (company_id, user_id, role) VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000c6', 'owner');
    RAISE EXCEPTION 'FAIL T27c: an admin added an owner';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T27 an admin manages members but not the owner role';
END $$;

-- T28: the last active owner cannot be removed or demoted, even by themselves
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', false) \gset ignore_
DO $$ BEGIN
  BEGIN
    UPDATE memberships SET role = 'viewer' WHERE user_id = app_user_id() AND company_id = app_company_id();
    RAISE EXCEPTION 'FAIL T28a: the last owner was demoted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    DELETE FROM memberships WHERE user_id = app_user_id() AND company_id = app_company_id();
    RAISE EXCEPTION 'FAIL T28b: the last owner was removed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS T28 a company always keeps an active owner';
END $$;

-- T29: an invited user can accept their own invitation and change nothing else
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c5', false),
       set_config('app.company_id', '', false) \gset ignore_
DO $$ BEGIN
  BEGIN
    UPDATE memberships SET status = 'active', role = 'admin' WHERE user_id = app_user_id();
    RAISE EXCEPTION 'FAIL T29a: an invited user chose their own role';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE memberships SET status = 'active' WHERE user_id = app_user_id();
  IF (SELECT status FROM memberships WHERE user_id = app_user_id()) <> 'active' THEN
    RAISE EXCEPTION 'FAIL T29b: the invitation could not be accepted';
  END IF;
  RAISE NOTICE 'PASS T29 an invited user can only accept the invitation';
END $$;
SELECT set_config('app.company_id', '00000000-0000-0000-0000-00000000000c', false) \gset ignore_

-- T30: closing a period is for accountants; reopening it and company settings are for owner and admin
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c4', false) \gset ignore_
DO $$ BEGIN
  UPDATE companies SET books_closed_until = '2026-07-31' WHERE id = app_company_id();
  BEGIN
    UPDATE companies SET books_closed_until = '2026-01-31' WHERE id = app_company_id();
    RAISE EXCEPTION 'FAIL T30a: an accountant reopened a closed period';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE companies SET books_closed_until = NULL WHERE id = app_company_id();
    RAISE EXCEPTION 'FAIL T30b: an accountant removed the period lock';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE companies SET tin = '0000000000', books_closed_until = '2026-08-31' WHERE id = app_company_id();
    RAISE EXCEPTION 'FAIL T30c: an accountant changed company settings';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c3', false) \gset ignore_
DO $$ BEGIN
  BEGIN
    UPDATE companies SET books_closed_until = '2026-12-31' WHERE id = app_company_id();
    RAISE EXCEPTION 'FAIL T30d: a bookkeeper changed the period lock';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE organisations SET name = 'Renamed' WHERE id = '00000000-0000-0000-0000-0000000000c0';
    IF (SELECT name FROM organisations WHERE id = '00000000-0000-0000-0000-0000000000c0') = 'Renamed' THEN
      RAISE EXCEPTION 'FAIL T30e: a bookkeeper renamed the organisation';
    END IF;
  END;
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c2', false) \gset ignore_
DO $$ BEGIN
  UPDATE companies SET books_closed_until = '2026-06-30', trading_name = 'Access' WHERE id = app_company_id();
  BEGIN
    UPDATE companies SET organisation_id = '00000000-0000-0000-0000-0000000000a9' WHERE id = app_company_id();
    RAISE EXCEPTION 'FAIL T30f: a company was moved to another organisation';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T30 period reopening and company settings need an owner or admin';
END $$;

-- T31: only the organisation's creator or an owner/admin of one of its companies can add a company to it
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c3', false),
       set_config('app.company_id', '00000000-0000-0000-0000-0000000000cd', false) \gset ignore_
DO $$ BEGIN
  BEGIN
    INSERT INTO companies (id, organisation_id, legal_name, country_code, base_currency)
      VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000c0', 'Sneaked in', 'ET', 'ETB');
    RAISE EXCEPTION 'FAIL T31a: a bookkeeper added a company to the organisation';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', false) \gset ignore_
DO $$ BEGIN
  INSERT INTO companies (id, organisation_id, legal_name, country_code, base_currency)
    VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000c0', 'Second Co', 'ET', 'ETB');
  INSERT INTO memberships (company_id, user_id, role, status) VALUES (app_company_id(), app_user_id(), 'owner', 'active');
  RAISE NOTICE 'PASS T31 adding a company to an organisation needs its creator, owner or admin';
END $$;
-- ...and once a company has an owner, nobody else can use the first-owner rule to join it
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c6', false) \gset ignore_
DO $$ BEGIN
  BEGIN
    INSERT INTO memberships (company_id, user_id, role, status) VALUES (app_company_id(), app_user_id(), 'owner', 'active');
    RAISE EXCEPTION 'FAIL T31b: a stranger joined a company as owner';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

-- T32: user records are visible only to the user and to members of the company in the context
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c3', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000c', false) \gset ignore_
DO $$
DECLARE n int;
BEGIN
  IF EXISTS (SELECT 1 FROM users WHERE email IN ('stranger@access.test', 'hana@example.test')) THEN
    RAISE EXCEPTION 'FAIL T32a: a user outside the company is visible';
  END IF;
  IF (SELECT count(*) FROM users) <> 5 THEN RAISE EXCEPTION 'FAIL T32b: expected the 5 company members, saw %', (SELECT count(*) FROM users); END IF;
  UPDATE users SET password = 'stolen' WHERE id <> app_user_id();
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL T32c: another user''s password was changed'; END IF;
  BEGIN
    DELETE FROM users WHERE id = '00000000-0000-0000-0000-0000000000c5';
    RAISE EXCEPTION 'FAIL T32d: a user was deleted by the application';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM app_user_id_for_invite('stranger@access.test');
    RAISE EXCEPTION 'FAIL T32e: a bookkeeper looked up a user by email';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T32 user records are visible only to the user and their company';
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', false) \gset ignore_
DO $$ BEGIN
  IF app_user_id_for_invite('STRANGER@access.test') IS DISTINCT FROM '00000000-0000-0000-0000-0000000000c6'::uuid THEN
    RAISE EXCEPTION 'FAIL T32f: an owner could not look up a user to invite';
  END IF;
END $$;

-- T33: the audit chain can be verified only for the current company
DO $$ BEGIN
  PERFORM audit_log_verify(app_company_id());
  BEGIN
    PERFORM audit_log_verify('00000000-0000-0000-0000-00000000000a');
    RAISE EXCEPTION 'FAIL T33: another company''s audit chain was checked';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS T33 the audit chain check is limited to the current company';
  END;
END $$;

-- T36: recovery codes belong to one user; the authenticator cannot be "confirmed" without a secret (009)
DO $$
DECLARE n int;
BEGIN
  INSERT INTO user_recovery_codes (user_id, code_hash) VALUES (app_user_id(), 'hash-of-c1-code');
  BEGIN
    INSERT INTO user_recovery_codes (user_id, code_hash) VALUES ('00000000-0000-0000-0000-0000000000c3', 'planted');
    RAISE EXCEPTION 'FAIL T36a: a recovery code was planted on another user';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE users SET mfa_secret = NULL, mfa_confirmed_at = now() WHERE id = app_user_id();
    RAISE EXCEPTION 'FAIL T36b: the authenticator was marked confirmed without a secret';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c3', false) \gset ignore_
DO $$
DECLARE n int;
BEGIN
  IF EXISTS (SELECT 1 FROM user_recovery_codes) THEN RAISE EXCEPTION 'FAIL T36c: another user''s recovery codes are visible'; END IF;
  UPDATE user_recovery_codes SET used_at = now();
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL T36d: another user''s recovery code was used up'; END IF;
  DELETE FROM user_recovery_codes;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL T36e: another user''s recovery codes were deleted'; END IF;
  RAISE NOTICE 'PASS T36 recovery codes are readable and usable only by their own user';
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', false) \gset ignore_

-- T37: emailed one-time links belong to one user and only known kinds exist (010)
DO $$ BEGIN
  INSERT INTO user_email_tokens (user_id, purpose, token_hash, expires_at) VALUES (app_user_id(), 'reset_password', 'hash-of-c1-link', now() + interval '1 hour');
  BEGIN
    INSERT INTO user_email_tokens (user_id, purpose, token_hash, expires_at)
      VALUES ('00000000-0000-0000-0000-0000000000c3', 'reset_password', 'planted-link', now() + interval '1 hour');
    RAISE EXCEPTION 'FAIL T37a: a reset link was planted on another user';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO user_email_tokens (user_id, purpose, token_hash, expires_at) VALUES (app_user_id(), 'become_admin', 'other-kind', now());
    RAISE EXCEPTION 'FAIL T37b: an unknown kind of link was stored';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c3', false) \gset ignore_
DO $$
DECLARE n int;
BEGIN
  IF EXISTS (SELECT 1 FROM user_email_tokens) THEN RAISE EXCEPTION 'FAIL T37c: another user''s links are visible'; END IF;
  UPDATE user_email_tokens SET used_at = now();
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL T37d: another user''s link was used up'; END IF;
  RAISE NOTICE 'PASS T37 emailed one-time links are readable and usable only by their own user';
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', false) \gset ignore_

-- T38: the foundation of the books is fixed once anything is posted (011); company A has posted entries since T1
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false) \gset ignore_
SELECT set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', false) \gset ignore_
DO $$ BEGIN
  UPDATE companies SET legal_form = 'private_limited', city = 'Addis Ababa', trading_name = 'A Trading' WHERE id = app_company_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'FAIL T38a: the owner could not change the profile'; END IF;
  BEGIN
    UPDATE companies SET base_currency = 'USD' WHERE id = app_company_id();
    RAISE EXCEPTION 'FAIL T38b: the base currency changed after posting';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE companies SET fiscal_year_start_month = 7 WHERE id = app_company_id();
    RAISE EXCEPTION 'FAIL T38c: the fiscal year start changed after posting';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE companies SET conversion_date = '2026-06-30' WHERE id = app_company_id();
    RAISE EXCEPTION 'FAIL T38d: the conversion date changed after posting';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE companies SET legal_form = 'kingdom' WHERE id = app_company_id();
    RAISE EXCEPTION 'FAIL T38e: an unknown legal form was stored';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
  BEGIN
    UPDATE companies SET calendar = 'ethiopian' WHERE id = '00000000-0000-0000-0000-00000000000a';
    RAISE EXCEPTION 'FAIL T38f: the owner role changed the calendar after posting';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- Nothing posted yet: the foundation may still change.
  INSERT INTO companies (id, organisation_id, legal_name, country_code, base_currency)
    VALUES ('00000000-0000-0000-0000-0000000000d8', '00000000-0000-0000-0000-0000000000a0', 'Company D8', 'ET', 'ETB');
  UPDATE companies SET base_currency = 'USD', fiscal_year_start_month = 7, calendar = 'ethiopian', conversion_date = '2026-07-07'
   WHERE id = '00000000-0000-0000-0000-0000000000d8';
  DELETE FROM companies WHERE id = '00000000-0000-0000-0000-0000000000d8';
  RAISE NOTICE 'PASS T38 the foundation of the books is fixed once anything is posted, for every role';
END $$;
SET ROLE ledgerly_web;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000c', false) \gset ignore_

-- T39: foreign currencies and exchange rates belong to one company, are never the base currency, never deleted (012)
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', false) \gset ignore_
DO $$ BEGIN
  INSERT INTO company_currencies (company_id, currency) VALUES (app_company_id(), 'USD');
  INSERT INTO exchange_rates (company_id, currency, rate_date, rate) VALUES (app_company_id(), 'USD', '2026-11-02', 134.523333);
  BEGIN
    INSERT INTO company_currencies (company_id, currency) VALUES (app_company_id(), 'ETB');
    RAISE EXCEPTION 'FAIL T39a: the base currency was added as a foreign currency';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO exchange_rates (company_id, currency, rate_date, rate) VALUES (app_company_id(), 'ETB', '2026-11-02', 1);
    RAISE EXCEPTION 'FAIL T39b: a rate was stored for the base currency';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO exchange_rates (company_id, currency, rate_date, rate) VALUES (app_company_id(), 'EUR', '2026-11-02', 0);
    RAISE EXCEPTION 'FAIL T39c: a zero rate was stored';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO exchange_rates (company_id, currency, rate_date, rate) VALUES (app_company_id(), 'USD', '2026-11-02', 135);
    RAISE EXCEPTION 'FAIL T39d: two rates were stored for one day';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    DELETE FROM exchange_rates;
    RAISE EXCEPTION 'FAIL T39e: a rate was deleted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE exchange_rates SET currency = 'EUR';
    RAISE EXCEPTION 'FAIL T39f: a rate was moved to another currency';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', false) \gset ignore_
DO $$
DECLARE n int;
BEGIN
  IF EXISTS (SELECT 1 FROM exchange_rates) OR EXISTS (SELECT 1 FROM company_currencies) THEN
    RAISE EXCEPTION 'FAIL T39g: company B sees company A''s currencies or rates';
  END IF;
  UPDATE exchange_rates SET rate = 1;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL T39h: company B changed company A''s rate'; END IF;
  BEGIN
    INSERT INTO exchange_rates (company_id, currency, rate_date, rate) VALUES ('00000000-0000-0000-0000-00000000000a', 'EUR', '2026-11-02', 150);
    RAISE EXCEPTION 'FAIL T39i: company B planted a rate in company A';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T39 currencies and rates belong to one company, are never the base currency and are never deleted';
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000c', false) \gset ignore_

-- T40: a posted document has a number that never changes; numbering settings belong to one company (013)
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', false) \gset ignore_
DO $$
DECLARE posted constant uuid := '00000000-0000-0000-0000-0000000000d4';
BEGIN
  -- A posted invoice of its own (not registered with the tax authority, so the edit path is open).
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type)
    VALUES ('00000000-0000-0000-0000-00000000e041', app_company_id(), 9041, '2027-06-30', 'ETB', 'invoice');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e041', 1, '00000000-0000-0000-0000-000000000a11', 100, 0),
    (app_company_id(), '00000000-0000-0000-0000-00000000e041', 2, '00000000-0000-0000-0000-000000000a40', 0, 100);
  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due)
    VALUES (posted, app_company_id(), 'invoice', 'INV-T40', '00000000-0000-0000-0000-0000000000c1', '2027-06-30', 'ETB', 100, 100);
  UPDATE documents SET status = 'posted', journal_entry_id = '00000000-0000-0000-0000-00000000e041' WHERE id = posted;
  -- Take the allowed edit path: current version saved, re-posted with a new entry. Only the number rule can refuse.
  INSERT INTO document_versions (company_id, document_id, version, journal_entry_id, snapshot, reason, edited_by)
  SELECT app_company_id(), d.id, 1, d.journal_entry_id, to_jsonb(d), 'T40', app_user_id() FROM documents d WHERE d.id = posted;
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type)
    VALUES ('00000000-0000-0000-0000-00000000e040', app_company_id(), 9040, '2027-06-30', 'ETB', 'invoice');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e040', 1, '00000000-0000-0000-0000-000000000a11', 100, 0),
    (app_company_id(), '00000000-0000-0000-0000-00000000e040', 2, '00000000-0000-0000-0000-000000000a40', 0, 100);
  BEGIN
    UPDATE documents SET number = 'RENUMBERED', journal_entry_id = '00000000-0000-0000-0000-00000000e040' WHERE id = posted;
    RAISE EXCEPTION 'FAIL T40a: a posted number changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE documents SET number = NULL, journal_entry_id = '00000000-0000-0000-0000-00000000e040' WHERE id = posted;
    RAISE EXCEPTION 'FAIL T40b: a posted document lost its number';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- The same edit keeping the number is allowed: the rule is about the number only.
  UPDATE documents SET notes = 'T40', journal_entry_id = '00000000-0000-0000-0000-00000000e040' WHERE id = posted;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, status) VALUES
      (app_company_id(), 'invoice', '00000000-0000-0000-0000-0000000000c1', '2027-06-30', 'ETB', 'draft');
  EXCEPTION WHEN others THEN RAISE EXCEPTION 'FAIL T40f: a draft without a number was refused (%)', SQLERRM; END;
  INSERT INTO document_numbering (company_id, doc_type, prefix) VALUES (app_company_id(), 'invoice', 'FV/');
  -- 116: the date in the number defaults to the month and year of the document, and is one of three choices.
  IF (SELECT date_part FROM document_numbering WHERE doc_type = 'invoice') <> 'month_year' THEN
    RAISE EXCEPTION 'FAIL T40g: a new numbering row does not default to the month and year';
  END IF;
  UPDATE document_numbering SET date_part = 'fiscal_year' WHERE doc_type = 'invoice';
  BEGIN
    UPDATE document_numbering SET date_part = 'week' WHERE doc_type = 'invoice';
    RAISE EXCEPTION 'FAIL T40h: a date part outside month_year, fiscal_year and none was stored';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO document_numbering (company_id, doc_type, prefix) VALUES (app_company_id(), 'credit_note', 'no spaces');
    RAISE EXCEPTION 'FAIL T40c: a prefix with spaces was stored';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', false) \gset ignore_
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM document_numbering) THEN RAISE EXCEPTION 'FAIL T40d: company B sees company A''s numbering'; END IF;
  BEGIN
    INSERT INTO document_numbering (company_id, doc_type) VALUES ('00000000-0000-0000-0000-00000000000a', 'bill');
    RAISE EXCEPTION 'FAIL T40e: company B changed company A''s numbering';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T40 a posted number never changes, the date in it is one of three, and numbering belongs to one company';
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000c', false) \gset ignore_

-- T41: a line names only its own company's locations, classes and projects, of the right kind (014)
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', false) \gset ignore_
INSERT INTO dimensions (id, company_id, kind, code, name)
  VALUES ('00000000-0000-0000-0000-000000000d43', app_company_id(), 'location', 'NBO', 'Nairobi');
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', false) \gset ignore_
DO $$
DECLARE n int := 9410;
  line_ok boolean;
BEGIN
  IF EXISTS (SELECT 1 FROM dimensions) THEN RAISE EXCEPTION 'FAIL T41a: company A sees company B''s dimensions'; END IF;
  INSERT INTO dimensions (id, company_id, kind, code, name) VALUES
    ('00000000-0000-0000-0000-000000000d41', app_company_id(), 'location', 'HQ', 'Head office'),
    ('00000000-0000-0000-0000-000000000d42', app_company_id(), 'class', 'RETAIL', 'Retail');

  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES ('00000000-0000-0000-0000-00000000e410', app_company_id(), 9410, '2027-06-30', 'ETB', 'test');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, location_id, class_id) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e410', 1, '00000000-0000-0000-0000-000000000a11', 10, 0,
     '00000000-0000-0000-0000-000000000d41', '00000000-0000-0000-0000-000000000d42'),
    (app_company_id(), '00000000-0000-0000-0000-00000000e410', 2, '00000000-0000-0000-0000-000000000a40', 0, 10, NULL, NULL);

  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES ('00000000-0000-0000-0000-00000000e411', app_company_id(), 9411, '2027-06-30', 'ETB', 'test');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, location_id) VALUES
      (app_company_id(), '00000000-0000-0000-0000-00000000e411', 1, '00000000-0000-0000-0000-000000000a11', 10, 0, '00000000-0000-0000-0000-000000000d43');
    RAISE EXCEPTION 'FAIL T41b: a line named company B''s location';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES ('00000000-0000-0000-0000-00000000e412', app_company_id(), 9412, '2027-06-30', 'ETB', 'test');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, location_id) VALUES
      (app_company_id(), '00000000-0000-0000-0000-00000000e412', 1, '00000000-0000-0000-0000-000000000a11', 10, 0, '00000000-0000-0000-0000-000000000d42');
    RAISE EXCEPTION 'FAIL T41c: a class was used as a location';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, location_id) VALUES
      (app_company_id(), 'invoice', '00000000-0000-0000-0000-0000000000c1', '2027-06-30', 'ETB', '00000000-0000-0000-0000-000000000d43');
    RAISE EXCEPTION 'FAIL T41d: a document named company B''s location';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;

  -- Turned off: still valid on old entries, so they can be reversed.
  UPDATE dimensions SET is_active = false WHERE id = '00000000-0000-0000-0000-000000000d41';
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES ('00000000-0000-0000-0000-00000000e413', app_company_id(), 9413, '2027-06-30', 'ETB', 'test');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, location_id) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e413', 1, '00000000-0000-0000-0000-000000000a40', 10, 0, '00000000-0000-0000-0000-000000000d41'),
    (app_company_id(), '00000000-0000-0000-0000-00000000e413', 2, '00000000-0000-0000-0000-000000000a11', 0, 10, '00000000-0000-0000-0000-000000000d41');

  BEGIN
    UPDATE dimensions SET code = 'HQ2' WHERE id = '00000000-0000-0000-0000-000000000d41';
    RAISE EXCEPTION 'FAIL T41e: a dimension code changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    DELETE FROM dimensions;
    RAISE EXCEPTION 'FAIL T41f: a dimension was deleted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T41 lines name only their own company''s dimensions, of the right kind; dimensions are never deleted';
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000c', false) \gset ignore_

-- T42: contacts are archived, never deleted; a tax exemption names its reason (015)
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', false) \gset ignore_
DO $$ BEGIN
  BEGIN
    DELETE FROM contacts WHERE id = '00000000-0000-0000-0000-0000000000c1';
    RAISE EXCEPTION 'FAIL T42a: a contact was deleted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE contacts SET tax_exempt = true WHERE id = '00000000-0000-0000-0000-0000000000c1';
    RAISE EXCEPTION 'FAIL T42b: a tax exemption without a reason was stored';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE contacts SET credit_limit = -1 WHERE id = '00000000-0000-0000-0000-0000000000c1';
    RAISE EXCEPTION 'FAIL T42c: a negative credit limit was stored';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE contacts SET is_active = false, tax_exempt = true, tax_exempt_reason = 'Embassy (diplomatic exemption)'
   WHERE id = '00000000-0000-0000-0000-0000000000c1';
  IF NOT FOUND THEN RAISE EXCEPTION 'FAIL T42d: a contact could not be archived'; END IF;
  UPDATE contacts SET is_active = true, tax_exempt = false, tax_exempt_reason = NULL WHERE id = '00000000-0000-0000-0000-0000000000c1';
  RAISE NOTICE 'PASS T42 contacts are archived, never deleted; an exemption names its reason';
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000c', false) \gset ignore_

-- T43: a payment is never changed or deleted; it settles only its own customer's invoices in its currency, and never
-- more than it brought in (016)
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', false) \gset ignore_
DO $$ BEGIN
  INSERT INTO contacts (id, company_id, name, is_customer) VALUES ('00000000-0000-0000-0000-0000000000c4', app_company_id(), 'Other customer', true);
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES ('00000000-0000-0000-0000-00000000e430', app_company_id(), 9430, '2027-06-30', 'ETB', 'invoice');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e430', 1, '00000000-0000-0000-0000-000000000a11', 1000, 0),
    (app_company_id(), '00000000-0000-0000-0000-00000000e430', 2, '00000000-0000-0000-0000-000000000a40', 0, 1000);
  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due) VALUES
    ('00000000-0000-0000-0000-0000000000d6', app_company_id(), 'invoice', 'INV-T43', '00000000-0000-0000-0000-0000000000c1', '2027-06-30', 'ETB', 1000, 1000);
  UPDATE documents SET status = 'posted', journal_entry_id = '00000000-0000-0000-0000-00000000e430' WHERE id = '00000000-0000-0000-0000-0000000000d6';
  -- 600 received + 30 withheld settles at most 630.
  INSERT INTO payments (id, company_id, direction, contact_id, account_id, payment_date, method, currency, amount, withholding) VALUES
    ('00000000-0000-0000-0000-0000000000e3', app_company_id(), 'in', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'cash', 'ETB', 600, 30),
    ('00000000-0000-0000-0000-0000000000e4', app_company_id(), 'in', '00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'cash', 'ETB', 50, 0);

  BEGIN
    INSERT INTO payment_allocations (company_id, payment_id, document_id, amount) VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000d6', 630.01);
    RAISE EXCEPTION 'FAIL T43a: a payment settled more than it brought in';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO payment_allocations (company_id, payment_id, document_id, amount) VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-0000000000d6', 10);
    RAISE EXCEPTION 'FAIL T43b: one customer''s payment settled another customer''s invoice';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO payment_allocations (company_id, payment_id, document_id, amount) VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000d6', 630);
  IF (SELECT amount_due FROM documents WHERE id = '00000000-0000-0000-0000-0000000000d6') <> 370 THEN
    RAISE EXCEPTION 'FAIL T43c: the invoice did not show 370 still due';
  END IF;
  BEGIN
    UPDATE payment_allocations SET amount = 1 WHERE payment_id = '00000000-0000-0000-0000-0000000000e3';
    RAISE EXCEPTION 'FAIL T43d: an allocation was edited';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE payments SET amount = 700 WHERE id = '00000000-0000-0000-0000-0000000000e3';
    RAISE EXCEPTION 'FAIL T43e: a recorded payment''s amount changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    DELETE FROM payments WHERE id = '00000000-0000-0000-0000-0000000000e4';
    RAISE EXCEPTION 'FAIL T43f: a payment was deleted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- Reversal: the allocations go (006 gives the amount back), then the payment is marked reversed.
  DELETE FROM payment_allocations WHERE payment_id = '00000000-0000-0000-0000-0000000000e3';
  UPDATE payments SET status = 'reversed' WHERE id = '00000000-0000-0000-0000-0000000000e3';
  BEGIN
    INSERT INTO payment_allocations (company_id, payment_id, document_id, amount) VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000d6', 10);
    RAISE EXCEPTION 'FAIL T43g: a reversed payment settled an invoice';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS T43 payments are never changed or deleted and settle only their own customer''s invoices, never more than they brought in';
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000c', false) \gset ignore_

-- T44: a credit note names a posted invoice of its customer, never credits more than it, and its applications move
-- both amounts due and are never changed (017). Uses invoice INV-T43 (1,000.00, open again after T43's reversal).
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', false) \gset ignore_
DO $$ BEGIN
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency) VALUES (app_company_id(), 'credit_note', '00000000-0000-0000-0000-0000000000c1', '2027-06-30', 'ETB');
    RAISE EXCEPTION 'FAIL T44a: a credit note without its invoice was stored';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, original_document_id)
      VALUES (app_company_id(), 'credit_note', '00000000-0000-0000-0000-0000000000c4', '2027-06-30', 'ETB', '00000000-0000-0000-0000-0000000000d6');
    RAISE EXCEPTION 'FAIL T44b: a credit note credited another customer''s invoice';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- A posted credit note of 300.00.
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES ('00000000-0000-0000-0000-00000000e440', app_company_id(), 9440, '2027-06-30', 'ETB', 'credit_note');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e440', 1, '00000000-0000-0000-0000-000000000a40', 300, 0),
    (app_company_id(), '00000000-0000-0000-0000-00000000e440', 2, '00000000-0000-0000-0000-000000000a11', 0, 300);
  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due, original_document_id) VALUES
    ('00000000-0000-0000-0000-0000000000d7', app_company_id(), 'credit_note', 'CN-T44', '00000000-0000-0000-0000-0000000000c1', '2027-06-30', 'ETB', 300, 300, '00000000-0000-0000-0000-0000000000d6');
  UPDATE documents SET status = 'posted', journal_entry_id = '00000000-0000-0000-0000-00000000e440' WHERE id = '00000000-0000-0000-0000-0000000000d7';

  -- A second one of 800.00 would credit 1,100.00 of a 1,000.00 invoice.
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES ('00000000-0000-0000-0000-00000000e441', app_company_id(), 9441, '2027-06-30', 'ETB', 'credit_note');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e441', 1, '00000000-0000-0000-0000-000000000a40', 800, 0),
    (app_company_id(), '00000000-0000-0000-0000-00000000e441', 2, '00000000-0000-0000-0000-000000000a11', 0, 800);
  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due, original_document_id) VALUES
    ('00000000-0000-0000-0000-0000000000d8', app_company_id(), 'credit_note', 'CN-T44B', '00000000-0000-0000-0000-0000000000c1', '2027-06-30', 'ETB', 800, 800, '00000000-0000-0000-0000-0000000000d6');
  BEGIN
    UPDATE documents SET status = 'posted', journal_entry_id = '00000000-0000-0000-0000-00000000e441' WHERE id = '00000000-0000-0000-0000-0000000000d8';
    RAISE EXCEPTION 'FAIL T44c: credit notes credited more than the invoice';
  EXCEPTION WHEN check_violation THEN NULL; END;

  BEGIN
    INSERT INTO credit_applications (company_id, credit_note_id, invoice_id, amount) VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000d7', '00000000-0000-0000-0000-0000000000d6', 300.01);
    RAISE EXCEPTION 'FAIL T44d: more was applied than the credit note holds';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO credit_applications (company_id, credit_note_id, invoice_id, amount) VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000d7', '00000000-0000-0000-0000-0000000000d6', 200);
  IF (SELECT amount_due FROM documents WHERE id = '00000000-0000-0000-0000-0000000000d6') <> 800
     OR (SELECT (amount_due, status) FROM documents WHERE id = '00000000-0000-0000-0000-0000000000d7') <> (100.00::numeric(20,2), 'part_paid'::text) THEN
    RAISE EXCEPTION 'FAIL T44e: applying 200.00 did not leave 800.00 due on the invoice and 100.00 of credit';
  END IF;
  BEGIN
    UPDATE credit_applications SET amount = 1;
    RAISE EXCEPTION 'FAIL T44f: an application was changed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM credit_applications;
    RAISE EXCEPTION 'FAIL T44g: an application was deleted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', false) \gset ignore_
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM credit_applications) THEN RAISE EXCEPTION 'FAIL T44h: company B sees company A''s credit applications'; END IF;
  RAISE NOTICE 'PASS T44 credit notes name their invoice, never credit more than it, and their applications move both amounts and stay';
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000c', false) \gset ignore_

-- T46: sales documents name a customer and purchase documents a supplier; a supplier's default account is the
-- company's own expense or asset account; a withholding exemption names its certificate (019).
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', false) \gset ignore_
DO $$ BEGIN
  INSERT INTO contacts (id, company_id, name, is_vendor) VALUES ('00000000-0000-0000-0000-0000000000c7', app_company_id(), 'Coffee farm', true);
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency) VALUES (app_company_id(), 'bill', '00000000-0000-0000-0000-0000000000c1', '2027-06-30', 'ETB');
    RAISE EXCEPTION 'FAIL T46a: a bill was stored for a customer who is not a supplier';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency) VALUES (app_company_id(), 'invoice', '00000000-0000-0000-0000-0000000000c7', '2027-06-30', 'ETB');
    RAISE EXCEPTION 'FAIL T46b: an invoice was stored for a supplier who is not a customer';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO documents (company_id, type, contact_id, issue_date, currency, reference) VALUES (app_company_id(), 'bill', '00000000-0000-0000-0000-0000000000c7', '2027-06-30', 'ETB', 'F-1182');
  BEGIN
    UPDATE contacts SET default_expense_account_id = '00000000-0000-0000-0000-000000000a40' WHERE id = '00000000-0000-0000-0000-0000000000c7';
    RAISE EXCEPTION 'FAIL T46c: an income account became a supplier''s default expense account';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE contacts SET default_expense_account_id = '00000000-0000-0000-0000-000000000b11' WHERE id = '00000000-0000-0000-0000-0000000000c7';
    RAISE EXCEPTION 'FAIL T46d: another company''s account became a supplier''s default account';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE contacts SET withholding_exempt = true WHERE id = '00000000-0000-0000-0000-0000000000c7';
    RAISE EXCEPTION 'FAIL T46e: a withholding exemption was stored without its certificate';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE contacts SET withholding_exempt = true, withholding_exempt_reason = 'Certificate WHT-EX-2027-114' WHERE id = '00000000-0000-0000-0000-0000000000c7';
  RAISE NOTICE 'PASS T46 sales documents name customers, bills name suppliers, and supplier defaults stay in the company';
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000c', false) \gset ignore_

-- T47: a payment made is to a supplier and settles that supplier's bills; a payment received is from a customer and
-- settles invoices; nothing is withheld from an exempt supplier (020). Uses supplier c7 (exempt since T46) and a new
-- supplier c8 with a posted bill of 1,000.00.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', false) \gset ignore_
DO $$ BEGIN
  INSERT INTO contacts (id, company_id, name, is_vendor) VALUES ('00000000-0000-0000-0000-0000000000c8', app_company_id(), 'Fuel station', true);
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES ('00000000-0000-0000-0000-00000000e470', app_company_id(), 9470, '2027-06-30', 'ETB', 'bill');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e470', 1, '00000000-0000-0000-0000-000000000a40', 1000, 0),
    (app_company_id(), '00000000-0000-0000-0000-00000000e470', 2, '00000000-0000-0000-0000-000000000a22', 0, 1000);
  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due) VALUES
    ('00000000-0000-0000-0000-0000000000d9', app_company_id(), 'bill', 'BILL-T47', '00000000-0000-0000-0000-0000000000c8', '2027-06-30', 'ETB', 1000, 1000);
  UPDATE documents SET status = 'posted', journal_entry_id = '00000000-0000-0000-0000-00000000e470' WHERE id = '00000000-0000-0000-0000-0000000000d9';

  BEGIN
    INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, currency, amount) VALUES
      (app_company_id(), 'out', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'cash', 'ETB', 10);
    RAISE EXCEPTION 'FAIL T47a: a payment was made to a customer who is not a supplier';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, currency, amount) VALUES
      (app_company_id(), 'in', '00000000-0000-0000-0000-0000000000c8', '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'cash', 'ETB', 10);
    RAISE EXCEPTION 'FAIL T47b: a payment was received from a supplier who is not a customer';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, currency, amount, withholding) VALUES
      (app_company_id(), 'out', '00000000-0000-0000-0000-0000000000c7', '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'bank_transfer', 'ETB', 970, 30);
    RAISE EXCEPTION 'FAIL T47c: tax was withheld from a supplier with an exemption certificate';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- 582 paid + 18 withheld settles 600 of the bill.
  INSERT INTO payments (id, company_id, direction, contact_id, account_id, payment_date, method, currency, amount, withholding, withholding_certificate) VALUES
    ('00000000-0000-0000-0000-0000000000e7', app_company_id(), 'out', '00000000-0000-0000-0000-0000000000c8', '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'bank_transfer', 'ETB', 582, 18, 'WHT-0001');
  BEGIN
    INSERT INTO payment_allocations (company_id, payment_id, document_id, amount) VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000e7', '00000000-0000-0000-0000-0000000000d6', 10);
    RAISE EXCEPTION 'FAIL T47d: a payment made settled an invoice';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO payment_allocations (company_id, payment_id, document_id, amount) VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-0000000000d9', 10);
    RAISE EXCEPTION 'FAIL T47e: a payment received settled a bill';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO payment_allocations (company_id, payment_id, document_id, amount) VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000e7', '00000000-0000-0000-0000-0000000000d9', 600);
  IF (SELECT (amount_due, status) FROM documents WHERE id = '00000000-0000-0000-0000-0000000000d9') <> (400.00::numeric(20,2), 'part_paid'::text) THEN
    RAISE EXCEPTION 'FAIL T47f: the bill did not show 400.00 still to pay';
  END IF;
  BEGIN
    UPDATE payments SET withholding_certificate = 'WHT-0002' WHERE id = '00000000-0000-0000-0000-0000000000e7';
    RAISE EXCEPTION 'FAIL T47g: a recorded withholding certificate changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS T47 payments made go to suppliers and settle their bills, and nothing is withheld from an exempt supplier';
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000c', false) \gset ignore_

-- T48: an expense is paid from the company's own bank, cash or wallet account, names a supplier and leaves nothing to
-- pay; no other document names a paying account (021). Uses supplier c8 (T47).
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', false) \gset ignore_
DO $$ BEGIN
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency) VALUES (app_company_id(), 'expense', '00000000-0000-0000-0000-0000000000c8', '2027-06-30', 'ETB');
    RAISE EXCEPTION 'FAIL T48a: an expense was stored without the account it was paid from';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, paid_from_account_id, payment_method)
      VALUES (app_company_id(), 'expense', '00000000-0000-0000-0000-0000000000c8', '2027-06-30', 'ETB', '00000000-0000-0000-0000-000000000a40', 'cash');
    RAISE EXCEPTION 'FAIL T48b: an expense was paid from an income account';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, paid_from_account_id, payment_method)
      VALUES (app_company_id(), 'expense', '00000000-0000-0000-0000-0000000000c1', '2027-06-30', 'ETB', '00000000-0000-0000-0000-000000000a10', 'cash');
    RAISE EXCEPTION 'FAIL T48c: an expense was stored for a customer who is not a supplier';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, paid_from_account_id, payment_method)
      VALUES (app_company_id(), 'bill', '00000000-0000-0000-0000-0000000000c8', '2027-06-30', 'ETB', '00000000-0000-0000-0000-000000000a10', 'cash');
    RAISE EXCEPTION 'FAIL T48d: a bill named a paying account';
  EXCEPTION WHEN check_violation THEN NULL; END;

  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES ('00000000-0000-0000-0000-00000000e480', app_company_id(), 9480, '2027-06-30', 'ETB', 'expense');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e480', 1, '00000000-0000-0000-0000-000000000a40', 250, 0),
    (app_company_id(), '00000000-0000-0000-0000-00000000e480', 2, '00000000-0000-0000-0000-000000000a10', 0, 250);
  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due, paid_from_account_id, payment_method) VALUES
    ('00000000-0000-0000-0000-0000000000da', app_company_id(), 'expense', 'EXP-T48', '00000000-0000-0000-0000-0000000000c8', '2027-06-30', 'ETB', 250, 250,
     '00000000-0000-0000-0000-000000000a10', 'cash');
  BEGIN
    UPDATE documents SET status = 'posted', journal_entry_id = '00000000-0000-0000-0000-00000000e480' WHERE id = '00000000-0000-0000-0000-0000000000da';
    RAISE EXCEPTION 'FAIL T48e: a posted expense was left with something to pay';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE documents SET status = 'posted', amount_due = 0, journal_entry_id = '00000000-0000-0000-0000-00000000e480' WHERE id = '00000000-0000-0000-0000-0000000000da';
  RAISE NOTICE 'PASS T48 expenses are paid from the company''s own money accounts, name a supplier and leave nothing to pay';
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000c', false) \gset ignore_

-- T49: a supplier credit names a posted bill of its supplier, never credits more than it, and its applications move both
-- amounts due; a credit note never settles a bill nor a supplier credit an invoice (022). Uses bill BILL-T47 of
-- supplier c8 (1,000.00, 400.00 still to pay after T47) and invoice INV-T43.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', false) \gset ignore_
DO $$ BEGIN
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency) VALUES (app_company_id(), 'vendor_credit', '00000000-0000-0000-0000-0000000000c8', '2027-06-30', 'ETB');
    RAISE EXCEPTION 'FAIL T49a: a supplier credit without its bill was stored';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, original_document_id)
      VALUES (app_company_id(), 'vendor_credit', '00000000-0000-0000-0000-0000000000c8', '2027-06-30', 'ETB', '00000000-0000-0000-0000-0000000000d6');
    RAISE EXCEPTION 'FAIL T49b: a supplier credit named an invoice';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- A posted supplier credit of 300.00 on BILL-T47.
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES ('00000000-0000-0000-0000-00000000e490', app_company_id(), 9490, '2027-06-30', 'ETB', 'vendor_credit');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e490', 1, '00000000-0000-0000-0000-000000000a22', 300, 0),
    (app_company_id(), '00000000-0000-0000-0000-00000000e490', 2, '00000000-0000-0000-0000-000000000a40', 0, 300);
  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due, original_document_id) VALUES
    ('00000000-0000-0000-0000-0000000000db', app_company_id(), 'vendor_credit', 'VC-T49', '00000000-0000-0000-0000-0000000000c8', '2027-06-30', 'ETB', 300, 300, '00000000-0000-0000-0000-0000000000d9');
  UPDATE documents SET status = 'posted', journal_entry_id = '00000000-0000-0000-0000-00000000e490' WHERE id = '00000000-0000-0000-0000-0000000000db';

  -- A second one of 800.00 would credit 1,100.00 of a 1,000.00 bill.
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES ('00000000-0000-0000-0000-00000000e491', app_company_id(), 9491, '2027-06-30', 'ETB', 'vendor_credit');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e491', 1, '00000000-0000-0000-0000-000000000a22', 800, 0),
    (app_company_id(), '00000000-0000-0000-0000-00000000e491', 2, '00000000-0000-0000-0000-000000000a40', 0, 800);
  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due, original_document_id) VALUES
    ('00000000-0000-0000-0000-0000000000dc', app_company_id(), 'vendor_credit', 'VC-T49B', '00000000-0000-0000-0000-0000000000c8', '2027-06-30', 'ETB', 800, 800, '00000000-0000-0000-0000-0000000000d9');
  BEGIN
    UPDATE documents SET status = 'posted', journal_entry_id = '00000000-0000-0000-0000-00000000e491' WHERE id = '00000000-0000-0000-0000-0000000000dc';
    RAISE EXCEPTION 'FAIL T49c: supplier credits credited more than the bill';
  EXCEPTION WHEN check_violation THEN NULL; END;

  BEGIN
    INSERT INTO credit_applications (company_id, credit_note_id, invoice_id, amount) VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000db', '00000000-0000-0000-0000-0000000000d6', 10);
    RAISE EXCEPTION 'FAIL T49d: a supplier credit settled an invoice';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO credit_applications (company_id, credit_note_id, invoice_id, amount) VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000d7', '00000000-0000-0000-0000-0000000000d9', 10);
    RAISE EXCEPTION 'FAIL T49e: a credit note settled a bill';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO credit_applications (company_id, credit_note_id, invoice_id, amount) VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000db', '00000000-0000-0000-0000-0000000000d9', 300);
  IF (SELECT amount_due FROM documents WHERE id = '00000000-0000-0000-0000-0000000000d9') <> 100
     OR (SELECT (amount_due, status) FROM documents WHERE id = '00000000-0000-0000-0000-0000000000db') <> (0.00::numeric(20,2), 'paid'::text) THEN
    RAISE EXCEPTION 'FAIL T49f: applying 300.00 did not leave 100.00 to pay on the bill and the credit used up';
  END IF;
  RAISE NOTICE 'PASS T49 supplier credits name their bill, never credit more than it, and settle only bills of their supplier';
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000c', false) \gset ignore_

-- T50: refunds go back to customers and come back from suppliers, settle only credits, withhold nothing, and never give
-- back more than a credit or a payment still holds (023). Uses credit note CN-T44 (100.00 left), payment e4 (50.00 from
-- customer c4, unused) and supplier c8.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', false) \gset ignore_
DO $$ BEGIN
  BEGIN
    INSERT INTO payments (company_id, direction, kind, contact_id, account_id, payment_date, method, currency, amount) VALUES
      (app_company_id(), 'out', 'refund', '00000000-0000-0000-0000-0000000000c8', '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'cash', 'ETB', 10);
    RAISE EXCEPTION 'FAIL T50a: a refund was paid out to a supplier';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO payments (company_id, direction, kind, contact_id, account_id, payment_date, method, currency, amount) VALUES
      (app_company_id(), 'in', 'refund', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'cash', 'ETB', 10);
    RAISE EXCEPTION 'FAIL T50b: a refund was received from a customer';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO payments (company_id, direction, kind, contact_id, account_id, payment_date, method, currency, amount, withholding) VALUES
      (app_company_id(), 'out', 'refund', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'cash', 'ETB', 10, 1);
    RAISE EXCEPTION 'FAIL T50c: tax was withheld on a refund';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- 50.00 of CN-T44's credit paid back.
  INSERT INTO payments (id, company_id, direction, kind, contact_id, account_id, payment_date, method, currency, amount) VALUES
    ('00000000-0000-0000-0000-0000000000e8', app_company_id(), 'out', 'refund', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'cash', 'ETB', 50);
  BEGIN
    INSERT INTO payment_allocations (company_id, payment_id, document_id, amount) VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000e8', '00000000-0000-0000-0000-0000000000d6', 10);
    RAISE EXCEPTION 'FAIL T50d: a refund settled an invoice';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO payment_allocations (company_id, payment_id, document_id, amount) VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000e8', '00000000-0000-0000-0000-0000000000d7', 50);
  IF (SELECT amount_due FROM documents WHERE id = '00000000-0000-0000-0000-0000000000d7') <> 50 THEN
    RAISE EXCEPTION 'FAIL T50e: the credit note did not show 50.00 left after a refund of 50.00';
  END IF;

  -- The unused 50.00 of payment e4: 60.00 is too much, 30.00 is fine, and 20.00 is then left.
  BEGIN
    INSERT INTO payments (company_id, direction, kind, contact_id, account_id, payment_date, method, currency, amount, refunds_payment_id) VALUES
      (app_company_id(), 'out', 'refund', '00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'cash', 'ETB', 60, '00000000-0000-0000-0000-0000000000e4');
    RAISE EXCEPTION 'FAIL T50f: a refund gave back more than the payment still held';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO payments (company_id, direction, kind, contact_id, account_id, payment_date, method, currency, amount, refunds_payment_id) VALUES
    (app_company_id(), 'out', 'refund', '00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'cash', 'ETB', 30, '00000000-0000-0000-0000-0000000000e4');
  BEGIN
    INSERT INTO payments (company_id, direction, kind, contact_id, account_id, payment_date, method, currency, amount, refunds_payment_id) VALUES
      (app_company_id(), 'out', 'refund', '00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'cash', 'ETB', 20.01, '00000000-0000-0000-0000-0000000000e4');
    RAISE EXCEPTION 'FAIL T50g: after a refund of 30.00, more than the 20.00 still unused was refunded';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO payments (company_id, direction, kind, contact_id, account_id, payment_date, method, currency, amount, refunds_payment_id) VALUES
    (app_company_id(), 'out', 'refund', '00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'cash', 'ETB', 20, '00000000-0000-0000-0000-0000000000e4');
  BEGIN
    INSERT INTO payments (company_id, direction, kind, contact_id, account_id, payment_date, method, currency, amount, refunds_payment_id) VALUES
      (app_company_id(), 'in', 'payment', '00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'cash', 'ETB', 5, '00000000-0000-0000-0000-0000000000e4');
    RAISE EXCEPTION 'FAIL T50h: a payment that is not a refund named a payment it refunds';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS T50 refunds go to the right side, settle only credits, withhold nothing and never give back more than is held';
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000c', false) \gset ignore_

-- T51: stock is costed by the database at weighted average, never goes below zero, moves only stock items of the
-- company, and the balances are written only by the trigger (024).
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', false) \gset ignore_
DO $$ DECLARE m record; b record; BEGIN
  INSERT INTO items (id, company_id, sku, name, type) VALUES
    ('00000000-0000-0000-0000-0000000000b2', app_company_id(), 'GC-SID-1K', 'Green coffee, Sidama (kg)', 'inventory'),
    ('00000000-0000-0000-0000-0000000000b3', app_company_id(), 'SRV-ROAST', 'Roasting service', 'service');
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost) VALUES
      (app_company_id(), '00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000a1', '2027-06-30', 'adjustment', 1, 10);
    RAISE EXCEPTION 'FAIL T51a: a service had a stock move';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost) VALUES
      (app_company_id(), '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a1', '2027-06-30', 'sale', -1, 0);
    RAISE EXCEPTION 'FAIL T51b: stock went below zero';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- 10 at 100.00 and 5 at 130.00: 15 on hand worth 1,650.00, an average of 110.00.
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost) VALUES
    (app_company_id(), '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a1', '2027-06-01', 'purchase', 10, 100),
    (app_company_id(), '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a1', '2027-06-02', 'purchase', 5, 130);
  -- 4 out at whatever unit cost the caller says: the database takes the average.
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost) VALUES
    (app_company_id(), '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a1', '2027-06-03', 'sale', -4, 1)
    RETURNING amount, unit_cost INTO m;
  IF (m.amount, m.unit_cost) <> (-440.00::numeric(20,2), 110.000000::numeric(20,6)) THEN
    RAISE EXCEPTION 'FAIL T51c: 4 out were not costed at the average of 110.00 (got %, %)', m.amount, m.unit_cost;
  END IF;
  -- The last 11 take all that is left, so nothing is left behind by rounding.
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost) VALUES
    (app_company_id(), '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a1', '2027-06-04', 'sale', -11, 0)
    RETURNING amount INTO m;
  SELECT quantity, value INTO b FROM stock_balances WHERE item_id = '00000000-0000-0000-0000-0000000000b2';
  IF m.amount <> -1210 OR (b.quantity, b.value) <> (0::numeric(18,2), 0::numeric(20,2)) THEN
    RAISE EXCEPTION 'FAIL T51d: emptying the warehouse did not take all its value (got %, balance %, %)', m.amount, b.quantity, b.value;
  END IF;

  BEGIN
    UPDATE stock_balances SET quantity = 1000;
    RAISE EXCEPTION 'FAIL T51e: the application role changed a stock balance';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost) VALUES
      (app_company_id(), '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b9', '2027-06-30', 'purchase', 1, 10);
    RAISE EXCEPTION 'FAIL T51f: stock moved into a warehouse that is not the company''s';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  RAISE NOTICE 'PASS T51 stock is costed at weighted average by the database, never goes below zero, and moves only the company''s stock items';
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000c', false) \gset ignore_

-- T52: a document's warehouse, a line's item and a stock move's document all stay within the company (025).
-- Company B's warehouse is created as company B first.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', false) \gset ignore_
INSERT INTO warehouses (id, company_id, name) VALUES ('00000000-0000-0000-0000-0000000000b9', '00000000-0000-0000-0000-00000000000b', 'B store');
INSERT INTO items (id, company_id, name, type) VALUES ('00000000-0000-0000-0000-0000000000b8', '00000000-0000-0000-0000-00000000000b', 'B item', 'inventory');
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', false) \gset ignore_
DO $$ BEGIN
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, warehouse_id) VALUES
      (app_company_id(), 'invoice', '00000000-0000-0000-0000-0000000000c1', '2027-06-30', 'ETB', '00000000-0000-0000-0000-0000000000b9');
    RAISE EXCEPTION 'FAIL T52a: an invoice named another company''s warehouse';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, warehouse_id) VALUES
    ('00000000-0000-0000-0000-0000000000dd', app_company_id(), 'invoice', '00000000-0000-0000-0000-0000000000c1', '2027-06-30', 'ETB', '00000000-0000-0000-0000-0000000000a1');
  BEGIN
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id) VALUES
      (app_company_id(), '00000000-0000-0000-0000-0000000000dd', 1, 'x', 1, 1, '00000000-0000-0000-0000-000000000a40', 1, '00000000-0000-0000-0000-0000000000b8');
    RAISE EXCEPTION 'FAIL T52b: a line named another company''s item';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id) VALUES
      (app_company_id(), '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', '2027-06-30', 'purchase', 1, 1, '00000000-0000-0000-0000-0000000000d9');
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id) VALUES
      (app_company_id(), '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', '2027-06-30', 'purchase', 1, 1, '00000000-0000-0000-0000-00000000ffff');
    RAISE EXCEPTION 'FAIL T52c: a stock move named a document that is not the company''s';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS T52 warehouses, items and stock moves on documents stay within the company';
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000c', false) \gset ignore_

-- T53: an account with entries keeps its type, kind and currency; bank details are an object (026). Uses bank account
-- a10 of company A, which has entries since T13.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', false) \gset ignore_
DO $$ BEGIN
  BEGIN
    UPDATE accounts SET currency = 'USD' WHERE id = '00000000-0000-0000-0000-000000000a10';
    RAISE EXCEPTION 'FAIL T53a: an account with entries changed its currency';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE accounts SET type = 'expense', subtype = NULL WHERE id = '00000000-0000-0000-0000-000000000a10';
    RAISE EXCEPTION 'FAIL T53b: an account with entries changed its type';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE accounts SET bank_details = '[]' WHERE id = '00000000-0000-0000-0000-000000000a10';
    RAISE EXCEPTION 'FAIL T53c: bank details were not an object';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE accounts SET name = 'Bank (CBE Bole)', bank_details = '{"bank_name": "Commercial Bank of Ethiopia", "account_number": "1000123456789"}'
   WHERE id = '00000000-0000-0000-0000-000000000a10';
  INSERT INTO accounts (id, company_id, code, name, type, subtype) VALUES ('00000000-0000-0000-0000-000000000a53', app_company_id(), '1199', 'New wallet', 'asset', 'mobile_money');
  UPDATE accounts SET currency = 'USD' WHERE id = '00000000-0000-0000-0000-000000000a53';   -- no entries yet: still free
  RAISE NOTICE 'PASS T53 an account with entries keeps its type, kind and currency';
END $$;
-- T54: imported statement lines (027). What the bank said stays; a line is explained by one journal line on the same
-- account for the same amount; excluded lines say why; nothing is deleted. Uses a10 of company A and the T48 expense
-- entry e480, whose line 2 takes 250.00 out of a10.
DO $$ DECLARE jl uuid; other uuid; BEGIN
  SELECT id INTO jl FROM journal_lines WHERE journal_entry_id = '00000000-0000-0000-0000-00000000e480' AND line_no = 2;
  SELECT id INTO other FROM journal_lines WHERE journal_entry_id = '00000000-0000-0000-0000-00000000e480' AND line_no = 1;
  INSERT INTO bank_transactions (id, company_id, account_id, posted_on, description, amount, source, external_id, reference) VALUES
    ('00000000-0000-0000-0000-00000000b541', app_company_id(), '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'POS PURCHASE', -250, 'statement', 'FT27181', 'FT27181'),
    ('00000000-0000-0000-0000-00000000b542', app_company_id(), '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'SERVICE CHARGE', -12.5, 'statement', 'FT27182', NULL);
  BEGIN
    INSERT INTO bank_transactions (company_id, account_id, posted_on, description, amount, source) VALUES
      (app_company_id(), '00000000-0000-0000-0000-000000000a40', '2027-06-30', 'x', 1, 'statement');
    RAISE EXCEPTION 'FAIL T54a: a statement line was put on an income account';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO bank_transactions (company_id, account_id, posted_on, description, amount, source) VALUES
      (app_company_id(), '00000000-0000-0000-0000-000000000b11', '2027-06-30', 'x', 1, 'statement');
    RAISE EXCEPTION 'FAIL T54b: a statement line was put on another company''s account';
  EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE bank_transactions SET amount = -251 WHERE id = '00000000-0000-0000-0000-00000000b541';
    RAISE EXCEPTION 'FAIL T54c: what the bank said was changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE bank_transactions SET status = 'matched' WHERE id = '00000000-0000-0000-0000-00000000b541';
    RAISE EXCEPTION 'FAIL T54d: a line was matched to nothing';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE bank_transactions SET status = 'matched', journal_line_id = jl WHERE id = '00000000-0000-0000-0000-00000000b542';
    RAISE EXCEPTION 'FAIL T54e: a line was matched to an entry for another amount';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE bank_transactions SET status = 'matched', journal_line_id = other WHERE id = '00000000-0000-0000-0000-00000000b541';
    RAISE EXCEPTION 'FAIL T54f: a line was matched to an entry on another account';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE bank_transactions SET status = 'excluded' WHERE id = '00000000-0000-0000-0000-00000000b542';
    RAISE EXCEPTION 'FAIL T54g: a line was excluded without a reason';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE bank_transactions SET status = 'matched', journal_line_id = jl WHERE id = '00000000-0000-0000-0000-00000000b541';
  BEGIN
    UPDATE bank_transactions SET status = 'categorised', journal_line_id = jl WHERE id = '00000000-0000-0000-0000-00000000b541';
    RAISE EXCEPTION 'FAIL T54h: a matched line changed how it is explained without an undo';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO bank_transactions (company_id, account_id, posted_on, description, amount, source, status, journal_line_id) VALUES
      (app_company_id(), '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'POS PURCHASE again', -250, 'statement', 'matched', jl);
    RAISE EXCEPTION 'FAIL T54i: one entry explained two statement lines';
  EXCEPTION WHEN check_violation OR unique_violation THEN NULL; END;
  BEGIN
    INSERT INTO bank_transactions (company_id, account_id, posted_on, description, amount, source, external_id) VALUES
      (app_company_id(), '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'POS PURCHASE', -250, 'statement', 'FT27181');
    RAISE EXCEPTION 'FAIL T54j: the same bank reference was imported twice';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  UPDATE bank_transactions SET status = 'imported', journal_line_id = NULL WHERE id = '00000000-0000-0000-0000-00000000b541';
  UPDATE bank_transactions SET status = 'excluded', note = 'Duplicate of the card statement' WHERE id = '00000000-0000-0000-0000-00000000b542';
  BEGIN
    DELETE FROM bank_transactions WHERE id = '00000000-0000-0000-0000-00000000b542';
    RAISE EXCEPTION 'FAIL T54k: a statement line was deleted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T54 statement lines keep what the bank said and are explained by one entry on the same account for the same amount';
END $$;
-- T55: reconciliation (028). Starts where the last one ended, finishes only at a zero difference, locks the period,
-- never changes once completed, is undone latest first and only with a reason, and moves its statement lines with it.
-- Uses a new wallet a55 of company A with three entries: 1,000.00 in (1 Jun), 300.00 out (10 Jun), 50.00 in (25 Jun).
DO $$ DECLARE l_in uuid; l_out uuid; l_late uuid; l_sales uuid; n int; st text; BEGIN
  INSERT INTO accounts (id, company_id, code, name, type, subtype) VALUES ('00000000-0000-0000-0000-000000000a55', app_company_id(), '1155', 'Recon wallet', 'asset', 'mobile_money');
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES
    ('00000000-0000-0000-0000-00000000e551', app_company_id(), 9551, '2027-06-01', 'ETB', 'test'),
    ('00000000-0000-0000-0000-00000000e552', app_company_id(), 9552, '2027-06-10', 'ETB', 'test'),
    ('00000000-0000-0000-0000-00000000e553', app_company_id(), 9553, '2027-06-25', 'ETB', 'test');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e551', 1, '00000000-0000-0000-0000-000000000a55', 1000, 0, 1000),
    (app_company_id(), '00000000-0000-0000-0000-00000000e551', 2, '00000000-0000-0000-0000-000000000a40', 0, 1000, -1000),
    (app_company_id(), '00000000-0000-0000-0000-00000000e552', 1, '00000000-0000-0000-0000-000000000a40', 300, 0, 300),
    (app_company_id(), '00000000-0000-0000-0000-00000000e552', 2, '00000000-0000-0000-0000-000000000a55', 0, 300, -300),
    (app_company_id(), '00000000-0000-0000-0000-00000000e553', 1, '00000000-0000-0000-0000-000000000a55', 50, 0, 50),
    (app_company_id(), '00000000-0000-0000-0000-00000000e553', 2, '00000000-0000-0000-0000-000000000a40', 0, 50, -50);
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  SELECT id INTO l_in FROM journal_lines WHERE journal_entry_id = '00000000-0000-0000-0000-00000000e551' AND line_no = 1;
  SELECT id INTO l_sales FROM journal_lines WHERE journal_entry_id = '00000000-0000-0000-0000-00000000e551' AND line_no = 2;
  SELECT id INTO l_out FROM journal_lines WHERE journal_entry_id = '00000000-0000-0000-0000-00000000e552' AND line_no = 2;
  SELECT id INTO l_late FROM journal_lines WHERE journal_entry_id = '00000000-0000-0000-0000-00000000e553' AND line_no = 1;
  INSERT INTO bank_transactions (id, company_id, account_id, posted_on, description, amount, source) VALUES
    ('00000000-0000-0000-0000-00000000b551', app_company_id(), '00000000-0000-0000-0000-000000000a55', '2027-06-01', 'Deposit', 1000, 'statement');
  UPDATE bank_transactions SET status = 'matched', journal_line_id = l_in WHERE id = '00000000-0000-0000-0000-00000000b551';

  BEGIN
    INSERT INTO reconciliations (company_id, account_id, statement_date, opening_balance, ending_balance) VALUES
      (app_company_id(), '00000000-0000-0000-0000-000000000a40', '2027-06-20', 0, 700);
    RAISE EXCEPTION 'FAIL T55a: an income account was reconciled';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO reconciliations (company_id, account_id, statement_date, opening_balance, ending_balance) VALUES
      (app_company_id(), '00000000-0000-0000-0000-000000000a55', '2027-06-20', 5, 700);
    RAISE EXCEPTION 'FAIL T55b: the first reconciliation did not start from zero';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO reconciliations (id, company_id, account_id, statement_date, opening_balance, ending_balance) VALUES
    ('00000000-0000-0000-0000-00000000c551', app_company_id(), '00000000-0000-0000-0000-000000000a55', '2027-06-20', 0, 700);
  BEGIN
    INSERT INTO reconciliations (company_id, account_id, statement_date, opening_balance, ending_balance) VALUES
      (app_company_id(), '00000000-0000-0000-0000-000000000a55', '2027-06-30', 0, 750);
    RAISE EXCEPTION 'FAIL T55c: two reconciliations of one account were in progress';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    INSERT INTO reconciliation_lines (company_id, reconciliation_id, journal_line_id) VALUES (app_company_id(), '00000000-0000-0000-0000-00000000c551', l_late);
    RAISE EXCEPTION 'FAIL T55d: an entry dated after the statement was ticked';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO reconciliation_lines (company_id, reconciliation_id, journal_line_id) VALUES (app_company_id(), '00000000-0000-0000-0000-00000000c551', l_sales);
    RAISE EXCEPTION 'FAIL T55e: an entry on another account was ticked';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO reconciliation_lines (company_id, reconciliation_id, journal_line_id) VALUES (app_company_id(), '00000000-0000-0000-0000-00000000c551', l_in);
  BEGIN
    UPDATE reconciliations SET status = 'completed', report = '{}', completed_at = now() WHERE id = '00000000-0000-0000-0000-00000000c551';
    RAISE EXCEPTION 'FAIL T55f: a reconciliation finished with a difference';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO reconciliation_lines (company_id, reconciliation_id, journal_line_id) VALUES (app_company_id(), '00000000-0000-0000-0000-00000000c551', l_out);
  UPDATE reconciliations SET status = 'completed', report = '{"cleared": 2}', completed_at = now() WHERE id = '00000000-0000-0000-0000-00000000c551';
  SELECT status INTO st FROM bank_transactions WHERE id = '00000000-0000-0000-0000-00000000b551';
  IF st <> 'reconciled' THEN RAISE EXCEPTION 'FAIL T55g: the statement line was left %', st; END IF;

  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES ('00000000-0000-0000-0000-00000000e554', app_company_id(), 9554, '2027-06-15', 'ETB', 'test');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
      (app_company_id(), '00000000-0000-0000-0000-00000000e554', 1, '00000000-0000-0000-0000-000000000a55', 5, 0, 5),
      (app_company_id(), '00000000-0000-0000-0000-00000000e554', 2, '00000000-0000-0000-0000-000000000a40', 0, 5, -5);
    RAISE EXCEPTION 'FAIL T55h: an entry was posted into the reconciled period';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%reconciled through%' THEN RAISE EXCEPTION 'FAIL T55h: refused for another reason: %', SQLERRM; END IF;
  END;
  BEGIN
    UPDATE reconciliations SET ending_balance = 701 WHERE id = '00000000-0000-0000-0000-00000000c551';
    RAISE EXCEPTION 'FAIL T55i: a completed reconciliation changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    DELETE FROM reconciliation_lines WHERE reconciliation_id = '00000000-0000-0000-0000-00000000c551';
    RAISE EXCEPTION 'FAIL T55j: a completed reconciliation lost its entries';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    DELETE FROM reconciliations WHERE id = '00000000-0000-0000-0000-00000000c551';
    RAISE EXCEPTION 'FAIL T55k: a completed reconciliation was deleted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO reconciliations (company_id, account_id, statement_date, opening_balance, ending_balance) VALUES
      (app_company_id(), '00000000-0000-0000-0000-000000000a55', '2027-06-30', 0, 750);
    RAISE EXCEPTION 'FAIL T55l: the next reconciliation did not start from the last ending balance';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO reconciliations (company_id, account_id, statement_date, opening_balance, ending_balance) VALUES
      (app_company_id(), '00000000-0000-0000-0000-000000000a55', '2027-06-20', 700, 700);
    RAISE EXCEPTION 'FAIL T55m: a reconciliation ended on the date already reconciled';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE reconciliations SET status = 'undone', undone_at = now() WHERE id = '00000000-0000-0000-0000-00000000c551';
    RAISE EXCEPTION 'FAIL T55n: a reconciliation was undone without a reason';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- The next month, then undo: the later one first.
  INSERT INTO reconciliations (id, company_id, account_id, statement_date, opening_balance, ending_balance) VALUES
    ('00000000-0000-0000-0000-00000000c552', app_company_id(), '00000000-0000-0000-0000-000000000a55', '2027-06-30', 700, 750);
  INSERT INTO reconciliation_lines (company_id, reconciliation_id, journal_line_id) VALUES (app_company_id(), '00000000-0000-0000-0000-00000000c552', l_late);
  UPDATE reconciliations SET status = 'completed', report = '{"cleared": 1}', completed_at = now() WHERE id = '00000000-0000-0000-0000-00000000c552';
  BEGIN
    UPDATE reconciliations SET status = 'undone', undone_at = now(), undo_reason = 'Wrong statement' WHERE id = '00000000-0000-0000-0000-00000000c551';
    RAISE EXCEPTION 'FAIL T55o: an earlier reconciliation was undone before a later one';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE reconciliations SET status = 'undone', undone_at = now(), undo_reason = 'Bank sent a corrected statement' WHERE id = '00000000-0000-0000-0000-00000000c552';
  UPDATE reconciliations SET status = 'undone', undone_at = now(), undo_reason = 'Wrong statement' WHERE id = '00000000-0000-0000-0000-00000000c551';
  SELECT count(*) INTO n FROM reconciliation_lines WHERE reconciliation_id IN ('00000000-0000-0000-0000-00000000c551', '00000000-0000-0000-0000-00000000c552');
  SELECT status INTO st FROM bank_transactions WHERE id = '00000000-0000-0000-0000-00000000b551';
  IF n <> 0 OR st <> 'matched' THEN RAISE EXCEPTION 'FAIL T55p: undoing left % cleared entries and the statement line %', n, st; END IF;

  -- A draft is discarded with its ticks; the period is open again.
  INSERT INTO reconciliations (id, company_id, account_id, statement_date, opening_balance, ending_balance) VALUES
    ('00000000-0000-0000-0000-00000000c553', app_company_id(), '00000000-0000-0000-0000-000000000a55', '2027-06-20', 0, 700);
  INSERT INTO reconciliation_lines (company_id, reconciliation_id, journal_line_id) VALUES (app_company_id(), '00000000-0000-0000-0000-00000000c553', l_in);
  DELETE FROM reconciliations WHERE id = '00000000-0000-0000-0000-00000000c553';
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES ('00000000-0000-0000-0000-00000000e555', app_company_id(), 9555, '2027-06-15', 'ETB', 'test');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e555', 1, '00000000-0000-0000-0000-000000000a55', 5, 0, 5),
    (app_company_id(), '00000000-0000-0000-0000-00000000e555', 2, '00000000-0000-0000-0000-000000000a40', 0, 5, -5);
  SET CONSTRAINTS ALL IMMEDIATE;
  RAISE NOTICE 'PASS T55 reconciliations finish at zero difference, lock the period, never change and are undone latest first with a reason';
END $$;
-- T56: cheques (029). Only cheques carry a number; a cheque written has one, used once per bank account; only a cheque
-- received bounces, and not before it was received. Uses bank a10, customer c1 and supplier c8 of company A.
DO $$ BEGIN
  BEGIN
    INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, currency, amount) VALUES
      (app_company_id(), 'out', '00000000-0000-0000-0000-0000000000c8', '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'cheque', 'ETB', 10);
    RAISE EXCEPTION 'FAIL T56a: a cheque was written without a number';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO payments (id, company_id, direction, contact_id, account_id, payment_date, method, currency, amount, cheque_number) VALUES
    ('00000000-0000-0000-0000-0000000005e1', app_company_id(), 'out', '00000000-0000-0000-0000-0000000000c8', '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'cheque', 'ETB', 10, '000101');
  BEGIN
    INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, currency, amount, cheque_number) VALUES
      (app_company_id(), 'out', '00000000-0000-0000-0000-0000000000c8', '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'cheque', 'ETB', 20, '000101');
    RAISE EXCEPTION 'FAIL T56b: one cheque number was used twice on one account';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, currency, amount, cheque_number) VALUES
      (app_company_id(), 'out', '00000000-0000-0000-0000-0000000000c8', '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'bank_transfer', 'ETB', 20, '000102');
    RAISE EXCEPTION 'FAIL T56c: a bank transfer carried a cheque number';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE payments SET status = 'reversed', bounced_on = '2027-06-30' WHERE id = '00000000-0000-0000-0000-0000000005e1';
    RAISE EXCEPTION 'FAIL T56d: a cheque the company wrote bounced';
  EXCEPTION WHEN check_violation THEN NULL; END;

  INSERT INTO payments (id, company_id, direction, contact_id, account_id, payment_date, method, currency, amount, cheque_number) VALUES
    ('00000000-0000-0000-0000-0000000005e2', app_company_id(), 'in', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000a10', '2027-06-30', 'cheque', 'ETB', 30, 'CQ-55');
  BEGIN
    UPDATE payments SET bounced_on = '2027-06-30' WHERE id = '00000000-0000-0000-0000-0000000005e2';
    RAISE EXCEPTION 'FAIL T56e: a cheque bounced and its payment still stands';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE payments SET status = 'reversed', bounced_on = '2027-06-29' WHERE id = '00000000-0000-0000-0000-0000000005e2';
    RAISE EXCEPTION 'FAIL T56f: a cheque bounced before it was received';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE payments SET status = 'reversed', bounced_on = '2027-06-30' WHERE id = '00000000-0000-0000-0000-0000000005e2';
  BEGIN
    UPDATE payments SET bounced_on = '2027-07-01' WHERE id = '00000000-0000-0000-0000-0000000005e2';
    RAISE EXCEPTION 'FAIL T56g: the day a cheque bounced was changed afterwards';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS T56 cheques carry their numbers once per account and only cheques received bounce';
END $$;
-- T57: petty cash (030). Only cash accounts keep a float; a count says who counted, leaves the books holding what was
-- counted (a difference posted first), and never changes. Uses a new petty cash account a57 of company A: 500.00 put in
-- on 1 Jun 2027, and a 20.00 shortage posted on 3 Jun.
DO $$ BEGIN
  INSERT INTO accounts (id, company_id, code, name, type, subtype) VALUES ('00000000-0000-0000-0000-000000000a57', app_company_id(), '1057', 'Petty cash T57', 'asset', 'cash');
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES
    ('00000000-0000-0000-0000-00000000e571', app_company_id(), 9571, '2027-06-01', 'ETB', 'test'),
    ('00000000-0000-0000-0000-00000000e572', app_company_id(), 9572, '2027-06-03', 'ETB', 'test');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e571', 1, '00000000-0000-0000-0000-000000000a57', 500, 0, 500),
    (app_company_id(), '00000000-0000-0000-0000-00000000e571', 2, '00000000-0000-0000-0000-000000000a40', 0, 500, -500),
    (app_company_id(), '00000000-0000-0000-0000-00000000e572', 1, '00000000-0000-0000-0000-000000000a40', 20, 0, 20),
    (app_company_id(), '00000000-0000-0000-0000-00000000e572', 2, '00000000-0000-0000-0000-000000000a57', 0, 20, -20);
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;

  BEGIN
    UPDATE accounts SET float_amount = 1000 WHERE id = '00000000-0000-0000-0000-000000000a10';
    RAISE EXCEPTION 'FAIL T57a: a bank account kept a float';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE accounts SET float_amount = 0 WHERE id = '00000000-0000-0000-0000-000000000a57';
    RAISE EXCEPTION 'FAIL T57b: a float of nothing was kept';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE accounts SET float_amount = 500 WHERE id = '00000000-0000-0000-0000-000000000a57';

  -- 2 Jun: 500.00 counted, as the books say.
  INSERT INTO cash_counts (company_id, account_id, counted_on, counted_by_name, counted, book_balance, difference) VALUES
    (app_company_id(), '00000000-0000-0000-0000-000000000a57', '2027-06-02', 'Meron Alemu', 500, 500, 0);
  BEGIN
    INSERT INTO cash_counts (company_id, account_id, counted_on, counted_by_name, counted, book_balance, difference) VALUES
      (app_company_id(), '00000000-0000-0000-0000-000000000a57', '2027-06-02', 'Meron Alemu', 480, 500, -20);
    RAISE EXCEPTION 'FAIL T57c: a shortage was counted and nothing posted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO cash_counts (company_id, account_id, counted_on, counted_by_name, counted, book_balance, difference) VALUES
      (app_company_id(), '00000000-0000-0000-0000-000000000a57', '2027-06-02', 'Meron Alemu', 490, 500, 0);
    RAISE EXCEPTION 'FAIL T57d: a count disagreed with its own difference';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO cash_counts (company_id, account_id, counted_on, counted_by_name, counted, book_balance, difference) VALUES
      (app_company_id(), '00000000-0000-0000-0000-000000000a57', '2027-06-02', ' ', 500, 500, 0);
    RAISE EXCEPTION 'FAIL T57e: a count did not say who counted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO cash_counts (company_id, account_id, counted_on, counted_by_name, counted, book_balance, difference) VALUES
      (app_company_id(), '00000000-0000-0000-0000-000000000a10', '2027-06-02', 'Meron Alemu', 1, 1, 0);
    RAISE EXCEPTION 'FAIL T57f: cash was counted in a bank account';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- 3 Jun: 480.00 counted; the 20.00 shortage posted that day; the books hold 480.00.
  BEGIN
    INSERT INTO cash_counts (company_id, account_id, counted_on, counted_by_name, counted, book_balance, difference, journal_entry_id) VALUES
      (app_company_id(), '00000000-0000-0000-0000-000000000a57', '2027-06-03', 'Meron Alemu', 470, 490, -20, '00000000-0000-0000-0000-00000000e572');
    RAISE EXCEPTION 'FAIL T57g: after a count the books did not hold what was counted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO cash_counts (company_id, account_id, counted_on, counted_by_name, counted, book_balance, difference, journal_entry_id) VALUES
      (app_company_id(), '00000000-0000-0000-0000-000000000a57', '2027-06-03', 'Meron Alemu', 480, 500, -20, '00000000-0000-0000-0000-00000000e571');
    RAISE EXCEPTION 'FAIL T57h: a count named an entry that is not its difference';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO cash_counts (id, company_id, account_id, counted_on, counted_by_name, denominations, counted, book_balance, difference, journal_entry_id) VALUES
    ('00000000-0000-0000-0000-0000000005c7', app_company_id(), '00000000-0000-0000-0000-000000000a57', '2027-06-03', 'Meron Alemu', '{"200": 2, "50": 1, "10": 3}',
     480, 500, -20, '00000000-0000-0000-0000-00000000e572');
  BEGIN
    UPDATE cash_counts SET counted_by_name = 'Someone else' WHERE id = '00000000-0000-0000-0000-0000000005c7';
    RAISE EXCEPTION 'FAIL T57i: a cash count was changed';
  EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM cash_counts WHERE id = '00000000-0000-0000-0000-0000000005c7';
    RAISE EXCEPTION 'FAIL T57j: a cash count was removed';
  EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T57 floats are for cash, and a cash count says who counted and leaves the books holding what was counted';
END $$;
-- T58: the chart of accounts (031). System accounts keep their key and stay active; an account is archived only when it
-- holds nothing and nothing active sits under it; sub-accounts share their parent's type, never loop, and go at most four
-- levels deep; codes are plain; accounts are never deleted. Uses a11 (receivable, a system account), a10 (the bank, with
-- entries) and new income accounts a58..a5c of company A.
DO $$ BEGIN
  BEGIN
    UPDATE accounts SET system_key = 'something_else' WHERE id = '00000000-0000-0000-0000-000000000a11';
    RAISE EXCEPTION 'FAIL T58a: a system account lost its key';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE accounts SET is_active = false WHERE id = '00000000-0000-0000-0000-000000000a11';
    RAISE EXCEPTION 'FAIL T58b: a system account was archived';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE accounts SET is_active = false WHERE id = '00000000-0000-0000-0000-000000000a10';
    RAISE EXCEPTION 'FAIL T58c: an account holding money was archived';
  EXCEPTION WHEN check_violation THEN NULL; END;

  INSERT INTO accounts (id, company_id, code, name, type) VALUES
    ('00000000-0000-0000-0000-000000000a58', app_company_id(), '4580', 'Other sales', 'income');
  INSERT INTO accounts (id, company_id, code, name, type, parent_id) VALUES
    ('00000000-0000-0000-0000-000000000a59', app_company_id(), '4581', 'Sales of samples', 'income', '00000000-0000-0000-0000-000000000a58'),
    ('00000000-0000-0000-0000-000000000a5a', app_company_id(), '4582', 'Sample packs', 'income', '00000000-0000-0000-0000-000000000a59'),
    ('00000000-0000-0000-0000-000000000a5b', app_company_id(), '4583', 'Sample packs, 250 g', 'income', '00000000-0000-0000-0000-000000000a5a');
  BEGIN
    INSERT INTO accounts (company_id, code, name, type, parent_id) VALUES (app_company_id(), '4584', 'Too deep', 'income', '00000000-0000-0000-0000-000000000a5b');
    RAISE EXCEPTION 'FAIL T58d: an account went five levels deep';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO accounts (company_id, code, name, type, parent_id) VALUES (app_company_id(), '1590', 'Asset under income', 'asset', '00000000-0000-0000-0000-000000000a58');
    RAISE EXCEPTION 'FAIL T58e: a sub-account sat under an account of another type';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO accounts (company_id, code, name, type, parent_id) VALUES (app_company_id(), '4590', 'Under B', 'income', '00000000-0000-0000-0000-000000000b11');
    RAISE EXCEPTION 'FAIL T58f: a sub-account sat under another company''s account';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE accounts SET parent_id = '00000000-0000-0000-0000-000000000a5a' WHERE id = '00000000-0000-0000-0000-000000000a58';
    RAISE EXCEPTION 'FAIL T58g: an account sat under its own sub-account';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE accounts SET is_active = false WHERE id = '00000000-0000-0000-0000-000000000a58';
    RAISE EXCEPTION 'FAIL T58h: an account was archived with active sub-accounts';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE accounts SET type = 'expense' WHERE id = '00000000-0000-0000-0000-000000000a58';
    RAISE EXCEPTION 'FAIL T58i: an account changed type away from its sub-accounts';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO accounts (company_id, code, name, type) VALUES (app_company_id(), 'bad code!', 'Bad', 'income');
    RAISE EXCEPTION 'FAIL T58j: an account got a code with spaces and marks';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    DELETE FROM accounts WHERE id = '00000000-0000-0000-0000-000000000a5b';
    RAISE EXCEPTION 'FAIL T58k: an account was deleted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- Archived from the bottom up, when empty: allowed.
  UPDATE accounts SET is_active = false WHERE id = '00000000-0000-0000-0000-000000000a5b';
  UPDATE accounts SET is_active = false WHERE id = '00000000-0000-0000-0000-000000000a5a';
  RAISE NOTICE 'PASS T58 the chart keeps system accounts, archives only empty accounts and keeps sub-accounts in one type, no deeper than four levels';
END $$;
-- T59: manual journals (032) never touch accounts kept by their documents; other entries (an invoice) still post to
-- them. Uses receivable a11, sales a40 and bank a10 of company A.
DO $$ BEGIN
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES ('00000000-0000-0000-0000-00000000e591', app_company_id(), 9591, '2027-06-30', 'ETB', 'manual');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
      (app_company_id(), '00000000-0000-0000-0000-00000000e591', 1, '00000000-0000-0000-0000-000000000a11', 100, 0, 100),
      (app_company_id(), '00000000-0000-0000-0000-00000000e591', 2, '00000000-0000-0000-0000-000000000a40', 0, 100, -100);
    RAISE EXCEPTION 'FAIL T59a: a manual journal posted to the receivables';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES
    ('00000000-0000-0000-0000-00000000e592', app_company_id(), 9592, '2027-06-30', 'ETB', 'invoice'),
    ('00000000-0000-0000-0000-00000000e593', app_company_id(), 9593, '2027-06-30', 'ETB', 'manual');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e592', 1, '00000000-0000-0000-0000-000000000a11', 100, 0, 100),
    (app_company_id(), '00000000-0000-0000-0000-00000000e592', 2, '00000000-0000-0000-0000-000000000a40', 0, 100, -100),
    (app_company_id(), '00000000-0000-0000-0000-00000000e593', 1, '00000000-0000-0000-0000-000000000a10', 100, 0, 100),
    (app_company_id(), '00000000-0000-0000-0000-00000000e593', 2, '00000000-0000-0000-0000-000000000a40', 0, 100, -100);
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  RAISE NOTICE 'PASS T59 manual journals leave the accounts kept by documents alone';
END $$;
-- T60: journals waiting for approval (033). Asked by the person signed in, decided once by someone else (or withdrawn
-- by the asker), an approval names the manual journal it posted, and what was asked never changes. Hana (f1) asks;
-- Other (f2) decides.
DO $$ DECLARE lines jsonb := '[{"account_id": "x", "debit": "900"}, {"account_id": "y", "credit": "900"}]'; BEGIN
  PERFORM set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false);
  BEGIN
    INSERT INTO journal_requests (company_id, entry_date, memo, lines, total, requested_by) VALUES
      (app_company_id(), '2027-06-30', 'Asked for someone else', lines, 900, '00000000-0000-0000-0000-0000000000f2');
    RAISE EXCEPTION 'FAIL T60a: a request was made in someone else''s name';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO journal_requests (company_id, entry_date, memo, lines, total, requested_by, status) VALUES
      (app_company_id(), '2027-06-30', 'Already approved', lines, 900, '00000000-0000-0000-0000-0000000000f1', 'approved');
    RAISE EXCEPTION 'FAIL T60b: a request started approved';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO journal_requests (id, company_id, entry_date, memo, lines, total, requested_by) VALUES
    ('00000000-0000-0000-0000-0000000006a1', app_company_id(), '2027-06-30', 'Year-end accrual', lines, 900, '00000000-0000-0000-0000-0000000000f1'),
    ('00000000-0000-0000-0000-0000000006a2', app_company_id(), '2027-06-30', 'Changed my mind', lines, 900, '00000000-0000-0000-0000-0000000000f1'),
    ('00000000-0000-0000-0000-0000000006a3', app_company_id(), '2027-06-30', 'Bonus provision', lines, 900, '00000000-0000-0000-0000-0000000000f1');
  BEGIN
    UPDATE journal_requests SET status = 'rejected', decided_by = app_user_id(), decided_at = now(), decision_note = 'No'
     WHERE id = '00000000-0000-0000-0000-0000000006a1';
    RAISE EXCEPTION 'FAIL T60c: the person who asked decided their own request';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE journal_requests SET status = 'withdrawn', decided_by = app_user_id(), decided_at = now() WHERE id = '00000000-0000-0000-0000-0000000006a2';

  PERFORM set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', false);
  BEGIN
    UPDATE journal_requests SET status = 'withdrawn', decided_by = app_user_id(), decided_at = now() WHERE id = '00000000-0000-0000-0000-0000000006a1';
    RAISE EXCEPTION 'FAIL T60d: someone other than the asker withdrew a request';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE journal_requests SET status = 'rejected', decided_by = app_user_id(), decided_at = now() WHERE id = '00000000-0000-0000-0000-0000000006a1';
    RAISE EXCEPTION 'FAIL T60e: a request was rejected without saying why';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE journal_requests SET status = 'rejected', decided_by = app_user_id(), decided_at = now(), decision_note = 'Accrue it in July instead'
   WHERE id = '00000000-0000-0000-0000-0000000006a1';
  BEGIN
    UPDATE journal_requests SET status = 'approved' WHERE id = '00000000-0000-0000-0000-0000000006a1';
    RAISE EXCEPTION 'FAIL T60f: a decided request was decided again';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE journal_requests SET status = 'approved', decided_by = app_user_id(), decided_at = now(), journal_entry_id = '00000000-0000-0000-0000-00000000e480'
     WHERE id = '00000000-0000-0000-0000-0000000006a3';
    RAISE EXCEPTION 'FAIL T60g: an approval named an entry it did not post';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
    ('00000000-0000-0000-0000-00000000e601', app_company_id(), 9601, '2027-06-30', 'ETB', 'manual', '00000000-0000-0000-0000-0000000006a3');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e601', 1, '00000000-0000-0000-0000-000000000a40', 900, 0, 900),
    (app_company_id(), '00000000-0000-0000-0000-00000000e601', 2, '00000000-0000-0000-0000-000000000a10', 0, 900, -900);
  UPDATE journal_requests SET status = 'approved', decided_by = app_user_id(), decided_at = now(), journal_entry_id = '00000000-0000-0000-0000-00000000e601'
   WHERE id = '00000000-0000-0000-0000-0000000006a3';
  BEGIN
    UPDATE journal_requests SET memo = 'Something else' WHERE id = '00000000-0000-0000-0000-0000000006a3';
    RAISE EXCEPTION 'FAIL T60h: an approved request changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    DELETE FROM journal_requests WHERE id = '00000000-0000-0000-0000-0000000006a1';
    RAISE EXCEPTION 'FAIL T60i: a request was deleted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  PERFORM set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false);
  RAISE NOTICE 'PASS T60 a journal above the limit is asked by one person, decided once by another, and never changes';
END $$;
-- T61: revaluations (034). One per date, made by the person signed in, naming its own revaluation entry of that date
-- and the reversal of it dated after; never changed or deleted. Uses sales a40 and bank a10 of company A (as user f1).
DO $$ BEGIN
  PERFORM set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false);
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
    ('00000000-0000-0000-0000-00000000e611', app_company_id(), 9611, '2027-06-30', 'ETB', 'revaluation', '00000000-0000-0000-0000-0000000006b1'),
    ('00000000-0000-0000-0000-00000000e612', app_company_id(), 9612, '2027-07-01', 'ETB', 'reversal', '00000000-0000-0000-0000-00000000e611'),
    ('00000000-0000-0000-0000-00000000e613', app_company_id(), 9613, '2027-06-30', 'ETB', 'manual', NULL);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e611', 1, '00000000-0000-0000-0000-000000000a10', 40, 0, 0),
    (app_company_id(), '00000000-0000-0000-0000-00000000e611', 2, '00000000-0000-0000-0000-000000000a40', 0, 40, 0),
    (app_company_id(), '00000000-0000-0000-0000-00000000e612', 1, '00000000-0000-0000-0000-000000000a40', 40, 0, 0),
    (app_company_id(), '00000000-0000-0000-0000-00000000e612', 2, '00000000-0000-0000-0000-000000000a10', 0, 40, 0),
    (app_company_id(), '00000000-0000-0000-0000-00000000e613', 1, '00000000-0000-0000-0000-000000000a10', 1, 0, 1),
    (app_company_id(), '00000000-0000-0000-0000-00000000e613', 2, '00000000-0000-0000-0000-000000000a40', 0, 1, -1);
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  BEGIN
    INSERT INTO fx_revaluations (id, company_id, as_of, rates, lines, net, journal_entry_id, reversal_entry_id, created_by) VALUES
      ('00000000-0000-0000-0000-0000000006b1', app_company_id(), '2027-06-30', '{"USD": "155"}', '[]', 40,
       '00000000-0000-0000-0000-00000000e613', '00000000-0000-0000-0000-00000000e612', '00000000-0000-0000-0000-0000000000f1');
    RAISE EXCEPTION 'FAIL T61a: a revaluation named a manual journal as its entry';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO fx_revaluations (id, company_id, as_of, rates, lines, net, journal_entry_id, reversal_entry_id, created_by) VALUES
      ('00000000-0000-0000-0000-0000000006b1', app_company_id(), '2027-06-30', '{"USD": "155"}', '[]', 40,
       '00000000-0000-0000-0000-00000000e611', '00000000-0000-0000-0000-00000000e613', '00000000-0000-0000-0000-0000000000f1');
    RAISE EXCEPTION 'FAIL T61b: a revaluation named something other than its reversal';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO fx_revaluations (id, company_id, as_of, rates, lines, net, journal_entry_id, reversal_entry_id, created_by) VALUES
      ('00000000-0000-0000-0000-0000000006b1', app_company_id(), '2027-06-30', '{"USD": "155"}', '[]', 40,
       '00000000-0000-0000-0000-00000000e611', '00000000-0000-0000-0000-00000000e612', '00000000-0000-0000-0000-0000000000f2');
    RAISE EXCEPTION 'FAIL T61c: a revaluation was made in someone else''s name';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO fx_revaluations (id, company_id, as_of, rates, lines, net, journal_entry_id, reversal_entry_id, created_by) VALUES
    ('00000000-0000-0000-0000-0000000006b1', app_company_id(), '2027-06-30', '{"USD": "155"}', '[]', 40,
     '00000000-0000-0000-0000-00000000e611', '00000000-0000-0000-0000-00000000e612', '00000000-0000-0000-0000-0000000000f1');
  BEGIN
    INSERT INTO fx_revaluations (company_id, as_of, rates, lines, net, journal_entry_id, reversal_entry_id, created_by) VALUES
      (app_company_id(), '2027-06-30', '{}', '[]', 0, '00000000-0000-0000-0000-00000000e611', '00000000-0000-0000-0000-00000000e612', '00000000-0000-0000-0000-0000000000f1');
    RAISE EXCEPTION 'FAIL T61d: a date was revalued twice';
  EXCEPTION WHEN unique_violation OR check_violation THEN NULL; END;
  BEGIN
    UPDATE fx_revaluations SET net = 41 WHERE id = '00000000-0000-0000-0000-0000000006b1';
    RAISE EXCEPTION 'FAIL T61e: a revaluation was changed';
  EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM fx_revaluations WHERE id = '00000000-0000-0000-0000-0000000006b1';
    RAISE EXCEPTION 'FAIL T61f: a revaluation was deleted';
  EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T61 a revaluation is made once a date, names its entry and its reversal, and never changes';
END $$;
-- T62: the year-end close (035). A closing entry belongs to a fiscal year and is dated its last day, one standing per
-- year; a year is closed only with it and with the books locked through its end. Uses a fiscal year 2027-07-01 to
-- 2028-06-30 of company A; the lock date is put back afterwards.
DO $$ DECLARE was date; BEGIN
  SELECT books_closed_until INTO was FROM companies WHERE id = app_company_id();
  INSERT INTO fiscal_years (id, company_id, starts_on, ends_on) VALUES
    ('00000000-0000-0000-0000-0000000006f1', app_company_id(), '2027-07-01', '2028-06-30');
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
      ('00000000-0000-0000-0000-00000000e621', app_company_id(), 9621, '2028-06-29', 'ETB', 'closing', '00000000-0000-0000-0000-0000000006f1');
    RAISE EXCEPTION 'FAIL T62a: a closing entry was dated before the year''s last day';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE fiscal_years SET status = 'closing' WHERE id = '00000000-0000-0000-0000-0000000006f1';
  BEGIN
    UPDATE fiscal_years SET status = 'closed' WHERE id = '00000000-0000-0000-0000-0000000006f1';
    RAISE EXCEPTION 'FAIL T62b: a year closed without its closing entry';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
    ('00000000-0000-0000-0000-00000000e622', app_company_id(), 9622, '2028-06-30', 'ETB', 'closing', '00000000-0000-0000-0000-0000000006f1');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e622', 1, '00000000-0000-0000-0000-000000000a40', 100, 0, 100),
    (app_company_id(), '00000000-0000-0000-0000-00000000e622', 2, '00000000-0000-0000-0000-000000000a10', 0, 100, -100);
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
      ('00000000-0000-0000-0000-00000000e623', app_company_id(), 9623, '2028-06-30', 'ETB', 'closing', '00000000-0000-0000-0000-0000000006f1');
    RAISE EXCEPTION 'FAIL T62c: a year got two standing closing entries';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    UPDATE fiscal_years SET status = 'closed' WHERE id = '00000000-0000-0000-0000-0000000006f1';
    RAISE EXCEPTION 'FAIL T62d: a year closed with its books still open';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE companies SET books_closed_until = '2028-06-30' WHERE id = app_company_id();
  UPDATE fiscal_years SET status = 'closed' WHERE id = '00000000-0000-0000-0000-0000000006f1';
  UPDATE companies SET books_closed_until = was WHERE id = app_company_id();
  RAISE NOTICE 'PASS T62 a year closes with one closing entry dated its last day and its books locked';
END $$;
-- T63: recurring and auto-reversing journals (036). Templates repeat monthly, quarterly or yearly within their end; a
-- journal waiting for approval reverses after its own date and never changes when. Company A, as user f1.
DO $$ DECLARE lines jsonb := '[{"account_id": "x", "debit": "900"}, {"account_id": "y", "credit": "900"}]'; BEGIN
  PERFORM set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false);
  BEGIN
    INSERT INTO recurring_journals (company_id, name, memo, lines, total, frequency, next_on, posts_as) VALUES
      (app_company_id(), 'Weekly cleaning', 'Cleaning', lines, 900, 'weekly', '2027-07-01', '00000000-0000-0000-0000-0000000000f1');
    RAISE EXCEPTION 'FAIL T63a: a template repeated weekly';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO recurring_journals (company_id, name, memo, lines, total, frequency, next_on, ends_on, posts_as) VALUES
      (app_company_id(), 'Rent', 'Rent', lines, 900, 'monthly', '2027-07-01', '2027-06-30', '00000000-0000-0000-0000-0000000000f1');
    RAISE EXCEPTION 'FAIL T63b: an active template''s next date was after its end';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO recurring_journals (company_id, name, memo, lines, total, frequency, next_on, posts_as) VALUES
      (app_company_id(), 'Rent', 'Rent', lines, 900, 'monthly', '2027-07-01', '00000000-0000-0000-0000-0000000000f2');
    RAISE EXCEPTION 'FAIL T63g: a template was set up to post as someone else';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO recurring_journals (id, company_id, name, memo, lines, total, frequency, next_on, ends_on, posts_as) VALUES
    ('00000000-0000-0000-0000-0000000006c1', app_company_id(), 'Office rent', 'Office rent for the month', lines, 900, 'monthly', '2027-07-01', '2027-12-31', '00000000-0000-0000-0000-0000000000f1');
  -- The last one is posted: the template ends.
  UPDATE recurring_journals SET next_on = '2028-01-01', is_active = false WHERE id = '00000000-0000-0000-0000-0000000006c1';
  -- The scheduler sees which templates are due, but only outside any company's context.
  INSERT INTO recurring_journals (id, company_id, name, memo, lines, total, frequency, next_on, posts_as) VALUES
    ('00000000-0000-0000-0000-0000000006c3', app_company_id(), 'Depreciation', 'Monthly depreciation', lines, 900, 'monthly', '2027-08-31', '00000000-0000-0000-0000-0000000000f1');
  IF EXISTS (SELECT 1 FROM recurring_journals_due('2027-09-01')) THEN
    RAISE EXCEPTION 'FAIL T63e: due templates were listed inside a company''s context';
  END IF;
  PERFORM set_config('app.company_id', '', true), set_config('app.user_id', '', true);
  IF (SELECT array_agg(template_id) FROM recurring_journals_due('2027-09-01')) IS DISTINCT FROM ARRAY['00000000-0000-0000-0000-0000000006c3'::uuid] THEN
    RAISE EXCEPTION 'FAIL T63f: the scheduler did not see exactly the active template that is due';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);

  BEGIN
    INSERT INTO journal_requests (company_id, entry_date, memo, lines, total, requested_by, reverse_on) VALUES
      (app_company_id(), '2027-06-30', 'Accrual reversing too early', lines, 900, '00000000-0000-0000-0000-0000000000f1', '2027-06-30');
    RAISE EXCEPTION 'FAIL T63c: a journal reversed on its own date';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO journal_requests (id, company_id, entry_date, memo, lines, total, requested_by, reverse_on) VALUES
    ('00000000-0000-0000-0000-0000000006c2', app_company_id(), '2027-06-30', 'June accrual', lines, 900, '00000000-0000-0000-0000-0000000000f1', '2027-07-01');
  BEGIN
    UPDATE journal_requests SET reverse_on = '2027-07-31' WHERE id = '00000000-0000-0000-0000-0000000006c2';
    RAISE EXCEPTION 'FAIL T63d: when a journal reverses was changed after it was asked';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS T63 recurring journals repeat within their end and a journal reverses after its date, as asked';
END $$;
-- T64: the adjustments period for the auditor (037). An audit adjustment goes into a closed year that is not signed off,
-- dated its last day, never on accounts kept by documents; signing off needs a closed year and then nothing about the
-- year changes. Uses T62's closed year 2027-07-01 to 2028-06-30 of company A and an open year after it.
DO $$ BEGIN
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
      ('00000000-0000-0000-0000-00000000e641', app_company_id(), 9641, '2028-06-29', 'ETB', 'adjustment', '00000000-0000-0000-0000-0000000006f1');
    RAISE EXCEPTION 'FAIL T64a: an audit adjustment was dated before the year''s last day';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO fiscal_years (id, company_id, starts_on, ends_on) VALUES
    ('00000000-0000-0000-0000-0000000006f2', app_company_id(), '2028-07-01', '2029-06-30');
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
      ('00000000-0000-0000-0000-00000000e642', app_company_id(), 9642, '2029-06-30', 'ETB', 'adjustment', '00000000-0000-0000-0000-0000000006f2');
    RAISE EXCEPTION 'FAIL T64b: an audit adjustment went into a year still open';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE fiscal_years SET adjustments_closed_at = now(), adjustments_closed_by = '00000000-0000-0000-0000-0000000000f1' WHERE id = '00000000-0000-0000-0000-0000000006f2';
    RAISE EXCEPTION 'FAIL T64c: an open year''s audit was signed off';
  EXCEPTION WHEN check_violation THEN NULL; END;

  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
    ('00000000-0000-0000-0000-00000000e643', app_company_id(), 9643, '2028-06-30', 'ETB', 'adjustment', '00000000-0000-0000-0000-0000000006f1');
  BEGIN
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
      (app_company_id(), '00000000-0000-0000-0000-00000000e643', 1, '00000000-0000-0000-0000-000000000a11', 50, 0, 50);
    RAISE EXCEPTION 'FAIL T64d: an audit adjustment touched receivables';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e643', 1, '00000000-0000-0000-0000-000000000a40', 50, 0, 50),
    (app_company_id(), '00000000-0000-0000-0000-00000000e643', 2, '00000000-0000-0000-0000-000000000a10', 0, 50, -50);
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;

  -- Signed off: no more adjustments, and the year stays closed as it is.
  BEGIN
    UPDATE fiscal_years SET adjustments_closed_at = now() WHERE id = '00000000-0000-0000-0000-0000000006f1';
    RAISE EXCEPTION 'FAIL T64e: an audit was signed off without saying by whom';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE fiscal_years SET adjustments_closed_at = now(), adjustments_closed_by = '00000000-0000-0000-0000-0000000000f1' WHERE id = '00000000-0000-0000-0000-0000000006f1';
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
      ('00000000-0000-0000-0000-00000000e644', app_company_id(), 9644, '2028-06-30', 'ETB', 'adjustment', '00000000-0000-0000-0000-0000000006f1');
    RAISE EXCEPTION 'FAIL T64f: an audit adjustment went into a year signed off';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE fiscal_years SET status = 'reopened' WHERE id = '00000000-0000-0000-0000-0000000006f1';
    RAISE EXCEPTION 'FAIL T64g: a year signed off was reopened';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE fiscal_years SET adjustments_closed_at = NULL, adjustments_closed_by = NULL WHERE id = '00000000-0000-0000-0000-0000000006f1';
    RAISE EXCEPTION 'FAIL T64h: a sign-off was taken back';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS T64 audit adjustments go into a closed year until it is signed off, then the year stays as it is';
END $$;
-- T65: reviews of unusual entries (038). An entry is reviewed once, by the person signed in, in its own company, and
-- the review is never changed or removed. Company A, as user f1, on T1's entry e001.
DO $$ BEGIN
  BEGIN
    INSERT INTO journal_entry_reviews (company_id, journal_entry_id, reviewed_by) VALUES
      (app_company_id(), '00000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-0000000000f2');
    RAISE EXCEPTION 'FAIL T65a: an entry was marked reviewed by someone else';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO journal_entry_reviews (company_id, journal_entry_id, reviewed_by) VALUES
      (app_company_id(), '00000000-0000-0000-0000-0000000eeee1', '00000000-0000-0000-0000-0000000000f1');
    RAISE EXCEPTION 'FAIL T65b: a review named an entry that is not this company''s';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO journal_entry_reviews (company_id, journal_entry_id, reviewed_by) VALUES
      ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-0000000000f1');
    RAISE EXCEPTION 'FAIL T65c: a review was written into another company';
  EXCEPTION WHEN insufficient_privilege OR foreign_key_violation THEN NULL; END;
  INSERT INTO journal_entry_reviews (company_id, journal_entry_id, reviewed_by, flags, note) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-0000000000f1', '{round_amount}', 'Agreed to the contract');
  BEGIN
    INSERT INTO journal_entry_reviews (company_id, journal_entry_id, reviewed_by) VALUES
      (app_company_id(), '00000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-0000000000f1');
    RAISE EXCEPTION 'FAIL T65d: an entry was reviewed twice';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    UPDATE journal_entry_reviews SET note = 'Changed my mind' WHERE journal_entry_id = '00000000-0000-0000-0000-00000000e001';
    RAISE EXCEPTION 'FAIL T65e: a review was changed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM journal_entry_reviews WHERE journal_entry_id = '00000000-0000-0000-0000-00000000e001';
    RAISE EXCEPTION 'FAIL T65f: a review was removed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T65 an entry is reviewed once, by the person signed in, and the review is kept as it was';
END $$;
-- T66: tax returns (039). Filed by the person signed in, for an ended period that no other return of the kind covers,
-- figures that add up and never change; the filed period is locked for that tax's accounts; a return is settled once,
-- by its own settlement entry dated after the period. Company A, as user f1 (a22 is VAT payable, a10 the bank).
DO $$ DECLARE figures jsonb := '{"boxes": []}'; BEGIN
  BEGIN
    INSERT INTO tax_returns (company_id, kind, period_start, period_end, filed_on, output_tax, input_tax, net, figures, filed_by) VALUES
      (app_company_id(), 'vat', '2027-09-01', '2027-09-30', '2027-10-15', 1500, 600, 900, figures, '00000000-0000-0000-0000-0000000000f2');
    RAISE EXCEPTION 'FAIL T66a: a return was filed by someone else';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO tax_returns (company_id, kind, period_start, period_end, filed_on, output_tax, input_tax, net, figures, filed_by) VALUES
      (app_company_id(), 'vat', '2027-09-01', '2027-09-30', '2027-10-15', 1500, 600, 800, figures, '00000000-0000-0000-0000-0000000000f1');
    RAISE EXCEPTION 'FAIL T66b: a return''s figures did not add up';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO tax_returns (company_id, kind, period_start, period_end, filed_on, output_tax, input_tax, net, figures, filed_by) VALUES
      (app_company_id(), 'vat', '2027-09-01', '2027-09-30', '2027-09-30', 1500, 600, 900, figures, '00000000-0000-0000-0000-0000000000f1');
    RAISE EXCEPTION 'FAIL T66c: a return was filed before its period ended';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO tax_returns (id, company_id, kind, period_start, period_end, filed_on, reference, output_tax, input_tax, net, figures, filed_by) VALUES
    ('00000000-0000-0000-0000-0000000006d1', app_company_id(), 'vat', '2027-09-01', '2027-09-30', '2027-10-15', 'MOR-77120', 1500, 600, 900, figures, '00000000-0000-0000-0000-0000000000f1');
  BEGIN
    INSERT INTO tax_returns (company_id, kind, period_start, period_end, filed_on, output_tax, input_tax, net, figures, filed_by) VALUES
      (app_company_id(), 'vat', '2027-09-15', '2027-10-15', '2027-10-20', 0, 0, 0, figures, '00000000-0000-0000-0000-0000000000f1');
    RAISE EXCEPTION 'FAIL T66d: two VAT returns covered the same days';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE tax_returns SET output_tax = 1, net = -599 WHERE id = '00000000-0000-0000-0000-0000000006d1';
    RAISE EXCEPTION 'FAIL T66e: a filed return was changed';
  EXCEPTION WHEN insufficient_privilege OR check_violation THEN NULL; END;

  -- The filed period is locked for VAT: an entry on VAT payable dated inside it is refused, after it is fine.
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES
    ('00000000-0000-0000-0000-00000000e661', app_company_id(), 9661, '2027-09-15', 'ETB', 'test');
  BEGIN
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
      (app_company_id(), '00000000-0000-0000-0000-00000000e661', 1, '00000000-0000-0000-0000-000000000a22', 0, 50, -50);
    RAISE EXCEPTION 'FAIL T66f: an entry posted VAT into a filed period';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e661', 1, '00000000-0000-0000-0000-000000000a10', 50, 0, 50),
    (app_company_id(), '00000000-0000-0000-0000-00000000e661', 2, '00000000-0000-0000-0000-000000000a40', 0, 50, -50);   -- other accounts are open

  -- Settled once, by its own entry dated after the period.
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
      ('00000000-0000-0000-0000-00000000e662', app_company_id(), 9662, '2027-09-30', 'ETB', 'tax_settlement', '00000000-0000-0000-0000-0000000006d1');
    RAISE EXCEPTION 'FAIL T66g: a settlement was dated inside its period';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
    ('00000000-0000-0000-0000-00000000e663', app_company_id(), 9663, '2027-10-25', 'ETB', 'tax_settlement', '00000000-0000-0000-0000-0000000006d1');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e663', 1, '00000000-0000-0000-0000-000000000a22', 900, 0, 900),
    (app_company_id(), '00000000-0000-0000-0000-00000000e663', 2, '00000000-0000-0000-0000-000000000a10', 0, 900, -900);
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  BEGIN
    UPDATE tax_returns SET settlement_entry_id = '00000000-0000-0000-0000-00000000e661', settled_on = '2027-09-15' WHERE id = '00000000-0000-0000-0000-0000000006d1';
    RAISE EXCEPTION 'FAIL T66h: a return was settled by an entry that is not its settlement';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE tax_returns SET settlement_entry_id = '00000000-0000-0000-0000-00000000e663', settled_on = '2027-10-25' WHERE id = '00000000-0000-0000-0000-0000000006d1';
  BEGIN
    UPDATE tax_returns SET settlement_entry_id = NULL, settled_on = NULL WHERE id = '00000000-0000-0000-0000-0000000006d1';
    RAISE EXCEPTION 'FAIL T66i: a settlement was taken off its return';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS T66 a tax return is filed once for its period, locks that tax there, and is settled once after it';
END $$;
-- T67: projects and job costing (040). A project's details belong to a project of the company, for one of its
-- customers; a document line names a project of its own company. Company A, as user f1 (d43 is company B's location).
DO $$ BEGIN
  INSERT INTO dimensions (id, company_id, kind, code, name) VALUES
    ('00000000-0000-0000-0000-000000000d71', app_company_id(), 'project', 'P-T67', 'Bole road resurfacing'),
    ('00000000-0000-0000-0000-000000000d72', app_company_id(), 'class', 'CL-T67', 'Retail');
  -- c7 is a supplier of company A (added with the bills above), not a customer.
  BEGIN
    INSERT INTO projects (dimension_id, company_id) VALUES ('00000000-0000-0000-0000-000000000d72', app_company_id());
    RAISE EXCEPTION 'FAIL T67a: a class was given project details';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO projects (dimension_id, company_id, customer_id) VALUES
      ('00000000-0000-0000-0000-000000000d71', app_company_id(), '00000000-0000-0000-0000-0000000000c7');
    RAISE EXCEPTION 'FAIL T67b: a project was for a supplier, not a customer';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO projects (dimension_id, company_id, customer_id, billing, contract_value, budget_cost) VALUES
    ('00000000-0000-0000-0000-000000000d71', app_company_id(), '00000000-0000-0000-0000-0000000000c1', 'fixed_fee', 500000, 380000);
  BEGIN
    UPDATE projects SET company_id = '00000000-0000-0000-0000-00000000000b' WHERE dimension_id = '00000000-0000-0000-0000-000000000d71';
    RAISE EXCEPTION 'FAIL T67c: a project moved to another company';
  EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;

  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency) VALUES
    ('00000000-0000-0000-0000-0000000067d1', app_company_id(), 'invoice', '00000000-0000-0000-0000-0000000000c1', '2027-08-01', 'ETB');
  INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, project_id) VALUES
    (app_company_id(), '00000000-0000-0000-0000-0000000067d1', 1, 'Progress claim 1', 1, 100000, '00000000-0000-0000-0000-000000000a40', 100000, '00000000-0000-0000-0000-000000000d71');
  BEGIN
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, project_id) VALUES
      (app_company_id(), '00000000-0000-0000-0000-0000000067d1', 2, 'Planted', 1, 1, '00000000-0000-0000-0000-000000000a40', 1, '00000000-0000-0000-0000-000000000d43');
    RAISE EXCEPTION 'FAIL T67d: a document line named another company''s dimension as its project';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    UPDATE document_lines SET project_id = '00000000-0000-0000-0000-000000000d72' WHERE document_id = '00000000-0000-0000-0000-0000000067d1';
    RAISE EXCEPTION 'FAIL T67e: a document line named a class as its project';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  RAISE NOTICE 'PASS T67 a project is a project of the company for one of its customers, and document lines name only its projects';
END $$;
-- T68: time entries (041). Logged against a project of the company by one of its members, entered by the person
-- signed in; billed only when billable, on an invoice of the company; a billed entry never changes or goes, until its
-- invoice is void. Company A, as user f1, on T67's project d71; f2 is not a member of company A.
DO $$ BEGIN
  BEGIN
    INSERT INTO time_entries (company_id, project_id, user_id, work_date, hours, created_by) VALUES
      (app_company_id(), '00000000-0000-0000-0000-000000000d72', '00000000-0000-0000-0000-0000000000f1', '2027-08-02', 3, '00000000-0000-0000-0000-0000000000f1');
    RAISE EXCEPTION 'FAIL T68a: hours were logged against a class';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO time_entries (company_id, project_id, user_id, work_date, hours, created_by) VALUES
      (app_company_id(), '00000000-0000-0000-0000-000000000d71', '00000000-0000-0000-0000-0000000000f2', '2027-08-02', 3, '00000000-0000-0000-0000-0000000000f1');
    RAISE EXCEPTION 'FAIL T68b: hours were logged for someone who is not a member';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO time_entries (company_id, project_id, user_id, work_date, hours, created_by) VALUES
      (app_company_id(), '00000000-0000-0000-0000-000000000d71', '00000000-0000-0000-0000-0000000000f1', '2027-08-02', 25, '00000000-0000-0000-0000-0000000000f1');
    RAISE EXCEPTION 'FAIL T68c: a day had more than 24 hours';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO time_entries (id, company_id, project_id, user_id, work_date, hours, rate, created_by) VALUES
    ('00000000-0000-0000-0000-0000000068e1', app_company_id(), '00000000-0000-0000-0000-000000000d71', '00000000-0000-0000-0000-0000000000f1', '2027-08-02', 6.5, 900, '00000000-0000-0000-0000-0000000000f1'),
    ('00000000-0000-0000-0000-0000000068e2', app_company_id(), '00000000-0000-0000-0000-000000000d71', '00000000-0000-0000-0000-0000000000f1', '2027-08-03', 2, null, '00000000-0000-0000-0000-0000000000f1');
  UPDATE time_entries SET billable = false WHERE id = '00000000-0000-0000-0000-0000000068e2';
  BEGIN
    UPDATE time_entries SET invoice_id = '00000000-0000-0000-0000-0000000067d1' WHERE id = '00000000-0000-0000-0000-0000000068e2';
    RAISE EXCEPTION 'FAIL T68d: non-billable hours were billed';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- Billed on T67's draft invoice: the entry is fixed and stays.
  UPDATE time_entries SET invoice_id = '00000000-0000-0000-0000-0000000067d1' WHERE id = '00000000-0000-0000-0000-0000000068e1';
  BEGIN
    UPDATE time_entries SET hours = 8 WHERE id = '00000000-0000-0000-0000-0000000068e1';
    RAISE EXCEPTION 'FAIL T68e: billed hours were changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    DELETE FROM time_entries WHERE id = '00000000-0000-0000-0000-0000000068e1';
    RAISE EXCEPTION 'FAIL T68f: billed hours were removed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  DELETE FROM time_entries WHERE id = '00000000-0000-0000-0000-0000000068e2';   -- unbilled hours can go
  RAISE NOTICE 'PASS T68 hours are logged on a project by a member, billed only when billable, and fixed once billed';
END $$;
-- T69: fixed assets and depreciation (042). An asset uses the company's fixed asset, accumulated depreciation and
-- expense accounts; once depreciated, how it wears out stays; one run per month end with its own entry; never below the
-- residual value. Company A, as user f1.
DO $$ BEGIN
  INSERT INTO accounts (id, company_id, code, name, type, subtype) VALUES
    ('00000000-0000-0000-0000-0000000069a1', app_company_id(), '1569', 'Delivery vans', 'asset', 'fixed_asset'),
    ('00000000-0000-0000-0000-0000000069a2', app_company_id(), '1599', 'Accumulated depreciation, vans', 'asset', 'contra_asset'),
    ('00000000-0000-0000-0000-0000000069a3', app_company_id(), '6799', 'Depreciation, vans', 'expense', 'depreciation');
  BEGIN
    INSERT INTO fixed_assets (company_id, code, name, asset_account_id, depreciation_account_id, expense_account_id, acquired_on, cost, method, useful_life_months, depreciation_starts_on, created_by) VALUES
      (app_company_id(), 'VAN-0', 'Van', '00000000-0000-0000-0000-0000000069a3', '00000000-0000-0000-0000-0000000069a2', '00000000-0000-0000-0000-0000000069a3', '2027-07-15', 60000, 'straight_line', 60, '2027-08-01', '00000000-0000-0000-0000-0000000000f1');
    RAISE EXCEPTION 'FAIL T69a: an asset was kept on an expense account';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO fixed_assets (company_id, code, name, asset_account_id, depreciation_account_id, expense_account_id, acquired_on, cost, residual_value, opening_depreciation, method, useful_life_months, depreciation_starts_on, created_by) VALUES
      (app_company_id(), 'VAN-0', 'Van', '00000000-0000-0000-0000-0000000069a1', '00000000-0000-0000-0000-0000000069a2', '00000000-0000-0000-0000-0000000069a3', '2027-07-15', 60000, 50000, 20000, 'straight_line', 60, '2027-08-01', '00000000-0000-0000-0000-0000000000f1');
    RAISE EXCEPTION 'FAIL T69b: residual value and depreciation so far were more than the cost';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO fixed_assets (id, company_id, code, name, asset_account_id, depreciation_account_id, expense_account_id, acquired_on, cost, residual_value, method, useful_life_months, depreciation_starts_on, created_by) VALUES
    ('00000000-0000-0000-0000-0000000069f1', app_company_id(), 'VAN-1', 'Isuzu van', '00000000-0000-0000-0000-0000000069a1', '00000000-0000-0000-0000-0000000069a2', '00000000-0000-0000-0000-0000000069a3', '2027-07-15', 60000, 6000, 'straight_line', 60, '2027-08-01', '00000000-0000-0000-0000-0000000000f1');

  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
      ('00000000-0000-0000-0000-00000000e691', app_company_id(), 9691, '2027-08-30', 'ETB', 'depreciation', '00000000-0000-0000-0000-0000000069d1');
    RAISE EXCEPTION 'FAIL T69c: a depreciation entry was dated before the month end';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
    ('00000000-0000-0000-0000-00000000e692', app_company_id(), 9692, '2027-08-31', 'ETB', 'depreciation', '00000000-0000-0000-0000-0000000069d1');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e692', 1, '00000000-0000-0000-0000-0000000069a3', 900, 0, 900),
    (app_company_id(), '00000000-0000-0000-0000-00000000e692', 2, '00000000-0000-0000-0000-0000000069a2', 0, 900, -900);
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  BEGIN
    INSERT INTO depreciation_runs (id, company_id, period_end, journal_entry_id, total, created_by) VALUES
      ('00000000-0000-0000-0000-0000000069d0', app_company_id(), '2027-08-31', '00000000-0000-0000-0000-00000000e692', 900, '00000000-0000-0000-0000-0000000000f1');
    RAISE EXCEPTION 'FAIL T69d: a run named an entry that is not its own';
  EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL; END;
  INSERT INTO depreciation_runs (id, company_id, period_end, journal_entry_id, total, created_by) VALUES
    ('00000000-0000-0000-0000-0000000069d1', app_company_id(), '2027-08-31', '00000000-0000-0000-0000-00000000e692', 900, '00000000-0000-0000-0000-0000000000f1');
  BEGIN
    INSERT INTO asset_depreciation (company_id, run_id, asset_id, amount) VALUES
      (app_company_id(), '00000000-0000-0000-0000-0000000069d1', '00000000-0000-0000-0000-0000000069f1', 54001);
    RAISE EXCEPTION 'FAIL T69e: an asset was depreciated below its residual value';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO asset_depreciation (company_id, run_id, asset_id, amount) VALUES
    (app_company_id(), '00000000-0000-0000-0000-0000000069d1', '00000000-0000-0000-0000-0000000069f1', 900);

  -- Depreciated: how it wears out stays; its name and keeper may change; the run and its charges stay.
  BEGIN
    UPDATE fixed_assets SET useful_life_months = 36 WHERE id = '00000000-0000-0000-0000-0000000069f1';
    RAISE EXCEPTION 'FAIL T69f: a depreciated asset''s life was changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE fixed_assets SET name = 'Isuzu NPR van', custodian = 'Dawit (driver)' WHERE id = '00000000-0000-0000-0000-0000000069f1';
  BEGIN
    UPDATE depreciation_runs SET total = 1 WHERE id = '00000000-0000-0000-0000-0000000069d1';
    RAISE EXCEPTION 'FAIL T69g: a depreciation run was changed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM asset_depreciation WHERE run_id = '00000000-0000-0000-0000-0000000069d1';
    RAISE EXCEPTION 'FAIL T69h: a depreciation charge was removed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T69 assets use their own accounts, keep how they wear out once depreciated, and runs stay as posted';
END $$;
-- T70: disposing of fixed assets (043). An asset goes once, by its own disposal entry dated on or after it was
-- acquired; after that it never changes. T69's van (cost 60,000, depreciated 900) is sold for 50,000: a loss of 9,100.
DO $$ BEGIN
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
      ('00000000-0000-0000-0000-00000000e701', app_company_id(), 9701, '2027-07-01', 'ETB', 'asset_disposal', '00000000-0000-0000-0000-0000000069f1');
    RAISE EXCEPTION 'FAIL T70a: an asset was disposed of before it was acquired';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE fixed_assets SET status = 'disposed', disposed_on = '2027-09-10' WHERE id = '00000000-0000-0000-0000-0000000069f1';
    RAISE EXCEPTION 'FAIL T70b: an asset was marked disposed without its disposal entry';
  EXCEPTION WHEN check_violation THEN NULL; END;

  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
    ('00000000-0000-0000-0000-00000000e702', app_company_id(), 9702, '2027-09-10', 'ETB', 'asset_disposal', '00000000-0000-0000-0000-0000000069f1');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e702', 1, '00000000-0000-0000-0000-0000000069a2', 900, 0, 900),
    (app_company_id(), '00000000-0000-0000-0000-00000000e702', 2, '00000000-0000-0000-0000-000000000a10', 50000, 0, 50000),
    (app_company_id(), '00000000-0000-0000-0000-00000000e702', 3, '00000000-0000-0000-0000-000000000a40', 9100, 0, 9100),
    (app_company_id(), '00000000-0000-0000-0000-00000000e702', 4, '00000000-0000-0000-0000-0000000069a1', 0, 60000, -60000);
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  UPDATE fixed_assets SET status = 'disposed', disposed_on = '2027-09-10', disposal_entry_id = '00000000-0000-0000-0000-00000000e702', proceeds = 50000
   WHERE id = '00000000-0000-0000-0000-0000000069f1';
  BEGIN
    UPDATE fixed_assets SET name = 'Old van' WHERE id = '00000000-0000-0000-0000-0000000069f1';
    RAISE EXCEPTION 'FAIL T70c: a disposed asset was changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
      ('00000000-0000-0000-0000-00000000e703', app_company_id(), 9703, '2027-09-11', 'ETB', 'asset_disposal', '00000000-0000-0000-0000-0000000069f1');
    RAISE EXCEPTION 'FAIL T70d: an asset was disposed of twice';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS T70 an asset is disposed of once, by its own entry, and then stays as it was';
END $$;
-- T71: the salesperson on a sales document (044). Only sales documents name one; a salesperson named is an active
-- member of the company. Company A, as user f1 (a member); f2 is not a member of company A; c7 is a supplier.
DO $$ BEGIN
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, salesperson_id) VALUES
    ('00000000-0000-0000-0000-0000000071d1', app_company_id(), 'invoice', '00000000-0000-0000-0000-0000000000c1', '2027-08-05', 'ETB', '00000000-0000-0000-0000-0000000000f1');
  BEGIN
    INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, salesperson_id) VALUES
      ('00000000-0000-0000-0000-0000000071d2', app_company_id(), 'invoice', '00000000-0000-0000-0000-0000000000c1', '2027-08-05', 'ETB', '00000000-0000-0000-0000-0000000000f2');
    RAISE EXCEPTION 'FAIL T71a: an invoice named someone who is not a member as its salesperson';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE documents SET salesperson_id = '00000000-0000-0000-0000-0000000000f2' WHERE id = '00000000-0000-0000-0000-0000000071d1';
    RAISE EXCEPTION 'FAIL T71b: an invoice''s salesperson was changed to someone who is not a member';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, salesperson_id) VALUES
      ('00000000-0000-0000-0000-0000000071d3', app_company_id(), 'bill', '00000000-0000-0000-0000-0000000000c7', '2027-08-05', 'ETB', '00000000-0000-0000-0000-0000000000f1');
    RAISE EXCEPTION 'FAIL T71c: a bill named a salesperson';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE documents SET notes = 'Kept' WHERE id = '00000000-0000-0000-0000-0000000071d1';
  IF (SELECT salesperson_id FROM documents WHERE id = '00000000-0000-0000-0000-0000000071d1') IS DISTINCT FROM '00000000-0000-0000-0000-0000000000f1' THEN
    RAISE EXCEPTION 'FAIL T71d: an invoice lost its salesperson';
  END IF;
  RAISE NOTICE 'PASS T71 only sales documents name a salesperson, and only an active member of the company';
END $$;
-- T131: saved reports roll with every report period (105); nonsense is still refused, and a rolling period has no
-- dates. Company A as user f1, as T72 below; everything here is rolled back.
DO $$ BEGIN
  BEGIN
    INSERT INTO saved_reports (company_id, user_id, name, report, period) VALUES
      (app_company_id(), '00000000-0000-0000-0000-0000000000f1', 'Since a month ago', 'sales', 'since_30_days_ago'),
      (app_company_id(), '00000000-0000-0000-0000-0000000000f1', 'Last fiscal year', 'profit-and-loss', 'last_fiscal_year');
    INSERT INTO saved_reports (company_id, user_id, name, report, period, options) VALUES
      (app_company_id(), '00000000-0000-0000-0000-0000000000f1', 'Open invoices by customer', 'open-invoices', 'all', '{"cols": "date,number,name,open_balance", "group": "name"}');
    BEGIN
      INSERT INTO saved_reports (company_id, user_id, name, report, period) VALUES
        (app_company_id(), '00000000-0000-0000-0000-0000000000f1', 'Not a report', 'secret-list', 'all');
      RAISE EXCEPTION 'FAIL T131c: a report that does not exist was saved';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO saved_reports (company_id, user_id, name, report, period) VALUES
        (app_company_id(), '00000000-0000-0000-0000-0000000000f1', 'Bogus', 'sales', 'since_the_dawn_of_time');
      RAISE EXCEPTION 'FAIL T131a: a period that does not exist was saved';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO saved_reports (company_id, user_id, name, report, period, from_date) VALUES
        (app_company_id(), '00000000-0000-0000-0000-0000000000f1', 'Rolling with a date', 'sales', 'last_month', '2026-01-01');
      RAISE EXCEPTION 'FAIL T131b: a rolling period was saved with dates';
    EXCEPTION WHEN check_violation THEN NULL; END;
    RAISE EXCEPTION 'T131 done';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'T131 done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS T131 saved reports roll with every report period, the transaction reports among them, and nothing else';
END $$;

-- T72: saved and scheduled reports (045). Saved by the person signed in, an active member; seen only by them; a custom
-- period has its dates, a schedule its next date; the scheduler sees what is due only outside any company. Company A,
-- as user f1; f2 is not a member of company A.
DO $$ BEGIN
  INSERT INTO saved_reports (id, company_id, user_id, name, report, period, schedule, next_send_on) VALUES
    ('00000000-0000-0000-0000-0000000072a1', app_company_id(), '00000000-0000-0000-0000-0000000000f1', 'Monthly P&L', 'profit-and-loss', 'last_month', 'monthly', '2027-09-01');
  BEGIN
    INSERT INTO saved_reports (company_id, user_id, name, report, period) VALUES
      (app_company_id(), '00000000-0000-0000-0000-0000000000f2', 'Not mine', 'balance-sheet', 'this_month');
    RAISE EXCEPTION 'FAIL T72a: a report was saved for someone else';
  EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO saved_reports (company_id, user_id, name, report, period) VALUES
      (app_company_id(), '00000000-0000-0000-0000-0000000000f1', 'No dates', 'balance-sheet', 'custom');
    RAISE EXCEPTION 'FAIL T72b: a custom period was saved without its dates';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO saved_reports (company_id, user_id, name, report, period, schedule) VALUES
      (app_company_id(), '00000000-0000-0000-0000-0000000000f1', 'Never sent', 'balance-sheet', 'this_month', 'weekly');
    RAISE EXCEPTION 'FAIL T72c: a schedule was saved without its next date';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO saved_reports (company_id, user_id, name, report, period) VALUES
      (app_company_id(), '00000000-0000-0000-0000-0000000000f1', 'Payroll', 'payroll', 'this_month');
    RAISE EXCEPTION 'FAIL T72d: a report that does not exist was saved';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE saved_reports SET user_id = '00000000-0000-0000-0000-0000000000f2' WHERE id = '00000000-0000-0000-0000-0000000072a1';
    RAISE EXCEPTION 'FAIL T72e: a saved report was handed to someone else';
  EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;
  -- Someone else in the same company does not see it.
  PERFORM set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM saved_reports) THEN
    RAISE EXCEPTION 'FAIL T72f: another person saw a saved report';
  END IF;
  PERFORM set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  IF EXISTS (SELECT 1 FROM saved_reports_due('2027-09-01')) THEN
    RAISE EXCEPTION 'FAIL T72g: due reports were listed inside a company''s context';
  END IF;
  PERFORM set_config('app.company_id', '', true), set_config('app.user_id', '', true);
  IF (SELECT array_agg(saved_report_id) FROM saved_reports_due('2027-09-01')) IS DISTINCT FROM ARRAY['00000000-0000-0000-0000-0000000072a1'::uuid] THEN
    RAISE EXCEPTION 'FAIL T72h: the scheduler did not see exactly the report that is due';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T72 a saved report is its owner''s alone, saved by them, and the scheduler sees only what is due';
END $$;
-- T73: invitation links (046). Made only by an owner or admin of the company, for an open invitation, lasting at most
-- 14 days; the app reads only its own company's links and writes none; looked up and used once only outside any company's context;
-- accepting is the invited person's own change. Company A, as its owner f1; f9 is invited; f2 owns company B.
DO $$
DECLARE
  hash text := repeat('ab', 32);
  m uuid := '00000000-0000-0000-0000-0000000073e1';
  n int;
BEGIN
  INSERT INTO users (id, name, email, password) VALUES ('00000000-0000-0000-0000-0000000000f9', 'Selam', 'selam@example.test', 'not-usable');
  INSERT INTO memberships (id, company_id, user_id, role, status, invited_at) VALUES
    (m, app_company_id(), '00000000-0000-0000-0000-0000000000f9', 'accountant', 'invited', now());
  BEGIN
    PERFORM invitation_issue(m, hash, true, now() + interval '30 days');
    RAISE EXCEPTION 'FAIL T73a: an invitation link lasted more than 14 days';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM invitation_issue((SELECT id FROM memberships WHERE company_id = '00000000-0000-0000-0000-00000000000b' LIMIT 1), hash, true, now() + interval '7 days');
    RAISE EXCEPTION 'FAIL T73b: a link was made for another company''s membership';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM invitation_issue(m, hash, true, now() + interval '7 days');
  BEGIN
    UPDATE invitation_tokens SET expires_at = now() + interval '1 year';
    RAISE EXCEPTION 'FAIL T73c: the app wrote an invitation link';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF (SELECT count(*) FROM invitation_tokens WHERE membership_id = m) <> 1 THEN
    RAISE EXCEPTION 'FAIL T73c: the company does not see its own link';
  END IF;
  IF EXISTS (SELECT 1 FROM invitation_lookup(hash)) OR EXISTS (SELECT 1 FROM invitation_take(hash)) THEN
    RAISE EXCEPTION 'FAIL T73d: a link was read or used inside a company''s context';
  END IF;

  -- Opened by someone not signed in: seen, then used once.
  PERFORM set_config('app.company_id', '', true), set_config('app.user_id', '', true);
  -- Company A goes by its trading name, set by an earlier check.
  IF (SELECT role || '/' || company_name || '/' || email || '/' || new_account FROM invitation_lookup(hash)) IS DISTINCT FROM 'accountant/A Trading/selam@example.test/true' THEN
    RAISE EXCEPTION 'FAIL T73e: the link did not show its invitation';
  END IF;
  SELECT count(*) INTO n FROM invitation_take(hash);
  IF n <> 1 OR EXISTS (SELECT 1 FROM invitation_take(hash)) OR EXISTS (SELECT 1 FROM invitation_lookup(hash)) THEN
    RAISE EXCEPTION 'FAIL T73f: a link was not used exactly once';
  END IF;

  -- Accepted by the invited person themselves; as an accountant they cannot make links.
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f9', true);
  UPDATE memberships SET status = 'active' WHERE id = m;
  IF (SELECT status FROM memberships WHERE id = m) <> 'active' THEN
    RAISE EXCEPTION 'FAIL T73g: the invited person could not accept';
  END IF;
  BEGIN
    PERFORM invitation_issue(m, repeat('cd', 32), false, now() + interval '7 days');
    RAISE EXCEPTION 'FAIL T73h: an accountant made an invitation link';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM invitation_tokens) THEN
    RAISE EXCEPTION 'FAIL T73i: company B saw company A''s invitation links';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T73 an invitation link is made by an owner or admin, seen only by its company, used once, and accepted by the invited person';
END $$;
-- T74: custom roles (047). Only a custom role has permissions of its own, as a list of "module.action" or
-- "module.*", never "*". Company A, as its owner f1; f9 is the accountant who joined in T73.
DO $$
DECLARE
  m uuid := '00000000-0000-0000-0000-0000000073e1';
BEGIN
  BEGIN
    UPDATE memberships SET permissions = '["invoices.view"]' WHERE id = m;
    RAISE EXCEPTION 'FAIL T74a: an accountant got permissions of their own';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE memberships SET role = 'custom', permissions = '["*"]' WHERE id = m;
    RAISE EXCEPTION 'FAIL T74b: a custom role was given every permission';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE memberships SET role = 'custom', permissions = '["invoices.view", 5]' WHERE id = m;
    RAISE EXCEPTION 'FAIL T74c: a permission that is not a name was stored';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE memberships SET role = 'custom', permissions = '{"invoices": "view"}' WHERE id = m;
    RAISE EXCEPTION 'FAIL T74d: permissions that are not a list were stored';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO memberships (company_id, user_id, role, status, permissions, invited_at)
      VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000f2', 'viewer', 'invited', '["reports.view"]', now());
    RAISE EXCEPTION 'FAIL T74e: a viewer was invited with permissions of their own';
  EXCEPTION WHEN check_violation THEN NULL; END;

  UPDATE memberships SET role = 'custom', permissions = '["invoices.view", "reports.*"]' WHERE id = m;
  IF (SELECT role || ' ' || permissions::text FROM memberships WHERE id = m) <> 'custom ["invoices.view", "reports.*"]' THEN
    RAISE EXCEPTION 'FAIL T74f: a custom role did not keep its permissions';
  END IF;
  UPDATE memberships SET role = 'accountant', permissions = '[]' WHERE id = m;
  RAISE NOTICE 'PASS T74 only a custom role has permissions of its own, each a permission name, never every permission';
END $$;
-- T75: invoice reminders (048). Only for a posted invoice of the company with something owed; kept as sent; a
-- scheduled step goes once; another company sees none; the scheduler's list is empty inside a company.
-- Company A as its owner f1; invoice d4 was posted in T40 with 100 owed.
DO $$
DECLARE
  inv constant uuid := '00000000-0000-0000-0000-0000000000d4';
  draft uuid;
BEGIN
  IF (SELECT status FROM documents WHERE id = inv) NOT IN ('posted', 'part_paid') OR (SELECT amount_due FROM documents WHERE id = inv) <= 0 THEN
    RAISE EXCEPTION 'FAIL T75: fixture invoice d4 is no longer posted and owed';
  END IF;
  SELECT id INTO draft FROM documents WHERE company_id = app_company_id() AND type = 'invoice' AND status = 'draft' LIMIT 1;
  BEGIN
    INSERT INTO invoice_reminders (company_id, document_id, kind, sent_to, sent_by) VALUES (app_company_id(), draft, 'manual', 'buyer@example.test', app_user_id());
    RAISE EXCEPTION 'FAIL T75a: a reminder was recorded for a draft';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO invoice_reminders (company_id, document_id, kind, sent_to) VALUES (app_company_id(), inv, 'manual', 'buyer@example.test');
    RAISE EXCEPTION 'FAIL T75b: a reminder sent by hand named no sender';
  EXCEPTION WHEN check_violation THEN NULL; END;

  INSERT INTO invoice_reminders (company_id, document_id, kind, sent_to, sent_by) VALUES (app_company_id(), inv, 'manual', 'buyer@example.test', app_user_id());
  INSERT INTO invoice_reminders (company_id, document_id, kind, step, sent_to) VALUES (app_company_id(), inv, 'scheduled', 7, 'buyer@example.test');
  BEGIN
    INSERT INTO invoice_reminders (company_id, document_id, kind, step, sent_to) VALUES (app_company_id(), inv, 'scheduled', 7, 'buyer@example.test');
    RAISE EXCEPTION 'FAIL T75c: a scheduled step went twice';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    UPDATE invoice_reminders SET sent_to = 'someone@else.test' WHERE document_id = inv;
    RAISE EXCEPTION 'FAIL T75d: a sent reminder was changed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM invoice_reminders WHERE document_id = inv;
    RAISE EXCEPTION 'FAIL T75e: a sent reminder was removed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF EXISTS (SELECT 1 FROM invoice_reminders_due(current_date + 400)) THEN
    RAISE EXCEPTION 'FAIL T75f: the scheduler''s list was read inside a company';
  END IF;

  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM invoice_reminders) THEN
    RAISE EXCEPTION 'FAIL T75g: company B saw company A''s reminders';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T75 a reminder is for an owed posted invoice, kept as sent, once per step, and seen only by its company';
END $$;
-- T76: project milestones (049). A milestone belongs to a project of the company and is billed on an invoice to the
-- project's customer; once billed on an invoice that stands it is fixed and kept, until that invoice is voided.
-- Company A as its owner f1; project d71 (customer c1) and its draft invoice 67d1 come from T67.
DO $$
DECLARE
  m uuid;
BEGIN
  BEGIN
    INSERT INTO project_milestones (company_id, project_id, name, amount) VALUES (app_company_id(), '00000000-0000-0000-0000-000000000d72', 'Fit-out', 100);
    RAISE EXCEPTION 'FAIL T76a: a milestone was put on a class, not a project';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO project_milestones (company_id, project_id, name, amount, due_on) VALUES
    (app_company_id(), '00000000-0000-0000-0000-000000000d71', 'Foundations', 100000, '2027-09-30') RETURNING id INTO m;

  INSERT INTO contacts (id, company_id, name, is_customer) VALUES ('00000000-0000-0000-0000-0000000076c1', app_company_id(), 'Another customer', true);
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency) VALUES
    ('00000000-0000-0000-0000-0000000076d1', app_company_id(), 'invoice', '00000000-0000-0000-0000-0000000076c1', '2027-08-01', 'ETB');
  BEGIN
    UPDATE project_milestones SET invoice_id = '00000000-0000-0000-0000-0000000076d1' WHERE id = m;
    RAISE EXCEPTION 'FAIL T76b: a milestone was billed to someone other than the project''s customer';
  EXCEPTION WHEN check_violation THEN NULL; END;

  UPDATE project_milestones SET invoice_id = '00000000-0000-0000-0000-0000000067d1' WHERE id = m;
  BEGIN
    UPDATE project_milestones SET amount = 1 WHERE id = m;
    RAISE EXCEPTION 'FAIL T76c: a billed milestone''s amount changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    DELETE FROM project_milestones WHERE id = m;
    RAISE EXCEPTION 'FAIL T76d: a billed milestone was removed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE project_milestones SET due_on = '2027-10-15' WHERE id = m;   -- the date is only a plan

  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM project_milestones) THEN
    RAISE EXCEPTION 'FAIL T76e: company B saw company A''s milestones';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);

  -- Voiding the invoice opens the milestone again.
  UPDATE documents SET status = 'void' WHERE id = '00000000-0000-0000-0000-0000000067d1';
  UPDATE project_milestones SET amount = 120000, invoice_id = NULL WHERE id = m;
  DELETE FROM project_milestones WHERE id = m;
  RAISE NOTICE 'PASS T76 a milestone is billed once to the project''s customer, then kept as billed until its invoice is voided';
END $$;
-- T77: retention held and released (050). Held on a posted invoice of the company, never more than it owes, with the
-- company's own retention entry; it lowers what the invoice owes and a release puts it back, once; kept, never removed;
-- the invoice is not voided or re-posted meanwhile. Company A as its owner f1; invoice d4 (posted, owed) from T40.
DO $$
DECLARE
  inv constant uuid := '00000000-0000-0000-0000-0000000000d4';
  r constant uuid := '00000000-0000-0000-0000-0000000077a1';
  owed numeric;
BEGIN
  SELECT amount_due INTO owed FROM documents WHERE id = inv;
  IF owed IS NULL OR owed < 10 THEN
    RAISE EXCEPTION 'FAIL T77: fixture invoice d4 no longer owes at least 10';
  END IF;
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id)
    VALUES ('00000000-0000-0000-0000-00000000e771', app_company_id(), 9771, '2027-07-15', 'ETB', 'retention', r);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e771', 1, '00000000-0000-0000-0000-000000000a11', 10, 0),
    (app_company_id(), '00000000-0000-0000-0000-00000000e771', 2, '00000000-0000-0000-0000-000000000a40', 0, 10);

  BEGIN
    INSERT INTO invoice_retentions (id, company_id, document_id, amount, held_on, held_entry_id, held_by)
      VALUES (r, app_company_id(), inv, owed + 1, '2027-07-15', '00000000-0000-0000-0000-00000000e771', app_user_id());
    RAISE EXCEPTION 'FAIL T77a: more retention was held than the invoice owes';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO invoice_retentions (id, company_id, document_id, amount, held_on, held_entry_id, held_by)
      VALUES (r, app_company_id(), inv, 10, '2027-07-15', '00000000-0000-0000-0000-00000000e041', app_user_id());
    RAISE EXCEPTION 'FAIL T77b: retention was held with an entry that is not its own';
  EXCEPTION WHEN check_violation THEN NULL; END;

  INSERT INTO invoice_retentions (id, company_id, document_id, amount, held_on, held_entry_id, held_by)
    VALUES (r, app_company_id(), inv, 10, '2027-07-15', '00000000-0000-0000-0000-00000000e771', app_user_id());
  IF (SELECT amount_due FROM documents WHERE id = inv) <> owed - 10 THEN
    RAISE EXCEPTION 'FAIL T77c: holding retention did not lower what the invoice owes';
  END IF;
  BEGIN
    UPDATE documents SET status = 'void' WHERE id = inv;
    RAISE EXCEPTION 'FAIL T77d: an invoice holding retention was voided';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE invoice_retentions SET amount = 5 WHERE id = r;
    RAISE EXCEPTION 'FAIL T77e: held retention was changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    DELETE FROM invoice_retentions WHERE id = r;
    RAISE EXCEPTION 'FAIL T77f: held retention was removed';
  EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;   -- the app may not delete at all

  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM invoice_retentions) THEN
    RAISE EXCEPTION 'FAIL T77g: company B saw company A''s retention';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);

  -- Released with its own entry: owed again, once.
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id)
    VALUES ('00000000-0000-0000-0000-00000000e772', app_company_id(), 9772, '2027-09-30', 'ETB', 'retention', r);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e772', 1, '00000000-0000-0000-0000-000000000a40', 10, 0),
    (app_company_id(), '00000000-0000-0000-0000-00000000e772', 2, '00000000-0000-0000-0000-000000000a11', 0, 10);
  UPDATE invoice_retentions SET released_on = '2027-09-30', released_entry_id = '00000000-0000-0000-0000-00000000e772', released_by = app_user_id() WHERE id = r;
  IF (SELECT amount_due FROM documents WHERE id = inv) <> owed THEN
    RAISE EXCEPTION 'FAIL T77h: releasing retention did not make it owed again';
  END IF;
  BEGIN
    UPDATE invoice_retentions SET released_on = '2027-10-01' WHERE id = r;
    RAISE EXCEPTION 'FAIL T77i: retention was released twice';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS T77 retention is held on an owed invoice with its own entry, released once, and kept';
END $$;
-- T78: turnover tax returns (052). A TOT return is filed like the others, beside a VAT return of the same days, and its
-- filed period locks TOT payable. Company A as its owner f1 (a VAT return covers September 2027 from T66; a10 the bank).
DO $$
DECLARE
  tot uuid := '00000000-0000-0000-0000-0000000078a1';
BEGIN
  INSERT INTO accounts (id, company_id, code, name, type, subtype, system_key) VALUES
    (tot, app_company_id(), 'T78', 'Turnover tax payable', 'liability', 'tax_payable', 'tot_payable');
  BEGIN
    INSERT INTO tax_returns (company_id, kind, period_start, period_end, filed_on, output_tax, input_tax, net, figures, filed_by) VALUES
      (app_company_id(), 'sales_tax', '2027-09-01', '2027-09-30', '2027-10-15', 0, 0, 0, '{}', app_user_id());
    RAISE EXCEPTION 'FAIL T78a: a return of an unknown kind was filed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO tax_returns (company_id, kind, period_start, period_end, filed_on, output_tax, input_tax, net, figures, filed_by) VALUES
    (app_company_id(), 'tot', '2027-09-01', '2027-09-30', '2027-10-15', 200, 0, 200, '{"sales": {}}', app_user_id());

  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES
      ('00000000-0000-0000-0000-00000000e781', app_company_id(), 9781, '2027-09-10', 'ETB', 'manual');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
      (app_company_id(), '00000000-0000-0000-0000-00000000e781', 1, tot, 0, 50);
    RAISE EXCEPTION 'FAIL T78b: TOT payable moved inside a filed TOT period';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES
    ('00000000-0000-0000-0000-00000000e782', app_company_id(), 9782, '2027-11-10', 'ETB', 'manual');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (app_company_id(), '00000000-0000-0000-0000-00000000e782', 1, '00000000-0000-0000-0000-000000000a10', 50, 0),
    (app_company_id(), '00000000-0000-0000-0000-00000000e782', 2, tot, 0, 50);
  IF tax_return_kind_of_account('tot_payable') IS DISTINCT FROM 'tot' THEN
    RAISE EXCEPTION 'FAIL T78c: TOT payable is not a TOT return''s account';
  END IF;
  RAISE NOTICE 'PASS T78 a turnover tax return is filed beside VAT and locks TOT payable for its period';
END $$;
-- T79: subscriptions (053). The application changes no plan or status and reads no billing events; time moves a
-- subscription only towards less, outside any company: a trial past its end is suspended, a paid one past its date is
-- past due, then suspended after the grace days. Two organisations of their own (a7, a8), so no other check is touched.
RESET ROLE;
SELECT set_config('t79.a0_status', (SELECT status || '|' || coalesce(trial_ends_at::text, '') FROM organisations WHERE id = '00000000-0000-0000-0000-0000000000a0'), false) \gset ignore_
INSERT INTO organisations (id, name, status, trial_ends_at) VALUES ('00000000-0000-0000-0000-0000000000a7', 'Trial over Org', 'trial', '2027-01-10');
INSERT INTO organisations (id, name) VALUES ('00000000-0000-0000-0000-0000000000a8', 'Paid Org');
UPDATE organisations SET status = 'active', paid_until = '2027-01-31' WHERE id = '00000000-0000-0000-0000-0000000000a8';
SET ROLE ledgerly_web;
DO $$
BEGIN
  BEGIN
    UPDATE organisations SET status = 'active' WHERE id = '00000000-0000-0000-0000-0000000000a0';
    RAISE EXCEPTION 'FAIL T79a: the application changed a subscription''s status';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM 1 FROM subscription_events;
    RAISE EXCEPTION 'FAIL T79b: the application read the billing events';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM subscriptions_tick('2027-02-15', 14);
    RAISE EXCEPTION 'FAIL T79c: subscriptions moved inside a company''s context';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('app.company_id', '', true), set_config('app.user_id', '', true);
  PERFORM subscriptions_tick('2027-02-05', 14);   -- the trial ended on 10 Jan; paid to 31 Jan: now past due
  PERFORM subscriptions_tick('2027-02-05', 14);   -- nothing more on the same day
  PERFORM subscriptions_tick('2027-02-20', 14);   -- 31 Jan + 14 days grace is over: suspended
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT status FROM organisations WHERE id = '00000000-0000-0000-0000-0000000000a7') <> 'suspended' THEN
    RAISE EXCEPTION 'FAIL T79d: a trial past its end was not suspended';
  END IF;
  IF (SELECT status FROM organisations WHERE id = '00000000-0000-0000-0000-0000000000a8') <> 'suspended' THEN
    RAISE EXCEPTION 'FAIL T79e: an unpaid subscription was not suspended after the grace days';
  END IF;
  IF (SELECT string_agg(action, ',' ORDER BY id) FROM subscription_events WHERE organisation_id IN ('00000000-0000-0000-0000-0000000000a7', '00000000-0000-0000-0000-0000000000a8'))
     <> 'trial_ended,payment_overdue,suspended_for_non_payment' THEN
    RAISE EXCEPTION 'FAIL T79f: the billing events do not tell what happened';
  END IF;
  IF (SELECT status || '|' || coalesce(trial_ends_at::text, '') FROM organisations WHERE id = '00000000-0000-0000-0000-0000000000a0') <> current_setting('t79.a0_status') THEN
    RAISE EXCEPTION 'FAIL T79g: an organisation with nothing due was moved';
  END IF;
  RAISE NOTICE 'PASS T79 subscriptions change only through billing, and time moves them only towards less, outside any company';
END $$;
SET ROLE ledgerly_web;
-- T80: tax return reminders (054). Once per period and stage, kept as sent, seen only by the company; the scheduler's
-- list of companies is read only outside any company. Company A as its owner f1.
DO $$
BEGIN
  INSERT INTO tax_reminders (company_id, kind, period_start, period_end, due_on, stage, sent_to)
    VALUES (app_company_id(), 'vat', '2027-08-01', '2027-08-31', '2027-09-30', 'due_soon', 2);
  BEGIN
    INSERT INTO tax_reminders (company_id, kind, period_start, period_end, due_on, stage, sent_to)
      VALUES (app_company_id(), 'vat', '2027-08-01', '2027-08-31', '2027-09-30', 'due_soon', 2);
    RAISE EXCEPTION 'FAIL T80a: a period was reminded twice at the same stage';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    UPDATE tax_reminders SET sent_to = 0 WHERE company_id = app_company_id();
    RAISE EXCEPTION 'FAIL T80b: a sent reminder was changed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF EXISTS (SELECT 1 FROM tax_reminder_companies()) THEN
    RAISE EXCEPTION 'FAIL T80c: the scheduler''s companies were read inside a company';
  END IF;

  PERFORM set_config('app.company_id', '', true), set_config('app.user_id', '', true);
  IF NOT EXISTS (SELECT 1 FROM tax_reminder_companies() WHERE company_id = '00000000-0000-0000-0000-00000000000a') THEN
    RAISE EXCEPTION 'FAIL T80d: a company in use is not reminded';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM tax_reminders) THEN
    RAISE EXCEPTION 'FAIL T80e: company B saw company A''s tax reminders';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T80 a tax return is reminded once per stage, kept, seen by its company, and listed only to the scheduler';
END $$;
-- T81: stock issued to a project (055). An issue takes stock out and names a project of the company; no other move
-- names a project. Company A as its owner f1: item b1 in warehouse a1 (T11), project d71 (T67), d43 company B's.
DO $$
DECLARE
  b1 constant uuid := '00000000-0000-0000-0000-0000000000b1';
  a1 constant uuid := '00000000-0000-0000-0000-0000000000a1';
BEGIN
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, project_id)
      VALUES (app_company_id(), b1, a1, '2027-08-10', 'project_issue', 1, 0, '00000000-0000-0000-0000-000000000d71');
    RAISE EXCEPTION 'FAIL T81a: an issue to a project brought stock in';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost)
      VALUES (app_company_id(), b1, a1, '2027-08-10', 'project_issue', -1, 0);
    RAISE EXCEPTION 'FAIL T81b: stock was issued to no project';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, project_id)
      VALUES (app_company_id(), b1, a1, '2027-08-10', 'project_issue', -1, 0, '00000000-0000-0000-0000-000000000d43');
    RAISE EXCEPTION 'FAIL T81c: stock was issued to another company''s dimension';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, project_id)
      VALUES (app_company_id(), b1, a1, '2027-08-10', 'adjustment', -1, 0, '00000000-0000-0000-0000-000000000d71');
    RAISE EXCEPTION 'FAIL T81d: an adjustment named a project';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, project_id)
    VALUES (app_company_id(), b1, a1, '2027-08-10', 'project_issue', -1, 0, '00000000-0000-0000-0000-000000000d71');
  RAISE NOTICE 'PASS T81 stock is issued out of a warehouse to a project of the company, and only an issue names a project';
END $$;
-- T82: quotes and sales orders (056). A quote owes nothing; a document made from one names an accepted quote or a
-- confirmed order of the same company and customer, one live document each; the quote is converted only once it
-- exists, and the link never changes; an accepted quote can still be cancelled; quotes past their date are listed only
-- to the scheduler, and another company never sees them. Company A as its owner f1, customers c1 and c4, invoice d1 (T9).
DO $$
DECLARE
  c1 constant uuid := '00000000-0000-0000-0000-0000000000c1';
  c4 constant uuid := '00000000-0000-0000-0000-0000000000c4';
  q  constant uuid := '00000000-0000-0000-0000-000000000e82';
  so constant uuid := '00000000-0000-0000-0000-000000000e83';
  q2 constant uuid := '00000000-0000-0000-0000-000000000e84';
  q3 constant uuid := '00000000-0000-0000-0000-000000000e85';
BEGIN
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, due_date, currency, total)
    VALUES (q, app_company_id(), 'quote', c1, '2027-08-01', '2027-08-15', 'ETB', 1000);
  BEGIN
    UPDATE documents SET amount_due = 1000 WHERE id = q;
    RAISE EXCEPTION 'FAIL T82a: a quote was owed money';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, source_document_id)
      VALUES (app_company_id(), 'invoice', c1, '2027-08-02', 'ETB', q);
    RAISE EXCEPTION 'FAIL T82b: an invoice was made from a quote nobody accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;

  UPDATE documents SET status = 'accepted', number = 'QT-T82-1' WHERE id = q;
  BEGIN
    UPDATE documents SET status = 'converted' WHERE id = q;
    RAISE EXCEPTION 'FAIL T82c: a quote was converted with nothing made from it';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, source_document_id)
      VALUES (app_company_id(), 'sales_order', c4, '2027-08-02', 'ETB', q);
    RAISE EXCEPTION 'FAIL T82d: an order was made from another customer''s quote';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, source_document_id)
      VALUES (app_company_id(), 'invoice', c1, '2027-08-02', 'ETB', '00000000-0000-0000-0000-0000000000d1');
    RAISE EXCEPTION 'FAIL T82e: an invoice was made from an invoice';
  EXCEPTION WHEN check_violation THEN NULL; END;

  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, source_document_id)
    VALUES (so, app_company_id(), 'sales_order', c1, '2027-08-02', 'ETB', q);
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, source_document_id)
      VALUES (app_company_id(), 'invoice', c1, '2027-08-02', 'ETB', q);
    RAISE EXCEPTION 'FAIL T82f: a second document was made from one quote';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  UPDATE documents SET status = 'converted' WHERE id = q;
  BEGIN
    UPDATE documents SET source_document_id = NULL WHERE id = so;
    RAISE EXCEPTION 'FAIL T82g: the quote an order was made from was changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE documents SET status = 'void' WHERE id = q;
    RAISE EXCEPTION 'FAIL T82h: a converted quote was cancelled';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- An accepted quote, and a confirmed order, can still be cancelled.
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency) VALUES (q2, app_company_id(), 'quote', c1, '2027-08-01', 'ETB');
  UPDATE documents SET status = 'accepted', number = 'QT-T82-2' WHERE id = q2;
  UPDATE documents SET status = 'void' WHERE id = q2;

  -- Expiry: a sent quote past its date is listed to the scheduler only.
  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, due_date, currency, status)
    VALUES (q3, app_company_id(), 'quote', 'QT-T82-3', c1, '2027-08-01', '2027-08-15', 'ETB', 'draft');
  UPDATE documents SET status = 'sent' WHERE id = q3;
  IF EXISTS (SELECT 1 FROM quotes_expiring('2099-01-01')) THEN
    RAISE EXCEPTION 'FAIL T82i: the quotes expiring were read inside a company';
  END IF;
  PERFORM set_config('app.company_id', '', true), set_config('app.user_id', '', true);
  IF NOT EXISTS (SELECT 1 FROM quotes_expiring('2027-08-16') WHERE document_id = q3)
     OR EXISTS (SELECT 1 FROM quotes_expiring('2027-08-15') WHERE document_id = q3)
     OR EXISTS (SELECT 1 FROM quotes_expiring('2099-01-01') WHERE document_id IN (q, q2)) THEN
    RAISE EXCEPTION 'FAIL T82j: the scheduler did not list exactly the sent quotes past their date';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM documents WHERE id IN (q, so, q2, q3)) THEN
    RAISE EXCEPTION 'FAIL T82k: company B saw company A''s quotes';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T82 quotes owe nothing, convert once into a document of the same customer, and expire only through the scheduler';
END $$;
-- T83: open invoices and bills from the old books (057). Only an invoice or a bill is one, dated on or before the
-- company's conversion date (none without one), and it stays one; it is never sent to the tax authority. Company A
-- (no conversion date) as f1, then a company of its own with a conversion date, as the owner role.
DO $$ BEGIN
  BEGIN
    INSERT INTO documents (company_id, type, number, contact_id, issue_date, currency, total, amount_due, opening)
      VALUES (app_company_id(), 'invoice', 'OLD-T83-1', '00000000-0000-0000-0000-0000000000c1', '2026-06-01', 'ETB', 100, 100, true);
    RAISE EXCEPTION 'FAIL T83a: an invoice from the old books came in without a conversion date';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;
DO $$
DECLARE
  e  constant uuid := '00000000-0000-0000-0000-000000000e83';
  k  constant uuid := '00000000-0000-0000-0000-000000000c83';
  d  constant uuid := '00000000-0000-0000-0000-000000000d83';
BEGIN
  INSERT INTO companies (id, organisation_id, legal_name, country_code, base_currency, conversion_date)
    VALUES (e, '00000000-0000-0000-0000-0000000000a0', 'Company E83', 'ET', 'ETB', '2027-06-30');
  INSERT INTO contacts (id, company_id, name, is_customer) VALUES (k, e, 'Old customer', true);
  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, due_date, currency, total, amount_due, opening)
    VALUES (d, e, 'invoice', 'OLD-T83-2', k, '2027-05-01', '2027-05-31', 'ETB', 100, 100, true);
  BEGIN
    INSERT INTO documents (company_id, type, number, contact_id, issue_date, currency, total, amount_due, opening)
      VALUES (e, 'invoice', 'OLD-T83-3', k, '2027-07-01', 'ETB', 100, 100, true);
    RAISE EXCEPTION 'FAIL T83b: an invoice dated after the conversion date came in from the old books';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, opening)
      VALUES (e, 'quote', k, '2027-05-01', 'ETB', true);
    RAISE EXCEPTION 'FAIL T83c: a quote came in from the old books';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE documents SET opening = false WHERE id = d;
    RAISE EXCEPTION 'FAIL T83d: an invoice from the old books became an ordinary one';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO einvoice_submissions (company_id, document_id, authority) VALUES (e, d, 'SANDBOX');
    RAISE EXCEPTION 'FAIL T83e: an invoice from the old books was sent to the tax authority';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS T83 invoices and bills from the old books are dated by the conversion date, stay so, and are never sent to the tax authority';
END $$;
SET ROLE ledgerly_web;
-- T84: goods back on credit notes (058). Only a credit note says its goods came back; what comes back on an invoice's
-- credit notes is never more, item by item, than the invoice sold, and goods sent out again when one is voided count.
-- Company A as its owner f1: item b1 in warehouse a1 (T11), customer c1 and posted invoice d1 (T9).
DO $$
DECLARE
  b1  constant uuid := '00000000-0000-0000-0000-0000000000b1';
  a1  constant uuid := '00000000-0000-0000-0000-0000000000a1';
  c1  constant uuid := '00000000-0000-0000-0000-0000000000c1';
  inv constant uuid := '00000000-0000-0000-0000-0000000000d1';   -- posted (T9): only a posted invoice is credited
  cn  constant uuid := '00000000-0000-0000-0000-000000000c84';
BEGIN
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost)
    VALUES (app_company_id(), b1, a1, '2027-08-11', 'adjustment', 5, 10);
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id)
    VALUES (app_company_id(), b1, a1, '2027-08-11', 'sale', -2, 0, inv);
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, original_document_id, restock)
    VALUES (cn, app_company_id(), 'credit_note', c1, '2027-08-12', 'ETB', inv, true);
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, restock) VALUES (app_company_id(), 'invoice', c1, '2027-08-12', 'ETB', true);
    RAISE EXCEPTION 'FAIL T84a: an invoice said its goods came back';
  EXCEPTION WHEN check_violation THEN NULL; END;

  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount)
    VALUES (app_company_id(), b1, a1, '2027-08-12', 'sale_return', 1, 0, cn, 10);
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount)
      VALUES (app_company_id(), b1, a1, '2027-08-12', 'sale_return', 2, 0, cn, 20);
    RAISE EXCEPTION 'FAIL T84b: more came back than the invoice sold';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- The return sent out again (a voided credit note): that quantity may come back once more.
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id)
    VALUES (app_company_id(), b1, a1, '2027-08-13', 'sale', -1, 0, cn);
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount)
    VALUES (app_company_id(), b1, a1, '2027-08-13', 'sale_return', 2, 0, cn, 20);
  RAISE NOTICE 'PASS T84 goods come back only on credit notes, never more than their invoice sold';
END $$;
-- T85: goods back to the supplier on supplier credits (059). A supplier credit may say its goods went back; what goes
-- back on a bill's supplier credits is never more, item by item, than the bill brought in, and goods brought in again
-- when one is voided count. Company A as f1: item b1 in warehouse a1 (T11), posted bill d9 of supplier c8 (T47).
DO $$
DECLARE
  b1  constant uuid := '00000000-0000-0000-0000-0000000000b1';
  a1  constant uuid := '00000000-0000-0000-0000-0000000000a1';
  d9  constant uuid := '00000000-0000-0000-0000-0000000000d9';
  vc  constant uuid := '00000000-0000-0000-0000-000000000c85';
BEGIN
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id)
    VALUES (app_company_id(), b1, a1, '2027-08-14', 'purchase', 3, 10, d9);
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, original_document_id, restock)
    VALUES (vc, app_company_id(), 'vendor_credit', '00000000-0000-0000-0000-0000000000c8', '2027-08-15', 'ETB', d9, true);
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id)
    VALUES (app_company_id(), b1, a1, '2027-08-15', 'purchase_return', -1, 0, vc);
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id)
      VALUES (app_company_id(), b1, a1, '2027-08-15', 'purchase_return', -3, 0, vc);
    RAISE EXCEPTION 'FAIL T85a: more went back to the supplier than the bill brought in';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- The return brought in again (a voided supplier credit): that quantity may go back once more.
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount)
    VALUES (app_company_id(), b1, a1, '2027-08-16', 'purchase', 1, 0, vc, 10);
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id)
    VALUES (app_company_id(), b1, a1, '2027-08-16', 'purchase_return', -3, 0, vc);
  RAISE NOTICE 'PASS T85 goods go back to the supplier only within what their bill brought in';
END $$;
-- T86: landed costs (060). A landed-cost move adds value only, onto stock on hand; a landed cost joins two posted bills
-- of the company in an entry of its own, never spreads a cost bill beyond its amount before tax, and is never changed;
-- another company does not see it. Company A as f1: item b1 in warehouse a1 (T11), posted bill d9 (T47), accounts a40, a22.
DO $$
DECLARE
  b1  constant uuid := '00000000-0000-0000-0000-0000000000b1';
  a1  constant uuid := '00000000-0000-0000-0000-0000000000a1';
  d9  constant uuid := '00000000-0000-0000-0000-0000000000d9';
  cb  constant uuid := '00000000-0000-0000-0000-000000000d86';
  e1  constant uuid := '00000000-0000-0000-0000-00000000e861';
  e2  constant uuid := '00000000-0000-0000-0000-00000000e862';
  b86 constant uuid := '00000000-0000-0000-0000-000000000b86';
  before numeric;
BEGIN
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (e1, app_company_id(), 9861, '2027-08-17', 'ETB', 'bill');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (app_company_id(), e1, 1, '00000000-0000-0000-0000-000000000a40', 300, 0), (app_company_id(), e1, 2, '00000000-0000-0000-0000-000000000a22', 0, 300);
  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, subtotal, total, amount_due)
    VALUES (cb, app_company_id(), 'bill', 'BILL-T86', '00000000-0000-0000-0000-0000000000c8', '2027-08-17', 'ETB', 300, 300, 300);
  UPDATE documents SET status = 'posted', journal_entry_id = e1 WHERE id = cb;
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (e2, app_company_id(), 9862, '2027-08-17', 'ETB', 'landed_cost');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (app_company_id(), e2, 1, '00000000-0000-0000-0000-000000000a40', 200, 0), (app_company_id(), e2, 2, '00000000-0000-0000-0000-000000000a22', 0, 200);

  -- The moves: value only, above zero, onto stock on hand.
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount)
      VALUES (app_company_id(), b1, a1, '2027-08-17', 'landed_cost', 1, 0, cb, 5);
    RAISE EXCEPTION 'FAIL T86a: a landed cost moved a quantity';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount)
      VALUES (app_company_id(), b1, a1, '2027-08-17', 'landed_cost', 0, 0, cb, 0);
    RAISE EXCEPTION 'FAIL T86b: a landed cost added no value';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO items (id, company_id, name, type) VALUES (b86, app_company_id(), 'Nothing on hand', 'inventory');
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount)
      VALUES (app_company_id(), b86, a1, '2027-08-17', 'landed_cost', 0, 0, cb, 5);
    RAISE EXCEPTION 'FAIL T86c: a landed cost went onto stock not on hand';
  EXCEPTION WHEN check_violation THEN NULL; END;
  SELECT value INTO before FROM stock_balances WHERE company_id = app_company_id() AND item_id = b1 AND warehouse_id = a1;
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount)
    VALUES (app_company_id(), b1, a1, '2027-08-17', 'landed_cost', 0, 0, cb, 5);
  IF (SELECT value FROM stock_balances WHERE company_id = app_company_id() AND item_id = b1 AND warehouse_id = a1) <> before + 5 THEN
    RAISE EXCEPTION 'FAIL T86d: a landed cost did not raise the stock value';
  END IF;

  -- The record: two posted bills, an entry of its own, no further than the cost bill before tax, kept.
  BEGIN
    INSERT INTO landed_costs (company_id, cost_bill_id, goods_bill_id, amount, method, applied_on, journal_entry_id, created_by)
      VALUES (app_company_id(), cb, d9, 200, 'value', '2027-08-17', e1, app_user_id());
    RAISE EXCEPTION 'FAIL T86e: a landed cost was posted in a bill''s entry';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO landed_costs (company_id, cost_bill_id, goods_bill_id, amount, method, applied_on, journal_entry_id, created_by)
    VALUES (app_company_id(), cb, d9, 200, 'value', '2027-08-17', e2, app_user_id());
  BEGIN
    INSERT INTO landed_costs (company_id, cost_bill_id, goods_bill_id, amount, method, applied_on, journal_entry_id, created_by)
      VALUES (app_company_id(), cb, d9, 150, 'quantity', '2027-08-17', e2, app_user_id());
    RAISE EXCEPTION 'FAIL T86f: a cost bill was spread beyond its amount';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO landed_costs (company_id, cost_bill_id, goods_bill_id, amount, method, applied_on, journal_entry_id, created_by)
      VALUES (app_company_id(), cb, cb, 50, 'value', '2027-08-17', e2, app_user_id());
    RAISE EXCEPTION 'FAIL T86g: a bill was spread onto itself';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE landed_costs SET amount = 1 WHERE cost_bill_id = cb;
    RAISE EXCEPTION 'FAIL T86h: a landed cost was changed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM landed_costs) THEN
    RAISE EXCEPTION 'FAIL T86i: company B saw company A''s landed costs';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T86 landed costs add value onto stock on hand, join two posted bills, stay within the cost bill and are kept';
END $$;
-- T87: a fixed asset's tax depreciation (061). Straight line names its months, a reducing balance its rate, never both;
-- what tax allowed before Evenbooks is never more than the cost; no tax method, no tax figures. Company A as f1, the
-- accounts of T69.
DO $$
DECLARE
  a constant uuid := '00000000-0000-0000-0000-0000000087f1';
BEGIN
  INSERT INTO fixed_assets (id, company_id, code, name, asset_account_id, depreciation_account_id, expense_account_id, acquired_on, cost, method,
                            useful_life_months, depreciation_starts_on, created_by) VALUES
    (a, app_company_id(), 'VAN-87', 'Tax van', '00000000-0000-0000-0000-0000000069a1', '00000000-0000-0000-0000-0000000069a2',
     '00000000-0000-0000-0000-0000000069a3', '2027-07-15', 60000, 'straight_line', 60, '2027-08-01', '00000000-0000-0000-0000-0000000000f1');
  BEGIN
    UPDATE fixed_assets SET tax_method = 'straight_line' WHERE id = a;
    RAISE EXCEPTION 'FAIL T87a: a straight-line tax method had no number of months';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE fixed_assets SET tax_method = 'reducing_balance', tax_annual_rate = 0.25, tax_useful_life_months = 48 WHERE id = a;
    RAISE EXCEPTION 'FAIL T87b: a reducing-balance tax method also named months';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE fixed_assets SET tax_opening_depreciation = 100 WHERE id = a;
    RAISE EXCEPTION 'FAIL T87c: tax depreciation before Evenbooks without a tax method';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE fixed_assets SET tax_method = 'reducing_balance', tax_annual_rate = 0.25, tax_opening_depreciation = 60001 WHERE id = a;
    RAISE EXCEPTION 'FAIL T87d: tax depreciation before Evenbooks was more than the cost';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE fixed_assets SET tax_method = 'reducing_balance', tax_annual_rate = 0.25, tax_opening_depreciation = 1000 WHERE id = a;
  RAISE NOTICE 'PASS T87 an asset''s tax depreciation names one rule, and never more than its cost before Evenbooks';
END $$;
-- T88: post-dated cheques (062). Held from the company's own customer (in) or to its own supplier (out) through its
-- own bank account, dated after the day it changes hands; a cheque written is numbered once per account; it stays as
-- recorded, is presented once as the matching payment or cancelled, and another company never sees it. Company A as
-- f1: customer c1, supplier c8, bank account a10.
DO $$
DECLARE
  c1  constant uuid := '00000000-0000-0000-0000-0000000000c1';
  c8  constant uuid := '00000000-0000-0000-0000-0000000000c8';
  a10 constant uuid := '00000000-0000-0000-0000-000000000a10';
  p   constant uuid := '00000000-0000-0000-0000-000000000c88';
  pay constant uuid := '00000000-0000-0000-0000-000000000e88';
BEGIN
  BEGIN
    INSERT INTO post_dated_cheques (company_id, direction, contact_id, account_id, cheque_number, cheque_date, handed_on, currency, amount, created_by)
      VALUES (app_company_id(), 'in', c8, a10, '880001', '2027-09-30', '2027-08-20', 'ETB', 500, app_user_id());
    RAISE EXCEPTION 'FAIL T88a: a cheque was received from a supplier who is not a customer';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO post_dated_cheques (company_id, direction, contact_id, account_id, cheque_number, cheque_date, handed_on, currency, amount, created_by)
      VALUES (app_company_id(), 'in', c1, a10, '880001', '2027-08-20', '2027-08-20', 'ETB', 500, app_user_id());
    RAISE EXCEPTION 'FAIL T88b: a cheque dated the day it changed hands was held as post-dated';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO post_dated_cheques (id, company_id, direction, contact_id, account_id, cheque_number, cheque_date, handed_on, currency, amount, created_by)
    VALUES (p, app_company_id(), 'in', c1, a10, '880001', '2027-09-30', '2027-08-20', 'ETB', 500, app_user_id());
  INSERT INTO post_dated_cheques (company_id, direction, contact_id, account_id, cheque_number, cheque_date, handed_on, currency, amount, created_by)
    VALUES (app_company_id(), 'out', c8, a10, '990001', '2027-09-30', '2027-08-20', 'ETB', 300, app_user_id());
  BEGIN
    INSERT INTO post_dated_cheques (company_id, direction, contact_id, account_id, cheque_number, cheque_date, handed_on, currency, amount, created_by)
      VALUES (app_company_id(), 'out', c8, a10, '990001', '2027-10-31', '2027-08-21', 'ETB', 200, app_user_id());
    RAISE EXCEPTION 'FAIL T88c: a cheque number of the account was written twice';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    UPDATE post_dated_cheques SET amount = 600 WHERE id = p;
    RAISE EXCEPTION 'FAIL T88d: a post-dated cheque was changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- Presented only as the payment it became: same customer, account, number and amount, on or after its date.
  INSERT INTO payments (id, company_id, direction, contact_id, account_id, payment_date, method, currency, amount, cheque_number)
    VALUES (pay, app_company_id(), 'in', c1, a10, '2027-09-30', 'cheque', 'ETB', 400, '880001');
  BEGIN
    UPDATE post_dated_cheques SET status = 'presented', payment_id = pay, closed_on = '2027-09-30' WHERE id = p;
    RAISE EXCEPTION 'FAIL T88e: a cheque was presented as a payment of another amount';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE post_dated_cheques SET status = 'cancelled', closed_on = '2027-08-25' WHERE id = p;
  BEGIN
    UPDATE post_dated_cheques SET status = 'held', closed_on = NULL WHERE id = p;
    RAISE EXCEPTION 'FAIL T88f: a cancelled cheque was held again';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    DELETE FROM post_dated_cheques WHERE id = p;
    RAISE EXCEPTION 'FAIL T88g: a post-dated cheque was deleted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM post_dated_cheques) THEN
    RAISE EXCEPTION 'FAIL T88h: company B saw company A''s post-dated cheques';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T88 post-dated cheques are held apart from the books, numbered once, and presented once as their payment';
END $$;
-- T89: files attached to documents (063). One of the company's own documents, a PDF, PNG, JPEG or WebP of at most
-- 10 MB under a random key, at most 20 a document; never changed or deleted, removed once; another company never sees
-- them. Company A as f1, invoice d1 (T9).
DO $$
DECLARE
  d1 constant uuid := '00000000-0000-0000-0000-0000000000d1';
  a  constant uuid := '00000000-0000-0000-0000-000000000a89';
  i  integer;
BEGIN
  BEGIN
    INSERT INTO attachments (company_id, document_id, file_name, content_type, size_bytes, sha256, storage_key, created_by)
      VALUES (app_company_id(), d1, 'run.html', 'text/html', 10, repeat('a', 64), repeat('b', 40), app_user_id());
    RAISE EXCEPTION 'FAIL T89a: an HTML file was kept';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO attachments (company_id, document_id, file_name, content_type, size_bytes, sha256, storage_key, created_by)
      VALUES (app_company_id(), d1, 'big.pdf', 'application/pdf', 10485761, repeat('a', 64), repeat('b', 40), app_user_id());
    RAISE EXCEPTION 'FAIL T89b: a file over 10 MB was kept';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO attachments (company_id, document_id, file_name, content_type, size_bytes, sha256, storage_key, created_by)
      VALUES (app_company_id(), d1, 'x.pdf', 'application/pdf', 10, repeat('a', 64), '../../etc/passwd', app_user_id());
    RAISE EXCEPTION 'FAIL T89c: a file was stored under a path of its own';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO attachments (id, company_id, document_id, file_name, content_type, size_bytes, sha256, storage_key, created_by)
    VALUES (a, app_company_id(), d1, 'receipt.pdf', 'application/pdf', 1200, repeat('a', 64), repeat('c', 40), app_user_id());
  FOR i IN 1..19 LOOP
    INSERT INTO attachments (company_id, document_id, file_name, content_type, size_bytes, sha256, storage_key, created_by)
      VALUES (app_company_id(), d1, 'page-' || i || '.png', 'image/png', 100, repeat('a', 64), lpad(i::text, 40, 'd'), app_user_id());
  END LOOP;
  BEGIN
    INSERT INTO attachments (company_id, document_id, file_name, content_type, size_bytes, sha256, storage_key, created_by)
      VALUES (app_company_id(), d1, 'page-21.png', 'image/png', 100, repeat('a', 64), repeat('e', 40), app_user_id());
    RAISE EXCEPTION 'FAIL T89d: a document kept a 21st attachment';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE attachments SET file_name = 'other.pdf' WHERE id = a;
    RAISE EXCEPTION 'FAIL T89e: an attachment was renamed';
  EXCEPTION WHEN insufficient_privilege OR check_violation THEN NULL; END;
  UPDATE attachments SET removed_at = now(), removed_by = app_user_id() WHERE id = a;
  BEGIN
    UPDATE attachments SET removed_at = now() + interval '1 day' WHERE id = a;
    RAISE EXCEPTION 'FAIL T89f: an attachment was removed twice';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    DELETE FROM attachments WHERE id = a;
    RAISE EXCEPTION 'FAIL T89g: an attachment was deleted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM attachments) THEN
    RAISE EXCEPTION 'FAIL T89h: company B saw company A''s attachments';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T89 attachments are the company''s own kinds of file, at most 20 a document, never changed and removed once';
END $$;
-- T90: FIFO (064). A FIFO item's moves out take the oldest layers first at their own cost (not the average), a landed
-- cost goes onto the layers on hand, it never goes below zero, its costing is fixed once it has moved, only a stock
-- item is FIFO, layers are written only by the valuation and seen only by their company. Company A as f1, warehouse a1.
DO $$
DECLARE
  a1  constant uuid := '00000000-0000-0000-0000-0000000000a1';
  f   constant uuid := '00000000-0000-0000-0000-000000000b90';
  amt numeric;
BEGIN
  BEGIN
    INSERT INTO items (company_id, name, type, costing) VALUES (app_company_id(), 'Delivery', 'service', 'fifo');
    RAISE EXCEPTION 'FAIL T90a: a service was costed FIFO';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO items (id, company_id, name, type, costing) VALUES (f, app_company_id(), 'Green beans (FIFO)', 'inventory', 'fifo');
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost) VALUES (app_company_id(), f, a1, '2027-08-01', 'purchase', 10, 10);
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost) VALUES (app_company_id(), f, a1, '2027-08-02', 'purchase', 10, 20);
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost) VALUES (app_company_id(), f, a1, '2027-08-03', 'sale', -15, 0)
    RETURNING amount INTO amt;
  IF amt <> -200 THEN   -- 10 x 10.00 + 5 x 20.00; the average would have been 225.00
    RAISE EXCEPTION 'FAIL T90b: 15 FIFO units left at %, not 200.00 from the oldest layers', -amt;
  END IF;
  IF (SELECT value FROM stock_balances WHERE company_id = app_company_id() AND item_id = f AND warehouse_id = a1) <> 100
     OR (SELECT sum(value_remaining) FROM stock_layers WHERE company_id = app_company_id() AND item_id = f) <> 100 THEN
    RAISE EXCEPTION 'FAIL T90c: the balance and the layers do not hold the 100.00 left';
  END IF;
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, amount) VALUES (app_company_id(), f, a1, '2027-08-04', 'landed_cost', 0, 0, 10);
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost) VALUES (app_company_id(), f, a1, '2027-08-05', 'sale', -5, 0)
    RETURNING amount INTO amt;
  IF amt <> -110 THEN
    RAISE EXCEPTION 'FAIL T90d: the last 5 left at %, not 110.00 with the landed cost', -amt;
  END IF;
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost) VALUES (app_company_id(), f, a1, '2027-08-06', 'sale', -1, 0);
    RAISE EXCEPTION 'FAIL T90e: a FIFO item went below zero';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE items SET costing = 'average' WHERE id = f;
    RAISE EXCEPTION 'FAIL T90f: the costing of an item with moves changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO stock_layers (company_id, item_id, warehouse_id, move_id, received_on, quantity, remaining, value_remaining)
      VALUES (app_company_id(), f, a1, gen_random_uuid(), '2027-08-06', 1, 1, 0);
    RAISE EXCEPTION 'FAIL T90g: the application wrote a cost layer';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM stock_layers) THEN
    RAISE EXCEPTION 'FAIL T90h: company B saw company A''s cost layers';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T90 FIFO items leave from their oldest layers, take landed costs onto what is on hand, never go below zero, and keep their costing';
END $$;
-- T91: quote links (065). Made only for a sent quote of the company, for up to 90 days, never written by the
-- application directly; looked up and answered only outside a company, once; another company never sees them.
-- Company A as f1: the converted quote e82 and the sent quote e85 (T82).
DO $$
DECLARE
  converted constant uuid := '00000000-0000-0000-0000-000000000e82';
  sent      constant uuid := '00000000-0000-0000-0000-000000000e85';
  h         constant text := repeat('ab', 32);
  got       record;
BEGIN
  BEGIN
    PERFORM quote_link_issue(converted, h, now() + interval '10 days');
    RAISE EXCEPTION 'FAIL T91a: a link was made for a quote that is not waiting for an answer';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM quote_link_issue(sent, h, now() + interval '91 days');
    RAISE EXCEPTION 'FAIL T91b: a link lasted more than 90 days';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO quote_links (company_id, document_id, token_hash, expires_at, created_by) VALUES (app_company_id(), sent, h, now() + interval '1 day', app_user_id());
    RAISE EXCEPTION 'FAIL T91c: the application wrote a quote link itself';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM quote_link_issue(sent, h, now() + interval '10 days');
  IF EXISTS (SELECT 1 FROM quote_link_lookup(h)) THEN
    RAISE EXCEPTION 'FAIL T91d: a quote link was looked up inside a company';
  END IF;

  PERFORM set_config('app.company_id', '', true), set_config('app.user_id', '', true);
  SELECT * INTO got FROM quote_link_lookup(h);
  IF got.document_id IS DISTINCT FROM sent THEN
    RAISE EXCEPTION 'FAIL T91e: the link did not lead to its quote';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM quote_link_answer(h, 'accepted', 'Abebe Kebede')) OR EXISTS (SELECT 1 FROM quote_link_answer(h, 'declined', 'Someone else')) THEN
    RAISE EXCEPTION 'FAIL T91f: a link was not answered exactly once';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM quote_links) THEN
    RAISE EXCEPTION 'FAIL T91g: company B saw company A''s quote links';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T91 quote links are made for sent quotes only, answered once outside any company, and seen only by their own';
END $$;
-- T92: the staff console (066). The application never reads or makes staff accounts, tokens or sessions directly;
-- a staff token opens the company list and a support session only while valid; a session needs a reason and lasts at
-- most two hours; a code works once; a setup link sets a bcrypt password once; the staff log is append-only.
DO $$ BEGIN
  BEGIN
    PERFORM 1 FROM staff_users;
    RAISE EXCEPTION 'FAIL T92a: the application read staff accounts';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO staff_users (email, name) VALUES ('mallory@example.test', 'Mallory');
    RAISE EXCEPTION 'FAIL T92b: the application made a staff account';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
INSERT INTO staff_users (id, email, name, password, mfa_secret) VALUES
  ('00000000-0000-0000-0000-0000000005f1', 'support@ledgerly.example', 'Support One', '$2y$12$abcdefghijklmnopqrstuuNw2oSj1lB8rM7i3e6t4mY2wQyQ1rS2u', repeat('x', 40));
INSERT INTO staff_users (id, email, name, setup_hash, setup_expires_at) VALUES
  ('00000000-0000-0000-0000-0000000005f2', 'new.staff@ledgerly.example', 'New Staff', repeat('5e', 32), now() + interval '1 day');
SET ROLE ledgerly_web;
SELECT set_config('app.user_id', '', false), set_config('app.company_id', '', false) \gset ignore_
DO $$
DECLARE
  s1  constant uuid := '00000000-0000-0000-0000-0000000005f1';
  tok constant text := repeat('7a', 32);
  ses uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM staff_companies(tok, '')) THEN
    RAISE EXCEPTION 'FAIL T92c: the company list opened without a staff token';
  END IF;
  PERFORM staff_sign_in_complete(s1, 1000, tok, 8, '192.0.2.10');
  BEGIN
    PERFORM staff_sign_in_complete(s1, 1000, repeat('7b', 32), 1, '192.0.2.10');
    RAISE EXCEPTION 'FAIL T92d: an authenticator code was used twice';
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF (SELECT name FROM staff_token_check(tok)) IS DISTINCT FROM 'Support One'
     OR NOT EXISTS (SELECT 1 FROM staff_companies(tok, 'Company A')) THEN
    RAISE EXCEPTION 'FAIL T92e: a valid staff token did not open the company list';
  END IF;
  BEGIN
    PERFORM staff_session_start(tok, '00000000-0000-0000-0000-00000000000a', 'short', 30);
    RAISE EXCEPTION 'FAIL T92f: a support session started without a reason';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM staff_session_start(tok, '00000000-0000-0000-0000-00000000000a', 'Customer asked why the trial balance is off', 500);
    RAISE EXCEPTION 'FAIL T92g: a support session lasted more than two hours';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM staff_session_start(repeat('00', 32), '00000000-0000-0000-0000-00000000000a', 'Customer asked why the trial balance is off', 30);
    RAISE EXCEPTION 'FAIL T92h: a support session started without a valid staff token';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  ses := staff_session_start(tok, '00000000-0000-0000-0000-00000000000a', 'Customer asked why the trial balance is off', 30);
  IF (SELECT company_id FROM staff_session_check(tok, ses)) IS DISTINCT FROM '00000000-0000-0000-0000-00000000000a'
     OR EXISTS (SELECT 1 FROM staff_session_check(repeat('00', 32), ses)) THEN
    RAISE EXCEPTION 'FAIL T92i: a support session was not tied to its staff member';
  END IF;
  PERFORM staff_session_end(tok, ses);
  PERFORM staff_sign_out(tok);
  IF EXISTS (SELECT 1 FROM staff_session_check(tok, ses)) OR EXISTS (SELECT 1 FROM staff_token_check(tok)) THEN
    RAISE EXCEPTION 'FAIL T92j: an ended session or a signed-out token still worked';
  END IF;

  -- Setup: once, with a bcrypt hash and a secret.
  BEGIN
    PERFORM staff_setup_complete(repeat('5e', 32), 'plain-password', repeat('y', 40), 5);
    RAISE EXCEPTION 'FAIL T92k: a staff password was kept as given';
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF staff_setup_complete(repeat('5e', 32), '$2y$12$zyxwvutsrqponmlkjihgfeuNw2oSj1lB8rM7i3e6t4mY2wQyQ1rS2u', repeat('y', 40), 5) IS NULL
     OR staff_setup_complete(repeat('5e', 32), '$2y$12$zyxwvutsrqponmlkjihgfeuNw2oSj1lB8rM7i3e6t4mY2wQyQ1rS2u', repeat('y', 40), 6) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL T92l: a setup link did not work exactly once';
  END IF;

  INSERT INTO staff_log (staff_id, action, detail) VALUES (s1, 'support_session_started', '{"company":"A"}');
  BEGIN
    UPDATE staff_log SET action = 'nothing_happened';
    RAISE EXCEPTION 'FAIL T92m: the staff log was changed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T92 staff accounts are the owner''s, tokens and support sessions are checked by the database, and the staff log is kept';
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', false) \gset ignore_

-- T93: sales orders delivered in parts (067). An order makes several invoices; each invoice line names a line of the
-- order its invoice was made from, the same item, a positive quantity, and the live invoices never deliver more than
-- was ordered (a void invoice gives its quantity back); an order partly delivered is closed, not cancelled, and once
-- converted makes nothing more. Company A as its owner f1, customer c1, item b1, sales account a40.
DO $$
DECLARE
  c1 constant uuid := '00000000-0000-0000-0000-0000000000c1';
  so constant uuid := '00000000-0000-0000-0000-000000000e93';
  l1 constant uuid := '00000000-0000-0000-0000-000000000e94';
  l2 constant uuid := '00000000-0000-0000-0000-000000000e95';
  i1 constant uuid := '00000000-0000-0000-0000-000000000e96';
  i2 constant uuid := '00000000-0000-0000-0000-000000000e97';
  i3 constant uuid := '00000000-0000-0000-0000-000000000e98';
  b1 constant uuid := '00000000-0000-0000-0000-0000000000b1';
  a40 constant uuid := '00000000-0000-0000-0000-000000000a40';
  line_id uuid;
BEGIN
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency) VALUES (so, app_company_id(), 'sales_order', c1, '2027-09-01', 'ETB');
  INSERT INTO document_lines (id, company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id) VALUES
    (l1, app_company_id(), so, 1, 'Goods', 5, 10, a40, 50, b1),
    (l2, app_company_id(), so, 2, 'Fitting', 2, 100, a40, 200, NULL);
  UPDATE documents SET status = 'accepted', number = 'SO-T93-1' WHERE id = so;

  -- Two invoices from one order, the second delivering the rest.
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, source_document_id) VALUES
    (i1, app_company_id(), 'invoice', c1, '2027-09-02', 'ETB', so),
    (i2, app_company_id(), 'invoice', c1, '2027-09-03', 'ETB', so),
    (i3, app_company_id(), 'invoice', c1, '2027-09-03', 'ETB', NULL);
  INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id, source_line_id) VALUES
    (app_company_id(), i1, 1, 'Goods', 3, 10, a40, 30, b1, l1);
  BEGIN
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id, source_line_id) VALUES
      (app_company_id(), i2, 1, 'Goods', 3, 10, a40, 30, b1, l1);
    RAISE EXCEPTION 'FAIL T93a: more was delivered than was ordered';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id, source_line_id) VALUES
      (app_company_id(), i2, 1, 'Goods', 1, 10, a40, 10, NULL, l1);
    RAISE EXCEPTION 'FAIL T93b: an invoice line delivered another item than its order line';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id, source_line_id) VALUES
      (app_company_id(), i3, 1, 'Fitting', 1, 100, a40, 100, NULL, l2);
    RAISE EXCEPTION 'FAIL T93c: an invoice not made from the order delivered its line';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id, source_line_id) VALUES
      (app_company_id(), i2, 1, 'Fitting', -1, 100, a40, -100, NULL, l2);
    RAISE EXCEPTION 'FAIL T93d: a negative quantity was delivered';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id, source_line_id) VALUES
      (app_company_id(), i2, 1, 'Line of an invoice', 1, 10, a40, 10, b1, (SELECT id FROM document_lines WHERE document_id = i1));
    RAISE EXCEPTION 'FAIL T93e: an invoice line named a line that is not an order''s';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id, source_line_id) VALUES
    (app_company_id(), i2, 1, 'Goods', 2, 10, a40, 20, b1, l1)
    RETURNING id INTO line_id;
  INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id, source_line_id) VALUES
    (app_company_id(), i2, 2, 'Fitting', 2, 100, a40, 200, NULL, l2);
  BEGIN
    UPDATE document_lines SET quantity = 3 WHERE id = line_id;
    RAISE EXCEPTION 'FAIL T93f: a line was raised past what was ordered';
  EXCEPTION WHEN check_violation THEN NULL; END;

  BEGIN
    UPDATE documents SET status = 'void' WHERE id = so;
    RAISE EXCEPTION 'FAIL T93g: an order partly delivered was cancelled';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- A void invoice gives its quantity back.
  UPDATE documents SET status = 'void' WHERE id = i1;
  INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id, source_line_id) VALUES
    (app_company_id(), i2, 3, 'Goods', 3, 10, a40, 30, b1, l1);

  UPDATE documents SET status = 'converted' WHERE id = so;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, source_document_id) VALUES
      (app_company_id(), 'invoice', c1, '2027-09-04', 'ETB', so);
    RAISE EXCEPTION 'FAIL T93h: a closed order made another invoice';
  EXCEPTION WHEN check_violation THEN NULL; END;

  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM document_lines WHERE id IN (l1, l2) OR source_line_id IN (l1, l2)) THEN
    RAISE EXCEPTION 'FAIL T93i: company B saw company A''s order lines';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T93 a sales order is delivered in parts, never more than was ordered, and is closed rather than cancelled';
END $$;
-- T94: purchase orders (068). A purchase order owes nothing; bills made from it are for its supplier, while it is
-- issued, and bill its lines in parts, never more than was ordered; an invoice is never made from it; partly billed
-- it is closed, not cancelled; another company never sees it. Company A as its owner f1, supplier c8, item b1.
DO $$
DECLARE
  c8 constant uuid := '00000000-0000-0000-0000-0000000000c8';
  c1 constant uuid := '00000000-0000-0000-0000-0000000000c1';
  po constant uuid := '00000000-0000-0000-0000-000000000e99';
  pl constant uuid := '00000000-0000-0000-0000-000000000e9a';
  b1 constant uuid := '00000000-0000-0000-0000-000000000e9b';
  b2 constant uuid := '00000000-0000-0000-0000-000000000e9c';
  item constant uuid := '00000000-0000-0000-0000-0000000000b1';
  acc constant uuid := '00000000-0000-0000-0000-000000000a40';
BEGIN
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, total) VALUES (po, app_company_id(), 'purchase_order', c8, '2027-09-01', 'ETB', 500);
  BEGIN
    UPDATE documents SET amount_due = 500 WHERE id = po;
    RAISE EXCEPTION 'FAIL T94a: a purchase order was owed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO document_lines (id, company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id) VALUES
    (pl, app_company_id(), po, 1, 'Beans', 10, 50, acc, 500, item);
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, source_document_id) VALUES (app_company_id(), 'bill', c8, '2027-09-02', 'ETB', po);
    RAISE EXCEPTION 'FAIL T94b: a bill was made from a purchase order not yet issued';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE documents SET status = 'accepted', number = 'PO-T94-1' WHERE id = po;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, source_document_id) VALUES (app_company_id(), 'invoice', c1, '2027-09-02', 'ETB', po);
    RAISE EXCEPTION 'FAIL T94c: an invoice was made from a purchase order';
  EXCEPTION WHEN check_violation THEN NULL; END;

  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, source_document_id) VALUES
    (b1, app_company_id(), 'bill', c8, '2027-09-02', 'ETB', po),
    (b2, app_company_id(), 'bill', c8, '2027-09-03', 'ETB', po);
  INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id, source_line_id) VALUES
    (app_company_id(), b1, 1, 'Beans', 6, 50, acc, 300, item, pl);
  BEGIN
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id, source_line_id) VALUES
      (app_company_id(), b2, 1, 'Beans', 5, 50, acc, 250, item, pl);
    RAISE EXCEPTION 'FAIL T94d: more was billed than was ordered';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id, source_line_id) VALUES
    (app_company_id(), b2, 1, 'Beans', 4, 50, acc, 200, item, pl);
  BEGIN
    UPDATE documents SET status = 'void' WHERE id = po;
    RAISE EXCEPTION 'FAIL T94e: a purchase order partly billed was cancelled';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE documents SET status = 'converted' WHERE id = po;

  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM documents WHERE id IN (po, b1, b2)) OR EXISTS (SELECT 1 FROM document_lines WHERE id = pl) THEN
    RAISE EXCEPTION 'FAIL T94f: company B saw company A''s purchase order';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T94 a purchase order owes nothing, is billed in parts by its supplier, never more than was ordered, and is closed rather than cancelled';
END $$;

-- T95: goods received notes (069). Goods are received against an issued purchase order only, never more than was
-- ordered; the order's bills match no more than was received; an item received is not brought in again by a bill;
-- a note whose goods are billed is not voided, and its lines and matches are kept; an order with goods received is
-- not cancelled; a price adjustment changes value only and never below zero; another company sees none of it.
-- Company A as its owner f1, supplier c8, item b1 in warehouse a1.
DO $$
DECLARE
  c8 constant uuid := '00000000-0000-0000-0000-0000000000c8';
  f1 constant uuid := '00000000-0000-0000-0000-0000000000f1';
  po constant uuid := '00000000-0000-0000-0000-000000000ea0';
  pl constant uuid := '00000000-0000-0000-0000-000000000ea1';
  b1 constant uuid := '00000000-0000-0000-0000-000000000ea2';
  bl constant uuid := '00000000-0000-0000-0000-000000000ea3';
  r1 constant uuid := '00000000-0000-0000-0000-000000000ea4';
  b2 constant uuid := '00000000-0000-0000-0000-000000000ea5';
  bl2 constant uuid := '00000000-0000-0000-0000-000000000ea6';
  item constant uuid := '00000000-0000-0000-0000-0000000000b1';
  wh constant uuid := '00000000-0000-0000-0000-0000000000a1';
  acc constant uuid := '00000000-0000-0000-0000-000000000a40';
BEGIN
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, total) VALUES (po, app_company_id(), 'purchase_order', c8, '2027-10-01', 'ETB', 500);
  INSERT INTO document_lines (id, company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id) VALUES
    (pl, app_company_id(), po, 1, 'Beans', 10, 50, acc, 500, item);
  BEGIN
    INSERT INTO goods_receipts (company_id, purchase_order_id, number, received_on, warehouse_id, created_by) VALUES (app_company_id(), po, 'GRN-T95-0', '2027-10-02', wh, f1);
    RAISE EXCEPTION 'FAIL T95a: goods were received against a purchase order not yet issued';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE documents SET status = 'accepted', number = 'PO-T95-1' WHERE id = po;

  INSERT INTO goods_receipts (id, company_id, purchase_order_id, number, received_on, warehouse_id, created_by) VALUES (r1, app_company_id(), po, 'GRN-T95-1', '2027-10-02', wh, f1);
  INSERT INTO goods_receipt_lines (company_id, goods_receipt_id, order_line_id, item_id, quantity, amount) VALUES (app_company_id(), r1, pl, item, 6, 300);
  BEGIN
    INSERT INTO goods_receipt_lines (company_id, goods_receipt_id, order_line_id, item_id, quantity, amount) VALUES (app_company_id(), r1, pl, item, 5, 250);
    RAISE EXCEPTION 'FAIL T95b: more was received than was ordered';
  EXCEPTION WHEN check_violation THEN NULL; END;

  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, source_document_id) VALUES
    (b1, app_company_id(), 'bill', c8, '2027-10-03', 'ETB', po), (b2, app_company_id(), 'bill', c8, '2027-10-04', 'ETB', po);
  INSERT INTO document_lines (id, company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id, source_line_id) VALUES
    (bl, app_company_id(), b1, 1, 'Beans', 6, 50, acc, 300, item, pl), (bl2, app_company_id(), b2, 1, 'Beans', 1, 50, acc, 50, item, pl);
  INSERT INTO bill_receipt_matches (company_id, bill_id, bill_line_id, order_line_id, quantity, amount) VALUES (app_company_id(), b1, bl, pl, 6, 300);
  BEGIN
    INSERT INTO bill_receipt_matches (company_id, bill_id, bill_line_id, order_line_id, quantity, amount) VALUES (app_company_id(), b2, bl2, pl, 1, 50);
    RAISE EXCEPTION 'FAIL T95c: more was billed than was received';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id) VALUES (app_company_id(), item, wh, '2027-10-03', 'purchase', 6, 50, b1);
    RAISE EXCEPTION 'FAIL T95d: a bill brought in goods its order had received';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE goods_receipts SET status = 'void', voided_at = now() WHERE id = r1;
    RAISE EXCEPTION 'FAIL T95e: a goods received note whose goods are billed was voided';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE goods_receipts SET received_on = '2027-10-05' WHERE id = r1;
    RAISE EXCEPTION 'FAIL T95f: a goods received note was changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE goods_receipt_lines SET quantity = 1 WHERE goods_receipt_id = r1;
    RAISE EXCEPTION 'FAIL T95g: a goods received note''s line was changed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM bill_receipt_matches WHERE bill_id = b1;
    RAISE EXCEPTION 'FAIL T95h: a bill''s match to goods received was deleted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE documents SET status = 'void' WHERE id = po;
    RAISE EXCEPTION 'FAIL T95i: a purchase order with goods received was cancelled';
  EXCEPTION WHEN check_violation THEN NULL; END;

  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, amount) VALUES (app_company_id(), item, wh, '2027-10-03', 'price_adjustment', 0, 0, -999999999);
    RAISE EXCEPTION 'FAIL T95j: a price adjustment took the stock''s value below zero';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, amount) VALUES (app_company_id(), item, wh, '2027-10-03', 'price_adjustment', 1, 0, 10);
    RAISE EXCEPTION 'FAIL T95k: a price adjustment moved a quantity';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, amount) VALUES (app_company_id(), item, wh, '2027-10-03', 'price_adjustment', 0, 0, -10);

  -- The bill voided gives its quantity back: the note can then be voided.
  UPDATE documents SET status = 'void' WHERE id = b1;
  UPDATE goods_receipts SET status = 'void', voided_at = now(), voided_by = f1, void_reason = 'T95' WHERE id = r1;

  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM goods_receipts WHERE id = r1) OR EXISTS (SELECT 1 FROM goods_receipt_lines WHERE goods_receipt_id = r1)
     OR EXISTS (SELECT 1 FROM bill_receipt_matches WHERE bill_id = b1) THEN
    RAISE EXCEPTION 'FAIL T95l: company B saw company A''s goods received';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T95 goods are received against an issued order, never beyond it, billed no further than received, kept, and value-only price adjustments stay above zero';
END $$;

-- T96: sales receipts (070). A cash sale names the money account it went into and how it was paid, one of the
-- company's own bank, cash or mobile-money accounts; posted, it leaves nothing to pay; it is for a customer; an
-- invoice names no money account; another company never sees it. Company A as f1, customer c1, petty cash a57.
DO $$
DECLARE
  c1 constant uuid := '00000000-0000-0000-0000-0000000000c1';
  c8 constant uuid := '00000000-0000-0000-0000-0000000000c8';
  cash constant uuid := '00000000-0000-0000-0000-000000000a57';
  income constant uuid := '00000000-0000-0000-0000-000000000a40';
  sr constant uuid := '00000000-0000-0000-0000-000000000eb0';
BEGIN
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency) VALUES (app_company_id(), 'sales_receipt', c1, '2027-10-01', 'ETB');
    RAISE EXCEPTION 'FAIL T96a: a sales receipt named no money account';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, paid_from_account_id, payment_method)
      VALUES (app_company_id(), 'sales_receipt', c1, '2027-10-01', 'ETB', income, 'cash');
    RAISE EXCEPTION 'FAIL T96b: a sales receipt went into an account that holds no money';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, paid_from_account_id, payment_method)
      VALUES (app_company_id(), 'sales_receipt', c8, '2027-10-01', 'ETB', cash, 'cash');
    RAISE EXCEPTION 'FAIL T96c: a sales receipt was made for a contact that is not a customer';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, paid_from_account_id, payment_method)
      VALUES (app_company_id(), 'invoice', c1, '2027-10-01', 'ETB', cash, 'cash');
    RAISE EXCEPTION 'FAIL T96d: an invoice named a money account';
  EXCEPTION WHEN check_violation THEN NULL; END;

  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, paid_from_account_id, payment_method, total, amount_due)
    VALUES (sr, app_company_id(), 'sales_receipt', c1, '2027-10-01', 'ETB', cash, 'mobile_money', 115, 115);
  BEGIN
    UPDATE documents SET status = 'posted', number = 'SR-T96-1', journal_entry_id = '00000000-0000-0000-0000-00000000e001' WHERE id = sr;
    RAISE EXCEPTION 'FAIL T96e: a posted sales receipt was left owing';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE documents SET status = 'posted', number = 'SR-T96-1', journal_entry_id = '00000000-0000-0000-0000-00000000e001', amount_due = 0 WHERE id = sr;

  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM documents WHERE id = sr) THEN
    RAISE EXCEPTION 'FAIL T96f: company B saw company A''s sales receipt';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T96 a sales receipt names the money account it went into, is for a customer and leaves nothing to pay';
END $$;

-- T97: delivery notes (071). Goods are delivered against a confirmed sales order only, never more than was ordered;
-- the order's invoices match no more than was delivered; an item delivered is not taken out again by an invoice; a note
-- whose goods are invoiced is not voided, and its lines and matches are kept; an order with goods delivered is not
-- cancelled; another company sees none of it. Company A as f1, customer c1, item b1 in warehouse a1.
DO $$
DECLARE
  c1 constant uuid := '00000000-0000-0000-0000-0000000000c1';
  f1 constant uuid := '00000000-0000-0000-0000-0000000000f1';
  so constant uuid := '00000000-0000-0000-0000-000000000ec0';
  sl constant uuid := '00000000-0000-0000-0000-000000000ec1';
  i1 constant uuid := '00000000-0000-0000-0000-000000000ec2';
  il constant uuid := '00000000-0000-0000-0000-000000000ec3';
  d1 constant uuid := '00000000-0000-0000-0000-000000000ec4';
  i2 constant uuid := '00000000-0000-0000-0000-000000000ec5';
  il2 constant uuid := '00000000-0000-0000-0000-000000000ec6';
  item constant uuid := '00000000-0000-0000-0000-0000000000b1';
  wh constant uuid := '00000000-0000-0000-0000-0000000000a1';
  acc constant uuid := '00000000-0000-0000-0000-000000000a40';
BEGIN
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, total) VALUES (so, app_company_id(), 'sales_order', c1, '2027-10-01', 'ETB', 1000);
  INSERT INTO document_lines (id, company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id) VALUES
    (sl, app_company_id(), so, 1, 'Coffee', 10, 100, acc, 1000, item);
  BEGIN
    INSERT INTO delivery_notes (company_id, sales_order_id, number, delivered_on, warehouse_id, created_by) VALUES (app_company_id(), so, 'DN-T97-0', '2027-10-02', wh, f1);
    RAISE EXCEPTION 'FAIL T97a: goods were delivered against a sales order not yet confirmed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE documents SET status = 'accepted', number = 'SO-T97-1' WHERE id = so;

  INSERT INTO delivery_notes (id, company_id, sales_order_id, number, delivered_on, warehouse_id, created_by) VALUES (d1, app_company_id(), so, 'DN-T97-1', '2027-10-02', wh, f1);
  INSERT INTO delivery_note_lines (company_id, delivery_note_id, order_line_id, item_id, quantity) VALUES (app_company_id(), d1, sl, item, 6);
  BEGIN
    INSERT INTO delivery_note_lines (company_id, delivery_note_id, order_line_id, item_id, quantity) VALUES (app_company_id(), d1, sl, item, 5);
    RAISE EXCEPTION 'FAIL T97b: more was delivered than was ordered';
  EXCEPTION WHEN check_violation THEN NULL; END;

  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, source_document_id) VALUES
    (i1, app_company_id(), 'invoice', c1, '2027-10-03', 'ETB', so), (i2, app_company_id(), 'invoice', c1, '2027-10-04', 'ETB', so);
  INSERT INTO document_lines (id, company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id, source_line_id) VALUES
    (il, app_company_id(), i1, 1, 'Coffee', 6, 100, acc, 600, item, sl), (il2, app_company_id(), i2, 1, 'Coffee', 1, 100, acc, 100, item, sl);
  INSERT INTO invoice_delivery_matches (company_id, invoice_id, invoice_line_id, order_line_id, quantity) VALUES (app_company_id(), i1, il, sl, 6);
  BEGIN
    INSERT INTO invoice_delivery_matches (company_id, invoice_id, invoice_line_id, order_line_id, quantity) VALUES (app_company_id(), i2, il2, sl, 1);
    RAISE EXCEPTION 'FAIL T97c: more was invoiced than was delivered';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id) VALUES (app_company_id(), item, wh, '2027-10-03', 'sale', -6, 0, i1);
    RAISE EXCEPTION 'FAIL T97d: an invoice took out goods its order had delivered';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE delivery_notes SET status = 'void', voided_at = now() WHERE id = d1;
    RAISE EXCEPTION 'FAIL T97e: a delivery note whose goods are invoiced was voided';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE delivery_notes SET delivered_on = '2027-10-05' WHERE id = d1;
    RAISE EXCEPTION 'FAIL T97f: a delivery note was changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE delivery_note_lines SET quantity = 1 WHERE delivery_note_id = d1;
    RAISE EXCEPTION 'FAIL T97g: a delivery note''s line was changed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM invoice_delivery_matches WHERE invoice_id = i1;
    RAISE EXCEPTION 'FAIL T97h: an invoice''s match to goods delivered was deleted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE documents SET status = 'void' WHERE id = so;
    RAISE EXCEPTION 'FAIL T97i: a sales order with goods delivered was cancelled';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- The invoice voided gives its quantity back: the note can then be voided.
  UPDATE documents SET status = 'void' WHERE id = i1;
  UPDATE delivery_notes SET status = 'void', voided_at = now(), voided_by = f1, void_reason = 'T97' WHERE id = d1;

  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM delivery_notes WHERE id = d1) OR EXISTS (SELECT 1 FROM delivery_note_lines WHERE delivery_note_id = d1)
     OR EXISTS (SELECT 1 FROM invoice_delivery_matches WHERE invoice_id = i1) THEN
    RAISE EXCEPTION 'FAIL T97j: company B saw company A''s deliveries';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T97 goods are delivered against a confirmed order, never beyond it, invoiced no further than delivered, and kept';
END $$;

-- T98: units of measure (072). A unit is one of the company's items' own, never the item's own unit, of a size above
-- zero that never changes; a document line in a unit takes its name and size as they are then, whatever it was given,
-- only for its own item and only while the unit is active; a line made from an order line is in its unit; a unit is
-- never deleted; another company never sees one. Company A as f1, customer c1, item b1 (counted 'each').
DO $$
DECLARE
  c1 constant uuid := '00000000-0000-0000-0000-0000000000c1';
  item constant uuid := '00000000-0000-0000-0000-0000000000b1';
  other constant uuid := '00000000-0000-0000-0000-000000000ed0';
  bag constant uuid := '00000000-0000-0000-0000-000000000ed1';
  so constant uuid := '00000000-0000-0000-0000-000000000ed2';
  sl constant uuid := '00000000-0000-0000-0000-000000000ed3';
  inv constant uuid := '00000000-0000-0000-0000-000000000ed4';
  il constant uuid := '00000000-0000-0000-0000-000000000ed5';
  acc constant uuid := '00000000-0000-0000-0000-000000000a40';
  f numeric;
  n text;
BEGIN
  INSERT INTO items (id, company_id, name, type) VALUES (other, app_company_id(), 'T98 cups', 'service');
  BEGIN
    INSERT INTO item_units (company_id, item_id, name, factor) VALUES (app_company_id(), item, ' Each ', 12);
    RAISE EXCEPTION 'FAIL T98a: a unit took the item''s own unit';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO item_units (company_id, item_id, name, factor) VALUES (app_company_id(), item, 'Box', 0);
    RAISE EXCEPTION 'FAIL T98b: a unit of size zero was made';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO item_units (id, company_id, item_id, name, factor) VALUES (bag, app_company_id(), item, 'Bag', 25);

  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency) VALUES (so, app_company_id(), 'sales_order', c1, '2027-11-01', 'ETB');
  BEGIN
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id, unit_id) VALUES
      (app_company_id(), so, 1, 'Cups', 1, 10, acc, 10, other, bag);
    RAISE EXCEPTION 'FAIL T98c: a line used another item''s unit';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO document_lines (id, company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id, unit_id, unit_factor, unit_name) VALUES
    (sl, app_company_id(), so, 1, 'Coffee, bag', 4, 2500, acc, 10000, item, bag, 1, 'Spoon');
  SELECT unit_factor, unit_name INTO f, n FROM document_lines WHERE id = sl;
  IF f <> 25 OR n <> 'Bag' THEN
    RAISE EXCEPTION 'FAIL T98d: a line kept the size it was given (% %), not its unit''s', f, n;
  END IF;
  UPDATE document_lines SET unit_factor = 2 WHERE id = sl;
  IF (SELECT unit_factor FROM document_lines WHERE id = sl) <> 25 THEN
    RAISE EXCEPTION 'FAIL T98d: a line''s unit size was changed';
  END IF;

  BEGIN
    UPDATE item_units SET factor = 50 WHERE id = bag;
    RAISE EXCEPTION 'FAIL T98e: a unit''s size was changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    DELETE FROM item_units WHERE id = bag;
    RAISE EXCEPTION 'FAIL T98f: a unit was deleted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  UPDATE documents SET status = 'accepted', number = 'SO-T98-1' WHERE id = so;
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, source_document_id) VALUES (inv, app_company_id(), 'invoice', c1, '2027-11-02', 'ETB', so);
  BEGIN
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id, source_line_id) VALUES
      (app_company_id(), inv, 1, 'Coffee', 4, 100, acc, 400, item, sl);
    RAISE EXCEPTION 'FAIL T98g: a line made from an order line was in another unit';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO document_lines (id, company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id, source_line_id, unit_id) VALUES
    (il, app_company_id(), inv, 1, 'Coffee, bag', 4, 2500, acc, 10000, item, sl, bag);

  -- Archived, a unit is no longer chosen; lines already in it keep it.
  UPDATE item_units SET is_active = false WHERE id = bag;
  BEGIN
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id, unit_id) VALUES
      (app_company_id(), so, 2, 'Coffee, bag', 1, 2500, acc, 2500, item, bag);
    RAISE EXCEPTION 'FAIL T98h: an archived unit was chosen';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE document_lines SET description = 'Coffee, 25 kg bag' WHERE id = il;

  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM item_units WHERE id = bag) THEN
    RAISE EXCEPTION 'FAIL T98i: company B saw company A''s unit';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T98 a unit is its item''s own and keeps its size; a line takes its unit as it is and an order line''s unit carries on';
END $$;

-- T99: bundles (073). A bundle's parts are other items of the company, never a bundle, once each, above zero; they are
-- fixed once the bundle is on a document; a bundle with parts stays a bundle and holds no stock; another company
-- never sees its parts. Company A as f1, customer c1, item b1 (stock), warehouse a1.
DO $$
DECLARE
  c1 constant uuid := '00000000-0000-0000-0000-0000000000c1';
  item constant uuid := '00000000-0000-0000-0000-0000000000b1';
  wh constant uuid := '00000000-0000-0000-0000-0000000000a1';
  acc constant uuid := '00000000-0000-0000-0000-000000000a40';
  box constant uuid := '00000000-0000-0000-0000-000000000ee0';
  box2 constant uuid := '00000000-0000-0000-0000-000000000ee1';
  plain constant uuid := '00000000-0000-0000-0000-000000000ee2';
  inv constant uuid := '00000000-0000-0000-0000-000000000ee3';
BEGIN
  INSERT INTO items (id, company_id, name, type) VALUES (box, app_company_id(), 'T99 gift box', 'bundle'), (box2, app_company_id(), 'T99 big box', 'bundle'),
    (plain, app_company_id(), 'T99 wrapping', 'non_inventory');
  BEGIN
    INSERT INTO item_components (company_id, bundle_id, component_id, quantity) VALUES (app_company_id(), plain, item, 1);
    RAISE EXCEPTION 'FAIL T99a: an item that is not a bundle was given parts';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO item_components (company_id, bundle_id, component_id, quantity) VALUES (app_company_id(), box2, box, 1);
    RAISE EXCEPTION 'FAIL T99b: a bundle was made a part of another bundle';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO item_components (company_id, bundle_id, component_id, quantity) VALUES (app_company_id(), box, item, 0);
    RAISE EXCEPTION 'FAIL T99c: a part of quantity zero was added';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO item_components (company_id, bundle_id, component_id, quantity) VALUES (app_company_id(), box, item, 2), (app_company_id(), box, plain, 1);
  BEGIN
    UPDATE items SET type = 'inventory' WHERE id = box;
    RAISE EXCEPTION 'FAIL T99d: a bundle with parts stopped being a bundle';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost) VALUES (app_company_id(), box, wh, '2027-11-01', 'purchase', 1, 10);
    RAISE EXCEPTION 'FAIL T99e: a bundle had a stock move of its own';
  EXCEPTION WHEN check_violation THEN NULL; END;

  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency) VALUES (inv, app_company_id(), 'invoice', c1, '2027-11-01', 'ETB');
  INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id) VALUES
    (app_company_id(), inv, 1, 'Gift box', 1, 500, acc, 500, box);
  BEGIN
    UPDATE item_components SET quantity = 3 WHERE bundle_id = box AND component_id = item;
    RAISE EXCEPTION 'FAIL T99f: a used bundle''s parts were changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    DELETE FROM item_components WHERE bundle_id = box AND component_id = plain;
    RAISE EXCEPTION 'FAIL T99g: a used bundle lost a part';
  EXCEPTION WHEN check_violation THEN NULL; END;

  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM item_components WHERE bundle_id = box) THEN
    RAISE EXCEPTION 'FAIL T99h: company B saw company A''s bundle parts';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T99 a bundle''s parts are other items, fixed once it is used, and it holds no stock of its own';
END $$;

-- T100: batches (074). Tracking is chosen before an item's first stock move, for a stock item only; a batch belongs to
-- a tracked item, its number never changes and it is kept; every move of a tracked item names one of its own batches,
-- and no other move does; a batch's stock never goes below zero; another company never sees a batch. Company A as f1,
-- item b1 (untracked, with moves) in warehouse a1.
DO $$
DECLARE
  item constant uuid := '00000000-0000-0000-0000-0000000000b1';
  wh constant uuid := '00000000-0000-0000-0000-0000000000a1';
  milk constant uuid := '00000000-0000-0000-0000-000000000ef0';
  ba constant uuid := '00000000-0000-0000-0000-000000000ef1';
  bb constant uuid := '00000000-0000-0000-0000-000000000ef2';
  q numeric;
BEGIN
  BEGIN
    UPDATE items SET tracking = 'batch' WHERE id = item;
    RAISE EXCEPTION 'FAIL T100a: an item with stock moves changed its tracking';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO items (company_id, name, type, tracking) VALUES (app_company_id(), 'T100 service', 'service', 'batch');
    RAISE EXCEPTION 'FAIL T100b: an item that is not stock was tracked by batch';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO items (id, company_id, name, type, tracking) VALUES (milk, app_company_id(), 'T100 milk powder', 'inventory', 'batch');
  BEGIN
    INSERT INTO stock_batches (company_id, item_id, number) VALUES (app_company_id(), item, 'X1');
    RAISE EXCEPTION 'FAIL T100c: a batch was made for an item not tracked by batch';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO stock_batches (id, company_id, item_id, number, expires_on) VALUES (ba, app_company_id(), milk, 'L-2401', '2028-01-31'), (bb, app_company_id(), milk, 'L-2402', '2028-03-31');

  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost) VALUES (app_company_id(), milk, wh, '2027-11-01', 'opening', 10, 40);
    RAISE EXCEPTION 'FAIL T100d: a tracked item moved without naming its batch';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, batch_id) VALUES (app_company_id(), item, wh, '2027-11-01', 'purchase', 1, 40, ba);
    RAISE EXCEPTION 'FAIL T100e: an untracked item''s move named a batch';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, batch_id) VALUES
    (app_company_id(), milk, wh, '2027-11-01', 'opening', 10, 40, ba), (app_company_id(), milk, wh, '2027-11-01', 'opening', 5, 40, bb);
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, batch_id) VALUES (app_company_id(), milk, wh, '2027-11-02', 'sale', -11, 0, ba);
    RAISE EXCEPTION 'FAIL T100f: a batch went below zero (there is enough of the item, not of the batch)';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, batch_id) VALUES (app_company_id(), milk, wh, '2027-11-02', 'sale', -4, 0, ba);
  SELECT quantity INTO q FROM batch_balances WHERE batch_id = ba AND warehouse_id = wh;
  IF q <> 6 THEN
    RAISE EXCEPTION 'FAIL T100g: batch stock is % after 10 in and 4 out', q;
  END IF;
  BEGIN
    UPDATE stock_batches SET number = 'L-9999' WHERE id = ba;
    RAISE EXCEPTION 'FAIL T100h: a batch''s number was changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE batch_balances SET quantity = 100 WHERE batch_id = ba;
    RAISE EXCEPTION 'FAIL T100i: the application wrote a batch''s stock';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE items SET tracking = 'none' WHERE id = milk;
    RAISE EXCEPTION 'FAIL T100j: a tracked item with moves stopped being tracked';
  EXCEPTION WHEN check_violation THEN NULL; END;

  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM stock_batches WHERE id = ba) OR EXISTS (SELECT 1 FROM batch_balances WHERE batch_id = ba) THEN
    RAISE EXCEPTION 'FAIL T100k: company B saw company A''s batch';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T100 a tracked item''s every move names its own batch, and a batch never goes below zero';
END $$;

-- T101: reorder levels (075). A maximum level is never below the reorder point; a preferred supplier is one of the
-- company's own suppliers, never a customer only or another company's. Company A as f1: item b1, supplier c8, customer c1.
DO $$
DECLARE
  item constant uuid := '00000000-0000-0000-0000-0000000000b1';
  c8 constant uuid := '00000000-0000-0000-0000-0000000000c8';
  c1 constant uuid := '00000000-0000-0000-0000-0000000000c1';
  other uuid;
BEGIN
  BEGIN
    UPDATE items SET reorder_point = 50, max_level = 40 WHERE id = item;
    RAISE EXCEPTION 'FAIL T101a: a maximum level was set below the reorder point';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE items SET preferred_supplier_id = c1 WHERE id = item;
    RAISE EXCEPTION 'FAIL T101b: a customer that is not a supplier was made the preferred supplier';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- Another company's supplier, should one be visible (row-level security hides them from this role, so the rule
  -- is the last line of defence, not the only one).
  SELECT id INTO other FROM contacts WHERE company_id <> app_company_id() AND is_vendor LIMIT 1;
  IF other IS NOT NULL THEN
    BEGIN
      UPDATE items SET preferred_supplier_id = other WHERE id = item;
      RAISE EXCEPTION 'FAIL T101c: another company''s supplier was made the preferred supplier';
    EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL; END;
  END IF;
  UPDATE items SET reorder_point = 50, max_level = 200, preferred_supplier_id = c8 WHERE id = item;
  UPDATE items SET reorder_point = NULL, max_level = NULL, preferred_supplier_id = NULL WHERE id = item;
  RAISE NOTICE 'PASS T101 a maximum level is never below the reorder point, and the preferred supplier is the company''s own supplier';
END $$;

-- T102: bank rules (076). A rule is for one of the company's money accounts, categorises to an active account of the
-- company, names a contact of the company, has words to look for and an amount range the right way round; another
-- company never sees it. Company A as f1: petty cash a57, expense account a40, customer c1.
DO $$
DECLARE
  cash constant uuid := '00000000-0000-0000-0000-000000000a57';
  acc constant uuid := '00000000-0000-0000-0000-000000000a40';
  c1 constant uuid := '00000000-0000-0000-0000-0000000000c1';
  r uuid;
BEGIN
  BEGIN
    INSERT INTO bank_rules (company_id, name, bank_account_id, contains, target_account_id) VALUES (app_company_id(), 'T102', acc, 'FEE', cash);
    RAISE EXCEPTION 'FAIL T102a: a bank rule was for an account that holds no money';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO bank_rules (company_id, name, contains, target_account_id) VALUES (app_company_id(), 'T102', '  ', acc);
    RAISE EXCEPTION 'FAIL T102b: a bank rule had no words to look for';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO bank_rules (company_id, name, contains, target_account_id, amount_min, amount_max) VALUES (app_company_id(), 'T102', 'FEE', acc, 50, 10);
    RAISE EXCEPTION 'FAIL T102c: a bank rule''s amount range was the wrong way round';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO bank_rules (company_id, name, contains, target_account_id) VALUES (app_company_id(), 'T102', 'FEE', gen_random_uuid());
    RAISE EXCEPTION 'FAIL T102d: a bank rule categorised to an account that is not the company''s';
  EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL; END;
  INSERT INTO bank_rules (company_id, name, bank_account_id, direction, contains, target_account_id, contact_id, amount_max)
    VALUES (app_company_id(), 'T102 fees', cash, 'out', 'SERVICE FEE', acc, c1, 100) RETURNING id INTO r;

  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM bank_rules WHERE id = r) THEN
    RAISE EXCEPTION 'FAIL T102e: company B saw company A''s bank rule';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  DELETE FROM bank_rules WHERE id = r;
  RAISE NOTICE 'PASS T102 a bank rule names the company''s own accounts and contact, with words and a sound amount range';
END $$;

-- T103: recurring invoices (077). A template is for a customer of the company, makes its invoices as the person who
-- set it up, has lines and a sound schedule; an invoice made from it is for its company and customer; the due list
-- answers nothing inside a company; another company never sees a template. Company A as f1, customer c1, supplier c8.
DO $$
DECLARE
  c1 constant uuid := '00000000-0000-0000-0000-0000000000c1';
  c8 constant uuid := '00000000-0000-0000-0000-0000000000c8';
  f1 constant uuid := '00000000-0000-0000-0000-0000000000f1';
  f2 constant uuid := '00000000-0000-0000-0000-0000000000f2';
  r constant uuid := '00000000-0000-0000-0000-000000000f10';
  lines constant jsonb := '[{"description": "Retainer", "quantity": "1", "unit_price": "5000", "account_id": "00000000-0000-0000-0000-000000000a40"}]';
BEGIN
  BEGIN
    INSERT INTO recurring_invoices (company_id, name, contact_id, currency, lines, frequency, next_on, posts_as)
      VALUES (app_company_id(), 'T103 retainer', c8, 'ETB', lines, 'monthly', '2027-12-01', f1);
    RAISE EXCEPTION 'FAIL T103a: a recurring invoice was made for a contact that is not a customer';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO recurring_invoices (company_id, name, contact_id, currency, lines, frequency, next_on, posts_as)
      VALUES (app_company_id(), 'T103 retainer', c1, 'ETB', lines, 'monthly', '2027-12-01', f2);
    RAISE EXCEPTION 'FAIL T103b: a recurring invoice was set up to make its invoices as someone else';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO recurring_invoices (company_id, name, contact_id, currency, lines, frequency, next_on, posts_as)
      VALUES (app_company_id(), 'T103 retainer', c1, 'ETB', '[]', 'monthly', '2027-12-01', f1);
    RAISE EXCEPTION 'FAIL T103c: a recurring invoice had no lines';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO recurring_invoices (company_id, name, contact_id, currency, lines, frequency, next_on, ends_on, posts_as)
      VALUES (app_company_id(), 'T103 retainer', c1, 'ETB', lines, 'monthly', '2027-12-01', '2027-11-01', f1);
    RAISE EXCEPTION 'FAIL T103d: a recurring invoice ended before its next date';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO recurring_invoices (id, company_id, name, contact_id, currency, lines, frequency, next_on, posts_as)
    VALUES (r, app_company_id(), 'T103 retainer', c1, 'ETB', lines, 'monthly', '2027-12-01', f1);

  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, recurring_invoice_id) VALUES (app_company_id(), 'invoice', c8, '2027-12-01', 'ETB', r);
    RAISE EXCEPTION 'FAIL T103e: an invoice from a recurring invoice was for another contact';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, recurring_invoice_id) VALUES (app_company_id(), 'quote', c1, '2027-12-01', 'ETB', r);
    RAISE EXCEPTION 'FAIL T103f: a quote was made from a recurring invoice';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO documents (company_id, type, contact_id, issue_date, currency, recurring_invoice_id) VALUES (app_company_id(), 'invoice', c1, '2027-12-01', 'ETB', r);
  IF EXISTS (SELECT 1 FROM recurring_invoices_due('2099-01-01')) THEN
    RAISE EXCEPTION 'FAIL T103g: the due list answered inside a company';
  END IF;

  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM recurring_invoices WHERE id = r) THEN
    RAISE EXCEPTION 'FAIL T103h: company B saw company A''s recurring invoice';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T103 a recurring invoice is for a customer, made as its owner, and its invoices are its customer''s';
END $$;

-- T104: bad debts (078). A write-off is of a posted invoice of the company, never more than it owes, dated on or after
-- it, with its own bad-debt entry; another company never sees one. (Writing off and reversing, which need a posted
-- entry, are checked end to end in BadDebtTest.) Company A as f1, customer c1.
DO $$
DECLARE
  c1 constant uuid := '00000000-0000-0000-0000-0000000000c1';
  f1 constant uuid := '00000000-0000-0000-0000-0000000000f1';
  inv constant uuid := '00000000-0000-0000-0000-000000000f20';
  draft constant uuid := '00000000-0000-0000-0000-000000000f21';
BEGIN
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, total, amount_due) VALUES
    (inv, app_company_id(), 'invoice', c1, '2027-10-01', 'ETB', 500, 500), (draft, app_company_id(), 'invoice', c1, '2027-10-01', 'ETB', 300, 300);
  UPDATE documents SET status = 'posted', number = 'INV-T104-1', journal_entry_id = '00000000-0000-0000-0000-00000000e001' WHERE id = inv;

  BEGIN
    INSERT INTO invoice_write_offs (company_id, document_id, amount, written_off_on, reason, entry_id, written_off_by)
      VALUES (app_company_id(), draft, 100, '2027-10-05', 'Customer gone', '00000000-0000-0000-0000-00000000e001', f1);
    RAISE EXCEPTION 'FAIL T104a: a bad debt was written off a draft invoice';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO invoice_write_offs (company_id, document_id, amount, written_off_on, reason, entry_id, written_off_by)
      VALUES (app_company_id(), inv, 600, '2027-10-05', 'Customer gone', '00000000-0000-0000-0000-00000000e001', f1);
    RAISE EXCEPTION 'FAIL T104b: more was written off than the invoice owes';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO invoice_write_offs (company_id, document_id, amount, written_off_on, reason, entry_id, written_off_by)
      VALUES (app_company_id(), inv, 100, '2027-09-01', 'Customer gone', '00000000-0000-0000-0000-00000000e001', f1);
    RAISE EXCEPTION 'FAIL T104c: a write-off was dated before its invoice';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO invoice_write_offs (company_id, document_id, amount, written_off_on, reason, entry_id, written_off_by)
      VALUES (app_company_id(), inv, 100, '2027-10-05', 'Customer gone', '00000000-0000-0000-0000-00000000e001', f1);
    RAISE EXCEPTION 'FAIL T104d: a write-off named an entry that is not its own bad-debt entry';
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF (SELECT amount_due FROM documents WHERE id = inv) <> 500 THEN
    RAISE EXCEPTION 'FAIL T104e: a refused write-off changed what the invoice owes';
  END IF;

  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM invoice_write_offs WHERE document_id = inv) THEN
    RAISE EXCEPTION 'FAIL T104f: company B saw company A''s write-offs';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T104 a bad debt is written off a posted invoice, within what it owes, with its own entry';
END $$;

-- T105: interest on late payment (079). An interest invoice names a posted invoice of the company for the same customer
-- and currency, a period from its due date on, and never days already charged by a live one (a void one frees them);
-- another company never sees one. Company A as f1, customers c1 and c4.
DO $$
DECLARE
  c1 constant uuid := '00000000-0000-0000-0000-0000000000c1';
  c4 constant uuid := '00000000-0000-0000-0000-0000000000c4';
  src constant uuid := '00000000-0000-0000-0000-000000000f30';
  i1 constant uuid := '00000000-0000-0000-0000-000000000f31';
  i2 constant uuid := '00000000-0000-0000-0000-000000000f32';
BEGIN
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, due_date, currency, total, amount_due)
    VALUES (src, app_company_id(), 'invoice', c1, '2027-09-01', '2027-10-01', 'ETB', 1000, 1000);

  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, interest_on_document_id, interest_from, interest_through)
      VALUES (app_company_id(), 'invoice', c1, '2027-11-01', 'ETB', src, '2027-10-01', '2027-11-01');
    RAISE EXCEPTION 'FAIL T105a: interest was charged on a draft invoice';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE documents SET status = 'posted', number = 'INV-T105-1', journal_entry_id = '00000000-0000-0000-0000-00000000e001' WHERE id = src;

  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, interest_on_document_id, interest_from, interest_through)
      VALUES (app_company_id(), 'invoice', c4, '2027-11-01', 'ETB', src, '2027-10-01', '2027-11-01');
    RAISE EXCEPTION 'FAIL T105b: interest was charged to another customer';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, interest_on_document_id, interest_from, interest_through)
      VALUES (app_company_id(), 'invoice', c1, '2027-11-01', 'ETB', src, '2027-09-15', '2027-11-01');
    RAISE EXCEPTION 'FAIL T105c: interest ran from before the invoice fell due';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, interest_on_document_id, interest_from, interest_through)
      VALUES (app_company_id(), 'invoice', c1, '2027-11-01', 'ETB', src, '2027-11-01', '2027-10-01');
    RAISE EXCEPTION 'FAIL T105d: an interest period ended before it began';
  EXCEPTION WHEN check_violation THEN NULL; END;

  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, interest_on_document_id, interest_from, interest_through)
    VALUES (i1, app_company_id(), 'invoice', c1, '2027-11-01', 'ETB', src, '2027-10-01', '2027-11-01');
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, interest_on_document_id, interest_from, interest_through)
      VALUES (app_company_id(), 'invoice', c1, '2027-11-15', 'ETB', src, '2027-10-20', '2027-11-15');
    RAISE EXCEPTION 'FAIL T105e: the same days were charged twice';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- The next period starts where the last one ended.
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, interest_on_document_id, interest_from, interest_through)
    VALUES (i2, app_company_id(), 'invoice', c1, '2027-12-01', 'ETB', src, '2027-11-01', '2027-12-01');
  -- A void charge frees its days.
  UPDATE documents SET status = 'void' WHERE id = i1;
  INSERT INTO documents (company_id, type, contact_id, issue_date, currency, interest_on_document_id, interest_from, interest_through)
    VALUES (app_company_id(), 'invoice', c1, '2027-11-01', 'ETB', src, '2027-10-01', '2027-11-01');

  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM documents WHERE interest_on_document_id = src) THEN
    RAISE EXCEPTION 'FAIL T105f: company B saw company A''s interest invoices';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T105 interest is charged on a posted invoice to its customer, from its due date, never twice for a day';
END $$;

-- T106: price lists (080). A list prices the company's own items, never below zero and once each; a customer is put on
-- one of the company's lists in use, never a supplier; another company never sees a list or its prices. Company A as f1,
-- customer c1, supplier c8, item b1; company B's item b8.
DO $$
DECLARE
  c1 constant uuid := '00000000-0000-0000-0000-0000000000c1';
  c8 constant uuid := '00000000-0000-0000-0000-0000000000c8';
  b1 constant uuid := '00000000-0000-0000-0000-0000000000b1';
  b8 constant uuid := '00000000-0000-0000-0000-0000000000b8';
  pl constant uuid := '00000000-0000-0000-0000-000000000f40';
  old constant uuid := '00000000-0000-0000-0000-000000000f41';
BEGIN
  INSERT INTO price_lists (id, company_id, name, currency) VALUES (pl, app_company_id(), 'T106 wholesale', 'ETB'),
    (old, app_company_id(), 'T106 old list', 'ETB');
  UPDATE price_lists SET is_active = false WHERE id = old;

  BEGIN
    INSERT INTO price_list_prices (company_id, price_list_id, item_id, unit_price) VALUES (app_company_id(), pl, b8, 100);
    RAISE EXCEPTION 'FAIL T106a: a price list priced another company''s item';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO price_list_prices (company_id, price_list_id, item_id, unit_price) VALUES (app_company_id(), pl, b1, -1);
    RAISE EXCEPTION 'FAIL T106b: a price list had a negative price';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO price_list_prices (company_id, price_list_id, item_id, unit_price) VALUES (app_company_id(), pl, b1, 420);
  BEGIN
    INSERT INTO price_list_prices (company_id, price_list_id, item_id, unit_price) VALUES (app_company_id(), pl, b1, 400);
    RAISE EXCEPTION 'FAIL T106c: an item was listed twice on one list';
  EXCEPTION WHEN unique_violation THEN NULL; END;

  BEGIN
    UPDATE contacts SET price_list_id = pl WHERE id = c8;
    RAISE EXCEPTION 'FAIL T106d: a supplier was put on a price list';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE contacts SET price_list_id = old WHERE id = c1;
    RAISE EXCEPTION 'FAIL T106e: a customer was put on a price list no longer in use';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE contacts SET price_list_id = pl WHERE id = c1;

  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM price_lists WHERE id = pl) OR EXISTS (SELECT 1 FROM price_list_prices WHERE price_list_id = pl) THEN
    RAISE EXCEPTION 'FAIL T106f: company B saw company A''s price list';
  END IF;
  BEGIN
    UPDATE contacts SET price_list_id = pl WHERE company_id = app_company_id() AND is_customer;
    IF FOUND THEN
      RAISE EXCEPTION 'FAIL T106g: company B put its customers on company A''s price list';
    END IF;
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  UPDATE contacts SET price_list_id = NULL WHERE id = c1;
  RAISE NOTICE 'PASS T106 a price list prices the company''s own items and is for its own customers';
END $$;

-- T107: goods delivered on notes come back on a credit note (081). An invoice that billed 4 delivered bags (moving no
-- stock itself) has 4 to take back: 3 come back, 2 more are refused. Company A as f1, customer c1, item b1 in a1.
DO $$
DECLARE
  c1 constant uuid := '00000000-0000-0000-0000-0000000000c1';
  f1 constant uuid := '00000000-0000-0000-0000-0000000000f1';
  so constant uuid := '00000000-0000-0000-0000-000000000f50';
  sl constant uuid := '00000000-0000-0000-0000-000000000f51';
  inv constant uuid := '00000000-0000-0000-0000-000000000f52';
  il constant uuid := '00000000-0000-0000-0000-000000000f53';
  dn constant uuid := '00000000-0000-0000-0000-000000000f54';
  cn constant uuid := '00000000-0000-0000-0000-000000000f55';
  item constant uuid := '00000000-0000-0000-0000-0000000000b1';
  wh constant uuid := '00000000-0000-0000-0000-0000000000a1';
  acc constant uuid := '00000000-0000-0000-0000-000000000a40';
BEGIN
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, total) VALUES (so, app_company_id(), 'sales_order', c1, '2027-11-01', 'ETB', 1000);
  INSERT INTO document_lines (id, company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id) VALUES
    (sl, app_company_id(), so, 1, 'Coffee', 10, 100, acc, 1000, item);
  UPDATE documents SET status = 'accepted', number = 'SO-T107-1' WHERE id = so;
  INSERT INTO delivery_notes (id, company_id, sales_order_id, number, delivered_on, warehouse_id, created_by) VALUES (dn, app_company_id(), so, 'DN-T107-1', '2027-11-02', wh, f1);
  INSERT INTO delivery_note_lines (company_id, delivery_note_id, order_line_id, item_id, quantity) VALUES (app_company_id(), dn, sl, item, 4);

  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, source_document_id, total, amount_due) VALUES
    (inv, app_company_id(), 'invoice', c1, '2027-11-03', 'ETB', so, 400, 400);
  INSERT INTO document_lines (id, company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id, source_line_id) VALUES
    (il, app_company_id(), inv, 1, 'Coffee', 4, 100, acc, 400, item, sl);
  INSERT INTO invoice_delivery_matches (company_id, invoice_id, invoice_line_id, order_line_id, quantity) VALUES (app_company_id(), inv, il, sl, 4);
  UPDATE documents SET status = 'posted', number = 'INV-T107-1', journal_entry_id = '00000000-0000-0000-0000-00000000e001' WHERE id = inv;

  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, original_document_id, restock) VALUES
    (cn, app_company_id(), 'credit_note', c1, '2027-11-04', 'ETB', inv, true);
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id) VALUES (app_company_id(), item, wh, '2027-11-04', 'sale_return', 3, 50, cn);
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id) VALUES (app_company_id(), item, wh, '2027-11-04', 'sale_return', 2, 50, cn);
    RAISE EXCEPTION 'FAIL T107: more came back than the invoice billed from its delivery notes';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS T107 goods delivered on notes come back on a credit note, never more than the invoice billed';
END $$;

-- T108: a credit note corrects a cash sale (082): of the same customer and currency, once posted, never beyond its total;
-- a supplier credit still corrects only a bill. Company A as f1, customer c1, supplier c8, bank account a10.
DO $$
DECLARE
  c1 constant uuid := '00000000-0000-0000-0000-0000000000c1';
  c8 constant uuid := '00000000-0000-0000-0000-0000000000c8';
  sr constant uuid := '00000000-0000-0000-0000-000000000f60';
  cn constant uuid := '00000000-0000-0000-0000-000000000f61';
  bank constant uuid := '00000000-0000-0000-0000-000000000a10';
BEGIN
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, total, amount_due, paid_from_account_id, payment_method)
    VALUES (sr, app_company_id(), 'sales_receipt', c1, '2027-11-10', 'ETB', 300, 0, bank, 'cash');
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, original_document_id) VALUES (app_company_id(), 'credit_note', c1, '2027-11-11', 'ETB', sr);
    RAISE EXCEPTION 'FAIL T108a: a cash sale not yet posted was credited';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE documents SET status = 'posted', number = 'SR-T108-1', journal_entry_id = '00000000-0000-0000-0000-00000000e001' WHERE id = sr;

  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, original_document_id, total, amount_due)
    VALUES (cn, app_company_id(), 'credit_note', c1, '2027-11-11', 'ETB', sr, 400, 400);
  BEGIN
    UPDATE documents SET status = 'posted', number = 'CN-T108-1', journal_entry_id = '00000000-0000-0000-0000-00000000e001' WHERE id = cn;
    RAISE EXCEPTION 'FAIL T108b: a cash sale was credited by more than its total';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, original_document_id) VALUES (app_company_id(), 'vendor_credit', c8, '2027-11-11', 'ETB', sr);
    RAISE EXCEPTION 'FAIL T108c: a supplier credit corrected a cash sale';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE documents SET total = 300, amount_due = 300 WHERE id = cn;
  UPDATE documents SET status = 'posted', number = 'CN-T108-1', journal_entry_id = '00000000-0000-0000-0000-00000000e001' WHERE id = cn;
  RAISE NOTICE 'PASS T108 a credit note corrects a posted cash sale of its customer, never beyond it';
END $$;

-- T109: expense claims (083). A staff payee is a supplier record for a member, once per company; a claim is a bill to
-- the claimant's own payee, never posted by the claimant. Company A: f1 the owner (claimant), another user (c2) approving,
-- f2 a member of company B only; supplier c8.
DO $$
DECLARE
  f1 constant uuid := '00000000-0000-0000-0000-0000000000f1';
  f2 constant uuid := '00000000-0000-0000-0000-0000000000f2';
  c8 constant uuid := '00000000-0000-0000-0000-0000000000c8';
  payee constant uuid := '00000000-0000-0000-0000-000000000f70';
  claim constant uuid := '00000000-0000-0000-0000-000000000f71';
BEGIN
  BEGIN
    INSERT INTO contacts (company_id, name, is_vendor, employee_user_id) VALUES (app_company_id(), 'T109 outsider', true, f2);
    RAISE EXCEPTION 'FAIL T109a: a staff payee named someone who is not a member of the company';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO contacts (company_id, name, is_customer, employee_user_id) VALUES (app_company_id(), 'T109 not a supplier', true, f1);
    RAISE EXCEPTION 'FAIL T109b: a staff payee was not a supplier record';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO contacts (id, company_id, name, is_vendor, employee_user_id) VALUES (payee, app_company_id(), 'T109 claimant', true, f1);
  BEGIN
    INSERT INTO contacts (company_id, name, is_vendor, employee_user_id) VALUES (app_company_id(), 'T109 twice', true, f1);
    RAISE EXCEPTION 'FAIL T109c: a member was a staff payee twice';
  EXCEPTION WHEN unique_violation THEN NULL; END;

  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, claimed_by) VALUES (app_company_id(), 'bill', c8, '2027-11-01', 'ETB', f1);
    RAISE EXCEPTION 'FAIL T109d: a claim was a bill to someone other than the claimant';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, claimed_by) VALUES (app_company_id(), 'invoice', payee, '2027-11-01', 'ETB', f1);
    RAISE EXCEPTION 'FAIL T109e: a claim was not a bill';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, total, amount_due, claimed_by)
    VALUES (claim, app_company_id(), 'bill', payee, '2027-11-01', 'ETB', 350, 350, f1);
  BEGIN
    UPDATE documents SET status = 'posted', number = 'BILL-T109-1', journal_entry_id = '00000000-0000-0000-0000-00000000e001' WHERE id = claim;
    RAISE EXCEPTION 'FAIL T109f: the claimant posted their own claim';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- Someone else approves it.
  PERFORM set_config('app.user_id', '00000000-0000-0000-0000-0000000000c2', true);
  UPDATE documents SET status = 'posted', number = 'BILL-T109-1', journal_entry_id = '00000000-0000-0000-0000-00000000e001' WHERE id = claim;
  PERFORM set_config('app.user_id', f1::text, true);
  RAISE NOTICE 'PASS T109 an expense claim is a bill to the claimant''s own staff payee, approved by someone else';
END $$;

-- T110: purchase requisitions (084). Asked for by the member asking, kept as asked; approved by someone else, who is
-- the one recorded; moved only forward; ordered into a purchase order of the company; another company never sees one.
-- Company A as f1 (the asker); another user (c2) deciding; supplier c8.
DO $$
DECLARE
  f1 constant uuid := '00000000-0000-0000-0000-0000000000f1';
  c2 constant uuid := '00000000-0000-0000-0000-0000000000c2';
  c8 constant uuid := '00000000-0000-0000-0000-0000000000c8';
  r constant uuid := '00000000-0000-0000-0000-000000000f80';
  po constant uuid := '00000000-0000-0000-0000-000000000f81';
  lines constant jsonb := '[{"description": "Paper cups, 1,000", "quantity": "4", "estimated_price": "350"}]';
BEGIN
  BEGIN
    INSERT INTO purchase_requisitions (company_id, requested_by, reason, lines) VALUES (app_company_id(), c2, 'For the cafe', lines);
    RAISE EXCEPTION 'FAIL T110a: a requisition was asked for in someone else''s name';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO purchase_requisitions (company_id, requested_by, reason, lines) VALUES (app_company_id(), f1, 'For the cafe', '[]');
    RAISE EXCEPTION 'FAIL T110b: a requisition asked for nothing';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO purchase_requisitions (id, company_id, requested_by, reason, lines) VALUES (r, app_company_id(), f1, 'For the cafe', lines);
  BEGIN
    UPDATE purchase_requisitions SET lines = '[{"description": "More cups", "quantity": "40"}]' WHERE id = r;
    RAISE EXCEPTION 'FAIL T110c: what a requisition asked for was changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE purchase_requisitions SET status = 'approved', decided_by = f1, decided_at = now() WHERE id = r;
    RAISE EXCEPTION 'FAIL T110d: the asker approved their own requisition';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE purchase_requisitions SET status = 'ordered', purchase_order_id = po WHERE id = r;
    RAISE EXCEPTION 'FAIL T110e: a requisition was ordered before it was approved';
  EXCEPTION WHEN check_violation THEN NULL; END;

  PERFORM set_config('app.user_id', c2::text, true);
  BEGIN
    UPDATE purchase_requisitions SET status = 'approved', decided_by = '00000000-0000-0000-0000-0000000000f2', decided_at = now() WHERE id = r;
    RAISE EXCEPTION 'FAIL T110f: a requisition recorded someone else as the one who approved it';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE purchase_requisitions SET status = 'withdrawn' WHERE id = r;
    RAISE EXCEPTION 'FAIL T110g: a requisition was withdrawn by someone other than the asker';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE purchase_requisitions SET status = 'approved', decided_by = c2, decided_at = now() WHERE id = r;
  BEGIN
    UPDATE purchase_requisitions SET status = 'ordered', purchase_order_id = '00000000-0000-0000-0000-00000000e001' WHERE id = r;
    RAISE EXCEPTION 'FAIL T110h: an ordered requisition named something that is not a purchase order';
  EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL; END;
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency) VALUES (po, app_company_id(), 'purchase_order', c8, '2027-11-05', 'ETB');
  UPDATE purchase_requisitions SET status = 'ordered', purchase_order_id = po WHERE id = r;
  BEGIN
    UPDATE purchase_requisitions SET status = 'requested' WHERE id = r;
    RAISE EXCEPTION 'FAIL T110i: an ordered requisition went back to requested';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM set_config('app.user_id', f1::text, true);

  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM purchase_requisitions WHERE id = r) THEN
    RAISE EXCEPTION 'FAIL T110j: company B saw company A''s requisition';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', f1::text, true);
  RAISE NOTICE 'PASS T110 a requisition is asked for by its member, decided by someone else and ordered once approved';
END $$;

-- T111: barcodes (085). A barcode is printable, with no space at either end; within a company it names one item or one
-- unit, never both; another company may use the same one. Company A as f1, item b1; company B's item b8.
DO $$
DECLARE
  b1 constant uuid := '00000000-0000-0000-0000-0000000000b1';
  u1 constant uuid := '00000000-0000-0000-0000-000000000f90';
BEGIN
  BEGIN
    UPDATE items SET barcode = ' 4006381333931' WHERE id = b1;
    RAISE EXCEPTION 'FAIL T111a: a barcode began with a space';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE items SET barcode = '4006381333931' WHERE id = b1;
  INSERT INTO item_units (id, company_id, item_id, name, factor, created_by) VALUES (u1, app_company_id(), b1, 'T111 carton', 12, '00000000-0000-0000-0000-0000000000f1');
  BEGIN
    UPDATE item_units SET barcode = '4006381333931' WHERE id = u1;
    RAISE EXCEPTION 'FAIL T111b: a unit took the barcode of an item';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  UPDATE item_units SET barcode = '14006381333938' WHERE id = u1;
  BEGIN
    INSERT INTO items (company_id, name, type, barcode) VALUES (app_company_id(), 'T111 other', 'service', '14006381333938');
    RAISE EXCEPTION 'FAIL T111c: an item took the barcode of a unit';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    INSERT INTO items (company_id, name, type, barcode) VALUES (app_company_id(), 'T111 twin', 'service', '4006381333931');
    RAISE EXCEPTION 'FAIL T111d: two items had one barcode';
  EXCEPTION WHEN unique_violation THEN NULL; END;

  -- Another company's item may carry the same barcode (as the owner of the test, to reach company B's row).
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  UPDATE items SET barcode = '4006381333931' WHERE id = '00000000-0000-0000-0000-0000000000b8';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'FAIL T111e: company B could not use a barcode company A uses';
  END IF;
  UPDATE items SET barcode = NULL WHERE id = '00000000-0000-0000-0000-0000000000b8';
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  UPDATE item_units SET barcode = NULL, is_active = false WHERE id = u1;
  UPDATE items SET barcode = NULL WHERE id = b1;
  RAISE NOTICE 'PASS T111 a barcode names one item or one unit within a company';
END $$;

-- T112: attachments on journal entries (086). An attachment belongs to exactly one thing of the company, a document or a
-- journal entry; another company's entry is refused; a journal entry keeps at most 20; another company sees none.
-- Company A as f1, entry e001.
DO $$
DECLARE
  f1 constant uuid := '00000000-0000-0000-0000-0000000000f1';
  e1 constant uuid := '00000000-0000-0000-0000-00000000e001';
  eb uuid;
  i int;
BEGIN
  eb := gen_random_uuid();   -- not one of company A's entries (another company's, or none)
  BEGIN
    INSERT INTO attachments (company_id, file_name, content_type, size_bytes, sha256, storage_key, created_by)
      VALUES (app_company_id(), 'nothing.pdf', 'application/pdf', 10, repeat('a', 64), repeat('1', 40), f1);
    RAISE EXCEPTION 'FAIL T112a: an attachment belonged to nothing';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO attachments (company_id, document_id, journal_entry_id, file_name, content_type, size_bytes, sha256, storage_key, created_by)
      VALUES (app_company_id(), (SELECT id FROM documents WHERE company_id = app_company_id() LIMIT 1), e1, 'both.pdf', 'application/pdf', 10, repeat('a', 64), repeat('2', 40), f1);
    RAISE EXCEPTION 'FAIL T112b: an attachment belonged to a document and a journal entry';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO attachments (company_id, journal_entry_id, file_name, content_type, size_bytes, sha256, storage_key, created_by)
      VALUES (app_company_id(), eb, 'theirs.pdf', 'application/pdf', 10, repeat('a', 64), repeat('3', 40), f1);
    RAISE EXCEPTION 'FAIL T112c: an attachment was put on a journal entry that is not the company''s';
  EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL; END;

  FOR i IN 1..20 LOOP
    INSERT INTO attachments (company_id, journal_entry_id, file_name, content_type, size_bytes, sha256, storage_key, created_by)
      VALUES (app_company_id(), e1, 'minute-' || i || '.pdf', 'application/pdf', 10, repeat('a', 64), lpad(to_hex(4000 + i), 40, 'b'), f1);
  END LOOP;
  BEGIN
    INSERT INTO attachments (company_id, journal_entry_id, file_name, content_type, size_bytes, sha256, storage_key, created_by)
      VALUES (app_company_id(), e1, 'minute-21.pdf', 'application/pdf', 10, repeat('a', 64), repeat('c', 40), f1);
    RAISE EXCEPTION 'FAIL T112d: a journal entry kept more than 20 attachments';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE attachments SET removed_at = now(), removed_by = f1 WHERE journal_entry_id = e1 AND removed_at IS NULL;

  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM attachments WHERE journal_entry_id = e1) THEN
    RAISE EXCEPTION 'FAIL T112e: company B saw company A''s journal attachments';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', f1::text, true);
  RAISE NOTICE 'PASS T112 an attachment belongs to one document or journal entry of the company, at most 20 each';
END $$;

-- T113: assemblies (087). An assembly is a stock item made of other stock items; a build is of an assembly of the
-- company and kept as made; its production moves name it and add up to no value; another company sees none of it.
-- Company A as f1, warehouse a1; stock item b1 is a part.
DO $$
DECLARE
  f1 constant uuid := '00000000-0000-0000-0000-0000000000f1';
  b1 constant uuid := '00000000-0000-0000-0000-0000000000b1';
  wh constant uuid := '00000000-0000-0000-0000-0000000000a1';
  kit constant uuid := '00000000-0000-0000-0000-000000000fa0';
  svc constant uuid := '00000000-0000-0000-0000-000000000fa1';
  build constant uuid := '00000000-0000-0000-0000-000000000fa2';
  out_value numeric;
BEGIN
  INSERT INTO items (id, company_id, name, type) VALUES (kit, app_company_id(), 'T113 gift box', 'inventory'), (svc, app_company_id(), 'T113 wrapping', 'service');
  BEGIN
    INSERT INTO assembly_builds (company_id, item_id, warehouse_id, quantity, built_on, created_by) VALUES (app_company_id(), kit, wh, 1, '2027-11-10', f1);
    RAISE EXCEPTION 'FAIL T113a: something was built that has no parts';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO item_assembly_parts (company_id, assembly_id, part_id, quantity) VALUES (app_company_id(), kit, svc, 1);
    RAISE EXCEPTION 'FAIL T113b: a service was a part of an assembly';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO item_assembly_parts (company_id, assembly_id, part_id, quantity) VALUES (app_company_id(), svc, b1, 1);
    RAISE EXCEPTION 'FAIL T113c: a service was assembled';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO item_assembly_parts (company_id, assembly_id, part_id, quantity) VALUES (app_company_id(), kit, b1, 2);

  INSERT INTO assembly_builds (id, company_id, item_id, warehouse_id, quantity, built_on, created_by) VALUES (build, app_company_id(), kit, wh, 1, '2027-11-10', f1);
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost) VALUES (app_company_id(), kit, wh, '2027-11-10', 'production', 1, 0);
    RAISE EXCEPTION 'FAIL T113d: a production move named no build';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- The parts out at their cost, the box in at the sum of it.
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, assembly_build_id)
    VALUES (app_company_id(), b1, wh, '2027-11-10', 'production', -2, 0, build);
  SELECT -amount INTO out_value FROM stock_moves WHERE assembly_build_id = build AND quantity < 0;
  -- Checked when the transaction commits; asked for now (pending checks run when the mode turns immediate).
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, amount, assembly_build_id)
      VALUES (app_company_id(), kit, wh, '2027-11-10', 'production', 1, out_value + 1, out_value + 1, build);
    SET CONSTRAINTS assembly_builds_balanced IMMEDIATE;
    RAISE EXCEPTION 'FAIL T113e: a build made value out of nothing';
  EXCEPTION WHEN check_violation THEN NULL; END;
  SET CONSTRAINTS assembly_builds_balanced DEFERRED;
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, amount, assembly_build_id)
    VALUES (app_company_id(), kit, wh, '2027-11-10', 'production', 1, out_value, out_value, build);
  SET CONSTRAINTS assembly_builds_balanced IMMEDIATE;   -- the balanced build passes
  SET CONSTRAINTS assembly_builds_balanced DEFERRED;
  BEGIN
    UPDATE assembly_builds SET quantity = 2 WHERE id = build;
    RAISE EXCEPTION 'FAIL T113f: a build was changed';
  EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;

  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM assembly_builds WHERE id = build) OR EXISTS (SELECT 1 FROM item_assembly_parts WHERE assembly_id = kit) THEN
    RAISE EXCEPTION 'FAIL T113g: company B saw company A''s assembly';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', f1::text, true);
  RAISE NOTICE 'PASS T113 an assembly is built from its parts, moving their value and making none';
END $$;

-- T114: goods received on notes go back on a supplier credit (088). A bill that billed 4 received bags (moving no stock
-- itself) has 4 to send back: 3 go back, 2 more are refused. Company A as f1, supplier c8, item b1 in a1.
DO $$
DECLARE
  c8 constant uuid := '00000000-0000-0000-0000-0000000000c8';
  f1 constant uuid := '00000000-0000-0000-0000-0000000000f1';
  po constant uuid := '00000000-0000-0000-0000-000000000fb0';
  pl constant uuid := '00000000-0000-0000-0000-000000000fb1';
  bill constant uuid := '00000000-0000-0000-0000-000000000fb2';
  bl constant uuid := '00000000-0000-0000-0000-000000000fb3';
  gr constant uuid := '00000000-0000-0000-0000-000000000fb4';
  vc constant uuid := '00000000-0000-0000-0000-000000000fb5';
  item constant uuid := '00000000-0000-0000-0000-0000000000b1';
  wh constant uuid := '00000000-0000-0000-0000-0000000000a1';
  acc constant uuid := '00000000-0000-0000-0000-000000000a40';
BEGIN
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, total) VALUES (po, app_company_id(), 'purchase_order', c8, '2027-11-01', 'ETB', 400);
  INSERT INTO document_lines (id, company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id) VALUES
    (pl, app_company_id(), po, 1, 'Coffee', 10, 40, acc, 400, item);
  UPDATE documents SET status = 'accepted', number = 'PO-T114-1' WHERE id = po;
  INSERT INTO goods_receipts (id, company_id, purchase_order_id, number, received_on, warehouse_id, created_by) VALUES (gr, app_company_id(), po, 'GRN-T114-1', '2027-11-02', wh, f1);
  INSERT INTO goods_receipt_lines (company_id, goods_receipt_id, order_line_id, item_id, quantity, amount) VALUES (app_company_id(), gr, pl, item, 4, 160);

  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, source_document_id, total, amount_due) VALUES
    (bill, app_company_id(), 'bill', c8, '2027-11-03', 'ETB', po, 160, 160);
  INSERT INTO document_lines (id, company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id, source_line_id) VALUES
    (bl, app_company_id(), bill, 1, 'Coffee', 4, 40, acc, 160, item, pl);
  INSERT INTO bill_receipt_matches (company_id, bill_id, bill_line_id, order_line_id, quantity, amount) VALUES (app_company_id(), bill, bl, pl, 4, 160);
  UPDATE documents SET status = 'posted', number = 'BILL-T114-1', journal_entry_id = '00000000-0000-0000-0000-00000000e001' WHERE id = bill;

  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, original_document_id, restock) VALUES
    (vc, app_company_id(), 'vendor_credit', c8, '2027-11-04', 'ETB', bill, true);
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id) VALUES (app_company_id(), item, wh, '2027-11-04', 'purchase_return', -3, 0, vc);
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id) VALUES (app_company_id(), item, wh, '2027-11-04', 'purchase_return', -2, 0, vc);
    RAISE EXCEPTION 'FAIL T114: more went back than the bill billed from its goods received notes';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS T114 goods received on notes go back on a supplier credit, never more than the bill billed';
END $$;

-- T115: variants (089). A variant belongs to another item of the company, of its type, one level deep, with a label used
-- once under its parent; a parent keeps its type; another company's item is never a parent. Company A, B's item b8.
DO $$
DECLARE
  shirt constant uuid := '00000000-0000-0000-0000-000000000fc0';
  medium constant uuid := '00000000-0000-0000-0000-000000000fc1';
BEGIN
  INSERT INTO items (id, company_id, name, type) VALUES (shirt, app_company_id(), 'T115 shirt', 'inventory');
  INSERT INTO items (id, company_id, name, type, parent_item_id, variant_label) VALUES (medium, app_company_id(), 'T115 shirt M', 'inventory', shirt, 'M');
  BEGIN
    INSERT INTO items (company_id, name, type, parent_item_id, variant_label) VALUES (app_company_id(), 'T115 shirt m', 'inventory', shirt, ' m ');
    RAISE EXCEPTION 'FAIL T115a: a parent had two variants with one label';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    INSERT INTO items (company_id, name, type, parent_item_id, variant_label) VALUES (app_company_id(), 'T115 shirt L', 'service', shirt, 'L');
    RAISE EXCEPTION 'FAIL T115b: a variant was of another type than its parent';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO items (company_id, name, type, parent_item_id, variant_label) VALUES (app_company_id(), 'T115 shirt M slim', 'inventory', medium, 'Slim');
    RAISE EXCEPTION 'FAIL T115c: a variant had variants of its own';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO items (company_id, name, type, parent_item_id) VALUES (app_company_id(), 'T115 no label', 'inventory', shirt);
    RAISE EXCEPTION 'FAIL T115d: a variant had no label';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO items (company_id, name, type, parent_item_id, variant_label) VALUES (app_company_id(), 'T115 theirs', 'inventory', '00000000-0000-0000-0000-0000000000b8', 'X');
    RAISE EXCEPTION 'FAIL T115e: another company''s item was a parent';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE items SET type = 'non_inventory' WHERE id = shirt;
    RAISE EXCEPTION 'FAIL T115f: a parent with variants changed its type';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS T115 a variant is an item of its parent''s type, one level deep, its label used once';
END $$;

-- T116: bin locations (090). A location is for a stock item and a warehouse of the company, once each; another company
-- never sees one. Company A: stock item b1 in a1; company B's item b8.
DO $$
DECLARE
  b1 constant uuid := '00000000-0000-0000-0000-0000000000b1';
  wh constant uuid := '00000000-0000-0000-0000-0000000000a1';
  svc constant uuid := '00000000-0000-0000-0000-000000000fd0';
BEGIN
  INSERT INTO items (id, company_id, name, type) VALUES (svc, app_company_id(), 'T116 delivery', 'service');
  INSERT INTO item_locations (company_id, item_id, warehouse_id, bin) VALUES (app_company_id(), b1, wh, 'Aisle 3 / B2');
  BEGIN
    INSERT INTO item_locations (company_id, item_id, warehouse_id, bin) VALUES (app_company_id(), b1, wh, 'Aisle 4');
    RAISE EXCEPTION 'FAIL T116a: an item had two locations in one warehouse';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    INSERT INTO item_locations (company_id, item_id, warehouse_id, bin) VALUES (app_company_id(), svc, wh, 'Shelf 1');
    RAISE EXCEPTION 'FAIL T116b: a service had a bin location';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO item_locations (company_id, item_id, warehouse_id, bin) VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000b8', wh, 'Shelf 1');
    RAISE EXCEPTION 'FAIL T116c: another company''s item had a location here';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM item_locations WHERE item_id = b1) THEN
    RAISE EXCEPTION 'FAIL T116d: company B saw company A''s bin locations';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T116 a bin location is for a stock item and warehouse of the company, once each';
END $$;

-- T117: impairment of fixed assets (091). An impairment is of an active asset of the company, never more than its
-- carrying amount left above the residual value, with its own entry, and kept. Company A, user f1, a roaster on T69's
-- accounts (cost 10,000, residual 1,000: 9,000 left).
DO $$
DECLARE
  van constant uuid := '00000000-0000-0000-0000-000000000fe1';
  imp constant uuid := '00000000-0000-0000-0000-000000000fe0';
  e constant uuid := '00000000-0000-0000-0000-00000000e917';
BEGIN
  INSERT INTO fixed_assets (id, company_id, code, name, asset_account_id, depreciation_account_id, expense_account_id, acquired_on, cost, residual_value, method, useful_life_months, depreciation_starts_on, created_by) VALUES
    (van, app_company_id(), 'ROAST-117', 'T117 roaster', '00000000-0000-0000-0000-0000000069a1', '00000000-0000-0000-0000-0000000069a2', '00000000-0000-0000-0000-0000000069a3',
     '2027-08-01', 10000, 1000, 'straight_line', 60, '2027-09-01', '00000000-0000-0000-0000-0000000000f1');
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
    (e, app_company_id(), 9917, '2027-09-15', 'ETB', 'asset_impairment', imp);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (app_company_id(), e, 1, '00000000-0000-0000-0000-0000000069a3', 5000, 0, 5000),
    (app_company_id(), e, 2, '00000000-0000-0000-0000-0000000069a2', 0, 5000, -5000);
  BEGIN
    INSERT INTO asset_impairments (company_id, asset_id, impaired_on, amount, reason, entry_id, created_by)
      VALUES (app_company_id(), van, '2027-09-15', 9000.01, 'Crashed', e, '00000000-0000-0000-0000-0000000000f1');
    RAISE EXCEPTION 'FAIL T117a: an asset was written down below its residual value';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO asset_impairments (company_id, asset_id, impaired_on, amount, reason, entry_id, created_by)
      VALUES (app_company_id(), van, '2027-09-15', 5000, 'Crashed', '00000000-0000-0000-0000-00000000e692', '00000000-0000-0000-0000-0000000000f1');
    RAISE EXCEPTION 'FAIL T117b: an impairment named an entry that is not its own';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO asset_impairments (id, company_id, asset_id, impaired_on, amount, reason, entry_id, created_by)
    VALUES (imp, app_company_id(), van, '2027-09-15', 5000, 'Crashed', e, '00000000-0000-0000-0000-0000000000f1');
  BEGIN
    UPDATE asset_impairments SET amount = 1000 WHERE id = imp;
    RAISE EXCEPTION 'FAIL T117c: an impairment was changed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM asset_impairments WHERE id = imp) THEN
    RAISE EXCEPTION 'FAIL T117d: company B saw company A''s impairment';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T117 an impairment writes an asset down no further than its residual value, with its own entry, and is kept';
END $$;
-- T118: revaluation of fixed assets (092). A press on T69's accounts (cost 10,000, residual 1,000) is revalued up to
-- 12,000 (2,000 to the surplus), down to 7,000 (2,000 off the surplus, 3,000 through profit or loss), then up to 8,000
-- (1,000 back through profit or loss). The split is exact, the carrying amount is the books', the surplus an equity
-- account, each names its own entry and is kept; impairment then stops at the revalued carrying amount.
DO $$
DECLARE
  press constant uuid := '00000000-0000-0000-0000-000000000fe2';
  surplus constant uuid := '00000000-0000-0000-0000-0000000118a1';
  r1 constant uuid := '00000000-0000-0000-0000-0000000118b1';
  r2 constant uuid := '00000000-0000-0000-0000-0000000118b2';
  r3 constant uuid := '00000000-0000-0000-0000-0000000118b3';
  e1 constant uuid := '00000000-0000-0000-0000-0000000118e1';
  e2 constant uuid := '00000000-0000-0000-0000-0000000118e2';
  e3 constant uuid := '00000000-0000-0000-0000-0000000118e3';
  u constant uuid := '00000000-0000-0000-0000-0000000000f1';
BEGIN
  INSERT INTO accounts (id, company_id, code, name, type) VALUES (surplus, app_company_id(), '3118', 'T118 revaluation surplus', 'equity');
  INSERT INTO fixed_assets (id, company_id, code, name, asset_account_id, depreciation_account_id, expense_account_id, acquired_on, cost, residual_value, method, useful_life_months, depreciation_starts_on, created_by) VALUES
    (press, app_company_id(), 'PRESS-118', 'T118 press', '00000000-0000-0000-0000-0000000069a1', '00000000-0000-0000-0000-0000000069a2', '00000000-0000-0000-0000-0000000069a3',
     '2027-08-01', 10000, 1000, 'straight_line', 60, '2027-09-01', u);
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
    (e1, app_company_id(), 9918, '2027-09-30', 'ETB', 'asset_revaluation', r1),
    (e2, app_company_id(), 9919, '2027-10-31', 'ETB', 'asset_revaluation', r2),
    (e3, app_company_id(), 9920, '2027-11-30', 'ETB', 'asset_revaluation', r3);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (app_company_id(), e1, 1, '00000000-0000-0000-0000-0000000069a1', 2000, 0, 2000), (app_company_id(), e1, 2, surplus, 0, 2000, -2000),
    (app_company_id(), e2, 1, surplus, 2000, 0, 2000), (app_company_id(), e2, 2, '00000000-0000-0000-0000-0000000069a3', 3000, 0, 3000),
    (app_company_id(), e2, 3, '00000000-0000-0000-0000-0000000069a2', 0, 5000, -5000),
    (app_company_id(), e3, 1, '00000000-0000-0000-0000-0000000069a1', 1000, 0, 1000), (app_company_id(), e3, 2, '00000000-0000-0000-0000-0000000069a3', 0, 1000, -1000);
  BEGIN
    INSERT INTO asset_revaluations (id, company_id, asset_id, revalued_on, fair_value, carrying_before, to_surplus, to_profit, surplus_account_id, reason, entry_id, created_by)
      VALUES (r1, app_company_id(), press, '2027-09-30', 12000, 10000, 1500, 500, surplus, 'Valuer report', e1, u);
    RAISE EXCEPTION 'FAIL T118a: a first increase went through profit or loss';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO asset_revaluations (id, company_id, asset_id, revalued_on, fair_value, carrying_before, to_surplus, to_profit, surplus_account_id, reason, entry_id, created_by)
      VALUES (r1, app_company_id(), press, '2027-09-30', 12000, 9000, 3000, 0, surplus, 'Valuer report', e1, u);
    RAISE EXCEPTION 'FAIL T118b: a revaluation started from a carrying amount the books do not have';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO asset_revaluations (id, company_id, asset_id, revalued_on, fair_value, carrying_before, to_surplus, to_profit, surplus_account_id, reason, entry_id, created_by)
      VALUES (r1, app_company_id(), press, '2027-09-30', 12000, 10000, 2000, 0, '00000000-0000-0000-0000-0000000069a3', 'Valuer report', e1, u);
    RAISE EXCEPTION 'FAIL T118c: the surplus went to an expense account';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO asset_revaluations (id, company_id, asset_id, revalued_on, fair_value, carrying_before, to_surplus, to_profit, surplus_account_id, reason, entry_id, created_by)
      VALUES (r1, app_company_id(), press, '2027-09-30', 500, 10000, 0, -9500, surplus, 'Valuer report', e1, u);
    RAISE EXCEPTION 'FAIL T118d: an asset was revalued below its residual value';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO asset_revaluations (id, company_id, asset_id, revalued_on, fair_value, carrying_before, to_surplus, to_profit, surplus_account_id, reason, entry_id, created_by)
      VALUES (r1, app_company_id(), press, '2027-09-30', 12000, 10000, 2000, 0, surplus, 'Valuer report', e2, u);
    RAISE EXCEPTION 'FAIL T118e: a revaluation named an entry that is not its own';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO asset_revaluations (id, company_id, asset_id, revalued_on, fair_value, carrying_before, to_surplus, to_profit, surplus_account_id, reason, entry_id, created_by)
    VALUES (r1, app_company_id(), press, '2027-09-30', 12000, 10000, 2000, 0, surplus, 'Valuer report', e1, u);
  BEGIN
    INSERT INTO asset_revaluations (id, company_id, asset_id, revalued_on, fair_value, carrying_before, to_surplus, to_profit, surplus_account_id, reason, entry_id, created_by)
      VALUES (r2, app_company_id(), press, '2027-10-31', 7000, 12000, -5000, 0, surplus, 'Market fell', e2, u);
    RAISE EXCEPTION 'FAIL T118f: a decrease took more off the surplus than the asset had there';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO asset_revaluations (id, company_id, asset_id, revalued_on, fair_value, carrying_before, to_surplus, to_profit, surplus_account_id, reason, entry_id, created_by)
    VALUES (r2, app_company_id(), press, '2027-10-31', 7000, 12000, -2000, -3000, surplus, 'Market fell', e2, u);
  INSERT INTO asset_revaluations (id, company_id, asset_id, revalued_on, fair_value, carrying_before, to_surplus, to_profit, surplus_account_id, reason, entry_id, created_by)
    VALUES (r3, app_company_id(), press, '2027-11-30', 8000, 7000, 0, 1000, surplus, 'Partial recovery', e3, u);
END $$;
DO $$
DECLARE
  press constant uuid := '00000000-0000-0000-0000-000000000fe2';
  imp constant uuid := '00000000-0000-0000-0000-0000000118c1';
  e4 constant uuid := '00000000-0000-0000-0000-0000000118e4';
BEGIN
  BEGIN
    PERFORM asset_carrying_amount(app_company_id(), press);
    RAISE EXCEPTION 'FAIL T118g: the application role called the carrying amount function itself';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
    (e4, app_company_id(), 9921, '2027-12-01', 'ETB', 'asset_impairment', imp);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (app_company_id(), e4, 1, '00000000-0000-0000-0000-0000000069a3', 7000.01, 0, 7000.01),
    (app_company_id(), e4, 2, '00000000-0000-0000-0000-0000000069a2', 0, 7000.01, -7000.01);
  IF (SELECT count(*) FROM asset_revaluations WHERE asset_id = press) <> 3 THEN
    RAISE EXCEPTION 'FAIL T118h: the three revaluations were not all kept';
  END IF;
  BEGIN
    INSERT INTO asset_impairments (id, company_id, asset_id, impaired_on, amount, reason, entry_id, created_by)
      VALUES (imp, app_company_id(), press, '2027-12-01', 7000.01, 'Crashed', e4, '00000000-0000-0000-0000-0000000000f1');
    RAISE EXCEPTION 'FAIL T118i: an impairment went past the revalued carrying amount above the residual value (7,000.00)';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE asset_revaluations SET fair_value = 9000 WHERE asset_id = press;
    RAISE EXCEPTION 'FAIL T118j: a revaluation was changed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM asset_revaluations WHERE asset_id = press) THEN
    RAISE EXCEPTION 'FAIL T118k: company B saw company A''s revaluations';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T118 a revaluation moves an asset to fair value through the surplus or profit or loss, exactly, and is kept';
END $$;
-- T119: grants for NGOs (093). A grant is of a project of the company; its budget lines are expense accounts; a
-- restricted grant with a budget takes expenses only on its budget lines (credits and reversals let through), and
-- an unrestricted one takes any. Company A, user f1, on T69's accounts plus a travel account of its own.
DO $$
DECLARE
  grant_p constant uuid := '00000000-0000-0000-0000-0000000119d1';
  place constant uuid := '00000000-0000-0000-0000-0000000119d2';
  travel constant uuid := '00000000-0000-0000-0000-0000000119a1';
  supplies constant uuid := '00000000-0000-0000-0000-0000000069a3';
  bank constant uuid := '00000000-0000-0000-0000-0000000069a1';
  e1 constant uuid := '00000000-0000-0000-0000-0000000119e1';
  e2 constant uuid := '00000000-0000-0000-0000-0000000119e2';
  e3 constant uuid := '00000000-0000-0000-0000-0000000119e3';
  e4 constant uuid := '00000000-0000-0000-0000-0000000119e4';
BEGIN
  INSERT INTO accounts (id, company_id, code, name, type) VALUES (travel, app_company_id(), '6119', 'T119 travel', 'expense');
  INSERT INTO dimensions (id, company_id, kind, code, name) VALUES
    (grant_p, app_company_id(), 'project', 'GR-119', 'T119 water grant'), (place, app_company_id(), 'location', 'LOC-119', 'T119 field office');
  BEGIN
    INSERT INTO project_grants (project_id, company_id, award) VALUES (place, app_company_id(), 50000);
    RAISE EXCEPTION 'FAIL T119a: a location was set up as a grant';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO project_grants (project_id, company_id, award, reference) VALUES (grant_p, app_company_id(), 50000, 'WASH-2027-01');
  BEGIN
    INSERT INTO grant_budget_lines (company_id, project_id, account_id, amount) VALUES (app_company_id(), grant_p, bank, 1000);
    RAISE EXCEPTION 'FAIL T119b: a grant budget line was on an asset account';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO grant_budget_lines (company_id, project_id, account_id, amount) VALUES (app_company_id(), grant_p, supplies, 20000);

  -- On its budget line: posted.
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency) VALUES (e1, app_company_id(), 9922, '2027-09-20', 'ETB');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, project_id) VALUES
    (app_company_id(), e1, 1, supplies, 100, 0, 100, grant_p), (app_company_id(), e1, 2, bank, 0, 100, -100, NULL);
  -- Off its budget: refused.
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency) VALUES (e2, app_company_id(), 9923, '2027-09-20', 'ETB');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, project_id) VALUES
      (app_company_id(), e2, 1, travel, 100, 0, 100, grant_p), (app_company_id(), e2, 2, bank, 0, 100, -100, NULL);
    RAISE EXCEPTION 'FAIL T119c: a restricted grant was spent off its budget lines';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- A credit off its budget, and a reversal: let through.
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency) VALUES (e3, app_company_id(), 9924, '2027-09-21', 'ETB');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, project_id) VALUES
    (app_company_id(), e3, 1, bank, 50, 0, 50, NULL), (app_company_id(), e3, 2, travel, 0, 50, -50, grant_p);
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES (e4, app_company_id(), 9925, '2027-09-22', 'ETB', 'reversal', e3);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, project_id) VALUES
    (app_company_id(), e4, 1, travel, 50, 0, 50, grant_p), (app_company_id(), e4, 2, bank, 0, 50, -50, NULL);
  -- Unrestricted: any account.
  UPDATE project_grants SET restricted = false WHERE project_id = grant_p;
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency) VALUES (e2, app_company_id(), 9923, '2027-09-23', 'ETB');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, project_id) VALUES
      (app_company_id(), e2, 1, travel, 100, 0, 100, grant_p), (app_company_id(), e2, 2, bank, 0, 100, -100, NULL);
  EXCEPTION WHEN check_violation THEN
    RAISE EXCEPTION 'FAIL T119d: an unrestricted grant refused an expense';
  END;
  BEGIN
    UPDATE project_grants SET project_id = place WHERE project_id = grant_p;
    RAISE EXCEPTION 'FAIL T119e: a grant moved to another dimension';
  EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL; END;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM project_grants WHERE project_id = grant_p) OR EXISTS (SELECT 1 FROM grant_budget_lines WHERE project_id = grant_p) THEN
    RAISE EXCEPTION 'FAIL T119f: company B saw company A''s grant';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T119 a restricted grant is spent only on its budget lines, an unrestricted one on any, and each stays its company''s';
END $$;
-- T120: custom tags (094). A tag's name is the company's once in any case; a tagging names an active tag and one
-- document or journal entry of the company, once; taggings are taken off, never changed; tags are never deleted.
-- Company A, user f1, on T119's entry.
DO $$
DECLARE
  fair constant uuid := '00000000-0000-0000-0000-0000000120a1';
  old_tag constant uuid := '00000000-0000-0000-0000-0000000120a2';
  e1 constant uuid := '00000000-0000-0000-0000-0000000119e1';
  u constant uuid := '00000000-0000-0000-0000-0000000000f1';
BEGIN
  INSERT INTO tags (id, company_id, name) VALUES (fair, app_company_id(), 'Trade fair 2027'), (old_tag, app_company_id(), 'Old campaign');
  BEGIN
    INSERT INTO tags (company_id, name) VALUES (app_company_id(), ' trade FAIR 2027 ');
    RAISE EXCEPTION 'FAIL T120a: a tag name was used twice';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  INSERT INTO transaction_tags (company_id, tag_id, journal_entry_id, created_by) VALUES (app_company_id(), fair, e1, u);
  BEGIN
    INSERT INTO transaction_tags (company_id, tag_id, journal_entry_id, created_by) VALUES (app_company_id(), fair, e1, u);
    RAISE EXCEPTION 'FAIL T120b: a transaction had the same tag twice';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    INSERT INTO transaction_tags (company_id, tag_id, created_by) VALUES (app_company_id(), fair, u);
    RAISE EXCEPTION 'FAIL T120c: a tagging named no transaction';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO transaction_tags (company_id, tag_id, document_id, created_by) VALUES (app_company_id(), fair, gen_random_uuid(), u);
    RAISE EXCEPTION 'FAIL T120d: a tagging named a document that is not the company''s';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE tags SET is_active = false WHERE id = old_tag;
  BEGIN
    INSERT INTO transaction_tags (company_id, tag_id, journal_entry_id, created_by) VALUES (app_company_id(), old_tag, e1, u);
    RAISE EXCEPTION 'FAIL T120e: a transaction was tagged with a tag turned off';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE transaction_tags SET tag_id = old_tag WHERE tag_id = fair;
    RAISE EXCEPTION 'FAIL T120f: a tagging was changed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM tags WHERE id = old_tag;
    RAISE EXCEPTION 'FAIL T120g: a tag was deleted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  DELETE FROM transaction_tags WHERE tag_id = fair AND journal_entry_id = e1;   -- taken off
  INSERT INTO transaction_tags (company_id, tag_id, journal_entry_id, created_by) VALUES (app_company_id(), fair, e1, u);
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM tags WHERE id = fair) OR EXISTS (SELECT 1 FROM transaction_tags WHERE tag_id = fair) THEN
    RAISE EXCEPTION 'FAIL T120h: company B saw company A''s tags';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T120 a tag is named once, put on a company''s transaction once while it is on, and never changed or deleted';
END $$;
-- T121: leases (095). A finance lease of two payments of 1,000 in arrears at 12% (present value 1,970.40) is paid
-- 19.70 interest + 980.30 off the liability, then 9.90 + 990.10 (the last clears what is owed); payments go in order,
-- split by the books, each with its own entry, and are kept; terms are fixed once paid; an operating lease payment
-- has no interest. Company A, user f1, on T69's asset accounts.
DO $$
DECLARE
  liab constant uuid := '00000000-0000-0000-0000-0000000121a1';
  intr constant uuid := '00000000-0000-0000-0000-0000000121a2';
  fa constant uuid := '00000000-0000-0000-0000-0000000121f1';
  fin constant uuid := '00000000-0000-0000-0000-0000000121c1';
  opl constant uuid := '00000000-0000-0000-0000-0000000121c2';
  e0 constant uuid := '00000000-0000-0000-0000-0000000121e0';
  e1 constant uuid := '00000000-0000-0000-0000-0000000121e1';
  e2 constant uuid := '00000000-0000-0000-0000-0000000121e2';
  e3 constant uuid := '00000000-0000-0000-0000-0000000121e3';
  p1 constant uuid := '00000000-0000-0000-0000-0000000121d1';
  p2 constant uuid := '00000000-0000-0000-0000-0000000121d2';
  p3 constant uuid := '00000000-0000-0000-0000-0000000121d3';
  u constant uuid := '00000000-0000-0000-0000-0000000000f1';
BEGIN
  INSERT INTO accounts (id, company_id, code, name, type) VALUES
    (liab, app_company_id(), '2121', 'T121 lease liability', 'liability'), (intr, app_company_id(), '6121', 'T121 lease interest', 'expense');
  INSERT INTO fixed_assets (id, company_id, code, name, asset_account_id, depreciation_account_id, expense_account_id, acquired_on, cost, method, useful_life_months, depreciation_starts_on, created_by) VALUES
    (fa, app_company_id(), 'LEASE-121', 'T121 leased press', '00000000-0000-0000-0000-0000000069a1', '00000000-0000-0000-0000-0000000069a2', '00000000-0000-0000-0000-0000000069a3',
     '2027-10-01', 1970.40, 'straight_line', 2, '2027-10-01', u);
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
    (e0, app_company_id(), 9926, '2027-10-01', 'ETB', 'lease', fin),
    (e1, app_company_id(), 9927, '2027-10-31', 'ETB', 'lease_payment', p1),
    (e2, app_company_id(), 9928, '2027-11-30', 'ETB', 'lease_payment', p2),
    (e3, app_company_id(), 9929, '2027-10-31', 'ETB', 'lease_payment', p3);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (app_company_id(), e0, 1, '00000000-0000-0000-0000-0000000069a1', 1970.40, 0, 1970.40), (app_company_id(), e0, 2, liab, 0, 1970.40, -1970.40),
    (app_company_id(), e1, 1, liab, 980.30, 0, 980.30), (app_company_id(), e1, 2, intr, 19.70, 0, 19.70), (app_company_id(), e1, 3, '00000000-0000-0000-0000-0000000069a1', 0, 1000, -1000),
    (app_company_id(), e2, 1, liab, 990.10, 0, 990.10), (app_company_id(), e2, 2, intr, 9.90, 0, 9.90), (app_company_id(), e2, 3, '00000000-0000-0000-0000-0000000069a1', 0, 1000, -1000),
    (app_company_id(), e3, 1, intr, 500, 0, 500), (app_company_id(), e3, 2, '00000000-0000-0000-0000-0000000069a1', 0, 500, -500);
  BEGIN
    INSERT INTO leases (id, company_id, code, name, kind, starts_on, months, payment, annual_rate, present_value, liability_account_id, interest_account_id, fixed_asset_id, commencement_entry_id, created_by)
      VALUES (fin, app_company_id(), 'L-121', 'T121 press lease', 'finance', '2027-10-01', 2, 1000, 0.12, 1970.40, intr, intr, fa, e0, u);
    RAISE EXCEPTION 'FAIL T121a: a finance lease''s liability was an expense account';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO leases (id, company_id, code, name, kind, starts_on, months, payment, annual_rate, present_value, liability_account_id, interest_account_id, fixed_asset_id, commencement_entry_id, created_by)
    VALUES (fin, app_company_id(), 'L-121', 'T121 press lease', 'finance', '2027-10-01', 2, 1000, 0.12, 1970.40, liab, intr, fa, e0, u);
  BEGIN
    INSERT INTO lease_payments (id, company_id, lease_id, number, paid_on, amount, interest, principal, entry_id, created_by)
      VALUES (p2, app_company_id(), fin, 2, '2027-11-30', 1000, 9.90, 990.10, e2, u);
    RAISE EXCEPTION 'FAIL T121b: a lease was paid out of order';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO lease_payments (id, company_id, lease_id, number, paid_on, amount, interest, principal, entry_id, created_by)
      VALUES (p1, app_company_id(), fin, 1, '2027-10-31', 1000, 10, 990, e1, u);
    RAISE EXCEPTION 'FAIL T121c: a finance lease payment took interest the books do not';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO lease_payments (id, company_id, lease_id, number, paid_on, amount, interest, principal, entry_id, created_by)
    VALUES (p1, app_company_id(), fin, 1, '2027-10-31', 1000, 19.70, 980.30, e1, u);
  BEGIN
    UPDATE leases SET months = 3 WHERE id = fin;
    RAISE EXCEPTION 'FAIL T121d: a paid lease''s terms changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE leases SET name = 'T121 press lease (renamed)' WHERE id = fin;
  BEGIN
    INSERT INTO lease_payments (id, company_id, lease_id, number, paid_on, amount, interest, principal, entry_id, created_by)
      VALUES (p2, app_company_id(), fin, 2, '2027-11-30', 1000, 9.80, 990.20, e2, u);
    RAISE EXCEPTION 'FAIL T121e: the last payment did not clear what was owed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO lease_payments (id, company_id, lease_id, number, paid_on, amount, interest, principal, entry_id, created_by)
    VALUES (p2, app_company_id(), fin, 2, '2027-11-30', 1000, 9.90, 990.10, e2, u);

  INSERT INTO leases (id, company_id, code, name, kind, starts_on, months, payment, expense_account_id, created_by)
    VALUES (opl, app_company_id(), 'L-121-OP', 'T121 shop lease', 'operating', '2027-10-01', 12, 500, intr, u);
  BEGIN
    INSERT INTO lease_payments (id, company_id, lease_id, number, paid_on, amount, interest, principal, entry_id, created_by)
      VALUES (p3, app_company_id(), opl, 1, '2027-10-31', 500, 50, 450, e3, u);
    RAISE EXCEPTION 'FAIL T121f: an operating lease payment took interest';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO lease_payments (id, company_id, lease_id, number, paid_on, amount, interest, principal, entry_id, created_by)
    VALUES (p3, app_company_id(), opl, 1, '2027-10-31', 500, 0, 0, e3, u);
  BEGIN
    UPDATE lease_payments SET amount = 1 WHERE id = p3;
    RAISE EXCEPTION 'FAIL T121g: a lease payment was changed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM leases WHERE id IN (fin, opl)) OR EXISTS (SELECT 1 FROM lease_payments WHERE lease_id IN (fin, opl)) THEN
    RAISE EXCEPTION 'FAIL T121h: company B saw company A''s leases';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T121 a lease is paid in order, a finance lease split by the effective interest to the cent and cleared, each payment kept';
END $$;
-- T122: serial numbers (096). An item tracked by serial number moves one unit of one serial at a time; a serial is in
-- stock once at most; one sold can come back; its moves name a serial of its own. Company A as f1, warehouse a1.
DO $$
DECLARE
  wh constant uuid := '00000000-0000-0000-0000-0000000000a1';
  phone constant uuid := '00000000-0000-0000-0000-000000000ef5';
  s1 constant uuid := '00000000-0000-0000-0000-000000000ef6';
  s2 constant uuid := '00000000-0000-0000-0000-000000000ef7';
  q numeric;
BEGIN
  INSERT INTO items (id, company_id, name, type, tracking) VALUES (phone, app_company_id(), 'T122 handset', 'inventory', 'serial');
  INSERT INTO stock_batches (id, company_id, item_id, number) VALUES (s1, app_company_id(), phone, 'IMEI-350001'), (s2, app_company_id(), phone, 'IMEI-350002');
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, batch_id) VALUES (app_company_id(), phone, wh, '2027-11-01', 'purchase', 2, 300, s1);
    RAISE EXCEPTION 'FAIL T122a: two units moved under one serial number';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost) VALUES (app_company_id(), phone, wh, '2027-11-01', 'purchase', 1, 300);
    RAISE EXCEPTION 'FAIL T122b: a serialised item moved without its serial number';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, batch_id) VALUES
    (app_company_id(), phone, wh, '2027-11-01', 'purchase', 1, 300, s1), (app_company_id(), phone, wh, '2027-11-01', 'purchase', 1, 300, s2);
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, batch_id) VALUES (app_company_id(), phone, wh, '2027-11-02', 'purchase', 1, 300, s1);
    RAISE EXCEPTION 'FAIL T122c: a serial number came into stock twice';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, batch_id) VALUES (app_company_id(), phone, wh, '2027-11-03', 'sale', -1, 0, s1);
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, batch_id) VALUES (app_company_id(), phone, wh, '2027-11-03', 'sale', -1, 0, s1);
    RAISE EXCEPTION 'FAIL T122d: a serial number sold twice';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, batch_id) VALUES (app_company_id(), phone, wh, '2027-11-04', 'sale_return', 1, 300, s1);
  SELECT sum(quantity) INTO q FROM batch_balances WHERE item_id = phone;
  IF q <> 2 THEN
    RAISE EXCEPTION 'FAIL T122e: the handsets in stock are % (expected 2: one returned, one never sold)', q;
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM stock_batches WHERE item_id = phone) THEN
    RAISE EXCEPTION 'FAIL T122f: company B saw company A''s serial numbers';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T122 a serialised item moves one unit of one serial at a time, and a serial is in stock once at most';
END $$;

-- T123: bundles delivered on notes (097). A gift box of 2 bags and a card leaves on a delivery note; a box of a card
-- only (no stock part) does not. The order's invoice bills the boxes and cannot take their bags out again; its credit
-- note brings back the 4 bags of the 2 boxes billed, never a fifth. A box whose bags another order's invoice took out
-- is not delivered on that order's note. Company A as f1, customer c1, bags b1 in a1, income account a40.
DO $$
DECLARE
  c1 constant uuid := '00000000-0000-0000-0000-0000000000c1';
  f1 constant uuid := '00000000-0000-0000-0000-0000000000f1';
  bags constant uuid := '00000000-0000-0000-0000-0000000000b1';
  wh constant uuid := '00000000-0000-0000-0000-0000000000a1';
  acc constant uuid := '00000000-0000-0000-0000-000000000a40';
  card constant uuid := '00000000-0000-0000-0000-000000001230';
  box constant uuid := '00000000-0000-0000-0000-000000001231';
  plain constant uuid := '00000000-0000-0000-0000-000000001232';
  so constant uuid := '00000000-0000-0000-0000-000000001233';
  l1 constant uuid := '00000000-0000-0000-0000-000000001234';
  l2 constant uuid := '00000000-0000-0000-0000-000000001235';
  dn constant uuid := '00000000-0000-0000-0000-000000001236';
  inv constant uuid := '00000000-0000-0000-0000-000000001237';
  il constant uuid := '00000000-0000-0000-0000-000000001238';
  cn constant uuid := '00000000-0000-0000-0000-000000001239';
  so2 constant uuid := '00000000-0000-0000-0000-00000000123a';
  l3 constant uuid := '00000000-0000-0000-0000-00000000123b';
  inv2 constant uuid := '00000000-0000-0000-0000-00000000123c';
  dn2 constant uuid := '00000000-0000-0000-0000-00000000123d';
BEGIN
  INSERT INTO items (id, company_id, name, type) VALUES (card, app_company_id(), 'T123 card', 'non_inventory'),
    (box, app_company_id(), 'T123 gift box', 'bundle'), (plain, app_company_id(), 'T123 card box', 'bundle');
  INSERT INTO item_components (company_id, bundle_id, component_id, quantity) VALUES
    (app_company_id(), box, bags, 2), (app_company_id(), box, card, 1), (app_company_id(), plain, card, 1);
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost) VALUES (app_company_id(), bags, wh, '2027-11-20', 'purchase', 20, 50);

  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, total) VALUES (so, app_company_id(), 'sales_order', c1, '2027-11-20', 'ETB', 4600);
  INSERT INTO document_lines (id, company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id) VALUES
    (l1, app_company_id(), so, 1, 'Gift box', 3, 1500, acc, 4500, box), (l2, app_company_id(), so, 2, 'Card box', 1, 100, acc, 100, plain);
  UPDATE documents SET status = 'accepted', number = 'SO-T123-1' WHERE id = so;
  INSERT INTO delivery_notes (id, company_id, sales_order_id, number, delivered_on, warehouse_id, created_by) VALUES (dn, app_company_id(), so, 'DN-T123-1', '2027-11-21', wh, f1);
  INSERT INTO delivery_note_lines (company_id, delivery_note_id, order_line_id, item_id, quantity) VALUES (app_company_id(), dn, l1, box, 2);
  BEGIN
    INSERT INTO delivery_note_lines (company_id, delivery_note_id, order_line_id, item_id, quantity) VALUES (app_company_id(), dn, l2, plain, 1);
    RAISE EXCEPTION 'FAIL T123a: a bundle with no stock part was delivered on a note';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO delivery_note_lines (company_id, delivery_note_id, order_line_id, item_id, quantity) VALUES (app_company_id(), dn, l1, box, 2);
    RAISE EXCEPTION 'FAIL T123b: more boxes were delivered than were ordered';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, delivery_note_id) VALUES (app_company_id(), bags, wh, '2027-11-21', 'sale', -4, 0, dn);

  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, source_document_id, total, amount_due) VALUES
    (inv, app_company_id(), 'invoice', c1, '2027-11-22', 'ETB', so, 3000, 3000);
  INSERT INTO document_lines (id, company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id, source_line_id) VALUES
    (il, app_company_id(), inv, 1, 'Gift box', 2, 1500, acc, 3000, box, l1);
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id) VALUES (app_company_id(), bags, wh, '2027-11-22', 'sale', -4, 0, inv);
    RAISE EXCEPTION 'FAIL T123c: the invoice took out again the bags of boxes delivered on a note';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO invoice_delivery_matches (company_id, invoice_id, invoice_line_id, order_line_id, quantity) VALUES (app_company_id(), inv, il, l1, 2);
  UPDATE documents SET status = 'posted', number = 'INV-T123-1', journal_entry_id = '00000000-0000-0000-0000-00000000e001' WHERE id = inv;

  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, original_document_id, restock) VALUES
    (cn, app_company_id(), 'credit_note', c1, '2027-11-23', 'ETB', inv, true);
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id) VALUES (app_company_id(), bags, wh, '2027-11-23', 'sale_return', 4, 50, cn);
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id) VALUES (app_company_id(), bags, wh, '2027-11-23', 'sale_return', 1, 50, cn);
    RAISE EXCEPTION 'FAIL T123d: more bags came back than the boxes billed from the note held';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- Another order: its invoice took the bags of a box out itself, so that box is not delivered on a note as well.
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, total) VALUES (so2, app_company_id(), 'sales_order', c1, '2027-11-20', 'ETB', 1500);
  INSERT INTO document_lines (id, company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id) VALUES
    (l3, app_company_id(), so2, 1, 'Gift box', 2, 1500, acc, 3000, box);
  UPDATE documents SET status = 'accepted', number = 'SO-T123-2' WHERE id = so2;
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, source_document_id, total, amount_due) VALUES
    (inv2, app_company_id(), 'invoice', c1, '2027-11-22', 'ETB', so2, 1500, 1500);
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id) VALUES (app_company_id(), bags, wh, '2027-11-22', 'sale', -2, 0, inv2);
  INSERT INTO delivery_notes (id, company_id, sales_order_id, number, delivered_on, warehouse_id, created_by) VALUES (dn2, app_company_id(), so2, 'DN-T123-2', '2027-11-22', wh, f1);
  BEGIN
    INSERT INTO delivery_note_lines (company_id, delivery_note_id, order_line_id, item_id, quantity) VALUES (app_company_id(), dn2, l3, box, 1);
    RAISE EXCEPTION 'FAIL T123e: a box was delivered whose bags an invoice of the order took out';
  EXCEPTION WHEN check_violation THEN NULL; END;

  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM delivery_note_lines WHERE item_id = box) THEN
    RAISE EXCEPTION 'FAIL T123f: company B saw company A''s delivered bundles';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T123 a bundle leaves on a delivery note as its stock parts, billed without moving them again, and comes back within them';
END $$;

-- T124: bins (098). A bin's code is its warehouse's once, whatever its case; a bin stays in its warehouse, is never
-- deleted and not archived while items are kept in it. An item is kept in one active bin of the warehouse, and only a
-- stock item. Company A as f1, bags b1 in warehouse a1, the T123 card (not stock).
DO $$
DECLARE
  wh constant uuid := '00000000-0000-0000-0000-0000000000a1';
  van constant uuid := '00000000-0000-0000-0000-000000001240';
  a01 constant uuid := '00000000-0000-0000-0000-000000001241';
  a02 constant uuid := '00000000-0000-0000-0000-000000001242';
  v01 constant uuid := '00000000-0000-0000-0000-000000001243';
  bags constant uuid := '00000000-0000-0000-0000-0000000000b1';
  card constant uuid := '00000000-0000-0000-0000-000000001230';
BEGIN
  INSERT INTO warehouses (id, company_id, name) VALUES (van, app_company_id(), 'T124 van');
  INSERT INTO bins (id, company_id, warehouse_id, code) VALUES (a01, app_company_id(), wh, 'A-01'), (a02, app_company_id(), wh, 'A-02'), (v01, app_company_id(), van, 'A-01');
  BEGIN
    INSERT INTO bins (company_id, warehouse_id, code) VALUES (app_company_id(), wh, ' a-01');
    RAISE EXCEPTION 'FAIL T124a: a bin code was used twice in a warehouse';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    UPDATE bins SET warehouse_id = van WHERE id = a02;
    RAISE EXCEPTION 'FAIL T124b: a bin moved to another warehouse';
  EXCEPTION WHEN check_violation THEN NULL; END;

  INSERT INTO item_bins (company_id, item_id, warehouse_id, bin_id) VALUES (app_company_id(), bags, wh, a01);
  BEGIN
    INSERT INTO item_bins (company_id, item_id, warehouse_id, bin_id) VALUES (app_company_id(), bags, wh, a02);
    RAISE EXCEPTION 'FAIL T124c: an item was kept in two bins of one warehouse';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    INSERT INTO item_bins (company_id, item_id, warehouse_id, bin_id) VALUES (app_company_id(), bags, van, a02);
    RAISE EXCEPTION 'FAIL T124d: an item was kept in a bin of another warehouse';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO item_bins (company_id, item_id, warehouse_id, bin_id) VALUES (app_company_id(), card, wh, a02);
    RAISE EXCEPTION 'FAIL T124e: an item that is not stock was kept in a bin';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE bins SET is_active = false WHERE id = a01;
    RAISE EXCEPTION 'FAIL T124f: a bin was archived with items kept in it';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    DELETE FROM bins WHERE id = a02;
    RAISE EXCEPTION 'FAIL T124g: a bin was deleted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE item_bins SET bin_id = a02 WHERE item_id = bags AND warehouse_id = wh;
  UPDATE bins SET is_active = false WHERE id = a01;
  BEGIN
    UPDATE item_bins SET bin_id = a01 WHERE item_id = bags AND warehouse_id = wh;
    RAISE EXCEPTION 'FAIL T124h: an item was kept in an archived bin';
  EXCEPTION WHEN check_violation THEN NULL; END;

  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM bins WHERE id IN (a01, a02, v01)) OR EXISTS (SELECT 1 FROM item_bins WHERE item_id = bags) THEN
    RAISE EXCEPTION 'FAIL T124i: company B saw company A''s bins';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T124 a bin is its warehouse''s, kept and archived only when empty; an item is kept in one active bin of the warehouse';
END $$;

-- T125: invoice links (099). Made only for a posted invoice of the company, for up to 90 days, never written by the
-- application directly, several at once; looked up only outside a company; another company never sees them. Company
-- A as f1: the posted invoice and the draft invoice of T123.
DO $$
DECLARE
  posted constant uuid := '00000000-0000-0000-0000-000000001237';
  draft  constant uuid := '00000000-0000-0000-0000-00000000123c';
  h1     constant text := repeat('cd', 32);
  h2     constant text := repeat('ef', 32);
  got    record;
BEGIN
  BEGIN
    PERFORM invoice_link_issue(draft, h1, now() + interval '10 days');
    RAISE EXCEPTION 'FAIL T125a: a link was made for an invoice not posted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM invoice_link_issue(posted, h1, now() + interval '91 days');
    RAISE EXCEPTION 'FAIL T125b: an invoice link lasted more than 90 days';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO invoice_links (company_id, document_id, token_hash, expires_at, created_by) VALUES (app_company_id(), posted, h1, now() + interval '1 day', app_user_id());
    RAISE EXCEPTION 'FAIL T125c: the application wrote an invoice link itself';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM invoice_link_issue(posted, h1, now() + interval '10 days');
  PERFORM invoice_link_issue(posted, h2, now() + interval '30 days');
  IF EXISTS (SELECT 1 FROM invoice_link_lookup(h1)) THEN
    RAISE EXCEPTION 'FAIL T125d: an invoice link was looked up inside a company';
  END IF;

  PERFORM set_config('app.company_id', '', true), set_config('app.user_id', '', true);
  SELECT * INTO got FROM invoice_link_lookup(h1);
  IF got.document_id IS DISTINCT FROM posted OR NOT EXISTS (SELECT 1 FROM invoice_link_lookup(h2)) THEN
    RAISE EXCEPTION 'FAIL T125e: the links did not both lead to their invoice';
  END IF;
  IF EXISTS (SELECT 1 FROM invoice_link_lookup(repeat('00', 32))) THEN
    RAISE EXCEPTION 'FAIL T125f: a token never issued led somewhere';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM invoice_links) THEN
    RAISE EXCEPTION 'FAIL T125g: company B saw company A''s invoice links';
  END IF;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T125 invoice links are made for posted invoices only, looked up outside any company, and seen only by their own';
END $$;

-- T126: the company's logo (100). A PNG or JPEG by its first bytes, once per company, set by an owner or admin only;
-- another company never sees it. Access Co (company C): c4 an accountant, c1 its owner.
DO $$
DECLARE
  co   constant uuid := '00000000-0000-0000-0000-00000000000c';
  png  constant text := 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
BEGIN
  PERFORM set_config('app.company_id', co::text, true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000c4', true);
  BEGIN
    INSERT INTO company_logos (company_id, content_type, image_base64, updated_by) VALUES (co, 'image/png', png, app_user_id());
    RAISE EXCEPTION 'FAIL T126a: an accountant set the company''s logo';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', true);
  BEGIN
    INSERT INTO company_logos (company_id, content_type, image_base64, updated_by) VALUES (co, 'image/png', encode(convert_to('<svg onload="x()"></svg> padding padding', 'UTF8'), 'base64'), app_user_id());
    RAISE EXCEPTION 'FAIL T126b: a file that is not a PNG was kept as one';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO company_logos (company_id, content_type, image_base64, updated_by) VALUES (co, 'image/jpeg', png, app_user_id());
    RAISE EXCEPTION 'FAIL T126c: a PNG was kept as a JPEG';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO company_logos (company_id, content_type, image_base64, updated_by) VALUES (co, 'image/png', png, app_user_id());
  BEGIN
    INSERT INTO company_logos (company_id, content_type, image_base64, updated_by) VALUES (co, 'image/png', png, app_user_id());
    RAISE EXCEPTION 'FAIL T126d: a company had two logos';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  PERFORM set_config('app.user_id', '00000000-0000-0000-0000-0000000000c4', true);
  BEGIN
    DELETE FROM company_logos WHERE company_id = co;
    RAISE EXCEPTION 'FAIL T126e: an accountant removed the company''s logo';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  IF EXISTS (SELECT 1 FROM company_logos) THEN
    RAISE EXCEPTION 'FAIL T126f: company A saw another company''s logo';
  END IF;
  RAISE NOTICE 'PASS T126 a logo is a PNG or JPEG by its first bytes, one per company, set by an owner or admin, seen only by its own';
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000c', false) \gset ignore_

-- T128: lifecycle guards (102). A finished project is reopened before anything else, an ended lease stays ended, a
-- recovery code or email link once used stays used, an authenticator step never goes back, and a recurring
-- template's count only goes up. Access Co (company C) as its owner c1.
DO $$
DECLARE
  co constant uuid := '00000000-0000-0000-0000-00000000000c';
  me constant uuid := '00000000-0000-0000-0000-0000000000c1';
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', co::text, true), set_config('app.user_id', me::text, true);
    IF state_transition_allowed('project', 'completed', 'on_hold') OR state_transition_allowed('project', 'cancelled', 'completed')
       OR NOT state_transition_allowed('project', 'completed', 'active') OR NOT state_transition_allowed('project', 'active', 'on_hold') THEN
      RAISE EXCEPTION 'FAIL T128a: the project moves are not the ones allowed';
    END IF;
    IF state_transition_allowed('lease', 'ended', 'active') OR NOT state_transition_allowed('lease', 'active', 'ended') THEN
      RAISE EXCEPTION 'FAIL T128b: an ended lease could be made active again';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'projects_state_machine')
       OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'leases_state_machine') THEN
      RAISE EXCEPTION 'FAIL T128c: projects or leases are not held to their state machine';
    END IF;

    INSERT INTO user_recovery_codes (user_id, code_hash) VALUES (me, 't128-code');
    UPDATE user_recovery_codes SET used_at = now() WHERE code_hash = 't128-code';
    BEGIN
      UPDATE user_recovery_codes SET used_at = NULL WHERE code_hash = 't128-code';
      RAISE EXCEPTION 'FAIL T128d: a used recovery code was made usable again';
    EXCEPTION WHEN check_violation THEN NULL; END;

    INSERT INTO user_email_tokens (user_id, purpose, token_hash, expires_at) VALUES (me, 'reset_password', 't128-link', now() + interval '1 hour');
    UPDATE user_email_tokens SET used_at = now() WHERE token_hash = 't128-link';
    BEGIN
      UPDATE user_email_tokens SET used_at = NULL WHERE token_hash = 't128-link';
      RAISE EXCEPTION 'FAIL T128e: a used email link was made usable again';
    EXCEPTION WHEN check_violation THEN NULL; END;

    UPDATE users SET mfa_last_step = 100 WHERE id = me;
    BEGIN
      UPDATE users SET mfa_last_step = 99 WHERE id = me;
      RAISE EXCEPTION 'FAIL T128f: an authenticator step went back';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE users SET mfa_last_step = NULL WHERE id = me;
      RAISE EXCEPTION 'FAIL T128g: an authenticator step was cleared with the same secret';
    EXCEPTION WHEN check_violation THEN NULL; END;
    UPDATE users SET mfa_secret = 'another-secret', mfa_confirmed_at = NULL, mfa_last_step = NULL WHERE id = me;   -- enrolling again starts over
    RAISE EXCEPTION 'T128 done';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'T128 done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS T128 projects and leases follow their state machines; used codes and links stay used; an authenticator step never goes back';
END $$;

-- T129: scheduled supplier payments (103). To the company's own supplier from its own money account, for that
-- supplier's open bills in the payment's currency, each bill in one scheduled payment at a time; the lines change only
-- while scheduled; paid once as the matching payment made, or cancelled, and then final; the reminder goes once; the
-- scheduler sees ids only; another company sees nothing. Company A as f1: customer c1, supplier c8, bank a10. Rolled back.
DO $$
DECLARE
  c1  constant uuid := '00000000-0000-0000-0000-0000000000c1';
  c8  constant uuid := '00000000-0000-0000-0000-0000000000c8';
  a10 constant uuid := '00000000-0000-0000-0000-000000000a10';
  e1  constant uuid := '00000000-0000-0000-0000-00000000e129';
  b1  constant uuid := '00000000-0000-0000-0000-000000000b29';
  s1  constant uuid := '00000000-0000-0000-0000-000000000529';
  s2  constant uuid := '00000000-0000-0000-0000-000000000530';
  pay constant uuid := '00000000-0000-0000-0000-000000000f29';
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (e1, app_company_id(), 91290, '2027-11-10', 'ETB', 'bill');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
      (app_company_id(), e1, 1, '00000000-0000-0000-0000-000000000a40', 700, 0), (app_company_id(), e1, 2, '00000000-0000-0000-0000-000000000a22', 0, 700);
    INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, subtotal, total, amount_due)
      VALUES (b1, app_company_id(), 'bill', 'BILL-T129', c8, '2027-11-10', 'ETB', 700, 700, 700);
    UPDATE documents SET status = 'posted', journal_entry_id = e1 WHERE id = b1;

    BEGIN
      INSERT INTO scheduled_payments (company_id, contact_id, account_id, pay_on, method, currency, created_by)
        VALUES (app_company_id(), c1, a10, '2027-11-20', 'bank_transfer', 'ETB', app_user_id());
      RAISE EXCEPTION 'FAIL T129a: a payment was scheduled to a customer who is not a supplier';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO scheduled_payments (company_id, contact_id, account_id, pay_on, method, currency, created_by)
        VALUES (app_company_id(), c8, '00000000-0000-0000-0000-000000000a40', '2027-11-20', 'bank_transfer', 'ETB', app_user_id());
      RAISE EXCEPTION 'FAIL T129b: a payment was scheduled out of an account that holds no money';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO scheduled_payments (company_id, contact_id, account_id, pay_on, method, currency, status, closed_on, created_by)
        VALUES (app_company_id(), c8, a10, '2027-11-20', 'bank_transfer', 'ETB', 'cancelled', '2027-11-20', app_user_id());
      RAISE EXCEPTION 'FAIL T129c: a scheduled payment started out cancelled';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO scheduled_payments (id, company_id, contact_id, account_id, pay_on, method, currency, created_by)
      VALUES (s1, app_company_id(), c8, a10, '2027-11-20', 'bank_transfer', 'ETB', app_user_id()),
             (s2, app_company_id(), c8, a10, '2027-11-21', 'bank_transfer', 'ETB', app_user_id());
    INSERT INTO scheduled_payment_bills (company_id, scheduled_payment_id, document_id, amount) VALUES (app_company_id(), s1, b1, 500);
    BEGIN
      INSERT INTO scheduled_payment_bills (company_id, scheduled_payment_id, document_id, amount) VALUES (app_company_id(), s2, b1, 200);
      RAISE EXCEPTION 'FAIL T129d: a bill was planned in two scheduled payments';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    BEGIN
      INSERT INTO scheduled_payment_bills (company_id, scheduled_payment_id, document_id, amount)
        SELECT app_company_id(), s2, id, 10 FROM documents WHERE company_id = app_company_id() AND type = 'invoice' LIMIT 1;
      IF FOUND THEN RAISE EXCEPTION 'FAIL T129e: a scheduled payment settled an invoice'; END IF;
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE scheduled_payments SET contact_id = c1 WHERE id = s1;
      RAISE EXCEPTION 'FAIL T129f: a scheduled payment changed its supplier';
    EXCEPTION WHEN check_violation THEN NULL; END;
    UPDATE scheduled_payments SET pay_on = '2027-11-22', reference = 'Rent', reminded_on = '2027-11-22' WHERE id = s1;   -- while scheduled
    UPDATE scheduled_payment_bills SET amount = 600 WHERE scheduled_payment_id = s1;
    BEGIN
      UPDATE scheduled_payments SET reminded_on = '2027-11-23' WHERE id = s1;
      RAISE EXCEPTION 'FAIL T129g: a scheduled payment was reminded of twice';
    EXCEPTION WHEN check_violation THEN NULL; END;

    -- Paid only as the payment it became: the same supplier, account and currency, on the day it closed.
    INSERT INTO payments (id, company_id, direction, contact_id, account_id, payment_date, method, currency, amount)
      VALUES (pay, app_company_id(), 'out', c8, a10, '2027-11-22', 'bank_transfer', 'ETB', 600);
    BEGIN
      UPDATE scheduled_payments SET status = 'paid', payment_id = pay, closed_on = '2027-11-23' WHERE id = s1;
      RAISE EXCEPTION 'FAIL T129h: a scheduled payment was paid as a payment of another day';
    EXCEPTION WHEN check_violation THEN NULL; END;
    UPDATE scheduled_payments SET status = 'paid', payment_id = pay, closed_on = '2027-11-22' WHERE id = s1;
    BEGIN
      UPDATE scheduled_payments SET status = 'cancelled', payment_id = NULL WHERE id = s1;
      RAISE EXCEPTION 'FAIL T129i: a paid scheduled payment was cancelled';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE scheduled_payments SET note = 'changed' WHERE id = s1;
      RAISE EXCEPTION 'FAIL T129j: a paid scheduled payment was changed';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      DELETE FROM scheduled_payment_bills WHERE scheduled_payment_id = s1;
      RAISE EXCEPTION 'FAIL T129k: the bills of a paid scheduled payment were changed';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      DELETE FROM scheduled_payments WHERE id = s2;
      RAISE EXCEPTION 'FAIL T129l: a scheduled payment was deleted';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    UPDATE scheduled_payments SET status = 'cancelled', closed_on = '2027-11-21' WHERE id = s2;
    BEGIN
      UPDATE scheduled_payments SET status = 'scheduled', closed_on = NULL WHERE id = s2;
      RAISE EXCEPTION 'FAIL T129m: a cancelled scheduled payment was scheduled again';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO scheduled_payments (id, company_id, contact_id, account_id, pay_on, method, currency, created_by)
      VALUES ('00000000-0000-0000-0000-000000000531', app_company_id(), c8, a10, '2027-11-24', 'cash', 'ETB', app_user_id());
    IF EXISTS (SELECT 1 FROM scheduled_payments_due('2027-11-25')) THEN
      RAISE EXCEPTION 'FAIL T129n: the scheduler''s list was read inside a company';
    END IF;
    PERFORM set_config('app.company_id', '', true), set_config('app.user_id', '', true);
    IF (SELECT array_agg(scheduled_payment_id) FROM scheduled_payments_due('2027-11-25') WHERE company_id = '00000000-0000-0000-0000-00000000000a')
       IS DISTINCT FROM ARRAY['00000000-0000-0000-0000-000000000531'::uuid] THEN
      RAISE EXCEPTION 'FAIL T129p: the scheduler did not see exactly the payment due and not reminded of';
    END IF;

    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
    IF EXISTS (SELECT 1 FROM scheduled_payments) OR EXISTS (SELECT 1 FROM scheduled_payment_bills) THEN
      RAISE EXCEPTION 'FAIL T129o: company B saw company A''s scheduled payments';
    END IF;
    RAISE EXCEPTION 'T129 done';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'T129 done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS T129 scheduled payments go to the company''s own supplier for its open bills, each bill once, and are paid once as their payment';
END $$;

-- T127: a fresh start of the demo (101). Only the demo's owner starts it, at most once a minute, never written by the
-- application directly; the old demo company must be archived first; then every demo account is a member of the new
-- company with its role and the demo accounts point there; a start is finished once. Access Co (company C) as the demo:
-- cd its demo owner, c3 a bookkeeper. The start itself is rolled back at the end; cd stays an owner of C.
RESET ROLE;
-- A second owner of company C who belongs to no other company: the demo's owner.
INSERT INTO users (id, name, email, password) VALUES ('00000000-0000-0000-0000-0000000000cd', 'Demo owner', 'owner@demo.test', 'not-usable');
INSERT INTO memberships (company_id, user_id, role, status) VALUES ('00000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-0000000000cd', 'owner', 'active');
INSERT INTO demo_accounts (user_id, company_id, role) VALUES
  ('00000000-0000-0000-0000-0000000000cd', '00000000-0000-0000-0000-00000000000c', 'owner'),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-00000000000c', 'bookkeeper');
SET ROLE ledgerly_web;
DO $$
DECLARE
  co     constant uuid := '00000000-0000-0000-0000-00000000000c';
  owner_ constant uuid := '00000000-0000-0000-0000-0000000000cd';
  keeper constant uuid := '00000000-0000-0000-0000-0000000000c3';
  org    uuid;
  fresh  uuid;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', co::text, true), set_config('app.user_id', keeper::text, true);
    SELECT organisation_id INTO org FROM companies WHERE id = co;
    BEGIN
      PERFORM demo_fresh_start_begin();
      RAISE EXCEPTION 'FAIL T127a: a demo bookkeeper started the demo fresh';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;

    PERFORM set_config('app.user_id', owner_::text, true);
    BEGIN
      INSERT INTO demo_fresh_starts (company_id, previous_company_id, requested_by) VALUES (gen_random_uuid(), co, owner_);
      RAISE EXCEPTION 'FAIL T127b: the application role recorded a fresh start itself';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    fresh := demo_fresh_start_begin();
    BEGIN
      PERFORM demo_fresh_start_begin();
      RAISE EXCEPTION 'FAIL T127c: the demo was started fresh twice within a minute';
    EXCEPTION WHEN check_violation THEN NULL; END;

    -- The new company and its first owner, as the company setup makes them.
    PERFORM set_config('app.company_id', fresh::text, true);
    INSERT INTO companies (id, organisation_id, legal_name, country_code, base_currency) VALUES (fresh, org, 'Fresh demo', 'ET', 'ETB');
    INSERT INTO memberships (company_id, user_id, role, status) VALUES (fresh, owner_, 'owner', 'active');
    BEGIN
      PERFORM demo_fresh_start_finish(fresh);
      RAISE EXCEPTION 'FAIL T127d: the demo moved before its old company was archived';
    EXCEPTION WHEN check_violation THEN NULL; END;

    PERFORM set_config('app.company_id', co::text, true);
    UPDATE companies SET status = 'live' WHERE id = co;
    UPDATE companies SET status = 'archived' WHERE id = co;
    PERFORM demo_fresh_start_finish(fresh);

    PERFORM set_config('app.company_id', fresh::text, true);
    IF (SELECT count(*) FROM demo_accounts WHERE company_id = fresh) <> 2
       OR EXISTS (SELECT 1 FROM demo_accounts WHERE company_id = co)
       OR NOT EXISTS (SELECT 1 FROM memberships WHERE company_id = fresh AND user_id = keeper AND role = 'bookkeeper' AND status = 'active') THEN
      RAISE EXCEPTION 'FAIL T127e: the demo accounts did not all move to the new company with their roles';
    END IF;
    BEGIN
      PERFORM demo_fresh_start_finish(fresh);
      RAISE EXCEPTION 'FAIL T127f: a fresh start was finished twice';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    RAISE EXCEPTION 'T127 done';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'T127 done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS T127 only the demo owner starts the demo fresh, once its old company is archived, and every demo account moves with its role';
END $$;
RESET ROLE;
DELETE FROM demo_accounts;
SET ROLE ledgerly_web;

-- T130: test companies (104). Only the owner role marks one; the application reads only its own company's mark. Only
-- an active owner, from inside a test company, starts it fresh, at most once a minute; the old company must be
-- archived first; then every active member joins the new company with the same role, the new company is a test
-- company, and the start is finished once, by the owner who began it. Access Co (company C) is the test company:
-- c1 an owner, c2 an admin. Everything inside is rolled back; the mark is removed after.
RESET ROLE;
INSERT INTO test_companies (company_id, marked_by) VALUES ('00000000-0000-0000-0000-00000000000c', 'guard tests');
SET ROLE ledgerly_web;
DO $$
DECLARE
  co     constant uuid := '00000000-0000-0000-0000-00000000000c';
  owner_ constant uuid := '00000000-0000-0000-0000-0000000000c1';
  admin_ constant uuid := '00000000-0000-0000-0000-0000000000c2';
  other  constant uuid := '00000000-0000-0000-0000-00000000000a';
  org    uuid;
  fresh  uuid;
  before_count integer;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', co::text, true), set_config('app.user_id', admin_::text, true);
    BEGIN
      PERFORM test_company_fresh_start_begin();
      RAISE EXCEPTION 'FAIL T130a: an admin (not an owner) started a test company fresh';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      INSERT INTO test_companies (company_id, marked_by) VALUES (gen_random_uuid(), 'the app');
      RAISE EXCEPTION 'FAIL T130b: the application role marked a test company';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      DELETE FROM test_companies WHERE company_id = co;
      IF EXISTS (SELECT 1 FROM test_companies WHERE company_id = co) IS NOT TRUE THEN
        RAISE EXCEPTION 'FAIL T130c: the application role removed a test company mark';
      END IF;
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;

    -- Company A is not a test company, and cannot see company C's mark.
    PERFORM set_config('app.company_id', other::text, true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
    IF EXISTS (SELECT 1 FROM test_companies) THEN
      RAISE EXCEPTION 'FAIL T130d: company A saw another company''s test mark';
    END IF;
    BEGIN
      PERFORM test_company_fresh_start_begin();
      RAISE EXCEPTION 'FAIL T130e: the owner of a company that is not a test company started it fresh';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;

    PERFORM set_config('app.company_id', co::text, true), set_config('app.user_id', owner_::text, true);
    SELECT organisation_id INTO org FROM companies WHERE id = co;
    SELECT count(*) INTO before_count FROM memberships WHERE company_id = co AND status = 'active';
    fresh := test_company_fresh_start_begin();
    BEGIN
      PERFORM test_company_fresh_start_begin();
      RAISE EXCEPTION 'FAIL T130f: a test company was started fresh twice within a minute';
    EXCEPTION WHEN check_violation THEN NULL; END;

    -- The new company and its first owner, as the company setup makes them.
    PERFORM set_config('app.company_id', fresh::text, true);
    INSERT INTO companies (id, organisation_id, legal_name, country_code, base_currency) VALUES (fresh, org, 'Fresh test books', 'ET', 'ETB');
    INSERT INTO memberships (company_id, user_id, role, status) VALUES (fresh, owner_, 'owner', 'active');
    BEGIN
      PERFORM test_company_fresh_start_finish(fresh);
      RAISE EXCEPTION 'FAIL T130g: the members moved before the old test company was archived';
    EXCEPTION WHEN check_violation THEN NULL; END;

    PERFORM set_config('app.company_id', co::text, true);
    UPDATE companies SET status = 'live' WHERE id = co;
    UPDATE companies SET status = 'archived' WHERE id = co;

    PERFORM set_config('app.company_id', fresh::text, true), set_config('app.user_id', admin_::text, true);
    BEGIN
      PERFORM test_company_fresh_start_finish(fresh);
      RAISE EXCEPTION 'FAIL T130h: someone other than the owner who began it finished a fresh start';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;

    PERFORM set_config('app.user_id', owner_::text, true);
    PERFORM test_company_fresh_start_finish(fresh);
    IF (SELECT count(*) FROM memberships WHERE company_id = fresh AND status = 'active') <> before_count
       OR NOT EXISTS (SELECT 1 FROM memberships WHERE company_id = fresh AND user_id = admin_ AND role = 'admin' AND status = 'active')
       OR NOT EXISTS (SELECT 1 FROM test_companies WHERE company_id = fresh) THEN
      RAISE EXCEPTION 'FAIL T130i: the members did not all join the new test company with their roles, or it is not marked';
    END IF;
    BEGIN
      PERFORM test_company_fresh_start_finish(fresh);
      RAISE EXCEPTION 'FAIL T130j: a fresh start of a test company was finished twice';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      PERFORM test_company_fresh_start_begin();
      RAISE EXCEPTION 'FAIL T130k: the company just made by a fresh start was started fresh again within the minute';
    EXCEPTION WHEN check_violation THEN NULL; END;
    RAISE EXCEPTION 'T130 done';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'T130 done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS T130 only an owner of a test company starts it fresh, once its old company is archived, and every member moves with their role';
END $$;
RESET ROLE;
DELETE FROM test_companies;
SET ROLE ledgerly_web;

-- T132: a payment's money account is in the payment's currency or the company's (107). Company A (ETB) as
-- f1: customer c1, bank a10 (birr), a new dollar wallet and a new euro wallet. A dollar payment into the birr bank keeps
-- what the bank received in birr; into the dollar wallet it keeps nothing else; into the euro wallet it is refused; a
-- birr payment through the dollar wallet is refused; the birr kept never changes. Rolled back.
DO $$
DECLARE
  c1  constant uuid := '00000000-0000-0000-0000-0000000000c1';
  a10 constant uuid := '00000000-0000-0000-0000-000000000a10';
  usd constant uuid := '00000000-0000-0000-0000-000000000a31';
  eur constant uuid := '00000000-0000-0000-0000-000000000a32';
  p1  constant uuid := '00000000-0000-0000-0000-000000000f31';
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
    INSERT INTO accounts (id, company_id, code, name, type, subtype, currency) VALUES
      (usd, app_company_id(), '1131', 'Dollar wallet', 'asset', 'mobile_money', 'USD'),
      (eur, app_company_id(), '1132', 'Euro wallet', 'asset', 'mobile_money', 'EUR');

    INSERT INTO payments (id, company_id, direction, contact_id, account_id, payment_date, method, currency, fx_rate, amount, account_amount)
      VALUES (p1, app_company_id(), 'in', c1, a10, '2027-11-10', 'bank_transfer', 'USD', 155, 200, 31000);
    INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, currency, fx_rate, amount)
      VALUES (app_company_id(), 'in', c1, usd, '2027-11-10', 'bank_transfer', 'USD', 155, 200);
    BEGIN
      INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, currency, fx_rate, amount)
        VALUES (app_company_id(), 'in', c1, a10, '2027-11-10', 'bank_transfer', 'USD', 155, 200);
      RAISE EXCEPTION 'FAIL T132a: a dollar payment into the birr bank kept no birr amount';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, currency, fx_rate, amount, account_amount)
        VALUES (app_company_id(), 'in', c1, usd, '2027-11-10', 'bank_transfer', 'USD', 155, 200, 31000);
      RAISE EXCEPTION 'FAIL T132b: a payment into an account in its own currency kept another amount';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, currency, fx_rate, amount, account_amount)
        VALUES (app_company_id(), 'in', c1, eur, '2027-11-10', 'bank_transfer', 'USD', 155, 200, 180);
      RAISE EXCEPTION 'FAIL T132c: a dollar payment went into a euro account';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, currency, amount, account_amount)
        VALUES (app_company_id(), 'in', c1, usd, '2027-11-10', 'bank_transfer', 'ETB', 31000, 200);
      RAISE EXCEPTION 'FAIL T132d: a birr payment went through the dollar wallet';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, currency, fx_rate, amount, account_amount)
        VALUES (app_company_id(), 'in', c1, a10, '2027-11-10', 'bank_transfer', 'USD', 155, 200, 0);
      RAISE EXCEPTION 'FAIL T132e: a birr amount of nothing was kept';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE payments SET account_amount = 30000 WHERE id = p1;
      RAISE EXCEPTION 'FAIL T132f: the birr amount of a recorded payment changed';
    EXCEPTION WHEN check_violation THEN NULL; END;

    -- A scheduled dollar payment may go out of the birr bank; not out of the euro wallet.
    INSERT INTO scheduled_payments (company_id, contact_id, account_id, pay_on, method, currency, created_by)
      VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000c8', a10, '2027-11-20', 'bank_transfer', 'USD', app_user_id());
    BEGIN
      INSERT INTO scheduled_payments (company_id, contact_id, account_id, pay_on, method, currency, created_by)
        VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000c8', eur, '2027-11-20', 'bank_transfer', 'USD', app_user_id());
      RAISE EXCEPTION 'FAIL T132g: a dollar payment was scheduled out of a euro account';
    EXCEPTION WHEN check_violation THEN NULL; END;
    RAISE EXCEPTION 'T132 done';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'T132 done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS T132 a payment goes through an account in its own currency or the company''s, the birr it moved kept and frozen';
END $$;

-- T133: a document number is unique per company and kind whatever its letter case (108); another kind may use it.
-- Company A as f1, customer c1. Rolled back.
DO $$
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
    INSERT INTO documents (company_id, type, number, contact_id, issue_date, currency, subtotal, total, amount_due)
      VALUES (app_company_id(), 'invoice', 'INV-T133', '00000000-0000-0000-0000-0000000000c1', '2027-11-10', 'ETB', 0, 0, 0);
    BEGIN
      INSERT INTO documents (company_id, type, number, contact_id, issue_date, currency, subtotal, total, amount_due)
        VALUES (app_company_id(), 'invoice', 'inv-t133', '00000000-0000-0000-0000-0000000000c1', '2027-11-10', 'ETB', 0, 0, 0);
      RAISE EXCEPTION 'FAIL T133a: two invoices had the same number in other letter cases';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    INSERT INTO documents (company_id, type, number, contact_id, issue_date, currency, subtotal, total, amount_due)
      VALUES (app_company_id(), 'quote', 'inv-t133', '00000000-0000-0000-0000-0000000000c1', '2027-11-10', 'ETB', 0, 0, 0);
    RAISE EXCEPTION 'T133 done';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'T133 done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS T133 a document number is unique per kind whatever its letter case';
END $$;

-- T134: terms (109) are each company's own: a customer or document takes only its company's, a term is whole (days, or
-- a day of the month), named once in any letter case, never deleted, and another company does not see it. Rolled back.
DO $$
DECLARE a_term uuid; b_term uuid;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
    INSERT INTO payment_terms (company_id, name, kind, days) VALUES (app_company_id(), 'Net 45 T134', 'days', 45) RETURNING id INTO b_term;
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
    IF EXISTS (SELECT 1 FROM payment_terms WHERE id = b_term) THEN
      RAISE EXCEPTION 'FAIL T134a: company A saw company B''s term';
    END IF;
    INSERT INTO payment_terms (company_id, name, kind, day_of_month, next_month_within) VALUES (app_company_id(), 'Due 10th T134', 'day_of_month', 10, 5) RETURNING id INTO a_term;
    UPDATE contacts SET payment_terms_id = a_term WHERE id = '00000000-0000-0000-0000-0000000000c1';
    BEGIN
      UPDATE contacts SET payment_terms_id = b_term WHERE id = '00000000-0000-0000-0000-0000000000c1';
      RAISE EXCEPTION 'FAIL T134b: a customer took another company''s term';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    BEGIN
      INSERT INTO documents (company_id, type, number, contact_id, issue_date, currency, subtotal, total, amount_due, payment_terms_id)
        VALUES (app_company_id(), 'invoice', 'INV-T134', '00000000-0000-0000-0000-0000000000c1', '2027-11-10', 'ETB', 0, 0, 0, b_term);
      RAISE EXCEPTION 'FAIL T134c: an invoice took another company''s term';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    INSERT INTO documents (company_id, type, number, contact_id, issue_date, currency, subtotal, total, amount_due, payment_terms_id)
      VALUES (app_company_id(), 'invoice', 'INV-T134', '00000000-0000-0000-0000-0000000000c1', '2027-11-10', 'ETB', 0, 0, 0, a_term);
    BEGIN
      INSERT INTO payment_terms (company_id, name, kind, days, day_of_month) VALUES (app_company_id(), 'Mixed T134', 'days', 30, 10);
      RAISE EXCEPTION 'FAIL T134d: a term had both days and a day of the month';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO payment_terms (company_id, name, kind, days) VALUES (app_company_id(), 'due 10TH t134', 'days', 10);
      RAISE EXCEPTION 'FAIL T134e: two terms had the same name in other letter cases';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    BEGIN
      DELETE FROM payment_terms WHERE id = a_term;
      RAISE EXCEPTION 'FAIL T134f: a term was deleted';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    UPDATE payment_terms SET is_active = false WHERE id = a_term;
    RAISE EXCEPTION 'T134 done';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'T134 done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS T134 terms are each company''s own, whole, named once and never deleted';
END $$;

-- T135: a document out of scope of tax (110) carries no tax: not on its lines, not in its total, not inclusive; one
-- made out of scope keeps no taxed line once its transaction ends. Company A as f1, customer c1. Rolled back.
DO $$
DECLARE doc uuid; taxed uuid;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, subtotal, total, amount_due, out_of_scope)
      VALUES (app_company_id(), 'invoice', '00000000-0000-0000-0000-0000000000c1', '2027-11-10', 'ETB', 100, 100, 0, true) RETURNING id INTO doc;
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal)
      VALUES (app_company_id(), doc, 1, 'Export of coffee', 1, 100, '00000000-0000-0000-0000-000000000a40', 100);
    BEGIN
      INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, line_tax)
        VALUES (app_company_id(), doc, 2, 'Taxed', 1, 100, '00000000-0000-0000-0000-000000000a40', 100, 15);
      RAISE EXCEPTION 'FAIL T135a: a line of an out-of-scope document carried tax';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO documents (company_id, type, contact_id, issue_date, currency, subtotal, tax_total, total, amount_due, out_of_scope)
        VALUES (app_company_id(), 'invoice', '00000000-0000-0000-0000-0000000000c1', '2027-11-10', 'ETB', 100, 15, 115, 0, true);
      RAISE EXCEPTION 'FAIL T135b: an out-of-scope document had a tax total';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO documents (company_id, type, contact_id, issue_date, currency, subtotal, total, amount_due, out_of_scope, prices_include_tax)
        VALUES (app_company_id(), 'invoice', '00000000-0000-0000-0000-0000000000c1', '2027-11-10', 'ETB', 100, 100, 0, true, true);
      RAISE EXCEPTION 'FAIL T135c: an out-of-scope document was tax-inclusive';
    EXCEPTION WHEN check_violation THEN NULL; END;
    -- A taxed draft turned out of scope without its lines written again.
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, subtotal, total, amount_due)
      VALUES (app_company_id(), 'invoice', '00000000-0000-0000-0000-0000000000c1', '2027-11-10', 'ETB', 100, 100, 0) RETURNING id INTO taxed;
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, line_tax)
      VALUES (app_company_id(), taxed, 1, 'Coffee', 1, 100, '00000000-0000-0000-0000-000000000a40', 100, 15);
    BEGIN
      UPDATE documents SET out_of_scope = true WHERE id = taxed;
      SET CONSTRAINTS documents_out_of_scope_lines IMMEDIATE;
      RAISE EXCEPTION 'FAIL T135d: a document turned out of scope kept a taxed line';
    EXCEPTION WHEN check_violation THEN NULL; END;
    SET CONSTRAINTS documents_out_of_scope_lines DEFERRED;
    RAISE EXCEPTION 'T135 done';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'T135 done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS T135 a document out of scope of tax carries no tax';
END $$;

-- T136: a document's class, and a line's class and location, are the company's own dimensions of the right kind (111).
-- Company A as f1: location d41, class d42 (T41); company B's location d43. Rolled back.
DO $$
DECLARE doc uuid;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, subtotal, total, amount_due, class_id, location_id)
      VALUES (app_company_id(), 'invoice', '00000000-0000-0000-0000-0000000000c1', '2027-11-10', 'ETB', 100, 100, 0,
              '00000000-0000-0000-0000-000000000d42', '00000000-0000-0000-0000-000000000d41') RETURNING id INTO doc;
    BEGIN
      UPDATE documents SET class_id = '00000000-0000-0000-0000-000000000d41' WHERE id = doc;
      RAISE EXCEPTION 'FAIL T136a: a location was taken as a document''s class';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, service_date, class_id, location_id)
      VALUES (app_company_id(), doc, 1, 'Roasting, October', 1, 100, '00000000-0000-0000-0000-000000000a40', 100, '2027-10-31',
              '00000000-0000-0000-0000-000000000d42', '00000000-0000-0000-0000-000000000d41');
    BEGIN
      INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, location_id)
        VALUES (app_company_id(), doc, 2, 'Planted', 1, 100, '00000000-0000-0000-0000-000000000a40', 100, '00000000-0000-0000-0000-000000000d43');
      RAISE EXCEPTION 'FAIL T136b: a line took another company''s location';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    BEGIN
      INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, class_id)
        VALUES (app_company_id(), doc, 3, 'Planted', 1, 100, '00000000-0000-0000-0000-000000000a40', 100, '00000000-0000-0000-0000-000000000d41');
      RAISE EXCEPTION 'FAIL T136c: a line took a location as its class';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    RAISE EXCEPTION 'T136 done';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'T136 done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS T136 a document''s and a line''s class and location are the company''s own';
END $$;

-- T137: a document's addresses, email, shipping and statement message (112) are kept within their lengths. Company A
-- as f1, customer c1. Rolled back. (Posted, they are frozen with the rest of the row: 005, T12.)
DO $$
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, subtotal, total, amount_due, billing_address, shipping_address,
                           email_to, email_cc, ship_via, ship_date, tracking_number, message_on_statement)
      VALUES (app_company_id(), 'invoice', '00000000-0000-0000-0000-0000000000c1', '2027-11-10', 'ETB', 0, 0, 0, E'Bole Road\nAddis Ababa', E'Warehouse 4\nAdama',
              'ap@example.test', 'owner@example.test', 'Ethiopian Cargo', '2027-11-11', 'ET-778', 'Coffee for the November event');
    BEGIN
      INSERT INTO documents (company_id, type, contact_id, issue_date, currency, subtotal, total, amount_due, ship_via)
        VALUES (app_company_id(), 'invoice', '00000000-0000-0000-0000-0000000000c1', '2027-11-10', 'ETB', 0, 0, 0, repeat('x', 61));
      RAISE EXCEPTION 'FAIL T137a: a ship via longer than 60 characters was kept';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO documents (company_id, type, contact_id, issue_date, currency, subtotal, total, amount_due, email_bcc)
        VALUES (app_company_id(), 'invoice', '00000000-0000-0000-0000-0000000000c1', '2027-11-10', 'ETB', 0, 0, 0, repeat('x', 501));
      RAISE EXCEPTION 'FAIL T137b: a Bcc list longer than 500 characters was kept';
    EXCEPTION WHEN check_violation THEN NULL; END;
    RAISE EXCEPTION 'T137 done';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'T137 done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS T137 a document''s addresses, email, shipping and statement message are kept within their lengths';
END $$;

-- T138: a discount is whole (a percentage up to 100, or an amount); a deposit goes into one of the company's money
-- accounts and is no more than the total; a deposit payment is its invoice's (113). Company A as f1: bank a10, sales
-- a40, customer c1. Rolled back.
DO $$
DECLARE inv uuid; quote uuid;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, subtotal, total, amount_due, discount_type, discount_value, discount_total,
                           deposit_amount, deposit_account_id)
      VALUES (app_company_id(), 'invoice', '00000000-0000-0000-0000-0000000000c1', '2027-11-10', 'ETB', 900, 900, 0, 'percent', 10, 100,
              200, '00000000-0000-0000-0000-000000000a10') RETURNING id INTO inv;
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, subtotal, total, amount_due)
      VALUES (app_company_id(), 'quote', '00000000-0000-0000-0000-0000000000c1', '2027-11-10', 'ETB', 0, 0, 0) RETURNING id INTO quote;
    BEGIN
      UPDATE documents SET discount_value = 150 WHERE id = inv;
      RAISE EXCEPTION 'FAIL T138a: a discount of more than 100 percent';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE documents SET discount_type = NULL WHERE id = inv;
      RAISE EXCEPTION 'FAIL T138b: a discount value without its kind';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE documents SET deposit_account_id = NULL WHERE id = inv;
      RAISE EXCEPTION 'FAIL T138c: a deposit without the account it went into';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE documents SET deposit_amount = 901 WHERE id = inv;
      RAISE EXCEPTION 'FAIL T138d: a deposit larger than the total';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE documents SET deposit_account_id = '00000000-0000-0000-0000-000000000a40' WHERE id = inv;
      RAISE EXCEPTION 'FAIL T138e: a deposit into an income account';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    BEGIN
      INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, currency, amount, deposit_document_id)
        VALUES (app_company_id(), 'in', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000a10', '2027-11-10', 'cash', 'ETB', 200, quote);
      RAISE EXCEPTION 'FAIL T138f: a deposit payment named a quote';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    RAISE EXCEPTION 'T138 done';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'T138 done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS T138 a discount is whole, a deposit goes into a money account and belongs to its invoice';
END $$;

-- T203: a deposit taken against a sales order (161) is received from the order's own customer, and only once the order
-- is accepted, in the order's currency; an invoice's deposit is unchanged (T138). Company A as f1: bank a10, customers c1 and c4. Rolled back.
DO $$
DECLARE so uuid; draft_so uuid;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, subtotal, total, amount_due)
      VALUES (app_company_id(), 'sales_order', '00000000-0000-0000-0000-0000000000c1', '2027-11-10', 'ETB', 1000, 1000, 0) RETURNING id INTO so;
    UPDATE documents SET status = 'accepted' WHERE id = so;
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, subtotal, total, amount_due)
      VALUES (app_company_id(), 'sales_order', '00000000-0000-0000-0000-0000000000c1', '2027-11-10', 'ETB', 500, 500, 0) RETURNING id INTO draft_so;
    BEGIN
      INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, currency, amount, deposit_document_id)
        VALUES (app_company_id(), 'in', '00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-000000000a10', '2027-11-10', 'cash', 'ETB', 200, so);
      RAISE EXCEPTION 'FAIL T203a: a deposit on an order came from someone else';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    BEGIN
      INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, currency, amount, deposit_document_id)
        VALUES (app_company_id(), 'in', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000a10', '2027-11-10', 'cash', 'ETB', 200, draft_so);
      RAISE EXCEPTION 'FAIL T203b: a deposit on an order not yet accepted';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    BEGIN
      INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, currency, fx_rate, amount, account_amount, deposit_document_id)
        VALUES (app_company_id(), 'in', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000a10', '2027-11-10', 'bank_transfer', 'USD', 155, 200, 31000, so);
      RAISE EXCEPTION 'FAIL T203d: a deposit on an order in another currency';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, currency, amount, deposit_document_id)
      VALUES (app_company_id(), 'in', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000a10', '2027-11-10', 'cash', 'ETB', 200, so);
    IF NOT EXISTS (SELECT 1 FROM payments WHERE deposit_document_id = so) THEN
      RAISE EXCEPTION 'FAIL T203c: the deposit on an accepted order was not kept';
    END IF;
    RAISE EXCEPTION 'T203 done';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'T203 done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS T203 a deposit on a sales order comes from its customer once the order is accepted';
END $$;

-- T144: a bank rule's class, and a recurring invoice's class and location, are the company's own dimensions of the
-- right kind (114). Company A as f1: location d41, class d42 (T41); company B's location d43. Rolled back.
DO $$
DECLARE
  f1 constant uuid := '00000000-0000-0000-0000-0000000000f1';
  c1 constant uuid := '00000000-0000-0000-0000-0000000000c1';
  sales constant uuid := '00000000-0000-0000-0000-000000000a40';
  lines constant jsonb := '[{"description": "Retainer", "quantity": "1", "unit_price": "5000", "account_id": "00000000-0000-0000-0000-000000000a40"}]';
  rule uuid;
  tpl uuid;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', f1::text, true);
    INSERT INTO bank_rules (company_id, name, contains, target_account_id, class_id)
      VALUES (app_company_id(), 'T144', 'FEE', sales, '00000000-0000-0000-0000-000000000d42') RETURNING id INTO rule;
    BEGIN
      UPDATE bank_rules SET class_id = '00000000-0000-0000-0000-000000000d41' WHERE id = rule;
      RAISE EXCEPTION 'FAIL T144a: a bank rule took a location as its class';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    INSERT INTO recurring_invoices (company_id, name, contact_id, currency, lines, frequency, next_on, posts_as, class_id, location_id)
      VALUES (app_company_id(), 'T144 retainer', c1, 'ETB', lines, 'monthly', '2027-12-01', f1,
              '00000000-0000-0000-0000-000000000d42', '00000000-0000-0000-0000-000000000d41') RETURNING id INTO tpl;
    BEGIN
      UPDATE recurring_invoices SET location_id = '00000000-0000-0000-0000-000000000d43' WHERE id = tpl;
      RAISE EXCEPTION 'FAIL T144b: a recurring invoice took another company''s location';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    BEGIN
      UPDATE recurring_invoices SET class_id = '00000000-0000-0000-0000-000000000d41' WHERE id = tpl;
      RAISE EXCEPTION 'FAIL T144c: a recurring invoice took a location as its class';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    RAISE EXCEPTION 'T144 done';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'T144 done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS T144 a bank rule''s and a recurring invoice''s class and location are the company''s own';
END $$;

-- T151: what a person typed while setting up their company (115) is theirs alone: another user's draft can be neither
-- read nor changed, and a draft is a small object. As c3 in company C (T32's context). Rolled back.
DO $$
DECLARE n int;
BEGIN
  BEGIN
    PERFORM set_config('app.user_id', '00000000-0000-0000-0000-0000000000c3', true), set_config('app.company_id', '', true);
    UPDATE users SET onboarding_draft = '{"legal_name": "Abyssinia Coffee"}' WHERE id = app_user_id();
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN RAISE EXCEPTION 'FAIL T151a: a person could not keep their own draft'; END IF;
    UPDATE users SET onboarding_draft = '{"legal_name": "Not yours"}' WHERE id <> app_user_id();
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL T151b: another user''s draft was changed'; END IF;
    IF EXISTS (SELECT 1 FROM users WHERE id <> app_user_id() AND onboarding_draft IS NOT NULL) THEN
      RAISE EXCEPTION 'FAIL T151c: another user''s draft could be read';
    END IF;
    BEGIN
      UPDATE users SET onboarding_draft = '["not", "an", "object"]' WHERE id = app_user_id();
      RAISE EXCEPTION 'FAIL T151d: a draft that is not an object was kept';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE users SET onboarding_draft = jsonb_build_object('notes', repeat(md5(random()::text), 400)) WHERE id = app_user_id();
      RAISE EXCEPTION 'FAIL T151e: an oversized draft was kept';
    EXCEPTION WHEN check_violation THEN NULL; END;
    RAISE EXCEPTION 'T151 done';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'T151 done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS T151 a set-up draft is the person''s own, and small';
END $$;

-- T152: a posted document takes another number only after the document as it stood is saved to history in the same
-- transaction, and only its number and supplier's number change with it (117). T40's posted invoice INV-T40 in
-- company A, as f1. Rolled back.
DO $$
DECLARE
  posted constant uuid := '00000000-0000-0000-0000-0000000000d4';
  n int;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
    -- No version saved in this transaction: refused, whatever versions older edits left.
    BEGIN
      UPDATE documents SET number = 'INV-T152' WHERE id = posted;
      RAISE EXCEPTION 'FAIL T152a: a posted number changed without its version saved';
    EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;
    -- The version as it stands, then the new number: allowed, and nothing else moved.
    INSERT INTO document_versions (company_id, document_id, version, journal_entry_id, snapshot, reason, edited_by)
    SELECT app_company_id(), d.id, 152, d.journal_entry_id, to_jsonb(d), 'T152 renumber', app_user_id() FROM documents d WHERE d.id = posted;
    UPDATE documents SET number = 'INV-T152', reference = 'PRINTED-152' WHERE id = posted;
    IF (SELECT number FROM documents WHERE id = posted) <> 'INV-T152' THEN
      RAISE EXCEPTION 'FAIL T152b: a renumber with its version saved did not take';
    END IF;
    -- A renumber that also changes an amount is an edit, not a renumber: refused (even with a version saved).
    INSERT INTO document_versions (company_id, document_id, version, journal_entry_id, snapshot, reason, edited_by)
    SELECT app_company_id(), d.id, 153, d.journal_entry_id, to_jsonb(d), 'T152 with an amount', app_user_id() FROM documents d WHERE d.id = posted;
    BEGIN
      UPDATE documents SET number = 'INV-T152-B', total = total + 1 WHERE id = posted;
      RAISE EXCEPTION 'FAIL T152c: a renumber changed the amount too';
    EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;
    -- A version holding another number does not cover this one: the snapshot must hold the number being replaced.
    INSERT INTO document_versions (company_id, document_id, version, journal_entry_id, snapshot, reason, edited_by)
    SELECT app_company_id(), d.id, 154, d.journal_entry_id, to_jsonb(d) || '{"number": "NOT-THIS"}', 'T152 wrong snapshot', app_user_id()
      FROM documents d WHERE d.id = posted;
    UPDATE documents SET number = 'INV-T152-C' WHERE id = posted;   -- covered by version 153 (number INV-T152)
    BEGIN
      UPDATE documents SET number = 'INV-T152-D' WHERE id = posted;   -- only "NOT-THIS" and older numbers saved
      RAISE EXCEPTION 'FAIL T152d: a renumber went through on a snapshot of another number';
    EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;
    -- Another company cannot renumber it: it does not see the row.
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
    UPDATE documents SET number = 'THEIRS' WHERE id = posted;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL T152e: company B renumbered company A''s invoice'; END IF;
    RAISE EXCEPTION 'T152 done';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'T152 done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS T152 a posted number changes only with its version saved, and nothing else with it';
END $$;

-- T153: no two live bills of one supplier share the supplier's bill number, case and spaces aside; another supplier
-- may use it (118). Company A's suppliers c7 and c8, as f1. Rolled back.
DO $$
DECLARE
  c7 constant uuid := '00000000-0000-0000-0000-0000000000c7';
  c8 constant uuid := '00000000-0000-0000-0000-0000000000c8';
  other_bill uuid;
  n int;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, reference) VALUES (app_company_id(), 'bill', c8, '2027-06-30', 'ETB', 'T153-A');
    -- The same number again, in other case and with spaces: refused.
    BEGIN
      INSERT INTO documents (company_id, type, contact_id, issue_date, currency, reference) VALUES (app_company_id(), 'bill', c8, '2027-06-30', 'ETB', ' t153-a ');
      RAISE EXCEPTION 'FAIL T153a: a second bill of the supplier took the same bill number';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    -- Another supplier may have its own bill T153-A.
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, reference) VALUES (app_company_id(), 'bill', c7, '2027-06-30', 'ETB', 'T153-A');
    -- A bill changed to a number the supplier already has: refused; the suggested suffix is free.
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, reference) VALUES (app_company_id(), 'bill', c8, '2027-06-30', 'ETB', 'T153-B')
      RETURNING id INTO other_bill;
    BEGIN
      UPDATE documents SET reference = 'T153-A' WHERE id = other_bill;
      RAISE EXCEPTION 'FAIL T153b: a bill was changed to a bill number the supplier already has';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    UPDATE documents SET reference = 'T153-A-2' WHERE id = other_bill;
    -- Moved to the supplier that already has the number: refused.
    BEGIN
      UPDATE documents SET contact_id = c7, reference = 'T153-A' WHERE id = other_bill;
      RAISE EXCEPTION 'FAIL T153c: a bill moved to a supplier that already has its number';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    -- Company B does not see company A's bills.
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
    SELECT count(*) INTO n FROM documents WHERE reference ILIKE 'T153-%';
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL T153d: company B sees company A''s bills'; END IF;
    RAISE EXCEPTION 'T153 done';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'T153 done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS T153 a supplier''s bill number is one of a kind per supplier';
END $$;

-- T154: budgets (119). A budget's lines are income or expense accounts of the company, periods 1 to 12, one amount
-- each; a subdivided budget's lines name a dimension of its kind, an undivided one's none; a budget keeps its year and
-- subdivision, and its name is one of a kind in any case. Company B sees none of A's and cannot add lines to it. Rolled back.
DO $$
DECLARE
  bud uuid;
  by_class uuid;
  rent uuid;
  cls uuid;
  loc uuid;
  n int;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
    INSERT INTO accounts (company_id, code, name, type) VALUES (app_company_id(), '6154', 'Rent T154', 'expense') RETURNING id INTO rent;
    INSERT INTO dimensions (company_id, kind, code, name) VALUES (app_company_id(), 'class', 'T154C', 'Class T154') RETURNING id INTO cls;
    INSERT INTO dimensions (company_id, kind, code, name) VALUES (app_company_id(), 'location', 'T154L', 'Location T154') RETURNING id INTO loc;
    INSERT INTO budgets (company_id, name, fiscal_year_start) VALUES (app_company_id(), 'Plan T154', '2027-07-01') RETURNING id INTO bud;
    INSERT INTO budget_lines (company_id, budget_id, account_id, period, amount) VALUES
      (app_company_id(), bud, '00000000-0000-0000-0000-000000000a40', 1, 1000), (app_company_id(), bud, rent, 1, 400), (app_company_id(), bud, rent, 12, 400);
    BEGIN
      INSERT INTO budget_lines (company_id, budget_id, account_id, period, amount) VALUES (app_company_id(), bud, '00000000-0000-0000-0000-000000000a11', 1, 5);
      RAISE EXCEPTION 'FAIL T154a: a budget took a balance sheet account';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO budget_lines (company_id, budget_id, account_id, period, amount) VALUES (app_company_id(), bud, rent, 13, 5);
      RAISE EXCEPTION 'FAIL T154b: a budget took a thirteenth period';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO budget_lines (company_id, budget_id, account_id, period, amount) VALUES (app_company_id(), bud, rent, 1, 5);
      RAISE EXCEPTION 'FAIL T154c: an account had two amounts for one period';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    BEGIN
      INSERT INTO budget_lines (company_id, budget_id, account_id, period, amount) VALUES (app_company_id(), bud, rent, 2, 0);
      RAISE EXCEPTION 'FAIL T154d: a zero was stored';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO budget_lines (company_id, budget_id, account_id, dimension_id, period, amount) VALUES (app_company_id(), bud, rent, cls, 2, 5);
      RAISE EXCEPTION 'FAIL T154e: a line of an undivided budget named a class';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO budgets (company_id, name, fiscal_year_start, subdivide) VALUES (app_company_id(), 'By class T154', '2027-07-01', 'class') RETURNING id INTO by_class;
    INSERT INTO budget_lines (company_id, budget_id, account_id, dimension_id, period, amount) VALUES (app_company_id(), by_class, rent, cls, 1, 300);
    BEGIN
      INSERT INTO budget_lines (company_id, budget_id, account_id, period, amount) VALUES (app_company_id(), by_class, rent, 2, 5);
      RAISE EXCEPTION 'FAIL T154f: a line of a budget by class named no class';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO budget_lines (company_id, budget_id, account_id, dimension_id, period, amount) VALUES (app_company_id(), by_class, rent, loc, 2, 5);
      RAISE EXCEPTION 'FAIL T154g: a line of a budget by class named a location';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE budgets SET subdivide = 'location' WHERE id = by_class;
      RAISE EXCEPTION 'FAIL T154h: a budget changed its subdivision';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE budgets SET fiscal_year_start = '2028-07-01' WHERE id = bud;
      RAISE EXCEPTION 'FAIL T154i: a budget changed its fiscal year';
    EXCEPTION WHEN check_violation THEN NULL; END;
    UPDATE budgets SET name = 'Plan T154 (revised)' WHERE id = bud;
    BEGIN
      INSERT INTO budgets (company_id, name, fiscal_year_start) VALUES (app_company_id(), ' plan t154 (REVISED) ', '2028-07-01');
      RAISE EXCEPTION 'FAIL T154j: two budgets took one name';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    -- Company B sees none of it and cannot add a line to A's budget.
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
    SELECT count(*) INTO n FROM budgets;
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL T154k: company B sees company A''s budgets'; END IF;
    SELECT count(*) INTO n FROM budget_lines;
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL T154l: company B sees company A''s budget lines'; END IF;
    BEGIN
      INSERT INTO budget_lines (company_id, budget_id, account_id, period, amount) VALUES (app_company_id(), bud, rent, 3, 5);
      RAISE EXCEPTION 'FAIL T154m: company B added a line to company A''s budget';
    EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL; END;
    BEGIN
      INSERT INTO budget_lines (company_id, budget_id, account_id, period, amount) VALUES ('00000000-0000-0000-0000-00000000000a', bud, rent, 3, 5);
      RAISE EXCEPTION 'FAIL T154n: company B wrote a line as company A';
    EXCEPTION WHEN insufficient_privilege OR check_violation THEN NULL; END;
    RAISE EXCEPTION 'T154 done';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'T154 done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS T154 budgets are of the company''s income and expense accounts, one amount per period, kept to their year and subdivision';
END $$;

-- T176: purchase requisitions as a purchase document (132). A requisition starts as a draft (or, as before 132, a
-- request carrying its lines) and is numbered; while a draft only its requester changes it and adds or removes lines,
-- which name only the company's accounts; a line is never changed; it is submitted with a line or more and totals that
-- are its lines'; then nothing it asked for changes and no line is added or removed; its number never changes; it moves
-- only forward; another company sees neither it nor its lines. Rolled back.
DO $$
DECLARE
  f1  constant uuid := '00000000-0000-0000-0000-0000000000f1';
  acc constant uuid := '00000000-0000-0000-0000-000000000a40';
  r1  constant uuid := '00000000-0000-0000-0000-000000000f76';
  r2  constant uuid := '00000000-0000-0000-0000-000000000f77';
  l1  constant uuid := '00000000-0000-0000-0000-000000000f78';
  num text;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', f1::text, true);
    BEGIN
      INSERT INTO purchase_requisitions (company_id, requested_by, reason) VALUES (app_company_id(), f1, 'For the office');
      RAISE EXCEPTION 'FAIL T176a: a request was made without its lines';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO purchase_requisitions (company_id, requested_by, reason, status) VALUES (app_company_id(), f1, 'For the office', 'approved');
      RAISE EXCEPTION 'FAIL T176b: a requisition started approved';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO purchase_requisitions (id, company_id, requested_by, reason, status) VALUES (r1, app_company_id(), f1, 'For the office', 'draft');
    SELECT number INTO num FROM purchase_requisitions WHERE id = r1;
    IF num IS NULL OR num !~ '^PR-[0-9]{4,}$' THEN
      RAISE EXCEPTION 'FAIL T176c: a requisition was not numbered (%)', num;
    END IF;
    UPDATE purchase_requisitions SET reason = 'For the front office', notes = 'Blue ones' WHERE id = r1;   -- a draft changes
    BEGIN
      UPDATE purchase_requisitions SET status = 'requested' WHERE id = r1;
      RAISE EXCEPTION 'FAIL T176d: a requisition was submitted with no line';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO purchase_requisition_lines (company_id, requisition_id, line_no, account_id, description, quantity, unit_price, line_subtotal)
      VALUES (app_company_id(), r1, 1, '00000000-0000-0000-0000-000000000b11', 'Paper', 2, 50, 100);
      RAISE EXCEPTION 'FAIL T176e: a line named another company''s account';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO purchase_requisition_lines (id, company_id, requisition_id, line_no, account_id, description, quantity, unit_price, line_subtotal)
    VALUES (l1, app_company_id(), r1, 1, acc, 'Paper', 2, 50, 100);
    BEGIN
      UPDATE purchase_requisition_lines SET quantity = 3 WHERE id = l1;
      RAISE EXCEPTION 'FAIL T176f: a requisition line was changed';
    EXCEPTION WHEN insufficient_privilege OR check_violation THEN NULL; END;
    BEGIN
      UPDATE purchase_requisitions SET status = 'requested' WHERE id = r1;
      RAISE EXCEPTION 'FAIL T176g: a requisition was submitted with totals that are not its lines';
    EXCEPTION WHEN check_violation THEN NULL; END;
    PERFORM set_config('app.user_id', '00000000-0000-0000-0000-0000000000c2', true);
    BEGIN
      UPDATE purchase_requisitions SET reason = 'Something else' WHERE id = r1;
      RAISE EXCEPTION 'FAIL T176h: someone other than the requester changed a draft';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      DELETE FROM purchase_requisition_lines WHERE id = l1;
      RAISE EXCEPTION 'FAIL T176i: someone other than the requester removed a draft''s line';
    EXCEPTION WHEN check_violation THEN NULL; END;
    PERFORM set_config('app.user_id', f1::text, true);
    BEGIN
      UPDATE purchase_requisitions SET status = 'approved', decided_by = f1, decided_at = now() WHERE id = r1;
      RAISE EXCEPTION 'FAIL T176j: a draft was approved';
    EXCEPTION WHEN check_violation THEN NULL; END;
    UPDATE purchase_requisitions SET subtotal = 100, total = 100, status = 'requested' WHERE id = r1;
    BEGIN
      UPDATE purchase_requisitions SET notes = 'Red ones' WHERE id = r1;
      RAISE EXCEPTION 'FAIL T176k: a submitted requisition was changed';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO purchase_requisition_lines (company_id, requisition_id, line_no, account_id, description, quantity, unit_price, line_subtotal)
      VALUES (app_company_id(), r1, 2, acc, 'Pens', 1, 10, 10);
      RAISE EXCEPTION 'FAIL T176l: a line was added to a submitted requisition';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      DELETE FROM purchase_requisition_lines WHERE id = l1;
      RAISE EXCEPTION 'FAIL T176m: a line was removed from a submitted requisition';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE purchase_requisitions SET number = 'PR-9999' WHERE id = r1;
      RAISE EXCEPTION 'FAIL T176n: a requisition''s number changed';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO purchase_requisitions (id, company_id, requested_by, reason, status) VALUES (r2, app_company_id(), f1, 'Not needed', 'draft');
    UPDATE purchase_requisitions SET status = 'withdrawn' WHERE id = r2;   -- a draft is withdrawn by its requester
    BEGIN
      UPDATE purchase_requisitions SET status = 'draft' WHERE id = r2;
      RAISE EXCEPTION 'FAIL T176o: a withdrawn requisition went back to draft';
    EXCEPTION WHEN check_violation THEN NULL; END;

    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
    IF EXISTS (SELECT 1 FROM purchase_requisitions WHERE id = r1) OR EXISTS (SELECT 1 FROM purchase_requisition_lines WHERE id = l1) THEN
      RAISE EXCEPTION 'FAIL T176p: company B saw company A''s requisition or its lines';
    END IF;
    RAISE EXCEPTION 'T176 done';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'T176 done' THEN RAISE; END IF;
  END;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T176 a requisition is a numbered draft its requester completes, then kept as submitted, with its lines';
END $$;

-- T206: VAT reverse charge (164). Only a VAT rate is a reverse-charge rate; a line with one is a purchase line that
-- charges no tax (the buyer accounts for it); a manual journal never names one; the rate is never changed afterwards.
-- One transaction, rolled back. Company A as f1, supplier c7, customer c1, the company's first expense account.
BEGIN;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  c1   constant uuid := '00000000-0000-0000-0000-0000000000c1';
  c7   constant uuid := '00000000-0000-0000-0000-0000000000c7';
  bank constant uuid := '00000000-0000-0000-0000-000000000a10';
  sal  constant uuid := '00000000-0000-0000-0000-000000000a40';
  rc   constant uuid := '00000000-0000-0000-0000-000000206a01';
  bad  constant uuid := '00000000-0000-0000-0000-000000206a02';
  inv  constant uuid := '00000000-0000-0000-0000-000000206d01';
  bill constant uuid := '00000000-0000-0000-0000-000000206d02';
  l1   constant uuid := '00000000-0000-0000-0000-000000206d03';
  x    constant uuid := '00000000-0000-0000-0000-000000206e0f';
  acc  uuid;
BEGIN
  SELECT id INTO acc FROM accounts WHERE company_id = a AND type = 'expense' ORDER BY code LIMIT 1;

  -- a: only a VAT rate is a reverse-charge rate.
  BEGIN
    INSERT INTO tax_rates (id, company_id, country_code, code, name, kind, rate, effective_from, reverse_charge)
      VALUES (bad, a, 'ET', 'T206WHT', 'Withholding 2%', 'withholding', 0.02, '2020-01-01', true);
    RAISE EXCEPTION 'FAIL T206a: a withholding rate was marked reverse charge';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO tax_rates (id, company_id, country_code, code, name, kind, rate, effective_from, reverse_charge)
    VALUES (rc, a, 'ET', 'T206RC', 'VAT 15% reverse charge', 'vat', 0.15, '2020-01-01', true);
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency) VALUES
    (inv, a, 'invoice', c1, '2027-08-01', 'ETB'), (bill, a, 'bill', c7, '2027-08-01', 'ETB');

  -- b: not on a sale.
  BEGIN
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, tax_rate_id)
      VALUES (a, inv, 1, 'Consulting', 1, 1000, sal, 1000, rc);
    RAISE EXCEPTION 'FAIL T206b: a reverse-charge rate on an invoice';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- c: the supplier charges no tax on it.
  BEGIN
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, tax_rate_id, line_tax)
      VALUES (a, bill, 1, 'Software licence', 1, 1000, acc, 1000, rc, 150);
    RAISE EXCEPTION 'FAIL T206c: a reverse-charge line charged tax';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- d: kept on a bill at no tax; adding tax later is refused the same way.
  INSERT INTO document_lines (id, company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, tax_rate_id)
    VALUES (l1, a, bill, 1, 'Software licence', 1, 1000, acc, 1000, rc);
  BEGIN
    UPDATE document_lines SET line_tax = 150 WHERE id = l1;
    RAISE EXCEPTION 'FAIL T206d: tax added to a reverse-charge line';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- e: never on a manual journal.
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (x, a, 92069, '2027-08-10', 'ETB', 'manual');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, tax_rate_id) VALUES
      (a, x, 1, acc, 100, 0, 100, rc), (a, x, 2, bank, 0, 100, -100, NULL);
    RAISE EXCEPTION 'FAIL T206e: a journal named a reverse-charge rate';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- f: the rate stays a reverse-charge rate (rates are never edited).
  UPDATE tax_rates SET reverse_charge = false WHERE id = rc;
  IF NOT (SELECT reverse_charge FROM tax_rates WHERE id = rc) THEN
    RAISE EXCEPTION 'FAIL T206f: a reverse-charge rate was changed';
  END IF;
END $$;
-- g: another company sees neither the rate nor the line.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true) \gset ignore_
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM tax_rates WHERE reverse_charge) THEN
    RAISE EXCEPTION 'FAIL T206g: another company saw the reverse-charge rate';
  END IF;
  RAISE NOTICE 'PASS T206 a reverse-charge rate is VAT, used on purchase lines that charge no tax, never on a journal, never changed';
END $$;
ROLLBACK;

-- T207: assist events (165). An event is its company's, logged in the name of the person signed in; its kind and the
-- kind of record it names are from the lists; a prepared event names its record, once; its detail is a small JSON
-- object; and it is add-only: the application role reads and adds, and nobody changes, removes or empties it.
-- One transaction, rolled back. Company A as f1, company B as f2; d1 to d4 stand for records of company A, d5 for one
-- of company B (an event's record is loaded by the application, not by the database).
BEGIN;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a   constant uuid := '00000000-0000-0000-0000-00000000000a';
  f1  constant uuid := '00000000-0000-0000-0000-0000000000f1';
  f2  constant uuid := '00000000-0000-0000-0000-0000000000f2';
  d1  constant uuid := '00000000-0000-0000-0000-000000207d01';
  d2  constant uuid := '00000000-0000-0000-0000-000000207d02';
  d3  constant uuid := '00000000-0000-0000-0000-000000207d03';
  d4  constant uuid := '00000000-0000-0000-0000-000000207d04';
  ev  constant uuid := '00000000-0000-0000-0000-000000207e01';
  made assist_events;
BEGIN
  -- e: a valid event of each kind is accepted; a prepared event keeps an empty detail unless one is given.
  INSERT INTO assist_events (id, company_id, user_id, kind, subject_type, subject_id) VALUES (ev, a, f1, 'prepared', 'invoice', d1);
  INSERT INTO assist_events (company_id, user_id, kind, subject_type, subject_id, detail) VALUES
    (a, f1, 'suggestion_used',      'bill',    d2,   '{"field": "account_id"}'),
    (a, f1, 'suggestion_dismissed', 'expense', d3,   '{"field": "tax_rate_id"}'),
    (a, f1, 'insight_dismissed',    'insight', NULL, '{"insight": "overdue_invoices"}'),
    (a, f1, 'on_device_on',         NULL,      NULL, '{}');
  SELECT * INTO made FROM assist_events WHERE id = ev;
  IF made.detail <> '{}'::jsonb OR made.created_at IS NULL OR (SELECT count(*) FROM assist_events) <> 5 THEN
    RAISE EXCEPTION 'FAIL T207e: a valid event of each kind was not kept as logged';
  END IF;
  -- Every kind of record an event may name.
  INSERT INTO assist_events (company_id, user_id, kind, subject_type, subject_id)
    SELECT a, f1, 'suggestion_used', t, d4
      FROM unnest(ARRAY['invoice', 'bill', 'expense', 'quote', 'sales_order', 'journal_entry', 'customer', 'supplier', 'product', 'contact', 'insight']) AS t;

  -- c: what is not an event.
  BEGIN
    INSERT INTO assist_events (company_id, user_id, kind, subject_type, subject_id) VALUES (a, f1, 'typed', 'invoice', d2);
    RAISE EXCEPTION 'FAIL T207c: an event of an unknown kind';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO assist_events (company_id, user_id, kind, subject_type, subject_id) VALUES (a, f1, 'prepared', 'payment', d2);
    RAISE EXCEPTION 'FAIL T207c: an event about an unknown kind of record';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO assist_events (company_id, user_id, kind) VALUES (a, f1, 'prepared');
    RAISE EXCEPTION 'FAIL T207c: a prepared event that names no record';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO assist_events (company_id, user_id, kind, subject_type) VALUES (a, f1, 'prepared', 'invoice');
    RAISE EXCEPTION 'FAIL T207c: a prepared event with a kind of record and no id';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO assist_events (company_id, user_id, kind, subject_id) VALUES (a, f1, 'prepared', d2);
    RAISE EXCEPTION 'FAIL T207c: a prepared event with an id and no kind of record';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO assist_events (company_id, user_id, kind, detail) VALUES (a, f1, 'on_device_on', '["a list"]');
    RAISE EXCEPTION 'FAIL T207c: a detail that is a list';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO assist_events (company_id, user_id, kind, detail) VALUES (a, f1, 'on_device_on', '"what the person typed"');
    RAISE EXCEPTION 'FAIL T207c: a detail that is text';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO assist_events (company_id, user_id, kind, detail) VALUES (a, f1, 'on_device_on', jsonb_build_object('note', repeat('x', 1000)));
    RAISE EXCEPTION 'FAIL T207c: a detail of more than 1000 bytes';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO assist_events (company_id, user_id, kind, detail) VALUES (a, f1, 'on_device_on', jsonb_build_object('note', repeat('x', 900)));
  BEGIN
    INSERT INTO assist_events (company_id, user_id, kind, subject_type, subject_id) VALUES (a, f2, 'prepared', 'invoice', d2);
    RAISE EXCEPTION 'FAIL T207c: an event was logged in another person''s name';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- d: one record is logged as prepared once; another record, or the same one under another kind, is a different event.
  BEGIN
    INSERT INTO assist_events (company_id, user_id, kind, subject_type, subject_id) VALUES (a, f1, 'prepared', 'invoice', d1);
    RAISE EXCEPTION 'FAIL T207d: one record was logged as prepared twice';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  INSERT INTO assist_events (company_id, user_id, kind, subject_type, subject_id) VALUES
    (a, f1, 'prepared', 'invoice', d2), (a, f1, 'suggestion_used', 'invoice', d1), (a, f1, 'suggestion_used', 'invoice', d1);

  -- b: the application role neither changes nor removes an event.
  BEGIN
    UPDATE assist_events SET detail = '{"rewritten": true}' WHERE id = ev;
    RAISE EXCEPTION 'FAIL T207b: an event was changed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM assist_events WHERE id = ev;
    RAISE EXCEPTION 'FAIL T207b: an event was removed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF has_table_privilege('ledgerly_app', 'assist_events', 'UPDATE') OR has_table_privilege('ledgerly_app', 'assist_events', 'DELETE')
     OR has_table_privilege('ledgerly_app', 'assist_events', 'TRUNCATE') OR has_table_privilege('ledgerly_app', 'assist_events', 'TRIGGER')
     OR NOT has_table_privilege('ledgerly_app', 'assist_events', 'SELECT') OR NOT has_table_privilege('ledgerly_app', 'assist_events', 'INSERT') THEN
    RAISE EXCEPTION 'FAIL T207b: the application role''s rights on assist events are not select and insert only';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_tables WHERE tablename = 'assist_events' AND tableowner IN ('ledgerly_app', 'ledgerly_web')) THEN
    RAISE EXCEPTION 'FAIL T207b: the application role owns the assist events';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'assist_events'::regclass) THEN
    RAISE EXCEPTION 'FAIL T207b: assist events are not under row-level security';
  END IF;
END $$;
-- b: nor does the role that owns the table, which no grant stops: the events are kept by their own rule.
RESET ROLE;
DO $$
DECLARE
  ev constant uuid := '00000000-0000-0000-0000-000000207e01';
BEGIN
  BEGIN
    UPDATE assist_events SET detail = '{"rewritten": true}' WHERE id = ev;
    RAISE EXCEPTION 'FAIL T207b: the owner changed an event';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM assist_events WHERE id = ev;
    RAISE EXCEPTION 'FAIL T207b: the owner removed an event';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    TRUNCATE assist_events;
    RAISE EXCEPTION 'FAIL T207b: the events were emptied';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET ROLE ledgerly_web;
-- a: company B, as f2, sees none of company A's events and logs none for it; its own event is its own.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true) \gset ignore_
DO $$
DECLARE
  a  constant uuid := '00000000-0000-0000-0000-00000000000a';
  b  constant uuid := '00000000-0000-0000-0000-00000000000b';
  f2 constant uuid := '00000000-0000-0000-0000-0000000000f2';
  d1 constant uuid := '00000000-0000-0000-0000-000000207d01';
  d5 constant uuid := '00000000-0000-0000-0000-000000207d05';
BEGIN
  IF EXISTS (SELECT 1 FROM assist_events) THEN
    RAISE EXCEPTION 'FAIL T207a: company B saw company A''s events';
  END IF;
  BEGIN
    INSERT INTO assist_events (company_id, user_id, kind, subject_type, subject_id) VALUES (a, f2, 'prepared', 'bill', d5);
    RAISE EXCEPTION 'FAIL T207a: company B logged an event for company A';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- The same record id in another company is another company's record: not the event company A logged.
  INSERT INTO assist_events (company_id, user_id, kind, subject_type, subject_id) VALUES (b, f2, 'prepared', 'invoice', d1), (b, f2, 'prepared', 'bill', d5);
END $$;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  b  constant uuid := '00000000-0000-0000-0000-00000000000b';
  f1 constant uuid := '00000000-0000-0000-0000-0000000000f1';
  d5 constant uuid := '00000000-0000-0000-0000-000000207d05';
BEGIN
  IF EXISTS (SELECT 1 FROM assist_events WHERE company_id = b OR subject_id = d5) THEN
    RAISE EXCEPTION 'FAIL T207a: company A saw company B''s events';
  END IF;
  BEGIN
    INSERT INTO assist_events (company_id, user_id, kind, subject_type, subject_id) VALUES (b, f1, 'prepared', 'bill', d5);
    RAISE EXCEPTION 'FAIL T207a: company A logged an event for company B';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- 5 of each kind, 11 kinds of record, 1 large detail, 3 more of d: all company A's own, none changed.
  IF (SELECT count(*) FROM assist_events) <> 20 OR (SELECT count(*) FROM assist_events WHERE kind = 'prepared') <> 2 THEN
    RAISE EXCEPTION 'FAIL T207a: company A''s events are not the ones it logged';
  END IF;
  RAISE NOTICE 'PASS T207 an assist event is its company''s and its person''s, of a known kind, names a prepared record once, and is add-only';
END $$;
ROLLBACK;

-- T208: questions the assistant could not answer (166). A question is its company's, kept in the name of the person
-- signed in and dated by the database; the application role only adds them (it reads, changes and removes none); the
-- text and the page are checked; staff read them only with a valid token, counted together and without the company or
-- the person; they are kept 90 days, and a company that switches the keeping off has its own removed. Company A as f1,
-- company B as f2. One transaction, rolled back.
BEGIN;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a  constant uuid := '00000000-0000-0000-0000-00000000000a';
  b  constant uuid := '00000000-0000-0000-0000-00000000000b';
  f1 constant uuid := '00000000-0000-0000-0000-0000000000f1';
  f2 constant uuid := '00000000-0000-0000-0000-0000000000f2';
BEGIN
  -- a: a question with its page, and one without; the date given is not the one kept (checked below, as the owner).
  INSERT INTO assist_questions (company_id, user_id, question, page_path, created_at)
    VALUES (a, f1, '  How do I void a cheque?  ', '/banking/cheques', '2020-01-01');
  INSERT INTO assist_questions (company_id, user_id, question) VALUES (a, f1, 'how do I   VOID a cheque?');
  INSERT INTO assist_questions (company_id, user_id, question, page_path) VALUES (a, f1, 'Where is the petty cash book?', '/banking');

  -- b: the application role reads, changes and removes nothing.
  BEGIN
    PERFORM 1 FROM assist_questions;
    RAISE EXCEPTION 'FAIL T208b: the application role read the questions';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE assist_questions SET question = 'rewritten';
    RAISE EXCEPTION 'FAIL T208b: a question was changed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM assist_questions;
    RAISE EXCEPTION 'FAIL T208b: a question was removed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF has_table_privilege('ledgerly_app', 'assist_questions', 'SELECT') OR has_table_privilege('ledgerly_app', 'assist_questions', 'UPDATE')
     OR has_table_privilege('ledgerly_app', 'assist_questions', 'DELETE') OR has_table_privilege('ledgerly_app', 'assist_questions', 'TRUNCATE')
     OR has_table_privilege('ledgerly_app', 'assist_questions', 'TRIGGER') OR NOT has_table_privilege('ledgerly_app', 'assist_questions', 'INSERT') THEN
    RAISE EXCEPTION 'FAIL T208b: the application role''s rights on the questions are not insert only';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_tables WHERE tablename = 'assist_questions' AND tableowner IN ('ledgerly_app', 'ledgerly_web'))
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'assist_questions'::regclass) THEN
    RAISE EXCEPTION 'FAIL T208b: the questions are owned by the application role or not under row-level security';
  END IF;

  -- c: what is not a question to keep.
  BEGIN
    INSERT INTO assist_questions (company_id, user_id, question) VALUES (a, f1, ' ab ');
    RAISE EXCEPTION 'FAIL T208c: a question of two characters';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO assist_questions (company_id, user_id, question) VALUES (a, f1, repeat('x', 201));
    RAISE EXCEPTION 'FAIL T208c: a question of 201 characters';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO assist_questions (company_id, user_id, question) VALUES (a, f1, repeat('y', 200));
  BEGIN
    INSERT INTO assist_questions (company_id, user_id, question) VALUES (a, f1, 'two' || chr(10) || 'lines');
    RAISE EXCEPTION 'FAIL T208c: a question with a control character';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO assist_questions (company_id, user_id, question, page_path) VALUES (a, f1, 'How do I pay?', '//evil.example/x');
    RAISE EXCEPTION 'FAIL T208c: a page on another site';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO assist_questions (company_id, user_id, question, page_path) VALUES (a, f1, 'How do I pay?', 'https://evil.example/x');
    RAISE EXCEPTION 'FAIL T208c: a page that is a full address';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO assist_questions (company_id, user_id, question) VALUES (a, f2, 'How do I pay?');
    RAISE EXCEPTION 'FAIL T208c: a question kept in another person''s name';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO assist_questions (company_id, user_id, question) VALUES (b, f1, 'How do I pay?');
    RAISE EXCEPTION 'FAIL T208a: company A kept a question for company B';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
-- Company B asks the same question once.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true) \gset ignore_
INSERT INTO assist_questions (company_id, user_id, question, page_path)
  VALUES ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000f2', 'How do I void a cheque?', '/banking');
-- d: dated by the database, trimmed; then one of company A's questions is made 91 days old, as the owner can.
RESET ROLE;
DO $$
DECLARE
  a constant uuid := '00000000-0000-0000-0000-00000000000a';
BEGIN
  IF (SELECT count(*) FROM assist_questions) <> 5 OR (SELECT count(*) FROM assist_questions WHERE company_id = a) <> 4
     OR EXISTS (SELECT 1 FROM assist_questions WHERE created_at < now() - interval '1 minute')
     OR NOT EXISTS (SELECT 1 FROM assist_questions WHERE question = 'How do I void a cheque?' AND company_id = a) THEN
    RAISE EXCEPTION 'FAIL T208d: the questions were not kept as checked, trimmed and dated now';
  END IF;
  UPDATE assist_questions SET created_at = now() - interval '91 days' WHERE question = 'Where is the petty cash book?';
END $$;
SET ROLE ledgerly_web;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  tok constant text := repeat('7d', 32);
  r   record;
BEGIN
  -- e: staff read only with a valid token; the same question counted together, without the company or the person.
  IF EXISTS (SELECT 1 FROM staff_assist_questions(repeat('00', 32), '', 50, 0)) THEN
    RAISE EXCEPTION 'FAIL T208e: the questions were read without a staff token';
  END IF;
  PERFORM staff_sign_in_complete('00000000-0000-0000-0000-0000000005f1', 5000000, tok, 1, '192.0.2.10');
  SELECT * INTO r FROM staff_assist_questions(tok, 'cheque', 50, 0);
  IF r.asked <> 3 OR r.companies <> 2 OR r.total <> 1 OR NOT ('/banking' = ANY (r.pages) AND '/banking/cheques' = ANY (r.pages)) THEN
    RAISE EXCEPTION 'FAIL T208e: staff did not see the question counted together: % asked, % companies', r.asked, r.companies;
  END IF;
  -- f: older than 90 days, it is not shown, and the daily removal takes it and nothing else.
  IF EXISTS (SELECT 1 FROM staff_assist_questions(tok, 'petty cash', 50, 0)) OR (SELECT max(total) FROM staff_assist_questions(tok, '', 50, 0)) <> 2 THEN
    RAISE EXCEPTION 'FAIL T208f: staff saw a question older than 90 days';
  END IF;
  IF assist_questions_forget() <> 1 THEN
    RAISE EXCEPTION 'FAIL T208f: the daily removal did not take exactly the old question';
  END IF;
  -- g: company A switches the keeping off: its own questions go, company B's stay.
  IF assist_questions_forget_company() <> 3 THEN
    RAISE EXCEPTION 'FAIL T208g: company A''s questions were not all removed';
  END IF;
  SELECT * INTO r FROM staff_assist_questions(tok, 'cheque', 50, 0);
  IF r.asked <> 1 OR r.companies <> 1 THEN
    RAISE EXCEPTION 'FAIL T208g: company B''s question went with company A''s';
  END IF;
  PERFORM set_config('app.company_id', '', true);
  BEGIN
    PERFORM assist_questions_forget_company();
    RAISE EXCEPTION 'FAIL T208g: questions were removed with no company signed in';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T208 a question the assistant could not answer is its company''s, added only, checked, read by staff with a token and counted, kept 90 days, and removed when the company says so';
END $$;
ROLLBACK;

-- T209: a supplier's usual account follows what a bill's line may use (167). Accrued expenses, drawings and an expense
-- are taken; an income account, a receivable, a tax account the returns keep, a bank account, an account that only
-- reduces another asset and another company's account are refused; a supplier saved before keeps its account when
-- something else of it changes. Company A as f1. One transaction, rolled back.
BEGIN;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  sup      constant uuid := '00000000-0000-0000-0000-0000002090c1';
  accrued  constant uuid := '00000000-0000-0000-0000-0000002090a1';
  drawings constant uuid := '00000000-0000-0000-0000-0000002090a2';
  cost     constant uuid := '00000000-0000-0000-0000-0000002090a3';
  bank     constant uuid := '00000000-0000-0000-0000-0000002090a4';
  contra   constant uuid := '00000000-0000-0000-0000-0000002090a5';
  refused  uuid;
BEGIN
  INSERT INTO accounts (id, company_id, code, name, type, subtype) VALUES
    (accrued, app_company_id(), 'T209-1', 'Accrued expenses T209', 'liability', 'accrual'),
    (drawings, app_company_id(), 'T209-2', 'Owner''s drawings T209', 'equity', 'drawings'),
    (cost, app_company_id(), 'T209-3', 'Repairs T209', 'expense', 'operating'),
    (bank, app_company_id(), 'T209-4', 'Bank T209', 'asset', 'bank'),
    (contra, app_company_id(), 'T209-5', 'Accumulated depreciation T209', 'asset', 'contra_asset');
  INSERT INTO contacts (id, company_id, name, is_vendor, default_expense_account_id) VALUES (sup, app_company_id(), 'Cleaning contractor T209', true, accrued);
  -- a: what a bill's line may use is taken.
  UPDATE contacts SET default_expense_account_id = drawings WHERE id = sup;
  UPDATE contacts SET default_expense_account_id = cost WHERE id = sup;
  -- b: income, a receivable, VAT payable, a bank account and accumulated depreciation are refused.
  FOREACH refused IN ARRAY ARRAY['00000000-0000-0000-0000-000000000a40', '00000000-0000-0000-0000-000000000a11',
                                 '00000000-0000-0000-0000-000000000a22', bank, contra]::uuid[] LOOP
    BEGIN
      UPDATE contacts SET default_expense_account_id = refused WHERE id = sup;
      RAISE EXCEPTION 'FAIL T209b: % became a supplier''s usual account', refused;
    EXCEPTION WHEN check_violation THEN NULL; END;
  END LOOP;
  BEGIN
    INSERT INTO contacts (company_id, name, is_vendor, default_expense_account_id) VALUES (app_company_id(), 'Bank-billed T209', true, bank);
    RAISE EXCEPTION 'FAIL T209b: a new supplier was saved with a bank account as its usual account';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- c: another company's account is refused.
  BEGIN
    UPDATE contacts SET default_expense_account_id = '00000000-0000-0000-0000-000000000b11' WHERE id = sup;
    RAISE EXCEPTION 'FAIL T209c: another company''s account became a supplier''s usual account';
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF (SELECT default_expense_account_id FROM contacts WHERE id = sup) <> cost THEN
    RAISE EXCEPTION 'FAIL T209a: the supplier''s usual account is not the one taken last';
  END IF;
END $$;
-- d: a supplier saved before with a bank account (as part 19 allowed) keeps it when its name changes.
RESET ROLE;
ALTER TABLE contacts DISABLE TRIGGER contacts_default_account_valid;
UPDATE contacts SET default_expense_account_id = '00000000-0000-0000-0000-0000002090a4' WHERE id = '00000000-0000-0000-0000-0000002090c1';
ALTER TABLE contacts ENABLE TRIGGER contacts_default_account_valid;
SET ROLE ledgerly_web;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$ BEGIN
  UPDATE contacts SET name = 'Cleaning contractor T209 (renamed)' WHERE id = '00000000-0000-0000-0000-0000002090c1';
  RAISE NOTICE 'PASS T209 a supplier''s usual account is one a bill''s line may use, never income, money, a kept or tax account, nor another company''s; one saved before stays';
END $$;
ROLLBACK;

-- T210: the opening balances are locked once, for good (168). A company is never created locked; an accountant
-- cannot lock; the lock needs when and by whom and a conversion date. Once locked: nothing posts on or before the
-- conversion date (the day after does), the opening entry is never reversed, no stock moves on or before it, no
-- invoice from the old books is added, one there keeps what it was brought in with and is never voided (its notes
-- may change), and the lock, its author and the conversion date never change, for the owner role too. Another
-- company is not touched. A company of its own, T210, owner f1, accountant c4. One transaction, rolled back.
BEGIN;
RESET ROLE;
INSERT INTO companies (id, organisation_id, legal_name, country_code, base_currency, conversion_date) VALUES
  ('00000000-0000-0000-0000-0000002100c0', '00000000-0000-0000-0000-0000000000a0', 'Company T210', 'ET', 'ETB', '2026-06-30');
INSERT INTO memberships (company_id, user_id, role) VALUES
  ('00000000-0000-0000-0000-0000002100c0', '00000000-0000-0000-0000-0000000000f1', 'owner'),
  ('00000000-0000-0000-0000-0000002100c0', '00000000-0000-0000-0000-0000000000c4', 'accountant');
INSERT INTO accounts (id, company_id, code, name, type) VALUES
  ('00000000-0000-0000-0000-0000002100a1', '00000000-0000-0000-0000-0000002100c0', 'T210-1', 'Cash T210', 'asset'),
  ('00000000-0000-0000-0000-0000002100a2', '00000000-0000-0000-0000-0000002100c0', 'T210-2', 'Capital T210', 'equity');
INSERT INTO contacts (id, company_id, name, is_customer) VALUES
  ('00000000-0000-0000-0000-0000002100d1', '00000000-0000-0000-0000-0000002100c0', 'Customer T210', true);
INSERT INTO items (id, company_id, sku, name, type) VALUES
  ('00000000-0000-0000-0000-0000002100b1', '00000000-0000-0000-0000-0000002100c0', 'T210-SKU', 'Coffee T210', 'inventory');
INSERT INTO warehouses (id, company_id, name) VALUES
  ('00000000-0000-0000-0000-0000002100b2', '00000000-0000-0000-0000-0000002100c0', 'Store T210');
DO $$ BEGIN
  -- a: a company is not created locked.
  BEGIN
    INSERT INTO companies (id, organisation_id, legal_name, country_code, base_currency, conversion_date, opening_locked_at, opening_locked_by) VALUES
      ('00000000-0000-0000-0000-0000002100c9', '00000000-0000-0000-0000-0000000000a0', 'Born locked T210', 'ET', 'ETB', '2026-06-30', now(), '00000000-0000-0000-0000-0000000000f1');
    RAISE EXCEPTION 'FAIL T210a: a company was created with its opening balances locked';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
SET ROLE ledgerly_web;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-0000002100c0', true) \gset ignore_
DO $$
DECLARE
  co      constant uuid := '00000000-0000-0000-0000-0000002100c0';
  cash    constant uuid := '00000000-0000-0000-0000-0000002100a1';
  capital constant uuid := '00000000-0000-0000-0000-0000002100a2';
  item    constant uuid := '00000000-0000-0000-0000-0000002100b1';
  store   constant uuid := '00000000-0000-0000-0000-0000002100b2';
  opening constant uuid := '00000000-0000-0000-0000-0000002100e1';
  old_inv constant uuid := '00000000-0000-0000-0000-0000002100f1';
  day     date;
BEGIN
  -- b: before the lock, the opening entry, stock on hand and an invoice from the old books go in on or before the date.
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (opening, co, 1, '2026-06-30', 'ETB', 'opening');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (co, opening, 1, cash, 1000, 0, 1000), (co, opening, 2, capital, 0, 1000, -1000);
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, reference) VALUES
    (co, item, store, '2026-06-30', 'opening', 10, 50, 'Opening T210');
  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, due_date, currency, total, amount_due, opening) VALUES
    (old_inv, co, 'invoice', 'OLD-T210', '00000000-0000-0000-0000-0000002100d1', '2026-06-15', '2026-07-15', 'ETB', 100, 100, true);
  -- c: an accountant cannot lock.
  PERFORM set_config('app.user_id', '00000000-0000-0000-0000-0000000000c4', true);
  BEGIN
    UPDATE companies SET opening_locked_at = now(), opening_locked_by = '00000000-0000-0000-0000-0000000000c4' WHERE id = co;
    RAISE EXCEPTION 'FAIL T210c: an accountant locked the opening balances';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  -- d: the lock needs when and by whom.
  BEGIN
    UPDATE companies SET opening_locked_at = now() WHERE id = co;
    RAISE EXCEPTION 'FAIL T210d: the opening balances were locked without saying by whom';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- e: the owner locks; another company's row is not reached from here.
  UPDATE companies SET opening_locked_at = now(), opening_locked_by = '00000000-0000-0000-0000-0000000000f1' WHERE id = co;
  UPDATE companies SET opening_locked_at = now(), opening_locked_by = '00000000-0000-0000-0000-0000000000f1' WHERE id = '00000000-0000-0000-0000-00000000000a';
  -- f: nothing posts on or before the conversion date; the day after does.
  FOREACH day IN ARRAY ARRAY['2026-06-30', '2026-01-02']::date[] LOOP
    BEGIN
      INSERT INTO journal_entries (company_id, number, entry_date, currency, source_type) VALUES (co, 2, day, 'ETB', 'manual');
      RAISE EXCEPTION 'FAIL T210f: an entry dated % posted after the opening balances were locked', day;
    EXCEPTION WHEN check_violation THEN NULL; END;
  END LOOP;
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES ('00000000-0000-0000-0000-0000002100e2', co, 3, '2026-07-01', 'ETB', 'manual');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (co, '00000000-0000-0000-0000-0000002100e2', 1, cash, 5, 0, 5), (co, '00000000-0000-0000-0000-0000002100e2', 2, capital, 0, 5, -5);
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  -- g: the opening entry is never reversed.
  BEGIN
    UPDATE journal_entries SET status = 'reversed' WHERE id = opening;
    RAISE EXCEPTION 'FAIL T210g: the opening entry was reversed after the lock';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- h: no stock moves on or before the conversion date; the day after they do.
  BEGIN
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, reference) VALUES
      (co, item, store, '2026-06-30', 'opening', 1, 50, 'Late T210');
    RAISE EXCEPTION 'FAIL T210h: stock moved on the conversion date after the lock';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, reference) VALUES
    (co, item, store, '2026-07-01', 'purchase', 1, 50, 'Bought T210');
  -- i: no invoice from the old books is added; one there keeps what it came with and is never voided; its notes change.
  BEGIN
    INSERT INTO documents (company_id, type, number, contact_id, issue_date, currency, total, amount_due, opening) VALUES
      (co, 'invoice', 'OLD-T210-2', '00000000-0000-0000-0000-0000002100d1', '2026-06-20', 'ETB', 100, 100, true);
    RAISE EXCEPTION 'FAIL T210i: an invoice from the old books was added after the lock';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE documents SET due_date = '2026-08-15' WHERE id = old_inv;
    RAISE EXCEPTION 'FAIL T210i: an invoice from the old books changed its due date after the lock';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE documents SET total = 999 WHERE id = old_inv;
    RAISE EXCEPTION 'FAIL T210i: an invoice from the old books changed its amount after the lock';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE documents SET status = 'void' WHERE id = old_inv;
    RAISE EXCEPTION 'FAIL T210i: an invoice from the old books was voided after the lock';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE documents SET notes = 'Customer asked for a copy' WHERE id = old_inv;
  -- j: the lock, its author and the conversion date never change.
  BEGIN
    UPDATE companies SET opening_locked_at = NULL, opening_locked_by = NULL WHERE id = co;
    RAISE EXCEPTION 'FAIL T210j: the opening balances were unlocked';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE companies SET opening_locked_by = '00000000-0000-0000-0000-0000000000c4' WHERE id = co;
    RAISE EXCEPTION 'FAIL T210j: who locked the opening balances changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE companies SET conversion_date = '2026-05-31' WHERE id = co;
    RAISE EXCEPTION 'FAIL T210j: the conversion date moved after the lock';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
-- k: the owner role cannot unlock or post before the date either; company A was never locked.
RESET ROLE;
DO $$ BEGIN
  BEGIN
    UPDATE companies SET opening_locked_at = NULL, opening_locked_by = NULL WHERE id = '00000000-0000-0000-0000-0000002100c0';
    RAISE EXCEPTION 'FAIL T210k: the owner role unlocked the opening balances';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO journal_entries (company_id, number, entry_date, currency, source_type) VALUES ('00000000-0000-0000-0000-0000002100c0', 4, '2026-06-30', 'ETB', 'manual');
    RAISE EXCEPTION 'FAIL T210k: the owner role posted on the conversion date after the lock';
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF (SELECT opening_locked_at FROM companies WHERE id = '00000000-0000-0000-0000-00000000000a') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL T210e: another company was locked from this one';
  END IF;
  RAISE NOTICE 'PASS T210 the opening balances are locked once, by an owner, for good: nothing on or before the conversion date posts, moves, is added, changed or voided, for every role; another company is untouched';
END $$;
ROLLBACK;

-- T211: a credit applied across two rates names its exchange difference (169). A dollar credit note at 135 applied to a
-- dollar invoice at 130 is refused with no entry, with another company's, with one made for something else, or with one
-- made for another application; with the entry made for it, it goes in and both amounts due move. At one rate, and in
-- birr, there is nothing to name, and naming an entry is refused. One applied before 169 (the rule set aside here, as
-- the owner) names its difference later, once, while it stands; nothing else of it changes, and the application role
-- changes no other column. Another company does not reach it.
-- T212: the reversal of an application that booked a difference names that entry's reversal (169); one that booked none
-- names nothing. A company of its own, T211, owner f1. One transaction, rolled back.
BEGIN;
RESET ROLE;
INSERT INTO companies (id, organisation_id, legal_name, country_code, base_currency) VALUES
  ('00000000-0000-0000-0000-0000002110c0', '00000000-0000-0000-0000-0000000000a0', 'Company T211', 'ET', 'ETB');
INSERT INTO memberships (company_id, user_id, role) VALUES
  ('00000000-0000-0000-0000-0000002110c0', '00000000-0000-0000-0000-0000000000f1', 'owner');
INSERT INTO company_currencies (company_id, currency) VALUES ('00000000-0000-0000-0000-0000002110c0', 'USD');
INSERT INTO accounts (id, company_id, code, name, type, subtype, system_key) VALUES
  ('00000000-0000-0000-0000-0000002110a1', '00000000-0000-0000-0000-0000002110c0', 'T211-AR', 'Receivable T211', 'asset', 'receivable', 'accounts_receivable'),
  ('00000000-0000-0000-0000-0000002110a2', '00000000-0000-0000-0000-0000002110c0', 'T211-S', 'Sales T211', 'income', NULL, NULL),
  ('00000000-0000-0000-0000-0000002110a3', '00000000-0000-0000-0000-0000002110c0', 'T211-FX', 'Exchange differences T211', 'income', NULL, 'fx_gain_loss');
INSERT INTO contacts (id, company_id, name, is_customer) VALUES
  ('00000000-0000-0000-0000-0000002110d1', '00000000-0000-0000-0000-0000002110c0', 'Customer T211', true);
-- An entry of company A, for test c.
INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES
  ('00000000-0000-0000-0000-0000002110ea', '00000000-0000-0000-0000-00000000000a', 92110, '2027-07-01', 'ETB', 'credit_application');
INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000002110ea', 1, '00000000-0000-0000-0000-000000000a40', 1, 0, 1),
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000002110ea', 2, '00000000-0000-0000-0000-000000000a22', 0, 1, -1);
-- Its deferred checks run now, as the owner: under the web role, company A's lines are out of sight.
SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;
SET ROLE ledgerly_web;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-0000002110c0', true) \gset ignore_
DO $$
DECLARE
  co     constant uuid := '00000000-0000-0000-0000-0000002110c0';
  f1     constant uuid := '00000000-0000-0000-0000-0000000000f1';
  ar     constant uuid := '00000000-0000-0000-0000-0000002110a1';
  sales  constant uuid := '00000000-0000-0000-0000-0000002110a2';
  fx     constant uuid := '00000000-0000-0000-0000-0000002110a3';
  cust   constant uuid := '00000000-0000-0000-0000-0000002110d1';
  inv    constant uuid := '00000000-0000-0000-0000-0000002110f1';   -- USD 100.00 at 130
  cn     constant uuid := '00000000-0000-0000-0000-0000002110f2';   -- USD 40.00 at 135
  cn_one constant uuid := '00000000-0000-0000-0000-0000002110f3';   -- USD 10.00 at 130, the invoice's rate
  cn_old constant uuid := '00000000-0000-0000-0000-0000002110f4';   -- USD 20.00 at 140, applied before 169
  inv_b  constant uuid := '00000000-0000-0000-0000-0000002110f5';   -- ETB 1,000.00
  cn_b   constant uuid := '00000000-0000-0000-0000-0000002110f6';   -- ETB 100.00
  app    constant uuid := '00000000-0000-0000-0000-000000211aa1';
  app_b  constant uuid := '00000000-0000-0000-0000-000000211aa2';
  app_1  constant uuid := '00000000-0000-0000-0000-000000211aa3';
  old    constant uuid := '00000000-0000-0000-0000-000000211aa4';
  e_fx   constant uuid := '00000000-0000-0000-0000-0000002110e1';   -- made for app: 10.00 at 135 off, at 130 on, 50.00 gain
  e_pay  constant uuid := '00000000-0000-0000-0000-0000002110e2';   -- made for something else
  e_old  constant uuid := '00000000-0000-0000-0000-0000002110e3';   -- made for old: 5.00 at 140 off, at 130 on
  e_rv   constant uuid := '00000000-0000-0000-0000-0000002110e4';   -- the reversal of e_fx
  e_rv2  constant uuid := '00000000-0000-0000-0000-0000002110e5';   -- a reversal of something else
  n      int := 92111;
  d      record;
BEGIN
  -- The documents, each posted with its entry.
  FOR d IN SELECT * FROM (VALUES
      (inv, 'invoice', 'INV-T211', 'USD', 130::numeric, 100::numeric, NULL::uuid),
      (cn, 'credit_note', 'CN-T211', 'USD', 135, 40, inv),
      (cn_one, 'credit_note', 'CN-T211-1', 'USD', 130, 10, inv),
      (cn_old, 'credit_note', 'CN-T211-OLD', 'USD', 140, 20, inv),
      (inv_b, 'invoice', 'INV-T211-B', 'ETB', 1, 1000, NULL),
      (cn_b, 'credit_note', 'CN-T211-B', 'ETB', 1, 100, inv_b)) AS x(id, type, number, currency, rate, total, original) LOOP
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, fx_rate, source_type)
      VALUES (('00000000-0000-0000-0000-0000002111' || right(d.id::text, 2))::uuid, co, n, '2027-07-01', d.currency, d.rate, d.type);
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, contact_id) VALUES
      (co, ('00000000-0000-0000-0000-0000002111' || right(d.id::text, 2))::uuid, 1, ar,
       CASE WHEN d.type = 'invoice' THEN d.total * d.rate ELSE 0 END, CASE WHEN d.type = 'invoice' THEN 0 ELSE d.total * d.rate END,
       CASE WHEN d.type = 'invoice' THEN d.total ELSE -d.total END, cust),
      (co, ('00000000-0000-0000-0000-0000002111' || right(d.id::text, 2))::uuid, 2, sales,
       CASE WHEN d.type = 'invoice' THEN 0 ELSE d.total * d.rate END, CASE WHEN d.type = 'invoice' THEN d.total * d.rate ELSE 0 END,
       CASE WHEN d.type = 'invoice' THEN -d.total ELSE d.total END, NULL);
    INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, fx_rate, total, amount_due, original_document_id)
      VALUES (d.id, co, d.type, d.number, cust, '2027-07-01', d.currency, d.rate, d.total, d.total, d.original);
    UPDATE documents SET status = 'posted', journal_entry_id = ('00000000-0000-0000-0000-0000002111' || right(d.id::text, 2))::uuid WHERE id = d.id;
    n := n + 1;
  END LOOP;
  -- The exchange difference made for app, and an entry made for something else.
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, fx_rate, source_type, source_id) VALUES
    (e_fx, co, 92121, '2027-07-02', 'USD', 135, 'credit_application', app),
    (e_pay, co, 92122, '2027-07-02', 'ETB', 1, 'payment', app);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, contact_id) VALUES
    (co, e_fx, 1, ar, 1350, 0, 10, cust), (co, e_fx, 2, ar, 0, 1300, -10, cust), (co, e_fx, 3, fx, 0, 50, 0, NULL),
    (co, e_pay, 1, sales, 1, 0, 1, NULL), (co, e_pay, 2, fx, 0, 1, -1, NULL);
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;

  -- a: in dollars at two rates, with no entry: refused.
  BEGIN
    INSERT INTO credit_applications (id, company_id, credit_note_id, invoice_id, amount) VALUES (app, co, cn, inv, 10);
    RAISE EXCEPTION 'FAIL T211a: a dollar credit at 135 was applied to an invoice at 130 with no exchange difference';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- b: naming an entry made for something else, or for another application: refused.
  BEGIN
    INSERT INTO credit_applications (id, company_id, credit_note_id, invoice_id, amount, fx_entry_id) VALUES (app, co, cn, inv, 10, e_pay);
    RAISE EXCEPTION 'FAIL T211b: a credit application named a payment''s entry as its exchange difference';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO credit_applications (id, company_id, credit_note_id, invoice_id, amount, fx_entry_id) VALUES (app_1, co, cn, inv, 10, e_fx);
    RAISE EXCEPTION 'FAIL T211b: a credit application named the exchange difference made for another one';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- c: another company's entry: refused.
  BEGIN
    INSERT INTO credit_applications (id, company_id, credit_note_id, invoice_id, amount, fx_entry_id)
      VALUES (app, co, cn, inv, 10, '00000000-0000-0000-0000-0000002110ea');
    RAISE EXCEPTION 'FAIL T211c: a credit application named another company''s entry';
  EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL; END;
  -- d: with the entry made for it: in, and both amounts due move.
  INSERT INTO credit_applications (id, company_id, credit_note_id, invoice_id, amount, fx_entry_id) VALUES (app, co, cn, inv, 10, e_fx);
  IF (SELECT amount_due FROM documents WHERE id = inv) <> 90 OR (SELECT amount_due FROM documents WHERE id = cn) <> 30 THEN
    RAISE EXCEPTION 'FAIL T211d: applying the credit with its exchange difference did not move both amounts due';
  END IF;
  -- e: at the invoice's own rate there is nothing to name: in with none, refused with one.
  BEGIN
    INSERT INTO credit_applications (id, company_id, credit_note_id, invoice_id, amount, fx_entry_id) VALUES (app_1, co, cn_one, inv, 10, e_fx);
    RAISE EXCEPTION 'FAIL T211e: a credit at the invoice''s own rate named an exchange difference';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO credit_applications (id, company_id, credit_note_id, invoice_id, amount) VALUES (app_1, co, cn_one, inv, 10);
  -- f: in birr there is nothing to name either.
  BEGIN
    INSERT INTO credit_applications (id, company_id, credit_note_id, invoice_id, amount, fx_entry_id) VALUES (app_b, co, cn_b, inv_b, 100, e_fx);
    RAISE EXCEPTION 'FAIL T211f: a credit in birr named an exchange difference';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO credit_applications (id, company_id, credit_note_id, invoice_id, amount) VALUES (app_b, co, cn_b, inv_b, 100);
END $$;

-- g: one applied before 169, here with the rule set aside as the owner, as it was then.
RESET ROLE;
ALTER TABLE credit_applications DISABLE TRIGGER credit_applications_fx;
INSERT INTO credit_applications (id, company_id, credit_note_id, invoice_id, amount) VALUES
  ('00000000-0000-0000-0000-000000211aa4', '00000000-0000-0000-0000-0000002110c0', '00000000-0000-0000-0000-0000002110f4', '00000000-0000-0000-0000-0000002110f1', 5);
ALTER TABLE credit_applications ENABLE TRIGGER credit_applications_fx;
SET ROLE ledgerly_web;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-0000002110c0', true) \gset ignore_
DO $$
DECLARE
  co     constant uuid := '00000000-0000-0000-0000-0000002110c0';
  f1     constant uuid := '00000000-0000-0000-0000-0000000000f1';
  ar     constant uuid := '00000000-0000-0000-0000-0000002110a1';
  sales  constant uuid := '00000000-0000-0000-0000-0000002110a2';
  fx     constant uuid := '00000000-0000-0000-0000-0000002110a3';
  cust   constant uuid := '00000000-0000-0000-0000-0000002110d1';
  app    constant uuid := '00000000-0000-0000-0000-000000211aa1';
  app_b  constant uuid := '00000000-0000-0000-0000-000000211aa2';
  old    constant uuid := '00000000-0000-0000-0000-000000211aa4';
  e_fx   constant uuid := '00000000-0000-0000-0000-0000002110e1';
  e_pay  constant uuid := '00000000-0000-0000-0000-0000002110e2';
  e_old  constant uuid := '00000000-0000-0000-0000-0000002110e3';
  e_rv   constant uuid := '00000000-0000-0000-0000-0000002110e4';
  e_rv2  constant uuid := '00000000-0000-0000-0000-0000002110e5';
  n      int;
BEGIN
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, fx_rate, source_type, source_id) VALUES
    (e_old, co, 92123, '2027-07-03', 'USD', 140, 'credit_application', old);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, contact_id) VALUES
    (co, e_old, 1, ar, 700, 0, 5, cust), (co, e_old, 2, ar, 0, 650, -5, cust), (co, e_old, 3, fx, 0, 50, 0, NULL);
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  -- The wrong entry, then the right one; once named, it stays.
  BEGIN
    UPDATE credit_applications SET fx_entry_id = e_pay WHERE id = old;
    RAISE EXCEPTION 'FAIL T211g: an application made before 169 named a payment''s entry as its exchange difference';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE credit_applications SET fx_entry_id = e_old WHERE id = old;
  IF (SELECT fx_entry_id FROM credit_applications WHERE id = old) IS DISTINCT FROM e_old THEN
    RAISE EXCEPTION 'FAIL T211g: the application made before 169 did not name its exchange difference';
  END IF;
  BEGIN
    UPDATE credit_applications SET fx_entry_id = e_fx WHERE id = old;
    RAISE EXCEPTION 'FAIL T211g: a credit application named its exchange difference twice';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE credit_applications SET fx_entry_id = NULL WHERE id = app;
    RAISE EXCEPTION 'FAIL T211g: a credit application let go of its exchange difference';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- h: the application role changes nothing else of it.
  BEGIN
    UPDATE credit_applications SET amount = 1 WHERE id = old;
    RAISE EXCEPTION 'FAIL T211h: the application role changed a credit application''s amount';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- i: another company does not reach it.
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true);
  UPDATE credit_applications SET fx_entry_id = NULL WHERE id = app;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL T211i: another company reached a credit application of T211'; END IF;
  PERFORM set_config('app.company_id', co::text, true);
  RAISE NOTICE 'PASS T211 a credit applied across two rates names the exchange difference made for it; at one rate or in birr it names none; one applied before names it later, once, and nothing else of it changes; another company does not reach it';

  -- T212a: reversed with no reversal of its exchange difference, or with a reversal of something else: refused.
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, fx_rate, source_type, source_id) VALUES
    (e_rv, co, 92124, '2027-07-04', 'USD', 135, 'reversal', e_fx),
    (e_rv2, co, 92125, '2027-07-04', 'ETB', 1, 'reversal', e_pay);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, contact_id) VALUES
    (co, e_rv, 1, ar, 0, 1350, -10, cust), (co, e_rv, 2, ar, 1300, 0, 10, cust), (co, e_rv, 3, fx, 50, 0, 0, NULL),
    (co, e_rv2, 1, fx, 1, 0, 1, NULL), (co, e_rv2, 2, sales, 0, 1, -1, NULL);
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  BEGIN
    INSERT INTO credit_application_reversals (company_id, application_id, reversed_by) VALUES (co, app, f1);
    RAISE EXCEPTION 'FAIL T212a: a credit application was reversed and the exchange difference it booked left standing';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO credit_application_reversals (company_id, application_id, reversed_by, fx_reversal_entry_id) VALUES (co, app, f1, e_rv2);
    RAISE EXCEPTION 'FAIL T212a: a credit application was reversed with the reversal of another entry';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- b: with the reversal of its own: in, and both amounts due are back.
  INSERT INTO credit_application_reversals (company_id, application_id, reversed_by, fx_reversal_entry_id) VALUES (co, app, f1, e_rv);
  IF (SELECT amount_due FROM documents WHERE id = '00000000-0000-0000-0000-0000002110f2') <> 40 THEN
    RAISE EXCEPTION 'FAIL T212b: reversing the application did not give the credit note its amount back';
  END IF;
  -- c: one that booked nothing names nothing.
  BEGIN
    INSERT INTO credit_application_reversals (company_id, application_id, reversed_by, fx_reversal_entry_id) VALUES (co, app_b, f1, e_rv);
    RAISE EXCEPTION 'FAIL T212c: the reversal of a birr credit application named an exchange difference';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO credit_application_reversals (company_id, application_id, reversed_by) VALUES (co, app_b, f1);
  RAISE NOTICE 'PASS T212 a credit application is reversed with the reversal of the exchange difference it booked, and one that booked none names none';
END $$;
ROLLBACK;

-- T230: a payment allocation keeps what it moved in the company's currency (175, base_amount), never below zero; the
-- application log keeps it with the allocation, + when applied and - when removed (an allocation made with none logs
-- none), and the application role never changes it.
-- T231: a credit application keeps what each side moved (175, owed_base and credit_base), both or neither, never below
-- zero. At one rate, two sides a cent apart are applied with the exchange difference made for it and refused without;
-- two sides the same name none and are refused with one. The application role never changes them.
-- T232: a write-off keeps what it moved (175), never below zero, and keeps it as made when it is reversed.
-- A company of its own, T230, owner f1, birr with dollars at 130.005. One transaction, rolled back.
BEGIN;
RESET ROLE;
INSERT INTO companies (id, organisation_id, legal_name, country_code, base_currency) VALUES
  ('00000000-0000-0000-0000-0000002300c0', '00000000-0000-0000-0000-0000000000a0', 'Company T230', 'ET', 'ETB');
INSERT INTO memberships (company_id, user_id, role) VALUES
  ('00000000-0000-0000-0000-0000002300c0', '00000000-0000-0000-0000-0000000000f1', 'owner');
INSERT INTO company_currencies (company_id, currency) VALUES ('00000000-0000-0000-0000-0000002300c0', 'USD');
INSERT INTO accounts (id, company_id, code, name, type, subtype, system_key) VALUES
  ('00000000-0000-0000-0000-0000002300a1', '00000000-0000-0000-0000-0000002300c0', 'T230-AR', 'Receivable T230', 'asset', 'receivable', 'accounts_receivable'),
  ('00000000-0000-0000-0000-0000002300a2', '00000000-0000-0000-0000-0000002300c0', 'T230-S', 'Sales T230', 'income', NULL, NULL),
  ('00000000-0000-0000-0000-0000002300a3', '00000000-0000-0000-0000-0000002300c0', 'T230-FX', 'Exchange differences T230', 'income', NULL, 'fx_gain_loss'),
  ('00000000-0000-0000-0000-0000002300a4', '00000000-0000-0000-0000-0000002300c0', 'T230-B', 'Bank T230', 'asset', 'bank', NULL),
  ('00000000-0000-0000-0000-0000002300a5', '00000000-0000-0000-0000-0000002300c0', 'T230-BD', 'Bad debts T230', 'expense', NULL, NULL);
INSERT INTO contacts (id, company_id, name, is_customer) VALUES
  ('00000000-0000-0000-0000-0000002300d1', '00000000-0000-0000-0000-0000002300c0', 'Customer T230', true);
SET ROLE ledgerly_web;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-0000002300c0', true) \gset ignore_
DO $$
DECLARE
  co     constant uuid := '00000000-0000-0000-0000-0000002300c0';
  f1     constant uuid := '00000000-0000-0000-0000-0000000000f1';
  ar     constant uuid := '00000000-0000-0000-0000-0000002300a1';
  sales  constant uuid := '00000000-0000-0000-0000-0000002300a2';
  fx     constant uuid := '00000000-0000-0000-0000-0000002300a3';
  bank   constant uuid := '00000000-0000-0000-0000-0000002300a4';
  bad    constant uuid := '00000000-0000-0000-0000-0000002300a5';
  cust   constant uuid := '00000000-0000-0000-0000-0000002300d1';
  inv_e  constant uuid := '00000000-0000-0000-0000-0000002300f1';   -- ETB 1,000.00
  inv    constant uuid := '00000000-0000-0000-0000-0000002300f2';   -- USD 301.00 at 130.005: ETB 39,131.51
  cn     constant uuid := '00000000-0000-0000-0000-0000002300f3';   -- USD 101.00 at 130.005: ETB 13,130.51
  cn2    constant uuid := '00000000-0000-0000-0000-0000002300f4';   -- USD 50.00 at 130.005: ETB 6,500.25
  inv_w  constant uuid := '00000000-0000-0000-0000-0000002300f5';   -- USD 99.00 at 130.005: ETB 12,870.50
  p1     constant uuid := '00000000-0000-0000-0000-0000002300b1';
  p2     constant uuid := '00000000-0000-0000-0000-0000002300b2';
  app    constant uuid := '00000000-0000-0000-0000-000000230aa1';
  app2   constant uuid := '00000000-0000-0000-0000-000000230aa2';
  w1     constant uuid := '00000000-0000-0000-0000-000000230ab1';
  e_fx   constant uuid := '00000000-0000-0000-0000-0000002300e1';   -- made for app: 13,130.51 off the credit, 13,130.50 off the invoice
  e_w    constant uuid := '00000000-0000-0000-0000-0000002300e2';   -- w1's bad-debt entry
  e_wr   constant uuid := '00000000-0000-0000-0000-0000002300e3';   -- its reversal
  a1     uuid;
  a2     uuid;
  n      int := 92300;
  d      record;
BEGIN
  -- The documents, each posted with its entry.
  FOR d IN SELECT * FROM (VALUES
      (inv_e, 'invoice', 'INV-T230-E', 'ETB', 1::numeric, 1000::numeric, 1000::numeric, NULL::uuid),
      (inv, 'invoice', 'INV-T230', 'USD', 130.005, 301, 39131.51, NULL),
      (cn, 'credit_note', 'CN-T230', 'USD', 130.005, 101, 13130.51, inv),
      (cn2, 'credit_note', 'CN-T230-2', 'USD', 130.005, 50, 6500.25, inv),
      (inv_w, 'invoice', 'INV-T230-W', 'USD', 130.005, 99, 12870.50, NULL)) AS x(id, type, number, currency, rate, total, base, original) LOOP
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, fx_rate, source_type)
      VALUES (('00000000-0000-0000-0000-0000002301' || right(d.id::text, 2))::uuid, co, n, '2027-07-01', d.currency, d.rate, d.type);
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, contact_id) VALUES
      (co, ('00000000-0000-0000-0000-0000002301' || right(d.id::text, 2))::uuid, 1, ar,
       CASE WHEN d.type = 'invoice' THEN d.base ELSE 0 END, CASE WHEN d.type = 'invoice' THEN 0 ELSE d.base END,
       CASE WHEN d.type = 'invoice' THEN d.total ELSE -d.total END, cust),
      (co, ('00000000-0000-0000-0000-0000002301' || right(d.id::text, 2))::uuid, 2, sales,
       CASE WHEN d.type = 'invoice' THEN 0 ELSE d.base END, CASE WHEN d.type = 'invoice' THEN d.base ELSE 0 END,
       CASE WHEN d.type = 'invoice' THEN -d.total ELSE d.total END, NULL);
    INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, fx_rate, total, amount_due, original_document_id)
      VALUES (d.id, co, d.type, d.number, cust, '2027-07-01', d.currency, d.rate, d.total, d.total, d.original);
    UPDATE documents SET status = 'posted', journal_entry_id = ('00000000-0000-0000-0000-0000002301' || right(d.id::text, 2))::uuid WHERE id = d.id;
    n := n + 1;
  END LOOP;
  INSERT INTO payments (id, company_id, direction, contact_id, account_id, payment_date, method, currency, amount) VALUES
    (p1, co, 'in', cust, bank, '2027-07-02', 'cash', 'ETB', 300), (p2, co, 'in', cust, bank, '2027-07-02', 'cash', 'ETB', 200);
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;

  -- T230a: below zero: refused.
  BEGIN
    INSERT INTO payment_allocations (company_id, payment_id, document_id, amount, base_amount) VALUES (co, p1, inv_e, 300, -1);
    RAISE EXCEPTION 'FAIL T230a: an allocation kept less than nothing as what it moved';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- b: kept, it is logged with the allocation; made with none, the log keeps none.
  INSERT INTO payment_allocations (company_id, payment_id, document_id, amount, base_amount) VALUES (co, p1, inv_e, 300, 300) RETURNING id INTO a1;
  INSERT INTO payment_allocations (company_id, payment_id, document_id, amount) VALUES (co, p2, inv_e, 200) RETURNING id INTO a2;
  IF (SELECT base_amount FROM application_log WHERE allocation_id = a1 AND event = 'applied') IS DISTINCT FROM 300.00
     OR (SELECT count(*) FROM application_log WHERE allocation_id = a2 AND event = 'applied' AND base_amount IS NULL) <> 1 THEN
    RAISE EXCEPTION 'FAIL T230b: the log does not keep what an allocation moved as it was applied';
  END IF;
  -- c: the application role never changes it.
  BEGIN
    UPDATE payment_allocations SET base_amount = 1 WHERE id = a1;
    RAISE EXCEPTION 'FAIL T230c: the application role changed what an allocation moved';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- d: removed, the log keeps it back, as a minus.
  PERFORM set_config('ledgerly.removed_on', '2027-07-03', true);
  DELETE FROM payment_allocations WHERE id IN (a1, a2);
  PERFORM set_config('ledgerly.removed_on', '', true);
  IF (SELECT base_amount FROM application_log WHERE allocation_id = a1 AND event = 'removed') IS DISTINCT FROM -300.00
     OR (SELECT base_amount FROM application_log WHERE allocation_id = a2 AND event = 'removed') IS NOT NULL
     OR (SELECT amount_due FROM documents WHERE id = inv_e) <> 1000 THEN
    RAISE EXCEPTION 'FAIL T230d: removing the allocations did not log what came back';
  END IF;
  RAISE NOTICE 'PASS T230 a payment allocation keeps what it moved, never below zero; the log keeps it as applied and as removed; the application role never changes it';

  -- T231. The exchange difference made for app: the credit's 13,130.51 off, the invoice's 13,130.50 off, a cent gained.
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, fx_rate, source_type, source_id) VALUES
    (e_fx, co, 92320, '2027-07-02', 'USD', 130.005, 'credit_application', app);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, contact_id) VALUES
    (co, e_fx, 1, ar, 13130.51, 0, 101, cust), (co, e_fx, 2, ar, 0, 13130.50, -101, cust), (co, e_fx, 3, fx, 0, 0.01, 0, NULL);
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  -- a: at one rate, two sides a cent apart with no entry: refused.
  BEGIN
    INSERT INTO credit_applications (id, company_id, credit_note_id, invoice_id, amount, owed_base, credit_base) VALUES (app, co, cn, inv, 101, 13130.50, 13130.51);
    RAISE EXCEPTION 'FAIL T231a: a credit moving a cent more than the invoice took off was applied with no exchange difference';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- b: one side kept without the other, or below zero: refused.
  BEGIN
    INSERT INTO credit_applications (id, company_id, credit_note_id, invoice_id, amount, owed_base) VALUES (app, co, cn, inv, 101, 13130.51);
    RAISE EXCEPTION 'FAIL T231b: a credit application kept one side only';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO credit_applications (id, company_id, credit_note_id, invoice_id, amount, owed_base, credit_base, fx_entry_id)
      VALUES (app, co, cn, inv, 101, -13130.50, 13130.51, e_fx);
    RAISE EXCEPTION 'FAIL T231b: a credit application kept less than nothing on a side';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- c: with the entry made for it: in, both amounts due move.
  INSERT INTO credit_applications (id, company_id, credit_note_id, invoice_id, amount, owed_base, credit_base, fx_entry_id)
    VALUES (app, co, cn, inv, 101, 13130.50, 13130.51, e_fx);
  IF (SELECT amount_due FROM documents WHERE id = inv) <> 200 OR (SELECT amount_due FROM documents WHERE id = cn) <> 0 THEN
    RAISE EXCEPTION 'FAIL T231c: applying the credit with its exchange difference did not move both amounts due';
  END IF;
  -- d: both sides the same: refused with an entry, in with none.
  BEGIN
    INSERT INTO credit_applications (id, company_id, credit_note_id, invoice_id, amount, owed_base, credit_base, fx_entry_id)
      VALUES (app2, co, cn2, inv, 50, 6500.25, 6500.25, e_fx);
    RAISE EXCEPTION 'FAIL T231d: a credit moving the same on both sides named an exchange difference';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO credit_applications (id, company_id, credit_note_id, invoice_id, amount, owed_base, credit_base) VALUES (app2, co, cn2, inv, 50, 6500.25, 6500.25);
  -- e: the application role never changes what a side moved.
  BEGIN
    UPDATE credit_applications SET owed_base = 13130.51 WHERE id = app;
    RAISE EXCEPTION 'FAIL T231e: the application role changed what a credit application moved';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T231 a credit application keeps what each side moved, both or neither, never below zero; at one rate a cent apart it names its exchange difference, the same on both sides it names none; the application role never changes them';

  -- T232. The write-off of the 99.00 the invoice owes, which the ledger holds at 12,870.50 (here 12,870.49 is kept, as
  -- the last part of an invoice paid in parts keeps it), and the reversal of its entry.
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, fx_rate, source_type, source_id) VALUES
    (e_w, co, 92321, '2027-07-03', 'USD', 130.005, 'bad_debt', w1),
    (e_wr, co, 92322, '2027-07-04', 'USD', 130.005, 'reversal', e_w);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, contact_id) VALUES
    (co, e_w, 1, bad, 12870.49, 0, 99, cust), (co, e_w, 2, ar, 0, 12870.49, -99, cust),
    (co, e_wr, 1, ar, 12870.49, 0, 99, cust), (co, e_wr, 2, bad, 0, 12870.49, -99, cust);
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  -- a: below zero: refused.
  BEGIN
    INSERT INTO invoice_write_offs (id, company_id, document_id, amount, written_off_on, reason, entry_id, written_off_by, base_amount)
      VALUES (w1, co, inv_w, 99, '2027-07-03', 'Customer closed', e_w, f1, -1);
    RAISE EXCEPTION 'FAIL T232a: a write-off kept less than nothing as what it moved';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- b: kept: in, and the invoice owes nothing.
  INSERT INTO invoice_write_offs (id, company_id, document_id, amount, written_off_on, reason, entry_id, written_off_by, base_amount)
    VALUES (w1, co, inv_w, 99, '2027-07-03', 'Customer closed', e_w, f1, 12870.49);
  IF (SELECT amount_due FROM documents WHERE id = inv_w) <> 0 THEN RAISE EXCEPTION 'FAIL T232b: the write-off did not take what the invoice owed'; END IF;
  -- c: reversed, it keeps what it moved: changing it with the reversal is refused; the reversal alone goes in.
  BEGIN
    UPDATE invoice_write_offs SET reversed_on = '2027-07-04', reversal_entry_id = e_wr, reversed_by = f1, base_amount = 12870.50 WHERE id = w1;
    RAISE EXCEPTION 'FAIL T232c: a write-off changed what it moved as it was reversed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE invoice_write_offs SET reversed_on = '2027-07-04', reversal_entry_id = e_wr, reversed_by = f1 WHERE id = w1;
  IF (SELECT base_amount FROM invoice_write_offs WHERE id = w1) IS DISTINCT FROM 12870.49 OR (SELECT amount_due FROM documents WHERE id = inv_w) <> 99 THEN
    RAISE EXCEPTION 'FAIL T232c: the reversed write-off did not keep what it moved, or the invoice does not owe again';
  END IF;
  RAISE NOTICE 'PASS T232 a write-off keeps what it moved, never below zero, and keeps it as made when it is reversed';
END $$;
ROLLBACK;

-- T213: a deposit's rate (170). A deposit in the company's currency is at 1; one in another currency is at its entry's
-- rate, its entry in its currency; the rate of a posted deposit never changes, for the owner role too. Company A as f1,
-- a dollar bank account and a birr one. One transaction, rolled back.
BEGIN;
DO $$
DECLARE
  a   constant uuid := '00000000-0000-0000-0000-00000000000a';
  f1  constant uuid := '00000000-0000-0000-0000-0000000000f1';
  usd constant uuid := '00000000-0000-0000-0000-000000213a01';   -- a dollar bank account
  etb constant uuid := '00000000-0000-0000-0000-000000213a02';   -- a birr bank account
  inc constant uuid := '00000000-0000-0000-0000-000000213a03';   -- other income
  d1  constant uuid := '00000000-0000-0000-0000-000000213d01';   -- USD 100.00 at 150
  d2  constant uuid := '00000000-0000-0000-0000-000000213d02';   -- ETB 500.00
  e1  constant uuid := '00000000-0000-0000-0000-000000213e01';   -- d1's entry: in USD at 150
  e2  constant uuid := '00000000-0000-0000-0000-000000213e02';   -- d2's entry: in ETB
  e3  constant uuid := '00000000-0000-0000-0000-000000213e03';   -- an entry for d1 in birr
BEGIN
  PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
  INSERT INTO accounts (id, company_id, code, name, type, subtype, currency) VALUES
    (usd, a, 'T213-1', 'Dollar account T213', 'asset', 'bank', 'USD'),
    (etb, a, 'T213-2', 'Birr account T213', 'asset', 'bank', NULL),
    (inc, a, 'T213-3', 'Other income T213', 'income', NULL, NULL);
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, fx_rate, source_type, source_id) VALUES
    (e1, a, 92131, '2027-08-02', 'USD', 150, 'deposit', d1),
    (e2, a, 92132, '2027-08-02', 'ETB', 1, 'deposit', d2),
    (e3, a, 92133, '2027-08-02', 'ETB', 1, 'deposit', d1);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (a, e1, 1, usd, 15000, 0, 100), (a, e1, 2, inc, 0, 15000, -100),
    (a, e2, 1, etb, 500, 0, 500), (a, e2, 2, inc, 0, 500, -500),
    (a, e3, 1, etb, 100, 0, 100), (a, e3, 2, inc, 0, 100, -100);
  -- a: a deposit in the company's currency at any rate but 1 is refused.
  BEGIN
    INSERT INTO bank_deposits (id, company_id, number, deposit_date, bank_account_id, currency, fx_rate, total, journal_entry_id, created_by)
    VALUES (d2, a, 2131, '2027-08-02', etb, 'ETB', 1.5, 500, e2, f1);
    RAISE EXCEPTION 'FAIL T213a: a deposit in the company''s currency was made at a rate other than 1';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%at the rate 1%' THEN RAISE; END IF;
  END;
  -- b: a dollar deposit at another rate than its entry's, or on an entry in birr, is refused.
  BEGIN
    INSERT INTO bank_deposits (id, company_id, number, deposit_date, bank_account_id, currency, fx_rate, total, journal_entry_id, created_by)
    VALUES (d1, a, 2132, '2027-08-02', usd, 'USD', 155, 100, e1, f1);
    RAISE EXCEPTION 'FAIL T213b: a dollar deposit was made at another rate than its entry''s';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%at its rate%' THEN RAISE; END IF;
  END;
  BEGIN
    INSERT INTO bank_deposits (id, company_id, number, deposit_date, bank_account_id, currency, fx_rate, total, journal_entry_id, created_by)
    VALUES (d1, a, 2132, '2027-08-02', usd, 'USD', 1, 100, e3, f1);
    RAISE EXCEPTION 'FAIL T213b: a dollar deposit was made on an entry in birr';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%in the deposit''s currency (USD)%' THEN RAISE; END IF;
  END;
  -- c: the dollar deposit at its entry's rate is kept at that rate; the birr one is at 1 without saying so; both add up.
  INSERT INTO bank_deposits (id, company_id, number, deposit_date, bank_account_id, currency, fx_rate, total, journal_entry_id, created_by)
  VALUES (d1, a, 2132, '2027-08-02', usd, 'USD', 150, 100, e1, f1);
  INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, account_id, description, amount) VALUES (a, d1, 1, 'other', inc, 'Sample sale', 100);
  INSERT INTO bank_deposits (id, company_id, number, deposit_date, bank_account_id, currency, total, journal_entry_id, created_by)
  VALUES (d2, a, 2131, '2027-08-02', etb, 'ETB', 500, e2, f1);
  INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, account_id, amount) VALUES (a, d2, 1, 'other', inc, 500);
  SET CONSTRAINTS bank_deposits_add_up IMMEDIATE;
  SET CONSTRAINTS bank_deposits_add_up DEFERRED;
  IF (SELECT fx_rate FROM bank_deposits WHERE id = d1) <> 150 OR (SELECT fx_rate FROM bank_deposits WHERE id = d2) <> 1 THEN
    RAISE EXCEPTION 'FAIL T213c: a deposit was not kept at its rate';
  END IF;
  -- d: the rate of a posted deposit never changes.
  BEGIN
    UPDATE bank_deposits SET fx_rate = 151 WHERE id = d1;
    RAISE EXCEPTION 'FAIL T213d: the rate of a posted deposit changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
-- e: nor for the owner role.
RESET ROLE;
DO $$ BEGIN
  BEGIN
    UPDATE bank_deposits SET fx_rate = 151 WHERE id = '00000000-0000-0000-0000-000000213d01';
    RAISE EXCEPTION 'FAIL T213e: the owner role changed the rate of a posted deposit';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS T213 a deposit is at 1 in the company''s currency and at its entry''s rate in another, and the rate never changes';
END $$;
ROLLBACK;

-- T214: a waiting payment on a deposit in its own currency (170). A dollar payment put in undeposited funds keeps what
-- it came to in birr (107) and still goes on a dollar deposit, for its amount less the fee and nothing else; it never
-- goes on a deposit in a third currency, and a birr payment never goes on a dollar deposit (on a birr one as before:
-- T175). The line takes the payment's payer and method, and the deposit adds up in dollars. Company A as f1. Rolled back.
BEGIN;
DO $$
DECLARE
  a   constant uuid := '00000000-0000-0000-0000-00000000000a';
  f1  constant uuid := '00000000-0000-0000-0000-0000000000f1';
  c1  constant uuid := '00000000-0000-0000-0000-0000000000c1';
  usd constant uuid := '00000000-0000-0000-0000-000000214a01';   -- a dollar bank account
  eur constant uuid := '00000000-0000-0000-0000-000000214a02';   -- a euro bank account
  uf  constant uuid := '00000000-0000-0000-0000-000000214a03';   -- undeposited funds, in birr
  inc constant uuid := '00000000-0000-0000-0000-000000214a04';   -- other income
  p1  constant uuid := '00000000-0000-0000-0000-000000214b01';   -- USD 100.00, a USD 2.00 fee, ETB 15,500.00 into undeposited funds
  p2  constant uuid := '00000000-0000-0000-0000-000000214b02';   -- ETB 1,000.00 into undeposited funds
  d1  constant uuid := '00000000-0000-0000-0000-000000214d01';   -- a dollar deposit at 156: USD 98.00
  d2  constant uuid := '00000000-0000-0000-0000-000000214d02';   -- a euro deposit: EUR 100.00 of other money
  e1  constant uuid := '00000000-0000-0000-0000-000000214e01';
  e2  constant uuid := '00000000-0000-0000-0000-000000214e02';
BEGIN
  PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
  INSERT INTO accounts (id, company_id, code, name, type, subtype, system_key, currency) VALUES
    (usd, a, 'T214-1', 'Dollar account T214', 'asset', 'bank', NULL, 'USD'),
    (eur, a, 'T214-2', 'Euro account T214', 'asset', 'bank', NULL, 'EUR'),
    (uf, a, 'T214-3', 'Undeposited funds T214', 'asset', NULL, 'undeposited_funds', NULL),
    (inc, a, 'T214-4', 'Other income T214', 'income', NULL, NULL, NULL);
  INSERT INTO payments (id, company_id, direction, contact_id, account_id, payment_date, method, currency, fx_rate, amount, fee, account_amount) VALUES
    (p1, a, 'in', c1, uf, '2027-08-01', 'cheque', 'USD', 155, 100, 2, 15500),
    (p2, a, 'in', c1, uf, '2027-08-01', 'cash', 'ETB', 1, 1000, 0, NULL);
  -- The dollar deposit moves the payment at what it was booked at (ETB 15,190.00 for USD 98.00), whatever its own rate.
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, fx_rate, source_type, source_id) VALUES
    (e1, a, 92141, '2027-08-02', 'USD', 156, 'deposit', d1),
    (e2, a, 92142, '2027-08-02', 'EUR', 170, 'deposit', d2);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (a, e1, 1, usd, 15190, 0, 98), (a, e1, 2, uf, 0, 15190, -98),
    (a, e2, 1, eur, 17000, 0, 100), (a, e2, 2, inc, 0, 17000, -100);
  INSERT INTO bank_deposits (id, company_id, number, deposit_date, bank_account_id, currency, fx_rate, total, journal_entry_id, created_by) VALUES
    (d1, a, 2141, '2027-08-02', usd, 'USD', 156, 98, e1, f1),
    (d2, a, 2142, '2027-08-02', eur, 'EUR', 170, 100, e2, f1);
  INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, account_id, amount) VALUES (a, d2, 1, 'other', inc, 100);
  -- a: for another amount than the payment less its fee, it is refused.
  BEGIN
    INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, payment_id, amount) VALUES (a, d1, 1, 'payment', p1, 100);
    RAISE EXCEPTION 'FAIL T214a: a dollar payment was deposited for more than it put in undeposited funds';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%for what it put in undeposited funds (USD 98.00)%' THEN RAISE; END IF;
  END;
  -- b: a birr payment does not go on the dollar deposit.
  BEGIN
    INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, payment_id, amount) VALUES (a, d1, 1, 'payment', p2, 1000);
    RAISE EXCEPTION 'FAIL T214b: a birr payment went on a dollar deposit';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%company''s currency (ETB) goes on a deposit in ETB, not in USD%' THEN RAISE; END IF;
  END;
  -- c: the dollar payment does not go on a euro deposit.
  BEGIN
    INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, payment_id, amount) VALUES (a, d2, 2, 'payment', p1, 98);
    RAISE EXCEPTION 'FAIL T214c: a dollar payment went on a euro deposit';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%USD payment goes on a deposit in USD or in the company''s currency (ETB), not in EUR%' THEN RAISE; END IF;
  END;
  -- d: on the dollar deposit, for USD 98.00, it is kept, with its payer and method; the deposit adds up.
  INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, payment_id, amount) VALUES (a, d1, 1, 'payment', p1, 98);
  IF (SELECT contact_id FROM bank_deposit_lines WHERE deposit_id = d1) IS DISTINCT FROM c1
     OR (SELECT method FROM bank_deposit_lines WHERE deposit_id = d1) IS DISTINCT FROM 'cheque' THEN
    RAISE EXCEPTION 'FAIL T214d: the line did not take the payment''s payer and method';
  END IF;
  SET CONSTRAINTS bank_deposits_add_up IMMEDIATE;
  RAISE NOTICE 'PASS T214 a payment goes on a deposit in its own currency for its amount less the fee, booked value or not, and never on one in a third currency';
END $$;
ROLLBACK;

-- T215: a waiting payment in another currency on a deposit in the company's currency (170). A dollar payment goes on a
-- birr deposit for what the bank gave for it, here more than it was booked at (the entry's exchange line takes the
-- difference), never for nothing or less; while that deposit stands it goes on no other, in either currency; once the
-- deposit is voided it goes on a dollar one. Company B sees none of it and adds nothing to it. Company A as f1. Rolled
-- back.
BEGIN;
DO $$
DECLARE
  a   constant uuid := '00000000-0000-0000-0000-00000000000a';
  b   constant uuid := '00000000-0000-0000-0000-00000000000b';
  f1  constant uuid := '00000000-0000-0000-0000-0000000000f1';
  c1  constant uuid := '00000000-0000-0000-0000-0000000000c1';
  etb constant uuid := '00000000-0000-0000-0000-000000215a01';   -- a birr bank account
  usd constant uuid := '00000000-0000-0000-0000-000000215a02';   -- a dollar bank account
  uf  constant uuid := '00000000-0000-0000-0000-000000215a03';   -- undeposited funds, in birr
  fx  constant uuid := '00000000-0000-0000-0000-000000215a04';   -- exchange gains and losses
  p1  constant uuid := '00000000-0000-0000-0000-000000215b01';   -- USD 100.00, a USD 2.00 fee: booked ETB 15,190.00
  d1  constant uuid := '00000000-0000-0000-0000-000000215d01';   -- the birr deposit: the bank gave ETB 15,800.00
  d2  constant uuid := '00000000-0000-0000-0000-000000215d02';   -- a dollar deposit: USD 98.00
  e1  constant uuid := '00000000-0000-0000-0000-000000215e01';
  e2  constant uuid := '00000000-0000-0000-0000-000000215e02';
  n   int;
BEGIN
  PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
  INSERT INTO accounts (id, company_id, code, name, type, subtype, system_key, currency) VALUES
    (etb, a, 'T215-1', 'Birr account T215', 'asset', 'bank', NULL, NULL),
    (usd, a, 'T215-2', 'Dollar account T215', 'asset', 'bank', NULL, 'USD'),
    (uf, a, 'T215-3', 'Undeposited funds T215', 'asset', NULL, 'undeposited_funds', NULL),
    (fx, a, 'T215-4', 'Exchange gains and losses T215', 'income', NULL, NULL, NULL);
  INSERT INTO payments (id, company_id, direction, contact_id, account_id, payment_date, method, currency, fx_rate, amount, fee, account_amount)
  VALUES (p1, a, 'in', c1, uf, '2027-08-01', 'bank_transfer', 'USD', 155, 100, 2, 15500);
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, fx_rate, source_type, source_id) VALUES
    (e1, a, 92151, '2027-08-02', 'ETB', 1, 'deposit', d1),
    (e2, a, 92152, '2027-08-03', 'USD', 157, 'deposit', d2);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (a, e1, 1, etb, 15800, 0, 15800), (a, e1, 2, uf, 0, 15190, -15190), (a, e1, 3, fx, 0, 610, -610),
    (a, e2, 1, usd, 15190, 0, 98), (a, e2, 2, uf, 0, 15190, -98);
  INSERT INTO bank_deposits (id, company_id, number, deposit_date, bank_account_id, currency, total, journal_entry_id, created_by)
  VALUES (d1, a, 2151, '2027-08-02', etb, 'ETB', 15800, e1, f1);
  -- a: never for nothing, nor for less than nothing.
  BEGIN
    INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, payment_id, amount) VALUES (a, d1, 1, 'payment', p1, 0);
    RAISE EXCEPTION 'FAIL T215a: a dollar payment was deposited for nothing';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, payment_id, amount) VALUES (a, d1, 1, 'payment', p1, -15800);
    RAISE EXCEPTION 'FAIL T215a: a dollar payment was deposited for less than nothing';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- b: for what the bank gave for it, ETB 15,800.00, it is kept, and the deposit adds up.
  INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, payment_id, amount) VALUES (a, d1, 1, 'payment', p1, 15800);
  SET CONSTRAINTS bank_deposits_add_up IMMEDIATE;
  SET CONSTRAINTS bank_deposits_add_up DEFERRED;
  -- c: while the birr deposit stands, the payment goes on no other.
  INSERT INTO bank_deposits (id, company_id, number, deposit_date, bank_account_id, currency, fx_rate, total, journal_entry_id, created_by)
  VALUES (d2, a, 2152, '2027-08-03', usd, 'USD', 157, 98, e2, f1);
  BEGIN
    INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, payment_id, amount) VALUES (a, d2, 1, 'payment', p1, 98);
    RAISE EXCEPTION 'FAIL T215c: one payment went on a birr deposit and a dollar one';
  EXCEPTION WHEN unique_violation THEN
    IF SQLERRM NOT LIKE '%already on deposit 2151%' THEN RAISE; END IF;
  END;
  -- d: company B sees none of it and adds no line to it.
  PERFORM set_config('app.company_id', b::text, true);
  SELECT count(*) INTO n FROM bank_deposit_lines WHERE payment_id = p1;
  IF n <> 0 OR EXISTS (SELECT 1 FROM bank_deposits WHERE id IN (d1, d2)) THEN
    RAISE EXCEPTION 'FAIL T215d: company B saw company A''s deposits';
  END IF;
  BEGIN
    INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, payment_id, amount) VALUES (b, d2, 1, 'payment', p1, 98);
    RAISE EXCEPTION 'FAIL T215d: company B put company A''s payment on a deposit';
  EXCEPTION WHEN check_violation OR insufficient_privilege OR foreign_key_violation THEN NULL; END;
  PERFORM set_config('app.company_id', a::text, true);
  -- e: the birr deposit voided, the payment goes on the dollar deposit for USD 98.00, and that adds up too.
  UPDATE journal_entries SET status = 'reversed' WHERE company_id = a AND id = e1;
  UPDATE bank_deposits SET status = 'voided', voided_at = now(), voided_by = f1, void_reason = 'Banked in dollars' WHERE id = d1;
  INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, payment_id, amount) VALUES (a, d2, 1, 'payment', p1, 98);
  SET CONSTRAINTS bank_deposits_add_up IMMEDIATE;
  RAISE NOTICE 'PASS T215 a payment in another currency goes on a deposit in the company''s currency for what the bank gave for it, above nothing, on one standing deposit at a time; company B sees and adds none of it';
END $$;
ROLLBACK;

-- T216: a tax code on a deposit's other money (171). An other-money line names a VAT or turnover tax rate of its own
-- company or of the country, in force on the deposit's date; never another company's, a withholding rate, a rate of
-- another kind or a reverse charge. A payment line never names one, and no line has tax without a rate. The tax is the
-- line's amount at the rate, of its sign: before tax, the amount times the rate; including tax, what the amount typed
-- holds of it (ETB 0.96 at 15% is 0.83 and 0.13, where 0.83 before tax takes 0.12). A line is never changed, for the
-- owner role too, and company B sees none of it. Company A as f1. One transaction, rolled back.
BEGIN;
RESET ROLE;
INSERT INTO tax_rates (id, company_id, country_code, code, name, kind, rate, effective_from, effective_to, reverse_charge) VALUES
  ('00000000-0000-0000-0000-000000216a01', '00000000-0000-0000-0000-00000000000a', 'ET', 'T216VAT', 'VAT 15%', 'vat', 0.15, '2020-01-01', NULL, false),
  ('00000000-0000-0000-0000-000000216a02', NULL, 'ET', 'T216CTY', 'Country VAT 15%', 'vat', 0.15, '2020-01-01', NULL, false),
  ('00000000-0000-0000-0000-000000216a03', '00000000-0000-0000-0000-00000000000a', 'ET', 'T216TOT', 'Turnover tax 2%', 'tot', 0.02, '2020-01-01', NULL, false),
  ('00000000-0000-0000-0000-000000216a04', '00000000-0000-0000-0000-00000000000b', 'KE', 'T216B', 'B VAT 16%', 'vat', 0.16, '2020-01-01', NULL, false),
  ('00000000-0000-0000-0000-000000216a05', '00000000-0000-0000-0000-00000000000a', 'ET', 'T216WHT', 'Withholding 2%', 'withholding', 0.02, '2020-01-01', NULL, false),
  ('00000000-0000-0000-0000-000000216a06', '00000000-0000-0000-0000-00000000000a', 'ET', 'T216LOC', 'Local levy 5%', 'other', 0.05, '2020-01-01', NULL, false),
  ('00000000-0000-0000-0000-000000216a07', '00000000-0000-0000-0000-00000000000a', 'ET', 'T216RC', 'VAT 15% reverse charge', 'vat', 0.15, '2020-01-01', NULL, true),
  ('00000000-0000-0000-0000-000000216a08', '00000000-0000-0000-0000-00000000000a', 'ET', 'T216OLD', 'VAT 10% until 2027', 'vat', 0.10, '2020-01-01', '2027-01-01', false);
SET ROLE ledgerly_web;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  b    constant uuid := '00000000-0000-0000-0000-00000000000b';
  f1   constant uuid := '00000000-0000-0000-0000-0000000000f1';
  c1   constant uuid := '00000000-0000-0000-0000-0000000000c1';
  own  constant uuid := '00000000-0000-0000-0000-000000216a01';   -- company A's VAT 15%
  cty  constant uuid := '00000000-0000-0000-0000-000000216a02';   -- the country's VAT 15%
  tot  constant uuid := '00000000-0000-0000-0000-000000216a03';   -- company A's turnover tax 2%
  oth  constant uuid := '00000000-0000-0000-0000-000000216a04';   -- company B's VAT 16%
  wht  constant uuid := '00000000-0000-0000-0000-000000216a05';
  loc  constant uuid := '00000000-0000-0000-0000-000000216a06';   -- kind other
  rc   constant uuid := '00000000-0000-0000-0000-000000216a07';
  old  constant uuid := '00000000-0000-0000-0000-000000216a08';   -- ended 1 Jan 2027
  bank constant uuid := '00000000-0000-0000-0000-000000216b01';   -- a birr bank account
  uf   constant uuid := '00000000-0000-0000-0000-000000216b02';   -- undeposited funds
  inc  constant uuid := '00000000-0000-0000-0000-000000216b03';   -- other income
  vat  constant uuid := '00000000-0000-0000-0000-000000216b04';   -- VAT payable
  p1   constant uuid := '00000000-0000-0000-0000-000000216c01';   -- ETB 500.00 waiting in undeposited funds
  d1   constant uuid := '00000000-0000-0000-0000-000000216d01';   -- amounts before tax
  d2   constant uuid := '00000000-0000-0000-0000-000000216d02';   -- amounts including tax
  e1   constant uuid := '00000000-0000-0000-0000-000000216e01';
  e2   constant uuid := '00000000-0000-0000-0000-000000216e02';
  r    uuid;
  n    int;
BEGIN
  PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
  INSERT INTO accounts (id, company_id, code, name, type, subtype, system_key, currency) VALUES
    (bank, a, 'T216-1', 'Birr account T216', 'asset', 'bank', NULL, NULL),
    (uf, a, 'T216-2', 'Undeposited funds T216', 'asset', NULL, 'undeposited_funds', NULL),
    (inc, a, 'T216-3', 'Other income T216', 'income', NULL, NULL, NULL),
    (vat, a, 'T216-4', 'VAT payable T216', 'liability', NULL, NULL, NULL);
  INSERT INTO payments (id, company_id, direction, contact_id, account_id, payment_date, method, currency, fx_rate, amount, fee, account_amount)
  VALUES (p1, a, 'in', c1, uf, '2027-08-01', 'cash', 'ETB', 1, 500, 0, NULL);
  -- d1: ETB 1,000.00 at VAT 15%, 200.00 at the country's VAT, 100.00 at turnover tax 2%, and the payment: 1,982.00.
  -- d2, including tax: ETB 1,150.00 and 0.96 at VAT 15%: 1,000.00 and 150.00, 0.83 and 0.13: 1,150.96.
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, fx_rate, source_type, source_id) VALUES
    (e1, a, 92161, '2027-08-05', 'ETB', 1, 'deposit', d1),
    (e2, a, 92162, '2027-08-05', 'ETB', 1, 'deposit', d2);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, tax_rate_id, tax_line) VALUES
    (a, e1, 1, bank, 1982, 0, 1982, NULL, false), (a, e1, 2, uf, 0, 500, -500, NULL, false),
    (a, e1, 3, inc, 0, 1000, -1000, own, false), (a, e1, 4, vat, 0, 150, -150, own, true),
    (a, e1, 5, inc, 0, 200, -200, cty, false), (a, e1, 6, vat, 0, 30, -30, cty, true),
    (a, e1, 7, inc, 0, 100, -100, tot, false), (a, e1, 8, vat, 0, 2, -2, tot, true),
    (a, e2, 1, bank, 1150.96, 0, 1150.96, NULL, false),
    (a, e2, 2, inc, 0, 1000, -1000, own, false), (a, e2, 3, vat, 0, 150, -150, own, true),
    (a, e2, 4, inc, 0, 0.83, -0.83, own, false), (a, e2, 5, vat, 0, 0.13, -0.13, own, true);
  INSERT INTO bank_deposits (id, company_id, number, deposit_date, bank_account_id, currency, amounts_are, total, journal_entry_id, created_by) VALUES
    (d1, a, 2161, '2027-08-05', bank, 'ETB', 'exclusive', 1982, e1, f1),
    (d2, a, 2162, '2027-08-05', bank, 'ETB', 'inclusive', 1150.96, e2, f1);

  -- a: another company's rate is refused.
  BEGIN
    INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, account_id, amount, tax_rate_id, tax_amount) VALUES (a, d1, 9, 'other', inc, 1000, oth, 160);
    RAISE EXCEPTION 'FAIL T216a: a deposit line named another company''s tax rate';
  EXCEPTION WHEN foreign_key_violation THEN
    IF SQLERRM NOT LIKE '%not this company''s or its country''s%' THEN RAISE; END IF;
  END;
  -- b: a withholding rate, a rate of another kind and a reverse charge are refused.
  FOREACH r IN ARRAY ARRAY[wht, loc, rc] LOOP
    BEGIN
      INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, account_id, amount, tax_rate_id, tax_amount) VALUES (a, d1, 9, 'other', inc, 1000, r, 0);
      RAISE EXCEPTION 'FAIL T216b: a deposit line named a rate that is not VAT or turnover tax (%)', r;
    EXCEPTION WHEN check_violation THEN
      IF SQLERRM NOT LIKE '%takes a VAT or turnover tax rate%' THEN RAISE; END IF;
    END;
  END LOOP;
  -- c: a rate no longer in force on the deposit's date is refused.
  BEGIN
    INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, account_id, amount, tax_rate_id, tax_amount) VALUES (a, d1, 9, 'other', inc, 1000, old, 100);
    RAISE EXCEPTION 'FAIL T216c: a deposit line named a rate that had ended';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%not in force on the deposit''s date (2027-08-05)%' THEN RAISE; END IF;
  END;
  -- d: a payment line never names a rate, and no line has tax without one.
  BEGIN
    INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, payment_id, amount, tax_rate_id) VALUES (a, d1, 9, 'payment', p1, 500, own);
    RAISE EXCEPTION 'FAIL T216d: a payment line named a tax rate';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%bank_deposit_lines_tax_on_other%' THEN RAISE; END IF;
  END;
  BEGIN
    INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, account_id, amount, tax_amount) VALUES (a, d1, 9, 'other', inc, 1000, 150);
    RAISE EXCEPTION 'FAIL T216d: a line had tax without a rate';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%bank_deposit_lines_tax_has_rate%' THEN RAISE; END IF;
  END;
  -- e: before tax, the tax is the amount at the rate, of its sign: 149.00 on 1,000.00 is refused, as is 15.00 on money
  -- taken out (-100.00), and 0.13 on 0.83 (0.83 at 15% is 0.12).
  BEGIN
    INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, account_id, amount, tax_rate_id, tax_amount) VALUES (a, d1, 9, 'other', inc, 1000, own, 149);
    RAISE EXCEPTION 'FAIL T216e: a line before tax took the wrong tax';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%is not its amount (1000.00) at T216VAT%before tax%' THEN RAISE; END IF;
  END;
  BEGIN
    INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, account_id, amount, tax_rate_id, tax_amount) VALUES (a, d1, 9, 'other', inc, -100, own, 15);
    RAISE EXCEPTION 'FAIL T216e: money taken out took tax of the other sign';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, account_id, amount, tax_rate_id, tax_amount) VALUES (a, d1, 9, 'other', inc, 0.83, own, 0.13);
    RAISE EXCEPTION 'FAIL T216e: 0.83 before tax took 0.13 at 15%%';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- The company's rate, the country's and turnover tax are taken, each with its tax, beside the payment.
  INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, account_id, payment_id, amount, tax_rate_id, tax_amount) VALUES
    (a, d1, 1, 'other', inc, NULL, 1000, own, 150), (a, d1, 2, 'other', inc, NULL, 200, cty, 30),
    (a, d1, 3, 'other', inc, NULL, 100, tot, 2), (a, d1, 4, 'payment', NULL, p1, 500, NULL, 0);
  -- f: including tax, the amount is the amount typed over 1.15: 0.84 and 0.12 for 0.96 is refused; 0.83 and 0.13 is kept.
  BEGIN
    INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, account_id, amount, tax_rate_id, tax_amount) VALUES (a, d2, 9, 'other', inc, 0.84, own, 0.12);
    RAISE EXCEPTION 'FAIL T216f: 0.96 including tax was split as 0.84 and 0.12';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%including tax%' THEN RAISE; END IF;
  END;
  INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, account_id, amount, tax_rate_id, tax_amount) VALUES
    (a, d2, 1, 'other', inc, 1000, own, 150), (a, d2, 2, 'other', inc, 0.83, own, 0.13);
  -- Both deposits add up, their entries naming each rate.
  SET CONSTRAINTS bank_deposits_add_up IMMEDIATE;
  SET CONSTRAINTS bank_deposits_add_up DEFERRED;
  -- g: a line's rate and tax are never changed.
  BEGIN
    UPDATE bank_deposit_lines SET tax_rate_id = cty WHERE deposit_id = d1 AND line_no = 1;
    RAISE EXCEPTION 'FAIL T216g: a deposit line''s tax rate was changed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- h: company B sees none of it.
  PERFORM set_config('app.company_id', b::text, true);
  SELECT count(*) INTO n FROM bank_deposit_lines WHERE tax_rate_id IS NOT NULL OR deposit_id IN (d1, d2);
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL T216h: company B saw company A''s deposit lines';
  END IF;
  PERFORM set_config('app.company_id', a::text, true);
END $$;
-- g: nor for the owner role.
RESET ROLE;
DO $$ BEGIN
  BEGIN
    UPDATE bank_deposit_lines SET tax_amount = 0 WHERE deposit_id = '00000000-0000-0000-0000-000000216d01' AND line_no = 1;
    RAISE EXCEPTION 'FAIL T216g: the owner role changed a deposit line''s tax';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T216 a deposit''s other money names a VAT or turnover tax rate of its company or country in force on its date, its tax at the rate before or including tax; never on a payment, never changed, never seen by company B';
END $$;
ROLLBACK;

-- T217: a deposit with tax adds up (171). Its lines and their tax, less the cash back, are its total, which the bank
-- takes; its entry names each rate for what the lines are at it before tax and for their tax, so the VAT return reads
-- what the deposit says. A total without the tax, an entry with the tax on a line that names no rate, or with the tax
-- line not marked as the tax, does not add up. Money taken out (a bank charge with VAT) counts against the rate. Whether
-- a deposit's amounts are before or including tax never changes, for the owner role too. Company A as f1. Rolled back.
BEGIN;
DO $$
DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  f1   constant uuid := '00000000-0000-0000-0000-0000000000f1';
  own  constant uuid := '00000000-0000-0000-0000-000000217a01';   -- company A's VAT 15%
  bank constant uuid := '00000000-0000-0000-0000-000000217b01';   -- a birr bank account
  inc  constant uuid := '00000000-0000-0000-0000-000000217b02';   -- other income
  vat  constant uuid := '00000000-0000-0000-0000-000000217b03';   -- VAT payable
  fee  constant uuid := '00000000-0000-0000-0000-000000217b04';   -- bank charges
  cash constant uuid := '00000000-0000-0000-0000-000000217b05';   -- petty cash, for cash back
  d1   constant uuid := '00000000-0000-0000-0000-000000217d01';
  e1   constant uuid := '00000000-0000-0000-0000-000000217e01';
  dx   constant uuid := '00000000-0000-0000-0000-000000217d0f';   -- each deposit that does not add up
  ex   constant uuid := '00000000-0000-0000-0000-000000217e0f';
  k    int;
BEGIN
  PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
  INSERT INTO tax_rates (id, company_id, country_code, code, name, kind, rate, effective_from)
  VALUES (own, a, 'ET', 'T217VAT', 'VAT 15%', 'vat', 0.15, '2020-01-01');
  INSERT INTO accounts (id, company_id, code, name, type, subtype) VALUES
    (bank, a, 'T217-1', 'Birr account T217', 'asset', 'bank'),
    (inc, a, 'T217-2', 'Other income T217', 'income', NULL),
    (vat, a, 'T217-3', 'VAT payable T217', 'liability', NULL),
    (fee, a, 'T217-4', 'Bank charges T217', 'expense', NULL),
    (cash, a, 'T217-5', 'Petty cash T217', 'asset', 'cash');

  -- a to c: ETB 1,000.00 at VAT 15%, ETB 1,150.00 banked, but the total, or the entry, does not say so.
  FOR k IN 1..3 LOOP
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, fx_rate, source_type, source_id)
      VALUES (ex, a, 92179, '2027-08-06', 'ETB', 1, 'deposit', dx);
      INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, tax_rate_id, tax_line) VALUES
        (a, ex, 1, bank, CASE WHEN k = 1 THEN 1000 ELSE 1150 END, 0, CASE WHEN k = 1 THEN 1000 ELSE 1150 END, NULL, false),
        (a, ex, 2, inc, 0, 1000, -1000, own, false);
      IF k = 2 THEN   -- the tax on a line that names no rate
        INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES (a, ex, 3, vat, 0, 150, -150);
      ELSIF k = 3 THEN   -- the tax line naming the rate but not marked as the tax
        INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, tax_rate_id, tax_line) VALUES (a, ex, 3, vat, 0, 150, -150, own, false);
      END IF;
      INSERT INTO bank_deposits (id, company_id, number, deposit_date, bank_account_id, currency, total, journal_entry_id, created_by)
      VALUES (dx, a, 2179, '2027-08-06', bank, 'ETB', CASE WHEN k = 1 THEN 1000 ELSE 1150 END, ex, f1);
      INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, account_id, amount, tax_rate_id, tax_amount) VALUES (a, dx, 1, 'other', inc, 1000, own, 150);
      SET CONSTRAINTS bank_deposits_add_up IMMEDIATE;
      RAISE EXCEPTION 'FAIL T217%: a deposit added up that should not (case %)', chr(96 + k), k;
    EXCEPTION WHEN check_violation THEN
      IF k = 1 AND SQLERRM NOT LIKE '%and their tax (150.00)%are not its total (1000.00)%' THEN RAISE; END IF;
      IF k > 1 AND SQLERRM NOT LIKE '%does not name each tax rate%' THEN RAISE; END IF;
    END;
    SET CONSTRAINTS bank_deposits_add_up DEFERRED;
  END LOOP;

  -- d: ETB 1,000.00 of takings and 150.00 VAT, a bank charge of 100.00 and 15.00 VAT taken out, ETB 50.00 kept back
  -- in cash: 1,000.00 + 150.00 - 100.00 - 15.00 - 50.00 = 985.00 into the bank. VAT 15% on 900.00 is 135.00.
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, fx_rate, source_type, source_id)
  VALUES (e1, a, 92171, '2027-08-06', 'ETB', 1, 'deposit', d1);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, tax_rate_id, tax_line) VALUES
    (a, e1, 1, bank, 985, 0, 985, NULL, false), (a, e1, 2, cash, 50, 0, 50, NULL, false),
    (a, e1, 3, inc, 0, 1000, -1000, own, false), (a, e1, 4, vat, 0, 150, -150, own, true),
    (a, e1, 5, fee, 100, 0, 100, own, false), (a, e1, 6, vat, 15, 0, 15, own, true);
  INSERT INTO bank_deposits (id, company_id, number, deposit_date, bank_account_id, currency, cash_back_account_id, cash_back_amount, total, journal_entry_id, created_by)
  VALUES (d1, a, 2171, '2027-08-06', bank, 'ETB', cash, 50, 985, e1, f1);
  INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, account_id, amount, tax_rate_id, tax_amount) VALUES
    (a, d1, 1, 'other', inc, 1000, own, 150), (a, d1, 2, 'other', fee, -100, own, -15);
  SET CONSTRAINTS bank_deposits_add_up IMMEDIATE;
  SET CONSTRAINTS bank_deposits_add_up DEFERRED;
  IF (SELECT amounts_are FROM bank_deposits WHERE id = d1) <> 'exclusive' THEN
    RAISE EXCEPTION 'FAIL T217d: a deposit''s amounts were not before tax by default';
  END IF;

  -- e: whether its amounts are before or including tax never changes.
  BEGIN
    UPDATE bank_deposits SET amounts_are = 'inclusive' WHERE id = d1;
    RAISE EXCEPTION 'FAIL T217e: a posted deposit''s amounts became including tax';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%A posted deposit is not changed%' THEN RAISE; END IF;
  END;
END $$;
-- e: nor for the owner role.
RESET ROLE;
DO $$ BEGIN
  BEGIN
    UPDATE bank_deposits SET amounts_are = 'inclusive' WHERE id = '00000000-0000-0000-0000-000000217d01';
    RAISE EXCEPTION 'FAIL T217e: the owner role made a posted deposit''s amounts including tax';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS T217 a deposit''s lines and their tax less the cash back are its total, its entry names each rate for its amounts before tax and its tax, and whether they include tax never changes';
END $$;
ROLLBACK;

-- T170: a posted supplier credit is voided (124). Its applications stay as made (no UPDATE, no DELETE); each is reversed
-- by a row appended to credit_application_reversals, once, only for a posted supplier credit, only as part of voiding
-- it or while both documents stand (141), and both amounts due move back. A reversal is never changed or removed,
-- and company B can neither reverse company A's nor see its reversals. Company A as f1, supplier c8, credit
-- note CN-T44 (T44). Rolled back.
DO $$
DECLARE
  c8     constant uuid := '00000000-0000-0000-0000-0000000000c8';
  f1     constant uuid := '00000000-0000-0000-0000-0000000000f1';
  f2     constant uuid := '00000000-0000-0000-0000-0000000000f2';
  co_a   constant uuid := '00000000-0000-0000-0000-00000000000a';
  co_b   constant uuid := '00000000-0000-0000-0000-00000000000b';
  bill   constant uuid := '00000000-0000-0000-0000-000000000d70';
  vc     constant uuid := '00000000-0000-0000-0000-000000000d71';
  app    uuid;
  cn_app uuid;
  n      int;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', co_a::text, true), set_config('app.user_id', f1::text, true);
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES ('00000000-0000-0000-0000-00000000e170', app_company_id(), 9170, '2027-06-30', 'ETB', 'bill');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
      (app_company_id(), '00000000-0000-0000-0000-00000000e170', 1, '00000000-0000-0000-0000-000000000a40', 1000, 0),
      (app_company_id(), '00000000-0000-0000-0000-00000000e170', 2, '00000000-0000-0000-0000-000000000a22', 0, 1000);
    INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due)
      VALUES (bill, app_company_id(), 'bill', 'BILL-T170', c8, '2027-06-30', 'ETB', 1000, 1000);
    UPDATE documents SET status = 'posted', journal_entry_id = '00000000-0000-0000-0000-00000000e170' WHERE id = bill;
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES ('00000000-0000-0000-0000-00000000e171', app_company_id(), 9171, '2027-06-30', 'ETB', 'vendor_credit');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
      (app_company_id(), '00000000-0000-0000-0000-00000000e171', 1, '00000000-0000-0000-0000-000000000a22', 300, 0),
      (app_company_id(), '00000000-0000-0000-0000-00000000e171', 2, '00000000-0000-0000-0000-000000000a40', 0, 300);
    INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due, original_document_id)
      VALUES (vc, app_company_id(), 'vendor_credit', 'VC-T170', c8, '2027-06-30', 'ETB', 300, 300, bill);
    UPDATE documents SET status = 'posted', journal_entry_id = '00000000-0000-0000-0000-00000000e171' WHERE id = vc;
    INSERT INTO credit_applications (company_id, credit_note_id, invoice_id, amount) VALUES (app_company_id(), vc, bill, 300) RETURNING id INTO app;
    SELECT id INTO cn_app FROM credit_applications WHERE credit_note_id = '00000000-0000-0000-0000-0000000000d7' LIMIT 1;

    -- Reversed while the credit stays posted (141: one application un-applied on its own; T185 has the rest): both
    -- amounts due are back and the transaction may end. Undone here, so the void below reverses it itself.
    BEGIN
      INSERT INTO credit_application_reversals (company_id, application_id, reversed_by) VALUES (app_company_id(), app, f1);
      SET CONSTRAINTS ALL IMMEDIATE;
      IF (SELECT amount_due FROM documents WHERE id = bill) <> 1000 OR (SELECT amount_due FROM documents WHERE id = vc) <> 300 THEN
        RAISE EXCEPTION 'FAIL T170a: un-applying a supplier credit did not give both amounts back';
      END IF;
      RAISE SQLSTATE 'P0170';
    EXCEPTION WHEN SQLSTATE 'P0170' THEN NULL; END;
    SET CONSTRAINTS ALL DEFERRED;
    -- Not once a document it joins is no longer posted: reversed, then the bill voided, is refused when the transaction ends.
    BEGIN
      INSERT INTO credit_application_reversals (company_id, application_id, reversed_by) VALUES (app_company_id(), app, f1);
      UPDATE documents SET status = 'void' WHERE id = bill;
      SET CONSTRAINTS ALL IMMEDIATE;
      RAISE EXCEPTION 'FAIL T170b: an application was reversed and the bill it settled voided, the credit left standing';
    EXCEPTION WHEN check_violation THEN NULL; END;
    SET CONSTRAINTS ALL DEFERRED;

    -- Company B cannot reverse it, as itself or as company A.
    PERFORM set_config('app.company_id', co_b::text, true), set_config('app.user_id', f2::text, true);
    BEGIN
      INSERT INTO credit_application_reversals (company_id, application_id, reversed_by) VALUES (app_company_id(), app, f2);
      RAISE EXCEPTION 'FAIL T170c: company B reversed company A''s credit application';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO credit_application_reversals (company_id, application_id, reversed_by) VALUES (co_a, app, f2);
      RAISE EXCEPTION 'FAIL T170d: company B wrote a reversal as company A';
    EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;
    PERFORM set_config('app.company_id', co_a::text, true), set_config('app.user_id', f1::text, true);

    -- Voided: reversed, both amounts due back, then the credit void; checked at once.
    INSERT INTO credit_application_reversals (company_id, application_id, reversed_by) VALUES (app_company_id(), app, f1);
    IF (SELECT (amount_due, status) FROM documents WHERE id = bill) <> (1000.00::numeric(20,2), 'posted'::text)
       OR (SELECT (amount_due, status) FROM documents WHERE id = vc) <> (300.00::numeric(20,2), 'posted'::text) THEN
      RAISE EXCEPTION 'FAIL T170e: reversing the application did not give the bill and the credit their amounts back';
    END IF;
    UPDATE documents SET status = 'void' WHERE id = vc;
    SET CONSTRAINTS ALL IMMEDIATE;
    SET CONSTRAINTS ALL DEFERRED;
    IF (SELECT amount FROM credit_applications WHERE id = app) <> 300 THEN
      RAISE EXCEPTION 'FAIL T170f: the reversed application itself changed';
    END IF;

    BEGIN
      INSERT INTO credit_application_reversals (company_id, application_id, reversed_by) VALUES (app_company_id(), app, f1);
      RAISE EXCEPTION 'FAIL T170g: an application was reversed twice';
    EXCEPTION WHEN unique_violation OR check_violation THEN NULL; END;
    BEGIN
      UPDATE credit_application_reversals SET reversed_by = f1 WHERE application_id = app;
      RAISE EXCEPTION 'FAIL T170h: a reversal was changed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      DELETE FROM credit_application_reversals WHERE application_id = app;
      RAISE EXCEPTION 'FAIL T170i: a reversal was removed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      UPDATE credit_applications SET amount = 1 WHERE id = app;
      RAISE EXCEPTION 'FAIL T170j: a credit application was changed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      DELETE FROM credit_applications WHERE id = app;
      RAISE EXCEPTION 'FAIL T170k: a credit application was removed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;

    -- Company B does not see company A's reversals.
    PERFORM set_config('app.company_id', co_b::text, true), set_config('app.user_id', f2::text, true);
    SELECT count(*) INTO n FROM credit_application_reversals;
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL T170l: company B sees company A''s credit application reversals'; END IF;
    RAISE EXCEPTION 'T170 done';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'T170 done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS T170 a supplier credit''s applications are reversed by rows of their own, once, only when it is voided';
END $$;

-- T159: the scheduler passes over archived companies (126). Recurring journals, recurring invoices and scheduled reports
-- of company A are due until A is archived, then never; company B's template is still due; the lists still answer
-- nothing inside a company. Company A as its owner f1 (customer c1), company B as its owner f2. Rolled back at the end.
DO $$
DECLARE
  a constant uuid := '00000000-0000-0000-0000-00000000000a';
  b constant uuid := '00000000-0000-0000-0000-00000000000b';
  f1 constant uuid := '00000000-0000-0000-0000-0000000000f1';
  f2 constant uuid := '00000000-0000-0000-0000-0000000000f2';
  jl constant jsonb := '[{"account_id": "x", "debit": "900"}, {"account_id": "y", "credit": "900"}]';
  il constant jsonb := '[{"description": "Retainer", "quantity": "1", "unit_price": "5000", "account_id": "00000000-0000-0000-0000-000000000a40"}]';
  ja constant uuid := '00000000-0000-0000-0000-000000015901';
  ia constant uuid := '00000000-0000-0000-0000-000000015902';
  sa constant uuid := '00000000-0000-0000-0000-000000015903';
  jb constant uuid := '00000000-0000-0000-0000-000000015904';
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
    INSERT INTO recurring_journals (id, company_id, name, memo, lines, total, frequency, next_on, posts_as)
      VALUES (ja, a, 'T159 rent', 'Rent', jl, 900, 'monthly', '2027-08-01', f1);
    INSERT INTO recurring_invoices (id, company_id, name, contact_id, currency, lines, frequency, next_on, posts_as)
      VALUES (ia, a, 'T159 retainer', '00000000-0000-0000-0000-0000000000c1', 'ETB', il, 'monthly', '2027-08-01', f1);
    INSERT INTO saved_reports (id, company_id, user_id, name, report, period, schedule, next_send_on)
      VALUES (sa, a, f1, 'T159 monthly P&L', 'profit-and-loss', 'last_month', 'monthly', '2027-08-01');
    PERFORM set_config('app.company_id', b::text, true), set_config('app.user_id', f2::text, true);
    INSERT INTO recurring_journals (id, company_id, name, memo, lines, total, frequency, next_on, posts_as)
      VALUES (jb, b, 'T159 rent B', 'Rent', jl, 900, 'monthly', '2027-08-01', f2);

    -- Before: the scheduler sees all four.
    PERFORM set_config('app.company_id', '', true), set_config('app.user_id', '', true);
    IF NOT EXISTS (SELECT 1 FROM recurring_journals_due('2099-01-01') WHERE template_id = ja)
       OR NOT EXISTS (SELECT 1 FROM recurring_invoices_due('2099-01-01') WHERE template_id = ia)
       OR NOT EXISTS (SELECT 1 FROM saved_reports_due('2099-01-01') WHERE saved_report_id = sa)
       OR NOT EXISTS (SELECT 1 FROM recurring_journals_due('2099-01-01') WHERE template_id = jb) THEN
      RAISE EXCEPTION 'FAIL T159a: a live company''s due templates and reports were not listed';
    END IF;

    -- Company A is archived by its owner, as Settings does (live to archived).
    PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
    UPDATE companies SET status = 'archived' WHERE id = a;
    -- Inside a company the lists still answer nothing.
    IF EXISTS (SELECT 1 FROM recurring_journals_due('2099-01-01')) OR EXISTS (SELECT 1 FROM recurring_invoices_due('2099-01-01'))
       OR EXISTS (SELECT 1 FROM saved_reports_due('2099-01-01')) THEN
      RAISE EXCEPTION 'FAIL T159b: a due list answered inside a company';
    END IF;

    PERFORM set_config('app.company_id', '', true), set_config('app.user_id', '', true);
    IF EXISTS (SELECT 1 FROM recurring_journals_due('2099-01-01') WHERE company_id = a) THEN
      RAISE EXCEPTION 'FAIL T159c: an archived company''s recurring journals were still due';
    END IF;
    IF EXISTS (SELECT 1 FROM recurring_invoices_due('2099-01-01') WHERE company_id = a) THEN
      RAISE EXCEPTION 'FAIL T159d: an archived company''s recurring invoices were still due';
    END IF;
    IF EXISTS (SELECT 1 FROM saved_reports_due('2099-01-01') WHERE company_id = a) THEN
      RAISE EXCEPTION 'FAIL T159e: an archived company''s scheduled reports were still due';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM recurring_journals_due('2099-01-01') WHERE template_id = jb) THEN
      RAISE EXCEPTION 'FAIL T159f: archiving company A took company B''s template off the list';
    END IF;
    RAISE EXCEPTION 'T159 done';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'T159 done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS T159 the scheduler never picks up recurring journals, recurring invoices or scheduled reports of an archived company';
END $$;

-- T175: bank deposits (131). A deposit goes into a bank, wallet or cash account, never undeposited funds, on its own
-- entry's date; a payment line takes a payment received into undeposited funds for what it put there, and one payment is
-- on one standing deposit only; lines less cash back make the total; a posted deposit is not rewritten; it is voided or
-- only once its entry is reversed and replaced only once its entry is replaced by the edit (142), and the replacement is
-- the next version under its number, on the entry written in place of the old one; a deposited payment is not reversed;
-- lines are never removed; another company sees none. Rolled back.
DO $$
DECLARE
  ba  constant uuid := '00000000-0000-0000-0000-000000000d51';
  uf  constant uuid := '00000000-0000-0000-0000-000000000d52';
  inc constant uuid := '00000000-0000-0000-0000-000000000d53';
  p1  constant uuid := '00000000-0000-0000-0000-000000000d54';
  p2  constant uuid := '00000000-0000-0000-0000-000000000d55';
  d1  constant uuid := '00000000-0000-0000-0000-000000000d61';
  d2  constant uuid := '00000000-0000-0000-0000-000000000d62';
  d3  constant uuid := '00000000-0000-0000-0000-000000000d63';
  d4  constant uuid := '00000000-0000-0000-0000-000000000d64';
  e1  constant uuid := '00000000-0000-0000-0000-00000000e751';
  e2  constant uuid := '00000000-0000-0000-0000-00000000e752';
  e3  constant uuid := '00000000-0000-0000-0000-00000000e753';
  e4  constant uuid := '00000000-0000-0000-0000-00000000e754';
  e5  constant uuid := '00000000-0000-0000-0000-00000000e755';
  n int;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
    INSERT INTO accounts (id, company_id, code, name, type, subtype, system_key) VALUES
      (ba, app_company_id(), '1075', 'Deposit bank T175', 'asset', 'bank', NULL),
      (uf, app_company_id(), '1076', 'Undeposited funds T175', 'asset', NULL, 'undeposited_funds'),
      (inc, app_company_id(), '4075', 'Other income T175', 'income', NULL, NULL);
    INSERT INTO payments (id, company_id, direction, contact_id, account_id, payment_date, method, currency, amount) VALUES
      (p1, app_company_id(), 'in', '00000000-0000-0000-0000-0000000000c1', uf, '2027-07-01', 'cheque', 'ETB', 1000),
      (p2, app_company_id(), 'in', '00000000-0000-0000-0000-0000000000c1', ba, '2027-07-01', 'bank_transfer', 'ETB', 500);
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
      (e1, app_company_id(), 91751, '2027-07-02', 'ETB', 'deposit', d1);
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
      (app_company_id(), e1, 1, ba, 1200, 0, 1200), (app_company_id(), e1, 2, uf, 0, 1000, -1000), (app_company_id(), e1, 3, inc, 0, 200, -200);
    BEGIN
      INSERT INTO bank_deposits (id, company_id, number, deposit_date, bank_account_id, currency, total, journal_entry_id, created_by)
      VALUES (d1, app_company_id(), 1, '2027-07-02', uf, 'ETB', 1200, e1, app_user_id());
      RAISE EXCEPTION 'FAIL T175a: money was deposited into undeposited funds';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO bank_deposits (id, company_id, number, deposit_date, bank_account_id, currency, total, journal_entry_id, created_by)
      VALUES (d1, app_company_id(), 1, '2027-07-03', ba, 'ETB', 1200, e1, app_user_id());
      RAISE EXCEPTION 'FAIL T175b: a deposit was dated off its entry';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO bank_deposits (id, company_id, number, deposit_date, bank_account_id, currency, total, journal_entry_id, created_by)
    VALUES (d1, app_company_id(), 1, '2027-07-02', ba, 'ETB', 1200, e1, app_user_id());
    BEGIN
      INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, payment_id, amount) VALUES (app_company_id(), d1, 1, 'payment', p2, 500);
      RAISE EXCEPTION 'FAIL T175c: a payment already in the bank was deposited';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, payment_id, amount) VALUES (app_company_id(), d1, 1, 'payment', p1, 999);
      RAISE EXCEPTION 'FAIL T175d: a payment was deposited for another amount';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, payment_id, amount) VALUES (app_company_id(), d1, 1, 'payment', p1, 1000);
    INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, account_id, description, amount) VALUES (app_company_id(), d1, 2, 'other', inc, 'Refund', 200);
    IF (SELECT method FROM bank_deposit_lines WHERE deposit_id = d1 AND line_no = 1) IS DISTINCT FROM 'cheque' THEN
      RAISE EXCEPTION 'FAIL T175e: a payment line did not take the payment''s method';
    END IF;
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES (e2, app_company_id(), 91752, '2027-07-02', 'ETB', 'deposit', d2);
      INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
        (app_company_id(), e2, 1, ba, 1000, 0, 1000), (app_company_id(), e2, 2, uf, 0, 1000, -1000);
      INSERT INTO bank_deposits (id, company_id, number, deposit_date, bank_account_id, currency, total, journal_entry_id, created_by)
      VALUES (d2, app_company_id(), 2, '2027-07-02', ba, 'ETB', 1000, e2, app_user_id());
      INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, payment_id, amount) VALUES (app_company_id(), d2, 1, 'payment', p1, 1000);
      RAISE EXCEPTION 'FAIL T175f: one payment went on two standing deposits';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    SET CONSTRAINTS bank_deposits_add_up IMMEDIATE;   -- d1 adds up
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES (e3, app_company_id(), 91753, '2027-07-02', 'ETB', 'deposit', d3);
      INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
        (app_company_id(), e3, 1, ba, 50, 0, 50), (app_company_id(), e3, 2, inc, 0, 50, -50);
      INSERT INTO bank_deposits (id, company_id, number, deposit_date, bank_account_id, currency, total, journal_entry_id, created_by)
      VALUES (d3, app_company_id(), 3, '2027-07-02', ba, 'ETB', 50, e3, app_user_id());
      RAISE EXCEPTION 'FAIL T175g: a deposit without lines was kept';
    EXCEPTION WHEN check_violation THEN
      IF SQLERRM NOT LIKE '%less the cash back%' THEN RAISE; END IF;
    END;
    SET CONSTRAINTS bank_deposits_add_up DEFERRED;
    BEGIN
      UPDATE bank_deposits SET memo = 'Rewritten' WHERE id = d1;
      RAISE EXCEPTION 'FAIL T175h: a posted deposit was rewritten';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE payments SET status = 'reversed' WHERE id = p1;
      RAISE EXCEPTION 'FAIL T175i: a deposited payment was reversed';
    EXCEPTION WHEN check_violation THEN
      IF SQLERRM NOT LIKE '%on bank deposit%' THEN RAISE; END IF;
    END;
    BEGIN
      UPDATE bank_deposits SET status = 'voided', voided_at = now(), voided_by = app_user_id(), void_reason = 'Wrong bank' WHERE id = d1;
      RAISE EXCEPTION 'FAIL T175j: a deposit was voided with its entry standing';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE bank_deposits SET status = 'replaced' WHERE id = d1;
      RAISE EXCEPTION 'FAIL T175j: a deposit was replaced with its entry standing';
    EXCEPTION WHEN check_violation THEN NULL; END;
    -- The edit (142): d1's entry replaced, cancelled by e5 on its date, and e4 written in its place under its number;
    -- d1 replaced by d4, version 2 under number 1.
    UPDATE journal_entries SET status = 'replaced' WHERE id = e1;
    BEGIN
      UPDATE bank_deposits SET status = 'voided', voided_at = now(), voided_by = app_user_id(), void_reason = 'Wrong bank' WHERE id = d1;
      RAISE EXCEPTION 'FAIL T175j: a deposit was voided though its entry was replaced by an edit, not reversed';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (e5, app_company_id(), 91751, '2027-07-02', 'ETB', 'reversal', e1, 'replaced');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
      (app_company_id(), e5, 1, ba, 0, 1200, -1200), (app_company_id(), e5, 2, uf, 1000, 0, 1000), (app_company_id(), e5, 3, inc, 200, 0, 200);
    UPDATE bank_deposits SET status = 'replaced' WHERE id = d1;
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, replaces_id) VALUES (e4, app_company_id(), 91751, '2027-07-02', 'ETB', 'deposit', d4, e1);
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
      (app_company_id(), e4, 1, ba, 1000, 0, 1000), (app_company_id(), e4, 2, uf, 0, 1000, -1000);
    BEGIN
      INSERT INTO bank_deposits (id, company_id, number, version, replaces_id, edit_reason, deposit_date, bank_account_id, currency, total, journal_entry_id, created_by)
      VALUES (d4, app_company_id(), 1, 3, d1, 'Refund was not banked', '2027-07-02', ba, 'ETB', 1000, e4, app_user_id());
      RAISE EXCEPTION 'FAIL T175k: an edit skipped a version';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO bank_deposits (id, company_id, number, version, replaces_id, edit_reason, deposit_date, bank_account_id, currency, total, journal_entry_id, created_by)
    VALUES (d4, app_company_id(), 1, 2, d1, 'Refund was not banked', '2027-07-02', ba, 'ETB', 1000, e4, app_user_id());
    INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, payment_id, amount) VALUES (app_company_id(), d4, 1, 'payment', p1, 1000);
    BEGIN
      INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, account_id, amount) VALUES (app_company_id(), d1, 3, 'other', inc, 5);
      RAISE EXCEPTION 'FAIL T175l: a line was added to a replaced deposit';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      DELETE FROM bank_deposit_lines WHERE deposit_id = d1;
      RAISE EXCEPTION 'FAIL T175m: a deposit line was removed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    SET CONSTRAINTS bank_deposits_add_up IMMEDIATE;   -- d4 adds up
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true);
    SELECT count(*) INTO n FROM bank_deposits WHERE id IN (d1, d4);
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL T175n: another company saw a deposit'; END IF;
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true);
    IF NOT state_transition_allowed('bank_deposit', 'posted', 'voided') OR state_transition_allowed('bank_deposit', 'voided', 'posted') THEN
      RAISE EXCEPTION 'FAIL T175o: bank_deposit''s transitions are not as configured';
    END IF;
    RAISE SQLSTATE 'P0175';
  EXCEPTION WHEN SQLSTATE 'P0175' THEN NULL; END;
  RAISE NOTICE 'PASS T175 deposits take waiting payments once, add up, are never rewritten, and are voided with their entry reversed or replaced with it replaced';
END $$;

-- T171: issue reports (127). A report is its reporter's own: a colleague in the same company or another company sees
-- none of it. The application never sets a status itself, never changes or deletes a report, a file or the thread;
-- the reporter answers only through issue_report_answer (confirm a fix, reopen with a reason, withdraw a new one), staff
-- move it only through staff_issue_update with a valid staff token. The page is a path of the app. Rolled back.
DO $$
DECLARE
  rep uuid;
  ev uuid;
  n int;
  tok constant text := repeat('7c', 32);
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
    INSERT INTO issue_reports (company_id, reporter_id, page_path, tab_label, note)
    VALUES (app_company_id(), app_user_id(), '/reports/profit-and-loss?tab=compare', 'Compare', 'Last column cut off') RETURNING id INTO rep;
    INSERT INTO issue_report_files (company_id, report_id, kind, content_type, size_bytes, sha256, storage_key, created_by)
    VALUES (app_company_id(), rep, 'screenshot', 'image/png', 10, repeat('a', 64), repeat('b', 40), app_user_id());
    BEGIN
      INSERT INTO issue_report_files (company_id, report_id, kind, content_type, size_bytes, sha256, storage_key, created_by)
      VALUES (app_company_id(), rep, 'screenshot', 'image/png', 10, repeat('a', 64), repeat('c', 40), app_user_id());
      RAISE EXCEPTION 'FAIL T171a: a report took two screenshots';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    BEGIN
      INSERT INTO issue_report_files (company_id, report_id, kind, content_type, size_bytes, sha256, storage_key, created_by)
      VALUES (app_company_id(), rep, 'voice', 'image/png', 10, repeat('a', 64), repeat('d', 40), app_user_id());
      RAISE EXCEPTION 'FAIL T171b: a picture was kept as a voice message';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO issue_reports (company_id, reporter_id, page_path) VALUES (app_company_id(), app_user_id(), '//evil.example/x');
      RAISE EXCEPTION 'FAIL T171c: a report kept another site''s address';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO issue_reports (company_id, reporter_id, page_path, status) VALUES (app_company_id(), app_user_id(), '/invoices', 'fixed');
      RAISE EXCEPTION 'FAIL T171d: a report was made fixed';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO issue_reports (company_id, reporter_id, page_path) VALUES (app_company_id(), '00000000-0000-0000-0000-0000000000f2', '/invoices');
      RAISE EXCEPTION 'FAIL T171e: a report was made in someone else''s name';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      UPDATE issue_reports SET status = 'fixed' WHERE id = rep;
      RAISE EXCEPTION 'FAIL T171f: the application set a report''s status itself';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      DELETE FROM issue_report_files WHERE report_id = rep;
      RAISE EXCEPTION 'FAIL T171g: the application removed a report''s file';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      PERFORM issue_report_answer(rep, 'confirmed', NULL);
      RAISE EXCEPTION 'FAIL T171h: a report was confirmed before it was fixed';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      PERFORM issue_report_answer(rep, 'fixed', NULL);
      RAISE EXCEPTION 'FAIL T171i: the reporter marked their own report fixed';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      PERFORM * FROM staff_issue_update(repeat('00', 32), rep, 'fixed', 'Done');
      RAISE EXCEPTION 'FAIL T171j: a report was marked fixed without a staff token';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    IF EXISTS (SELECT 1 FROM staff_issue_reports(repeat('00', 32), 'all', '', 50, 0)) OR EXISTS (SELECT 1 FROM staff_issue_report(repeat('00', 32), rep))
       OR EXISTS (SELECT 1 FROM staff_issue_files(repeat('00', 32), rep)) THEN
      RAISE EXCEPTION 'FAIL T171k: the reports were read without a staff token';
    END IF;

    -- Staff, signed in, see it and mark it fixed; the reporter must say why when reopening, then confirms.
    PERFORM staff_sign_in_complete('00000000-0000-0000-0000-0000000005f1', 5000000, tok, 1, '192.0.2.10');
    IF NOT EXISTS (SELECT 1 FROM staff_issue_reports(tok, 'open', 'cut off', 50, 0) WHERE id = rep) THEN
      RAISE EXCEPTION 'FAIL T171l: staff did not find the report';
    END IF;
    PERFORM * FROM staff_issue_update(tok, rep, 'fixed', 'Columns fit now');
    BEGIN
      PERFORM issue_report_answer(rep, 'reopened', ' ');
      RAISE EXCEPTION 'FAIL T171m: a report was reopened without a reason';
    EXCEPTION WHEN check_violation THEN NULL; END;
    ev := issue_report_answer(rep, 'reopened', 'Still cut off at 1280');
    INSERT INTO issue_report_files (company_id, report_id, event_id, kind, content_type, size_bytes, sha256, storage_key, created_by)
    VALUES (app_company_id(), rep, ev, 'screenshot', 'image/webp', 10, repeat('a', 64), repeat('e', 40), app_user_id());
    PERFORM * FROM staff_issue_update(tok, rep, 'fixed', 'Fixed at every width');
    PERFORM issue_report_answer(rep, 'confirmed', NULL);
    IF (SELECT status FROM issue_reports WHERE id = rep) <> 'confirmed' THEN
      RAISE EXCEPTION 'FAIL T171n: the confirmed report is not confirmed';
    END IF;
    SELECT count(*) INTO n FROM issue_report_events WHERE report_id = rep;
    IF n <> 4 THEN RAISE EXCEPTION 'FAIL T171o: the thread has % events, not 4', n; END IF;
    BEGIN
      PERFORM * FROM staff_issue_update(tok, rep, 'in_progress', NULL);
      RAISE EXCEPTION 'FAIL T171p: a confirmed report was moved again';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE issue_report_events SET body = 'changed' WHERE report_id = rep;
      RAISE EXCEPTION 'FAIL T171q: the application changed the thread';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM staff_sign_out(tok);

    -- A colleague in the same company, and another company, see none of it.
    PERFORM set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
    SELECT count(*) INTO n FROM issue_reports;
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL T171r: a colleague sees someone else''s report'; END IF;
    SELECT count(*) INTO n FROM issue_report_files;
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL T171s: a colleague sees someone else''s files'; END IF;
    SELECT count(*) INTO n FROM issue_report_events;
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL T171t: a colleague sees someone else''s thread'; END IF;
    BEGIN
      PERFORM issue_report_answer(rep, 'withdrawn', NULL);
      RAISE EXCEPTION 'FAIL T171u: a colleague answered someone else''s report';
    EXCEPTION WHEN no_data_found THEN NULL; END;
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true);
    SELECT count(*) INTO n FROM issue_reports;
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL T171v: company B sees company A''s reports'; END IF;
    BEGIN
      INSERT INTO issue_report_files (company_id, report_id, kind, content_type, size_bytes, sha256, storage_key, created_by)
      VALUES (app_company_id(), rep, 'voice', 'audio/webm', 10, repeat('a', 64), repeat('f', 40), app_user_id());
      RAISE EXCEPTION 'FAIL T171w: company B added a file to company A''s report';
    EXCEPTION WHEN check_violation THEN NULL; END;
    RAISE EXCEPTION 'T171 done';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'T171 done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS T171 issue reports are their reporter''s own; statuses move only through the reporter''s answers and staff with a token';
END $$;

-- T174: journal numbers, edits and requests (130). Two standing manual journals never share a number (letters compared
-- without case); a replaced one frees it; only manual journals have one. A journal version names a manual journal an
-- edit replaced and the standing one written in its place (142), in order, edited by the person signed in; the application never
-- changes or removes a version, and another company sees none. A request moves only along journal_request's
-- transitions. Rolled back.
DO $$
DECLARE
  e1 constant uuid := '00000000-0000-0000-0000-00000000e741';
  e2 constant uuid := '00000000-0000-0000-0000-00000000e742';
  e3 constant uuid := '00000000-0000-0000-0000-00000000e743';
  req uuid;
  n int;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, reference) VALUES (e1, app_company_id(), 91741, '2027-06-30', 'ETB', 'manual', 'JE-1');
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, reference) VALUES (e2, app_company_id(), 91742, '2027-06-30', 'ETB', 'manual', 'je-1');
      RAISE EXCEPTION 'FAIL T174a: two standing journals took one number';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, reference) VALUES (e2, app_company_id(), 91742, '2027-06-30', 'ETB', 'bill', 'JE-2');
      RAISE EXCEPTION 'FAIL T174b: a bill''s entry took a journal number';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, reference) VALUES (e2, app_company_id(), 91742, '2027-06-30', 'ETB', 'manual', ' JE-2');
      RAISE EXCEPTION 'FAIL T174c: a number was kept with spaces around it';
    EXCEPTION WHEN check_violation THEN NULL; END;
    -- The edit (142): e1 replaced, e3 written in its place under its entry number, with its journal number.
    UPDATE journal_entries SET status = 'replaced' WHERE id = e1;
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, reference, replaces_id) VALUES (e3, app_company_id(), 91741, '2027-06-30', 'ETB', 'manual', 'JE-1', e1);
    BEGIN
      INSERT INTO journal_versions (company_id, chain_id, version, journal_entry_id, replaced_by, snapshot, reason, edited_by)
      VALUES (app_company_id(), e3, 1, e3, e1, '{}', 'Backwards', app_user_id());
      RAISE EXCEPTION 'FAIL T174d: a standing journal was kept as a replaced version';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_versions (company_id, chain_id, version, journal_entry_id, replaced_by, snapshot, reason, edited_by)
      VALUES (app_company_id(), e1, 2, e1, e3, '{}', 'Skipping one', app_user_id());
      RAISE EXCEPTION 'FAIL T174e: a version skipped its place';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_versions (company_id, chain_id, version, journal_entry_id, replaced_by, snapshot, reason, edited_by)
      VALUES (app_company_id(), e1, 1, e1, e3, '{}', 'Someone else', '00000000-0000-0000-0000-0000000000f2');
      RAISE EXCEPTION 'FAIL T174f: an edit was put on another person''s name';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO journal_versions (company_id, chain_id, version, journal_entry_id, replaced_by, snapshot, reason, edited_by)
    VALUES (app_company_id(), e1, 1, e1, e3, '{"memo": "as it was"}', 'Amount corrected', app_user_id());
    BEGIN
      UPDATE journal_versions SET reason = 'Rewritten' WHERE journal_entry_id = e1;
      RAISE EXCEPTION 'FAIL T174g: a version was changed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      DELETE FROM journal_versions WHERE journal_entry_id = e1;
      RAISE EXCEPTION 'FAIL T174h: a version was removed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true);
    SELECT count(*) INTO n FROM journal_versions WHERE journal_entry_id = e1;
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL T174i: another company saw a journal version'; END IF;
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true);

    -- A request: pending, then decided once.
    INSERT INTO journal_requests (company_id, entry_date, memo, lines, total, requested_by, reference, replaces_entry_id, edit_reason)
    VALUES (app_company_id(), '2027-06-30', 'Edit it', '[{"a":1},{"b":2}]', 10, app_user_id(), 'JE-1', e3, 'Wrong month') RETURNING id INTO req;
    BEGIN
      INSERT INTO journal_requests (company_id, entry_date, memo, lines, total, requested_by, replaces_entry_id, edit_reason)
      VALUES (app_company_id(), '2027-06-30', 'Edit the old one', '[{"a":1},{"b":2}]', 10, app_user_id(), e1, 'Too late');
      RAISE EXCEPTION 'FAIL T174j: an edit was asked of a replaced journal';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_requests (company_id, entry_date, memo, lines, total, requested_by, replaces_entry_id)
      VALUES (app_company_id(), '2027-06-30', 'No reason', '[{"a":1},{"b":2}]', 10, app_user_id(), e3);
      RAISE EXCEPTION 'FAIL T174k: an edit was asked without a reason';
    EXCEPTION WHEN check_violation THEN NULL; END;
    UPDATE journal_requests SET status = 'withdrawn', decided_by = app_user_id(), decided_at = now() WHERE id = req;
    BEGIN
      UPDATE journal_requests SET status = 'pending', decided_by = NULL, decided_at = NULL WHERE id = req;
      RAISE EXCEPTION 'FAIL T174l: a withdrawn request waited again';
    EXCEPTION WHEN check_violation THEN NULL; END;
    IF NOT state_transition_allowed('journal_request', 'pending', 'approved') OR state_transition_allowed('journal_request', 'rejected', 'pending') THEN
      RAISE EXCEPTION 'FAIL T174m: journal_request''s transitions are not as configured';
    END IF;
    RAISE SQLSTATE 'P0174';
  EXCEPTION WHEN SQLSTATE 'P0174' THEN NULL; END;
  RAISE NOTICE 'PASS T174 journal numbers are unique among standing journals, versions follow one another and are kept, requests are decided once';
END $$;

-- T172: staff accounts without an authenticator (128, S8c). A setup link may set a password only, never a secret
-- without the step of its first code; a password-only account signs in without a step, one with an authenticator never
-- does; a secret still needs a password.
RESET ROLE;
DO $$ BEGIN
  BEGIN
    INSERT INTO staff_users (email, name, mfa_secret) VALUES ('nopass@ledgerly.example', 'No Password', repeat('x', 40));
    RAISE EXCEPTION 'FAIL T172a: an authenticator secret was kept without a password';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
INSERT INTO staff_users (id, email, name, setup_hash, setup_expires_at) VALUES
  ('00000000-0000-0000-0000-0000000005f3', 'password.only@ledgerly.example', 'Password Only', repeat('6e', 32), now() + interval '1 day');
SET ROLE ledgerly_web;
DO $$
DECLARE
  s3 constant uuid := '00000000-0000-0000-0000-0000000005f3';
  s1 constant uuid := '00000000-0000-0000-0000-0000000005f1';
  bcrypt constant text := '$2y$12$zyxwvutsrqponmlkjihgfeuNw2oSj1lB8rM7i3e6t4mY2wQyQ1rS2u';
BEGIN
  BEGIN
    PERFORM staff_setup_complete(repeat('6e', 32), bcrypt, repeat('y', 40), NULL);
    RAISE EXCEPTION 'FAIL T172b: an authenticator was kept without its first code';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM staff_setup_complete(repeat('6e', 32), NULL, NULL, NULL);
    RAISE EXCEPTION 'FAIL T172c: an account was set up without a password';
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF staff_setup_complete(repeat('6e', 32), bcrypt, NULL, NULL) IS DISTINCT FROM s3 THEN
    RAISE EXCEPTION 'FAIL T172d: a password-only setup was refused';
  END IF;
  PERFORM staff_sign_in_complete(s3, NULL, repeat('8a', 32), 8, '192.0.2.11');
  IF (SELECT name FROM staff_token_check(repeat('8a', 32))) IS DISTINCT FROM 'Password Only' THEN
    RAISE EXCEPTION 'FAIL T172e: a password-only account did not sign in';
  END IF;
  BEGIN
    PERFORM staff_sign_in_complete(s3, 7000000, repeat('8b', 32), 8, '192.0.2.11');
    RAISE EXCEPTION 'FAIL T172f: a code was used for an account without an authenticator';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM staff_sign_in_complete(s1, NULL, repeat('8c', 32), 8, '192.0.2.11');
    RAISE EXCEPTION 'FAIL T172g: an account with an authenticator signed in without a code';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM staff_sign_out(repeat('8a', 32));
  RAISE NOTICE 'PASS T172 a staff account may be set up with a password only; one with an authenticator still needs its code';
END $$;

-- T173: a sub-account keeps its parent's currency (129). An account in dollars takes only dollar sub-accounts; a base
-- account takes base ones (an empty currency is the base one); an account with sub-accounts keeps its currency; an
-- account that is moved under another must match it. Rolled back.
DO $$
DECLARE
  usd constant uuid := '00000000-0000-0000-0000-000000000c31';
  sub constant uuid := '00000000-0000-0000-0000-000000000c32';
  etb constant uuid := '00000000-0000-0000-0000-000000000c33';
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
    INSERT INTO accounts (id, company_id, code, name, type, subtype, currency) VALUES (usd, app_company_id(), '2510', 'Loan in dollars', 'liability', 'loan', 'USD');
    INSERT INTO accounts (id, company_id, code, name, type, subtype, currency, parent_id) VALUES (sub, app_company_id(), '2511', 'Loan interest in dollars', 'liability', 'loan', 'USD', usd);
    INSERT INTO accounts (id, company_id, code, name, type, subtype, currency) VALUES (etb, app_company_id(), '2520', 'Loan in birr', 'liability', 'loan', 'ETB');
    BEGIN
      INSERT INTO accounts (company_id, code, name, type, subtype, parent_id) VALUES (app_company_id(), '2512', 'Birr under dollars', 'liability', 'loan', usd);
      RAISE EXCEPTION 'FAIL T173a: a birr sub-account was put under a dollar account';
    EXCEPTION WHEN check_violation THEN NULL; END;
    -- empty and ETB are both the base currency
    INSERT INTO accounts (company_id, code, name, type, subtype, parent_id) VALUES (app_company_id(), '2521', 'Birr under birr', 'liability', 'loan', etb);
    BEGIN
      UPDATE accounts SET parent_id = etb WHERE id = sub;
      RAISE EXCEPTION 'FAIL T173b: a dollar account was moved under a birr account';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET currency = 'EUR' WHERE id = usd;
      RAISE EXCEPTION 'FAIL T173c: an account with sub-accounts changed its currency';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET currency = 'EUR' WHERE id = sub;
      RAISE EXCEPTION 'FAIL T173d: a sub-account left its parent''s currency';
    EXCEPTION WHEN check_violation THEN NULL; END;
    -- off the parent, the sub-account may take another currency (it has no entries)
    UPDATE accounts SET parent_id = NULL, currency = 'EUR' WHERE id = sub;
    RAISE SQLSTATE 'P0173';
  EXCEPTION WHEN SQLSTATE 'P0173' THEN NULL; END;
  RAISE NOTICE 'PASS T173 a sub-account keeps the currency of the account it sits under';
END $$;

-- T177: a sub-account of a bank, wallet or cash account is of its kind (133). Under a bank account only a bank account
-- sits; a wallet is never put under an ordinary asset; an ordinary account is not moved under a bank account; a bank
-- account with sub-accounts keeps its kind; an account taken off a bank account may take another kind; another
-- company's bank account is never a parent here. Rolled back.
DO $$
DECLARE
  bank constant uuid := '00000000-0000-0000-0000-000000000c71';
  sav  constant uuid := '00000000-0000-0000-0000-000000000c72';
  plain constant uuid := '00000000-0000-0000-0000-000000000c73';
  other constant uuid := '00000000-0000-0000-0000-000000000c74';
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
    INSERT INTO accounts (id, company_id, code, name, type, subtype) VALUES (bank, app_company_id(), '1177', 'Current account T177', 'asset', 'bank');
    INSERT INTO accounts (id, company_id, code, name, type, subtype, parent_id) VALUES (sav, app_company_id(), '1178', 'Savings T177', 'asset', 'bank', bank);
    INSERT INTO accounts (id, company_id, code, name, type, subtype) VALUES (plain, app_company_id(), '1179', 'Prepaid T177', 'asset', 'prepayment');
    BEGIN
      INSERT INTO accounts (company_id, code, name, type, subtype, parent_id) VALUES (app_company_id(), '1180', 'No kind under a bank', 'asset', NULL, bank);
      RAISE EXCEPTION 'FAIL T177a: an account with no kind was put under a bank account';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO accounts (company_id, code, name, type, subtype, parent_id) VALUES (app_company_id(), '1181', 'Wallet under a bank', 'asset', 'mobile_money', bank);
      RAISE EXCEPTION 'FAIL T177b: a wallet was put under a bank account';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO accounts (company_id, code, name, type, subtype, parent_id) VALUES (app_company_id(), '1182', 'Cash under prepaid', 'asset', 'cash', plain);
      RAISE EXCEPTION 'FAIL T177c: a cash account was put under an ordinary account';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET parent_id = bank WHERE id = plain;
      RAISE EXCEPTION 'FAIL T177d: an ordinary account was moved under a bank account';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET subtype = 'prepayment' WHERE id = sav;
      RAISE EXCEPTION 'FAIL T177e: a bank sub-account took another kind';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET subtype = 'cash' WHERE id = bank;
      RAISE EXCEPTION 'FAIL T177f: a bank account with sub-accounts changed its kind';
    EXCEPTION WHEN check_violation THEN NULL; END;
    -- moved under the bank with the bank's kind (no entries), then off it and given another kind: both allowed
    UPDATE accounts SET parent_id = bank, subtype = 'bank' WHERE id = plain;
    UPDATE accounts SET parent_id = NULL, subtype = 'prepayment' WHERE id = plain;
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true);
    BEGIN
      INSERT INTO accounts (id, company_id, code, name, type, subtype, parent_id) VALUES (other, app_company_id(), '1177', 'Under A''s bank', 'asset', 'bank', bank);
      RAISE EXCEPTION 'FAIL T177g: an account was put under another company''s bank account';
    EXCEPTION WHEN foreign_key_violation OR check_violation OR insufficient_privilege THEN NULL; END;
    RAISE SQLSTATE 'P0177';
  EXCEPTION WHEN SQLSTATE 'P0177' THEN NULL; END;
  RAISE NOTICE 'PASS T177 a sub-account of a bank, wallet or cash account is of its kind';
END $$;

-- T178: an account with no kind under a bank, wallet or cash account takes that kind, with entries or without (134).
-- It is the one exception to T53: with entries, an account takes only the kind of the money account it sits under; a
-- kind with a meaning stays, so do the type and the currency; a bank account with entries never goes back to no kind;
-- an account that is not under a money account, or is a system account, does not become one. Rolled back.
DO $$
DECLARE
  bank   constant uuid := '00000000-0000-0000-0000-0000000c1781';
  gen    constant uuid := '00000000-0000-0000-0000-0000000c1782';
  pre    constant uuid := '00000000-0000-0000-0000-0000000c1783';
  gen2   constant uuid := '00000000-0000-0000-0000-0000000c1784';
  sys    constant uuid := '00000000-0000-0000-0000-0000000c1785';
  wallet constant uuid := '00000000-0000-0000-0000-0000000c1786';
  usd    constant uuid := '00000000-0000-0000-0000-0000000c1787';
  e      constant uuid := '00000000-0000-0000-0000-00000000e178';
  k text;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
    INSERT INTO accounts (id, company_id, code, name, type, subtype, system_key) VALUES
      (bank, app_company_id(), '1278', 'Bank accounts T178', 'asset', 'bank', NULL),
      (wallet, app_company_id(), '1279', 'Wallets T178', 'asset', 'mobile_money', NULL),
      (usd, app_company_id(), '1284', 'Dollar accounts T178', 'asset', 'bank', NULL),
      (gen, app_company_id(), '1280', 'CBE 1000123456789 T178', 'asset', NULL, NULL),
      (pre, app_company_id(), '1281', 'Prepaid T178', 'asset', 'prepayment', NULL),
      (gen2, app_company_id(), '1282', 'Other asset T178', 'asset', NULL, NULL),
      (sys, app_company_id(), '1283', 'Undeposited funds T178', 'asset', NULL, 'undeposited_funds');
    UPDATE accounts SET currency = 'USD' WHERE id = usd;   -- no entries: still free (T53)
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (e, app_company_id(), 91781, '2027-06-30', 'ETB', 'test');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
      (app_company_id(), e, 1, gen, 100, 0), (app_company_id(), e, 2, pre, 50, 0), (app_company_id(), e, 3, gen2, 25, 0),
      (app_company_id(), e, 4, sys, 25, 0), (app_company_id(), e, 5, '00000000-0000-0000-0000-000000000a40', 0, 200);
    BEGIN
      UPDATE accounts SET parent_id = bank, subtype = 'mobile_money' WHERE id = gen;
      RAISE EXCEPTION 'FAIL T178b: an account with entries took another money kind than its parent''s';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET parent_id = bank, subtype = 'bank' WHERE id = pre;
      RAISE EXCEPTION 'FAIL T178c: a prepayment account with entries became a bank account';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET parent_id = usd, subtype = 'bank', currency = 'USD' WHERE id = gen2;
      RAISE EXCEPTION 'FAIL T178d: an account with entries took a dollar bank account''s kind and its currency';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET type = 'expense' WHERE id = gen2;
      RAISE EXCEPTION 'FAIL T178d: an account with entries and no kind changed its type';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET currency = 'USD' WHERE id = gen2;
      RAISE EXCEPTION 'FAIL T178d: an account with entries and no kind changed its currency';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      -- At the top of the chart 136 lets it become one (Make it a bank account, T180); under an ordinary main account never.
      UPDATE accounts SET parent_id = pre, subtype = 'bank' WHERE id = gen2;
      RAISE EXCEPTION 'FAIL T178f: an account with entries, under an ordinary main account, became a bank account';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET subtype = 'prepayment' WHERE id = gen2;
      RAISE EXCEPTION 'FAIL T178f: an account with entries and no kind took a kind with a meaning';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET parent_id = bank, subtype = 'bank' WHERE id = sys;
      RAISE EXCEPTION 'FAIL T178g: a system account with entries became a bank account';
    EXCEPTION WHEN check_violation THEN NULL; END;
    -- the exception: no kind, entries, moved under the bank account with the bank's kind
    UPDATE accounts SET parent_id = bank, subtype = 'bank' WHERE id = gen;
    SELECT subtype INTO k FROM accounts WHERE id = gen;
    IF k IS DISTINCT FROM 'bank' THEN RAISE EXCEPTION 'FAIL T178a: the account under the bank account is %, not bank', coalesce(k, 'no kind'); END IF;
    BEGIN
      UPDATE accounts SET subtype = NULL WHERE id = gen;
      RAISE EXCEPTION 'FAIL T178e: a bank account with entries went back to no kind';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET parent_id = NULL, subtype = NULL WHERE id = gen;
      RAISE EXCEPTION 'FAIL T178e: a bank account with entries left the bank and went back to no kind';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET parent_id = wallet, subtype = 'mobile_money' WHERE id = gen;
      RAISE EXCEPTION 'FAIL T178e: a bank account with entries became a wallet';
    EXCEPTION WHEN check_violation THEN NULL; END;
    RAISE SQLSTATE 'P0178';
  EXCEPTION WHEN SQLSTATE 'P0178' THEN NULL; END;
  RAISE NOTICE 'PASS T178 an account with no kind under a bank account takes its kind, with entries or without, and nothing else changes';
END $$;

-- T179: a sub-account follows its main account (135). Under a main account with a kind, a sub-account has that kind;
-- under a General one the kind is free (never a bank kind); nothing new goes under a control account; a move never
-- makes a fifth level; a main account's new kind carries down with an audit row each, or is refused when a sub-account
-- has entries made as another kind; an account with entries takes its main account's kind only from no kind when moved,
-- and never by a move from a kind of its own; the application role cannot run the one-time alignment. Rolled back.
DO $$
DECLARE
  fa    constant uuid := '00000000-0000-0000-0000-0000000c1791';
  sub   constant uuid := '00000000-0000-0000-0000-0000000c1792';
  gen   constant uuid := '00000000-0000-0000-0000-0000000c1793';
  pre   constant uuid := '00000000-0000-0000-0000-0000000c1794';
  d1    constant uuid := '00000000-0000-0000-0000-0000000c1795';
  d2    constant uuid := '00000000-0000-0000-0000-0000000c1796';
  d3    constant uuid := '00000000-0000-0000-0000-0000000c1797';
  mover constant uuid := '00000000-0000-0000-0000-0000000c1798';
  below constant uuid := '00000000-0000-0000-0000-0000000c1799';
  used  constant uuid := '00000000-0000-0000-0000-0000000c179a';
  plain constant uuid := '00000000-0000-0000-0000-0000000c179b';
  fa2   constant uuid := '00000000-0000-0000-0000-0000000c179c';
  e     constant uuid := '00000000-0000-0000-0000-00000000e179';
  k text;
  n int;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
    INSERT INTO accounts (id, company_id, code, name, type, subtype) VALUES
      (fa, app_company_id(), '17901', 'Equipment T179', 'asset', 'fixed_asset'),
      (gen, app_company_id(), '17903', 'Other assets T179', 'asset', NULL),
      (d1, app_company_id(), '17905', 'Level one T179', 'asset', NULL),
      (mover, app_company_id(), '17908', 'Branch T179', 'asset', NULL),
      (used, app_company_id(), '17910', 'Prepaid rent T179', 'asset', 'prepayment'),
      (plain, app_company_id(), '17911', 'No kind T179', 'asset', NULL),
      (fa2, app_company_id(), '17912', 'Vehicles T179', 'asset', 'fixed_asset');
    INSERT INTO accounts (id, company_id, code, name, type, subtype, parent_id) VALUES
      (sub, app_company_id(), '17902', 'Computers T179', 'asset', 'fixed_asset', fa),
      (pre, app_company_id(), '17904', 'Prepaid under General T179', 'asset', 'prepayment', gen),
      (d2, app_company_id(), '17906', 'Level two T179', 'asset', NULL, d1),
      (below, app_company_id(), '17909', 'Under the branch T179', 'asset', NULL, mover);
    INSERT INTO accounts (id, company_id, code, name, type, subtype, parent_id) VALUES
      (d3, app_company_id(), '17907', 'Level three T179', 'asset', NULL, d2);
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (e, app_company_id(), 91791, '2027-06-30', 'ETB', 'test');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
      (app_company_id(), e, 1, used, 100, 0), (app_company_id(), e, 2, plain, 50, 0),
      (app_company_id(), e, 3, '00000000-0000-0000-0000-000000000a40', 0, 150);
    BEGIN
      INSERT INTO accounts (company_id, code, name, type, subtype, parent_id) VALUES (app_company_id(), '17920', 'Prepaid under equipment', 'asset', 'prepayment', fa);
      RAISE EXCEPTION 'FAIL T179a: a sub-account took another kind than its main account''s';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO accounts (company_id, code, name, type, subtype, parent_id) VALUES (app_company_id(), '17921', 'No kind under equipment', 'asset', NULL, fa);
      RAISE EXCEPTION 'FAIL T179a: a sub-account under a fixed asset account had no kind';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET subtype = 'prepayment' WHERE id = sub;
      RAISE EXCEPTION 'FAIL T179a: a sub-account left its main account''s kind';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO accounts (company_id, code, name, type, subtype, parent_id) VALUES (app_company_id(), '17922', 'Bank under General', 'asset', 'bank', gen);
      RAISE EXCEPTION 'FAIL T179b: a bank account was put under a General account';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO accounts (company_id, code, name, type, subtype, parent_id) VALUES (app_company_id(), '17923', 'Under receivables', 'asset', NULL, '00000000-0000-0000-0000-000000000a11');
      RAISE EXCEPTION 'FAIL T179c: a sub-account was added under accounts receivable';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET parent_id = '00000000-0000-0000-0000-000000000a11' WHERE id = pre;
      RAISE EXCEPTION 'FAIL T179c: an account was moved under accounts receivable';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET parent_id = d3 WHERE id = mover;   -- the branch at level four, its sub-account at five
      RAISE EXCEPTION 'FAIL T179d: a move made a fifth level';
    EXCEPTION WHEN check_violation THEN NULL; END;
    UPDATE accounts SET parent_id = d2 WHERE id = mover;     -- levels three and four: allowed
    UPDATE accounts SET parent_id = NULL WHERE id = mover;

    -- A main account's new kind carries down, recorded by the user making the change.
    UPDATE accounts SET subtype = 'prepayment' WHERE id = fa;
    SELECT subtype INTO k FROM accounts WHERE id = sub;
    IF k IS DISTINCT FROM 'prepayment' THEN RAISE EXCEPTION 'FAIL T179e: the sub-account is %, not its main account''s new kind', coalesce(k, 'no kind'); END IF;
    SELECT count(*) INTO n FROM audit_log WHERE company_id = app_company_id() AND subject_id = sub AND action = 'updated'
       AND after->>'kind' = 'prepayment' AND user_id = '00000000-0000-0000-0000-0000000000f1';
    IF n <> 1 THEN RAISE EXCEPTION 'FAIL T179e: % audit rows for the sub-account that followed', n; END IF;
    UPDATE accounts SET subtype = 'fixed_asset' WHERE id = fa;

    -- Under a General main account the kind is free; one with entries keeps it, so the main account cannot take another.
    UPDATE accounts SET parent_id = gen WHERE id = used;
    BEGIN
      UPDATE accounts SET subtype = 'fixed_asset' WHERE id = gen;
      RAISE EXCEPTION 'FAIL T179f: a main account took a kind its sub-account with entries could not follow';
    EXCEPTION WHEN check_violation THEN NULL; END;
    UPDATE accounts SET parent_id = NULL WHERE id = used;

    -- With entries: from no kind, moved under a main account, it takes that kind; a kind of its own stays.
    UPDATE accounts SET parent_id = fa, subtype = 'fixed_asset' WHERE id = plain;
    SELECT subtype INTO k FROM accounts WHERE id = plain;
    IF k IS DISTINCT FROM 'fixed_asset' THEN RAISE EXCEPTION 'FAIL T179g: an account with entries and no kind did not take its main account''s'; END IF;
    BEGIN
      UPDATE accounts SET parent_id = fa2, subtype = 'fixed_asset' WHERE id = used;
      RAISE EXCEPTION 'FAIL T179g: a prepayment account with entries became a fixed asset by a move';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET subtype = 'prepayment' WHERE id = fa;   -- plain has entries made as a fixed asset now
      RAISE EXCEPTION 'FAIL T179g: a main account''s new kind re-labelled a sub-account''s entries';
    EXCEPTION WHEN check_violation THEN NULL; END;

    BEGIN
      PERFORM accounts_align_kinds();
      RAISE EXCEPTION 'FAIL T179h: the application role ran the one-time alignment';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true);
    BEGIN
      INSERT INTO accounts (company_id, code, name, type, subtype, parent_id) VALUES (app_company_id(), '17930', 'Under A''s equipment', 'asset', 'fixed_asset', fa);
      RAISE EXCEPTION 'FAIL T179i: an account was put under another company''s account';
    EXCEPTION WHEN foreign_key_violation OR check_violation OR insufficient_privilege THEN NULL; END;
    RAISE SQLSTATE 'P0179';
  EXCEPTION WHEN SQLSTATE 'P0179' THEN NULL; END;
  RAISE NOTICE 'PASS T179 a sub-account takes its main account''s kind, sits only where it may, and its entries keep their meaning';
END $$;

-- T180: a General asset account with entries becomes a bank, wallet or cash account at the top of the chart (136), with
-- its history; its General sub-accounts follow it, each with an audit row. Nothing else is opened up: a General account
-- with entries takes no other kind at the top, no money kind under a General account or as a liability, never with a
-- new currency, never as a system account; a money account still never goes back or becomes another kind; a kind with a
-- meaning stays. Rolled back.
DO $$
DECLARE
  gen    constant uuid := '00000000-0000-0000-0000-0000000c1801';
  child  constant uuid := '00000000-0000-0000-0000-0000000c1802';
  other  constant uuid := '00000000-0000-0000-0000-0000000c1803';
  main   constant uuid := '00000000-0000-0000-0000-0000000c1804';
  under  constant uuid := '00000000-0000-0000-0000-0000000c1805';
  owed   constant uuid := '00000000-0000-0000-0000-0000000c1806';
  pre    constant uuid := '00000000-0000-0000-0000-0000000c1807';
  sys    constant uuid := '00000000-0000-0000-0000-0000000c1808';
  bank   constant uuid := '00000000-0000-0000-0000-0000000c1809';
  e      constant uuid := '00000000-0000-0000-0000-00000000e180';
  k text;
  n int;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
    INSERT INTO accounts (id, company_id, code, name, type, subtype, system_key) VALUES
      (gen, app_company_id(), '18001', 'CBE current account T180', 'asset', NULL, NULL),
      (other, app_company_id(), '18003', 'Awash savings T180', 'asset', NULL, NULL),
      (main, app_company_id(), '18004', 'Other assets T180', 'asset', NULL, NULL),
      (owed, app_company_id(), '18006', 'Owed to the bank T180', 'liability', NULL, NULL),
      (pre, app_company_id(), '18007', 'Prepaid rent T180', 'asset', 'prepayment', NULL),
      (sys, app_company_id(), '18008', 'Undeposited funds T180', 'asset', NULL, 'undeposited_funds'),
      (bank, app_company_id(), '18009', 'Dashen current account T180', 'asset', 'bank', NULL);
    INSERT INTO accounts (id, company_id, code, name, type, subtype, parent_id) VALUES
      (child, app_company_id(), '18002', 'CBE savings T180', 'asset', NULL, gen),
      (under, app_company_id(), '18005', 'Telebirr under other assets T180', 'asset', NULL, main);
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (e, app_company_id(), 91801, '2027-06-30', 'ETB', 'test');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
      (app_company_id(), e, 1, gen, 100, 0), (app_company_id(), e, 2, child, 40, 0), (app_company_id(), e, 3, other, 30, 0),
      (app_company_id(), e, 4, under, 20, 0), (app_company_id(), e, 5, owed, 0, 10), (app_company_id(), e, 6, pre, 15, 0),
      (app_company_id(), e, 7, sys, 5, 0), (app_company_id(), e, 8, '00000000-0000-0000-0000-000000000a40', 0, 200);
    BEGIN
      UPDATE accounts SET subtype = 'prepayment' WHERE id = other;
      RAISE EXCEPTION 'FAIL T180b: a General account with entries took a kind with a meaning at the top of the chart';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET subtype = 'bank', currency = 'USD' WHERE id = other;
      RAISE EXCEPTION 'FAIL T180c: a General account with entries became a bank account in another currency';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET subtype = 'mobile_money' WHERE id = under;
      RAISE EXCEPTION 'FAIL T180d: a General account with entries became a wallet under a General main account';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET subtype = 'mobile_money', parent_id = bank WHERE id = under;
      RAISE EXCEPTION 'FAIL T180d: a General account with entries became a wallet under a bank account';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET subtype = 'bank' WHERE id = owed;
      RAISE EXCEPTION 'FAIL T180e: a liability with entries became a bank account';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET subtype = 'bank' WHERE id = pre;
      RAISE EXCEPTION 'FAIL T180f: a prepayment account with entries became a bank account';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET subtype = 'cash' WHERE id = sys;
      RAISE EXCEPTION 'FAIL T180g: a system account with entries became a cash account';
    EXCEPTION WHEN check_violation THEN NULL; END;

    -- The exception: at the top of the chart, General to bank, with its entries; its General sub-account follows.
    UPDATE accounts SET subtype = 'bank' WHERE id = gen;
    SELECT subtype INTO k FROM accounts WHERE id = gen;
    IF k IS DISTINCT FROM 'bank' THEN RAISE EXCEPTION 'FAIL T180a: the General account is %, not bank', coalesce(k, 'no kind'); END IF;
    SELECT subtype INTO k FROM accounts WHERE id = child;
    IF k IS DISTINCT FROM 'bank' THEN RAISE EXCEPTION 'FAIL T180a: its sub-account is %, not bank', coalesce(k, 'no kind'); END IF;
    SELECT count(*) INTO n FROM audit_log WHERE company_id = app_company_id() AND subject_id = child AND action = 'updated' AND after->>'kind' = 'bank';
    IF n <> 1 THEN RAISE EXCEPTION 'FAIL T180a: % audit rows for the sub-account that followed', n; END IF;
    -- Moved under a bank account from General: 135's case, unchanged.
    UPDATE accounts SET parent_id = bank, subtype = 'bank' WHERE id = other;
    BEGIN
      UPDATE accounts SET subtype = NULL WHERE id = gen;
      RAISE EXCEPTION 'FAIL T180h: the new bank account went back to General';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET subtype = 'mobile_money' WHERE id = gen;
      RAISE EXCEPTION 'FAIL T180h: the new bank account became a wallet';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET type = 'liability' WHERE id = gen;
      RAISE EXCEPTION 'FAIL T180h: the new bank account changed its type';
    EXCEPTION WHEN check_violation THEN NULL; END;
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true);
    UPDATE accounts SET subtype = 'cash' WHERE id = pre;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL T180i: another company changed this company''s account'; END IF;
    RAISE SQLSTATE 'P0180';
  EXCEPTION WHEN SQLSTATE 'P0180' THEN NULL; END;
  RAISE NOTICE 'PASS T180 a General asset with entries becomes a bank, wallet or cash account at the top of the chart, and nothing else changes';
END $$;

-- T181: an account kept in another currency is money, and its foreign balance holds only that currency (137). Bank,
-- wallet, cash, loan, deposit and General asset and liability accounts may be kept in dollars; a fixed asset, contra
-- asset, prepayment, stock, other kinds, income and expense accounts may not, added or changed. A line on a dollar
-- account is in a dollar entry, or carries no foreign amount, or is the opening balances, or exactly undoes a line it
-- reverses. Uses account a40 of company A for the other side; everything is rolled back.
DO $$ DECLARE
  bank   constant uuid := '00000000-0000-0000-0000-0000000c1811';
  loan   constant uuid := '00000000-0000-0000-0000-0000000c1812';
  dep    constant uuid := '00000000-0000-0000-0000-0000000c1813';
  gen    constant uuid := '00000000-0000-0000-0000-0000000c1814';
  owed   constant uuid := '00000000-0000-0000-0000-0000000c1815';
  fa     constant uuid := '00000000-0000-0000-0000-0000000c1816';
  other  constant uuid := '00000000-0000-0000-0000-000000000a40';
  e1     constant uuid := '00000000-0000-0000-0000-00000000e181';
  e2     constant uuid := '00000000-0000-0000-0000-00000000e182';
  e3     constant uuid := '00000000-0000-0000-0000-00000000e183';
  e4     constant uuid := '00000000-0000-0000-0000-00000000e184';
  e5     constant uuid := '00000000-0000-0000-0000-00000000e185';
  k text;
  n numeric;
  c int;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
    -- Money-like accounts in dollars: accepted.
    INSERT INTO accounts (id, company_id, code, name, type, subtype, currency) VALUES
      (bank, app_company_id(), '18101', 'Dashen dollars T181', 'asset', 'bank', 'USD'),
      (loan, app_company_id(), '18102', 'Loan in dollars T181', 'liability', 'loan', 'USD'),
      (dep, app_company_id(), '18103', 'Deposit in dollars T181', 'asset', 'deposit', 'USD'),
      (gen, app_company_id(), '18104', 'Dollars held T181', 'asset', NULL, 'USD'),
      (owed, app_company_id(), '18105', 'Dollars owed T181', 'liability', NULL, 'USD'),
      (fa, app_company_id(), '18106', 'Equipment T181', 'asset', 'fixed_asset', NULL);
    -- Every other kind, and income and expense: refused.
    FOREACH k IN ARRAY ARRAY['fixed_asset', 'contra_asset', 'prepayment', 'inventory', 'tax_receivable'] LOOP
      BEGIN
        INSERT INTO accounts (company_id, code, name, type, subtype, currency) VALUES (app_company_id(), '18110', 'Kind ' || k || ' T181', 'asset', k, 'USD');
        RAISE EXCEPTION 'FAIL T181a: a % account was kept in dollars', k;
      EXCEPTION WHEN check_violation THEN NULL; END;
    END LOOP;
    BEGIN
      INSERT INTO accounts (company_id, code, name, type, subtype, currency) VALUES (app_company_id(), '18111', 'Accrued T181', 'liability', 'accrual', 'USD');
      RAISE EXCEPTION 'FAIL T181a: an accrual was kept in dollars';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO accounts (company_id, code, name, type, currency) VALUES (app_company_id(), '18112', 'Dollar sales T181', 'income', 'USD');
      RAISE EXCEPTION 'FAIL T181b: an income account was kept in dollars';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO accounts (company_id, code, name, type, currency) VALUES (app_company_id(), '18113', 'Dollar costs T181', 'expense', 'USD');
      RAISE EXCEPTION 'FAIL T181b: an expense account was kept in dollars';
    EXCEPTION WHEN check_violation THEN NULL; END;
    -- Changed into one: refused, by currency or by kind.
    BEGIN
      UPDATE accounts SET currency = 'USD' WHERE id = fa;
      RAISE EXCEPTION 'FAIL T181c: a fixed asset account was put in dollars';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE accounts SET subtype = 'prepayment' WHERE id = gen;
      RAISE EXCEPTION 'FAIL T181c: a dollar account became a prepayment';
    EXCEPTION WHEN check_violation THEN NULL; END;
    -- In the company's currency it is any kind; renamed or saved unchanged, a dollar account stays.
    UPDATE accounts SET currency = 'ETB' WHERE id = fa;
    UPDATE accounts SET name = 'Loan from the parent company T181', subtype = subtype, currency = currency WHERE id = loan;
    SELECT name INTO k FROM accounts WHERE id = loan;
    IF k <> 'Loan from the parent company T181' THEN RAISE EXCEPTION 'FAIL T181d: a dollar loan could not be renamed'; END IF;

    -- A dollar entry on the dollar account: its amount is dollars.
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, fx_rate, source_type) VALUES (e1, app_company_id(), 91811, '2027-06-30', 'USD', 150, 'test');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
      (app_company_id(), e1, 1, bank, 1500, 0, 10), (app_company_id(), e1, 2, other, 0, 1500, -10);
    -- A birr entry: a birr amount on a dollar account is refused; no foreign amount (a change in value) is accepted.
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (e2, app_company_id(), 91812, '2027-06-30', 'ETB', 'test');
    BEGIN
      INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
        (app_company_id(), e2, 1, bank, 300, 0, 300);
      RAISE EXCEPTION 'FAIL T181e: a birr amount went into a dollar balance';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
        (app_company_id(), e2, 1, loan, 0, 300, -300);
      RAISE EXCEPTION 'FAIL T181e: a birr amount went into a dollar loan';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
      (app_company_id(), e2, 1, bank, 300, 0, 0), (app_company_id(), e2, 2, other, 0, 300, -300);
    -- A euro entry: no euros on a dollar account; a euro amount on an account in the company's currency is as before.
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, fx_rate, source_type) VALUES (e3, app_company_id(), 91813, '2027-06-30', 'EUR', 160, 'test');
    BEGIN
      INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
        (app_company_id(), e3, 1, gen, 1600, 0, 10);
      RAISE EXCEPTION 'FAIL T181f: euros went into a dollar balance';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
      (app_company_id(), e3, 1, fa, 1600, 0, 10), (app_company_id(), e3, 2, other, 0, 1600, -10);
    -- The opening balances: in birr, each dollar account with its own dollars.
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (e4, app_company_id(), 91814, '2027-06-30', 'ETB', 'opening');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
      (app_company_id(), e4, 1, dep, 750, 0, 5), (app_company_id(), e4, 2, other, 0, 750, -750);
    -- Its reversal undoes the same dollars exactly; any other amount, or another account, is refused.
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES (e5, app_company_id(), 91815, '2027-06-30', 'ETB', 'reversal', e4);
    BEGIN
      INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
        (app_company_id(), e5, 1, dep, 0, 750, -4);
      RAISE EXCEPTION 'FAIL T181g: a reversal took other dollars off than the line it reverses';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
        (app_company_id(), e5, 1, bank, 0, 750, -5);
      RAISE EXCEPTION 'FAIL T181g: a reversal took dollars off an account its entry never touched';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
      (app_company_id(), e5, 1, dep, 0, 750, -5), (app_company_id(), e5, 2, other, 750, 0, 750);
    SELECT coalesce(sum(amount_txn), 0) INTO n FROM journal_lines WHERE company_id = app_company_id() AND account_id IN (bank, dep);
    IF n <> 10 THEN RAISE EXCEPTION 'FAIL T181h: the dollar balances hold % dollars, not 10', n; END IF;
    -- Another company cannot change these accounts.
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true);
    UPDATE accounts SET subtype = 'fixed_asset' WHERE id = gen;
    GET DIAGNOSTICS c = ROW_COUNT;
    IF c <> 0 THEN RAISE EXCEPTION 'FAIL T181i: another company changed this company''s account'; END IF;
    RAISE SQLSTATE 'P0181';
  EXCEPTION WHEN SQLSTATE 'P0181' THEN NULL; END;
  RAISE NOTICE 'PASS T181 an account kept in another currency is money, and its foreign balance holds only that currency';
END $$;

-- T182: transaction drafts (138). A draft is one of six kinds, its payload a JSON object of at most 256 KB, saved by
-- the person signed in; its kind, company and author stay, and each save bumps its version. Another company neither
-- sees, changes nor removes it, nor saves one into this company. The application role reads, adds, changes and removes
-- drafts, owns nothing, and nothing refers to a draft. Everything is rolled back.
DO $$ DECLARE
  d1 constant uuid := '00000000-0000-0000-0000-0000000d1821';
  d2 constant uuid := '00000000-0000-0000-0000-0000000d1822';
  a  constant uuid := '00000000-0000-0000-0000-00000000000a';
  b  constant uuid := '00000000-0000-0000-0000-00000000000b';
  f1 constant uuid := '00000000-0000-0000-0000-0000000000f1';
  f2 constant uuid := '00000000-0000-0000-0000-0000000000f2';
  bad jsonb;
  v int;
  c int;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
    INSERT INTO transaction_drafts (id, company_id, kind, payload, label, amount, currency, doc_date, created_by) VALUES
      (d1, app_company_id(), 'transfer', '{"amount": "10", "memo": "Float to the till"}', 'Float to the till', 10, 'ETB', '2027-06-30', app_user_id()),
      (d2, app_company_id(), 'journal', '{"lines": []}', NULL, NULL, NULL, NULL, app_user_id());
    SELECT lock_version INTO v FROM transaction_drafts WHERE id = d1;
    IF v <> 1 THEN RAISE EXCEPTION 'FAIL T182a: a new draft starts at version %, not 1', v; END IF;
    -- Only the six kinds.
    BEGIN
      INSERT INTO transaction_drafts (company_id, kind, payload, created_by) VALUES (app_company_id(), 'invoice', '{}', app_user_id());
      RAISE EXCEPTION 'FAIL T182b: an invoice was kept as a transaction draft';
    EXCEPTION WHEN check_violation THEN NULL; END;
    -- The payload is an object, and not too large.
    FOREACH bad IN ARRAY ARRAY['[]'::jsonb, '"text"'::jsonb, '12'::jsonb, 'null'::jsonb, jsonb_build_object('memo', repeat('x', 300000))] LOOP
      BEGIN
        INSERT INTO transaction_drafts (company_id, kind, payload, created_by) VALUES (app_company_id(), 'journal', bad, app_user_id());
        RAISE EXCEPTION 'FAIL T182c: a payload of type % and % bytes was kept', jsonb_typeof(bad), octet_length(bad::text);
      EXCEPTION WHEN check_violation THEN NULL; END;
    END LOOP;
    -- Saved by the person signed in.
    BEGIN
      INSERT INTO transaction_drafts (company_id, kind, payload, created_by) VALUES (app_company_id(), 'deposit', '{}', f2);
      RAISE EXCEPTION 'FAIL T182d: a draft was saved in someone else''s name';
    EXCEPTION WHEN check_violation THEN NULL; END;
    -- A save bumps the version, whatever is sent; kind and author stay.
    UPDATE transaction_drafts SET payload = '{"amount": "12"}', amount = 12, lock_version = 7 WHERE id = d1;
    SELECT lock_version INTO v FROM transaction_drafts WHERE id = d1;
    IF v <> 2 THEN RAISE EXCEPTION 'FAIL T182e: a saved draft is at version %, not 2', v; END IF;
    BEGIN
      UPDATE transaction_drafts SET kind = 'deposit' WHERE id = d1;
      RAISE EXCEPTION 'FAIL T182e: a transfer draft became a deposit';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE transaction_drafts SET created_by = f2 WHERE id = d1;
      RAISE EXCEPTION 'FAIL T182e: a draft changed its author';
    EXCEPTION WHEN check_violation THEN NULL; END;

    -- Another company: sees nothing, changes and removes nothing.
    PERFORM set_config('app.company_id', b::text, true), set_config('app.user_id', f2::text, true);
    SELECT count(*) INTO c FROM transaction_drafts WHERE id IN (d1, d2);
    IF c <> 0 THEN RAISE EXCEPTION 'FAIL T182f: another company sees % drafts of this one', c; END IF;
    UPDATE transaction_drafts SET label = 'Planted' WHERE id = d1;
    GET DIAGNOSTICS c = ROW_COUNT;
    IF c <> 0 THEN RAISE EXCEPTION 'FAIL T182f: another company changed this company''s draft'; END IF;
    DELETE FROM transaction_drafts WHERE id IN (d1, d2);
    GET DIAGNOSTICS c = ROW_COUNT;
    IF c <> 0 THEN RAISE EXCEPTION 'FAIL T182f: another company removed this company''s draft'; END IF;
    -- Working in company B, a member of A cannot save a draft into A.
    PERFORM set_config('app.user_id', f1::text, true);
    BEGIN
      INSERT INTO transaction_drafts (company_id, kind, payload, created_by) VALUES (a, 'journal', '{}', f1);
      RAISE EXCEPTION 'FAIL T182g: a draft was saved into a company other than the one worked in';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;

    -- Back in A: the drafts are as saved, and a draft is removed.
    PERFORM set_config('app.company_id', a::text, true);
    IF (SELECT label FROM transaction_drafts WHERE id = d1) IS DISTINCT FROM 'Float to the till' THEN
      RAISE EXCEPTION 'FAIL T182h: the draft changed while another company worked';
    END IF;
    DELETE FROM transaction_drafts WHERE id = d2;
    GET DIAGNOSTICS c = ROW_COUNT;
    IF c <> 1 THEN RAISE EXCEPTION 'FAIL T182h: a draft could not be removed'; END IF;

    -- The application role: read, add, change and remove; nothing else, and it owns nothing. Nothing refers to a draft.
    IF NOT (has_table_privilege('ledgerly_app', 'transaction_drafts', 'SELECT') AND has_table_privilege('ledgerly_app', 'transaction_drafts', 'INSERT')
            AND has_table_privilege('ledgerly_app', 'transaction_drafts', 'UPDATE') AND has_table_privilege('ledgerly_app', 'transaction_drafts', 'DELETE')) THEN
      RAISE EXCEPTION 'FAIL T182i: the application role cannot read, add, change and remove drafts';
    END IF;
    IF has_table_privilege('ledgerly_app', 'transaction_drafts', 'TRUNCATE') OR has_table_privilege('ledgerly_app', 'transaction_drafts', 'TRIGGER')
       OR has_table_privilege('ledgerly_app', 'transaction_drafts', 'REFERENCES') THEN
      RAISE EXCEPTION 'FAIL T182i: the application role has more than it needs on drafts';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_tables WHERE tablename = 'transaction_drafts' AND tableowner IN ('ledgerly_app', 'ledgerly_web')) THEN
      RAISE EXCEPTION 'FAIL T182i: the application role owns the drafts table';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE confrelid = 'transaction_drafts'::regclass) THEN
      RAISE EXCEPTION 'FAIL T182j: a table refers to drafts';
    END IF;
    RAISE SQLSTATE 'P0182';
  EXCEPTION WHEN SQLSTATE 'P0182' THEN NULL; END;
  RAISE NOTICE 'PASS T182 a transaction draft is its company''s, of six kinds, an object of at most 256 KB, and nothing refers to it';
END $$;

-- T183: settlements are dated and logged (139). An allocation counts from the later of its payment's date and its
-- invoice's date (the payment's date when the payment is recorded in the same transaction, otherwise today), never
-- earlier; a credit application the same from its credit's date. Every allocation, application, allocation removed and
-- application reversed is a row of the log, written only by the database; removed on the day the application sets, or
-- the reversal's date, or today. The log is never changed or removed, another company sees none of it, and the
-- application role only reads it and owns nothing. Company A as f1, customer c1, supplier c8. Rolled back.
DO $$ DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  b    constant uuid := '00000000-0000-0000-0000-00000000000b';
  f1   constant uuid := '00000000-0000-0000-0000-0000000000f1';
  f2   constant uuid := '00000000-0000-0000-0000-0000000000f2';
  c1   constant uuid := '00000000-0000-0000-0000-0000000000c1';
  c8   constant uuid := '00000000-0000-0000-0000-0000000000c8';
  bank constant uuid := '00000000-0000-0000-0000-000000000a10';
  inv  constant uuid := '00000000-0000-0000-0000-0000000d1831';
  cn   constant uuid := '00000000-0000-0000-0000-0000000d1832';
  bill constant uuid := '00000000-0000-0000-0000-0000000d1833';
  vc   constant uuid := '00000000-0000-0000-0000-0000000d1834';
  p1   constant uuid := '00000000-0000-0000-0000-0000000e1831';
  p2   constant uuid := '00000000-0000-0000-0000-0000000e1832';
  app  uuid;
  d    date;
  n    int;
  amt  numeric;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
    -- An invoice of 1,000.00 (1 Jul 2027), a credit note of 200.00 on it (3 Jul), a bill of 500.00 and a supplier credit of 100.00 on it.
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES
      ('00000000-0000-0000-0000-0000000f1831', a, 91831, '2027-07-01', 'ETB', 'invoice'),
      ('00000000-0000-0000-0000-0000000f1832', a, 91832, '2027-07-03', 'ETB', 'credit_note'),
      ('00000000-0000-0000-0000-0000000f1833', a, 91833, '2027-07-01', 'ETB', 'bill'),
      ('00000000-0000-0000-0000-0000000f1834', a, 91834, '2027-07-02', 'ETB', 'vendor_credit');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
      (a, '00000000-0000-0000-0000-0000000f1831', 1, '00000000-0000-0000-0000-000000000a11', 1000, 0),
      (a, '00000000-0000-0000-0000-0000000f1831', 2, '00000000-0000-0000-0000-000000000a40', 0, 1000),
      (a, '00000000-0000-0000-0000-0000000f1832', 1, '00000000-0000-0000-0000-000000000a40', 200, 0),
      (a, '00000000-0000-0000-0000-0000000f1832', 2, '00000000-0000-0000-0000-000000000a11', 0, 200),
      (a, '00000000-0000-0000-0000-0000000f1833', 1, '00000000-0000-0000-0000-000000000a40', 500, 0),
      (a, '00000000-0000-0000-0000-0000000f1833', 2, '00000000-0000-0000-0000-000000000a22', 0, 500),
      (a, '00000000-0000-0000-0000-0000000f1834', 1, '00000000-0000-0000-0000-000000000a22', 100, 0),
      (a, '00000000-0000-0000-0000-0000000f1834', 2, '00000000-0000-0000-0000-000000000a40', 0, 100);
    INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due) VALUES
      (inv, a, 'invoice', 'INV-T183', c1, '2027-07-01', 'ETB', 1000, 1000),
      (bill, a, 'bill', 'BILL-T183', c8, '2027-07-01', 'ETB', 500, 500);
    UPDATE documents SET status = 'posted', journal_entry_id = '00000000-0000-0000-0000-0000000f1831' WHERE id = inv;
    UPDATE documents SET status = 'posted', journal_entry_id = '00000000-0000-0000-0000-0000000f1833' WHERE id = bill;
    INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due, original_document_id) VALUES
      (cn, a, 'credit_note', 'CN-T183', c1, '2027-07-03', 'ETB', 200, 200, inv),
      (vc, a, 'vendor_credit', 'VC-T183', c8, '2027-07-02', 'ETB', 100, 100, bill);
    UPDATE documents SET status = 'posted', journal_entry_id = '00000000-0000-0000-0000-0000000f1832' WHERE id = cn;
    UPDATE documents SET status = 'posted', journal_entry_id = '00000000-0000-0000-0000-0000000f1834' WHERE id = vc;
    -- p1 recorded now (5 Jul 2027); p2 recorded yesterday, dated 30 Jun 2027.
    INSERT INTO payments (id, company_id, direction, contact_id, account_id, payment_date, method, currency, amount) VALUES
      (p1, a, 'in', c1, bank, '2027-07-05', 'cash', 'ETB', 600);
    INSERT INTO payments (id, company_id, direction, contact_id, account_id, payment_date, method, currency, amount, created_at) VALUES
      (p2, a, 'in', c1, bank, '2027-06-30', 'cash', 'ETB', 100, now() - interval '1 day');

    -- Never earlier than the payment's date and the invoice's.
    BEGIN
      INSERT INTO payment_allocations (company_id, payment_id, document_id, amount, applied_on) VALUES (a, p1, inv, 300, '2027-07-04');
      RAISE EXCEPTION 'FAIL T183a: a payment of 5 Jul was applied on 4 Jul';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO payment_allocations (company_id, payment_id, document_id, amount, applied_on) VALUES (a, p2, inv, 50, '2027-06-30');
      RAISE EXCEPTION 'FAIL T183a: a payment was applied before the invoice it settles was issued';
    EXCEPTION WHEN check_violation THEN NULL; END;
    -- Not given: the payment's own date when it is recorded in this transaction, otherwise today (never earlier).
    INSERT INTO payment_allocations (company_id, payment_id, document_id, amount) VALUES (a, p1, inv, 300);
    INSERT INTO payment_allocations (company_id, payment_id, document_id, amount) VALUES (a, p2, inv, 50);
    SELECT applied_on INTO d FROM payment_allocations WHERE payment_id = p1;
    IF d <> '2027-07-05' THEN RAISE EXCEPTION 'FAIL T183b: a payment recorded with its allocation was applied on %, not its own date', d; END IF;
    SELECT applied_on INTO d FROM payment_allocations WHERE payment_id = p2;
    IF d <> greatest(current_date, '2027-07-01'::date) THEN RAISE EXCEPTION 'FAIL T183b: a payment recorded earlier was applied on %, not today or the invoice date', d; END IF;
    IF (SELECT amount_due FROM documents WHERE id = inv) <> 650 THEN RAISE EXCEPTION 'FAIL T183b: the allocations did not leave 650.00 due'; END IF;

    -- Credit applications: from the credit's date when it is posted in this transaction, never earlier than either document.
    BEGIN
      INSERT INTO credit_applications (company_id, credit_note_id, invoice_id, amount, applied_on) VALUES (a, cn, inv, 200, '2027-07-02');
      RAISE EXCEPTION 'FAIL T183c: a credit note of 3 Jul was applied on 2 Jul';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO credit_applications (company_id, credit_note_id, invoice_id, amount) VALUES (a, cn, inv, 200);
    INSERT INTO credit_applications (company_id, credit_note_id, invoice_id, amount, applied_on) VALUES (a, vc, bill, 100, '2027-07-09') RETURNING id INTO app;
    IF (SELECT applied_on FROM credit_applications WHERE credit_note_id = cn) <> '2027-07-03' THEN
      RAISE EXCEPTION 'FAIL T183c: a credit note posted with its application was not applied from its own date';
    END IF;

    -- The log: a row per settlement made, as it was made.
    SELECT count(*), sum(amount) INTO n, amt FROM application_log WHERE document_id IN (inv, bill) AND event = 'applied';
    IF n <> 4 OR amt <> 650 THEN RAISE EXCEPTION 'FAIL T183d: % rows applied for % were logged, not 4 for 650.00', n, amt; END IF;
    IF NOT EXISTS (SELECT 1 FROM application_log l JOIN payment_allocations pa ON pa.id = l.allocation_id
                    WHERE l.kind = 'payment_allocation' AND pa.payment_id = p1 AND l.payment_id = p1 AND l.amount = 300 AND l.event_on = '2027-07-05' AND l.recorded_by = f1)
       OR NOT EXISTS (SELECT 1 FROM application_log WHERE application_id = app AND credit_id = vc AND document_id = bill AND amount = 100 AND event_on = '2027-07-09') THEN
      RAISE EXCEPTION 'FAIL T183d: a logged row does not say what was settled, by what, how much and when';
    END IF;
    -- Every allocation and application there is has its row (those of the tests before this one too).
    IF EXISTS (SELECT 1 FROM payment_allocations pa WHERE NOT EXISTS (SELECT 1 FROM application_log l
                WHERE l.allocation_id = pa.id AND l.event = 'applied' AND l.amount = pa.amount AND l.event_on = pa.applied_on))
       OR EXISTS (SELECT 1 FROM credit_applications ca WHERE NOT EXISTS (SELECT 1 FROM application_log l
                WHERE l.application_id = ca.id AND l.event = 'applied' AND l.amount = ca.amount AND l.event_on = ca.applied_on)) THEN
      RAISE EXCEPTION 'FAIL T183d: an allocation or application has no row in the log';
    END IF;

    -- Removed: on the day the application sets, else the payment's reversal date, else today.
    PERFORM set_config('ledgerly.removed_on', '2027-07-20', true);
    DELETE FROM payment_allocations WHERE payment_id = p1;
    PERFORM set_config('ledgerly.removed_on', '', true);
    DELETE FROM payment_allocations WHERE payment_id = p2;
    IF (SELECT amount_due FROM documents WHERE id = inv) <> 800 THEN RAISE EXCEPTION 'FAIL T183e: removing the allocations did not put 350.00 back'; END IF;
    IF NOT EXISTS (SELECT 1 FROM application_log WHERE payment_id = p1 AND event = 'removed' AND amount = -300 AND event_on = '2027-07-20')
       OR NOT EXISTS (SELECT 1 FROM application_log WHERE payment_id = p2 AND event = 'removed' AND amount = -50 AND event_on = current_date) THEN
      RAISE EXCEPTION 'FAIL T183e: an allocation removed was not logged on the right day';
    END IF;
    -- A supplier credit's application reversed (124), on the day set for it.
    PERFORM set_config('ledgerly.removed_on', '2027-07-25', true);
    INSERT INTO credit_application_reversals (company_id, application_id, reversed_by) VALUES (a, app, f1);
    PERFORM set_config('ledgerly.removed_on', '', true);
    IF NOT EXISTS (SELECT 1 FROM application_log WHERE application_id = app AND event = 'removed' AND amount = -100 AND event_on = '2027-07-25' AND recorded_by = f1) THEN
      RAISE EXCEPTION 'FAIL T183f: a credit application reversed was not logged';
    END IF;

    -- The log is history: the application neither writes, changes nor removes it.
    BEGIN
      INSERT INTO application_log (company_id, kind, event, allocation_id, payment_id, document_id, amount, event_on)
        VALUES (a, 'payment_allocation', 'applied', gen_random_uuid(), p1, inv, 1, '2027-07-05');
      RAISE EXCEPTION 'FAIL T183g: the application wrote the log itself';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      UPDATE application_log SET amount = 1 WHERE document_id = inv;
      RAISE EXCEPTION 'FAIL T183g: the log was changed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      DELETE FROM application_log WHERE document_id = inv;
      RAISE EXCEPTION 'FAIL T183g: the log was removed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;

    -- Another company sees none of it.
    PERFORM set_config('app.company_id', b::text, true), set_config('app.user_id', f2::text, true);
    SELECT count(*) INTO n FROM application_log WHERE document_id IN (inv, bill) OR company_id = a;
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL T183h: another company sees % rows of this company''s log', n; END IF;
    PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);

    -- The application role reads the log and nothing more, and owns nothing.
    IF NOT has_table_privilege('ledgerly_app', 'application_log', 'SELECT') THEN
      RAISE EXCEPTION 'FAIL T183i: the application role cannot read the log';
    END IF;
    IF has_table_privilege('ledgerly_app', 'application_log', 'INSERT') OR has_table_privilege('ledgerly_app', 'application_log', 'UPDATE')
       OR has_table_privilege('ledgerly_app', 'application_log', 'DELETE') OR has_table_privilege('ledgerly_app', 'application_log', 'TRUNCATE')
       OR has_table_privilege('ledgerly_app', 'application_log', 'TRIGGER') OR has_table_privilege('ledgerly_app', 'application_log', 'REFERENCES') THEN
      RAISE EXCEPTION 'FAIL T183i: the application role may do more than read the log';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_tables WHERE tablename = 'application_log' AND tableowner IN ('ledgerly_app', 'ledgerly_web')) THEN
      RAISE EXCEPTION 'FAIL T183i: the application role owns the log';
    END IF;
    IF has_table_privilege('ledgerly_app', 'payment_allocations', 'UPDATE') OR has_table_privilege('ledgerly_app', 'credit_applications', 'UPDATE') THEN
      RAISE EXCEPTION 'FAIL T183i: the application role may change a settlement''s date';
    END IF;
    RAISE SQLSTATE 'P0183';
  EXCEPTION WHEN SQLSTATE 'P0183' THEN NULL; END;
  RAISE NOTICE 'PASS T183 settlements are dated and logged by the database, never earlier than their documents, and the log is read-only history';
END $$;
-- T183j: not even the owner writes the log directly, changes it or empties it.
RESET ROLE;
DO $$ BEGIN
  BEGIN
    INSERT INTO application_log (company_id, kind, event, allocation_id, payment_id, document_id, amount, event_on)
      VALUES ('00000000-0000-0000-0000-00000000000a', 'payment_allocation', 'applied', gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 1, '2027-07-05');
    RAISE EXCEPTION 'FAIL T183j: the log was written outside the database''s own triggers';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE application_log SET amount = amount;
    IF FOUND THEN RAISE EXCEPTION 'FAIL T183j: the owner changed the log'; END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    TRUNCATE application_log;
    RAISE EXCEPTION 'FAIL T183j: the log was emptied';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T183j the log is written only by the database''s triggers, even for the owner';
END $$;
SET ROLE ledgerly_web;

-- T184: a manual journal's line on accounts receivable or payable (140). Without a name it is refused; with a name of
-- the wrong kind, an inactive one or another company's too; every other kept account stays closed. With the right name
-- the line is its customer's or supplier's open item: at commit a line without its item is refused, an item says exactly
-- what its line says (one per line), only what is open, the due date and the closing ever change, and it is never
-- removed. A reversal's lines make no item: the item closes on the reversal's date, only then, only while nothing of it
-- is applied, and a reversed journal leaves none open. Another company sees none; the application role adds and moves
-- only those columns and owns nothing. Company A as f1, customer c1, supplier c8, receivable a11, sales a40. Rolled back.
DO $$ DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  b    constant uuid := '00000000-0000-0000-0000-00000000000b';
  f1   constant uuid := '00000000-0000-0000-0000-0000000000f1';
  f2   constant uuid := '00000000-0000-0000-0000-0000000000f2';
  c1   constant uuid := '00000000-0000-0000-0000-0000000000c1';
  c8   constant uuid := '00000000-0000-0000-0000-0000000000c8';
  ar   constant uuid := '00000000-0000-0000-0000-000000000a11';
  sal  constant uuid := '00000000-0000-0000-0000-000000000a40';
  ap   constant uuid := '00000000-0000-0000-0000-000000184a01';
  inv  constant uuid := '00000000-0000-0000-0000-000000184a02';
  re   constant uuid := '00000000-0000-0000-0000-000000184a03';
  knd  constant uuid := '00000000-0000-0000-0000-000000184a04';
  gone constant uuid := '00000000-0000-0000-0000-000000184c01';
  bsup constant uuid := '00000000-0000-0000-0000-000000184c02';
  j0   constant uuid := '00000000-0000-0000-0000-000000184e00';
  j1   constant uuid := '00000000-0000-0000-0000-000000184e01';
  j2   constant uuid := '00000000-0000-0000-0000-000000184e02';
  j3   constant uuid := '00000000-0000-0000-0000-000000184e03';
  j4   constant uuid := '00000000-0000-0000-0000-000000184e04';
  r1   constant uuid := '00000000-0000-0000-0000-000000184e05';
  l1   constant uuid := '00000000-0000-0000-0000-000000184f01';
  l1b  constant uuid := '00000000-0000-0000-0000-000000184f02';
  l2   constant uuid := '00000000-0000-0000-0000-000000184f03';
  l3   constant uuid := '00000000-0000-0000-0000-000000184f04';
  l4   constant uuid := '00000000-0000-0000-0000-000000184f05';
  acc  uuid;
  who  uuid;
  n    int;
BEGIN
  BEGIN
    -- A supplier of company B, then company A's payable, three kept accounts and a supplier no longer active.
    PERFORM set_config('app.company_id', b::text, true), set_config('app.user_id', f2::text, true);
    INSERT INTO contacts (id, company_id, name, is_vendor) VALUES (bsup, b, 'T184 supplier of B', true);
    PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
    INSERT INTO accounts (id, company_id, code, name, type, subtype, system_key) VALUES
      (ap, a, 'T184AP', 'Accounts payable T184', 'liability', 'payable', 'accounts_payable'),
      (inv, a, 'T184IN', 'Stock T184', 'asset', 'inventory', NULL),
      (re, a, 'T184RE', 'Retained earnings T184', 'equity', NULL, 'retained_earnings'),
      (knd, a, 'T184RC', 'Other receivables T184', 'asset', 'receivable', NULL);
    INSERT INTO contacts (id, company_id, name, is_vendor, is_active) VALUES (gone, a, 'T184 old supplier', true, false);

    -- a: a line on a control account names someone.
    FOREACH acc IN ARRAY ARRAY[ap, ar] LOOP
      BEGIN
        INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (j0, a, 91840, '2027-07-10', 'ETB', 'manual');
        INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
          (a, j0, 1, acc, 100, 0, 100), (a, j0, 2, sal, 0, 100, -100);
        RAISE EXCEPTION 'FAIL T184a: a manual journal line on a control account named no one';
      EXCEPTION WHEN check_violation THEN NULL; END;
    END LOOP;
    -- b: the right kind of name, active, of this company: a customer on the payable, a supplier on the receivable, a
    -- supplier no longer active and another company's supplier are all refused.
    FOR acc, who IN SELECT * FROM (VALUES (ap, c1), (ar, c8), (ap, gone), (ap, bsup)) v LOOP
      BEGIN
        INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (j0, a, 91840, '2027-07-10', 'ETB', 'manual');
        INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, contact_id) VALUES
          (a, j0, 1, acc, 100, 0, 100, who), (a, j0, 2, sal, 0, 100, -100, NULL);
        RAISE EXCEPTION 'FAIL T184b: a line on a control account named % (wrong kind, inactive or another company''s)', who;
      EXCEPTION WHEN check_violation THEN NULL; END;
    END LOOP;
    -- c: every other kept account stays closed, with a name or without.
    FOREACH acc IN ARRAY ARRAY[inv, re, knd] LOOP
      BEGIN
        INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (j0, a, 91840, '2027-07-10', 'ETB', 'manual');
        INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, contact_id) VALUES
          (a, j0, 1, acc, 100, 0, 100, c1), (a, j0, 2, sal, 0, 100, -100, NULL);
        RAISE EXCEPTION 'FAIL T184c: a manual journal posted to kept account %', acc;
      EXCEPTION WHEN check_violation THEN NULL; END;
    END LOOP;

    -- d: with its supplier the line is taken, but not without its open item by commit.
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (j0, a, 91840, '2027-07-10', 'ETB', 'manual');
      INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, contact_id) VALUES
        (a, j0, 1, ap, 100, 0, 100, c8), (a, j0, 2, sal, 0, 100, -100, NULL);
      SET CONSTRAINTS ALL IMMEDIATE;
      RAISE EXCEPTION 'FAIL T184d: a manual line on the payable was kept without its open item';
    EXCEPTION WHEN check_violation THEN NULL; END;
    SET CONSTRAINTS ALL DEFERRED;

    -- j1: paid supplier c8 1,000.00 by journal on 10 Jul 2027 (Dr payable, Cr sales as the other side here).
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (j1, a, 91841, '2027-07-10', 'ETB', 'manual');
    INSERT INTO journal_lines (id, company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, contact_id) VALUES
      (l1, a, j1, 1, ap, 1000, 0, 1000, c8), (l1b, a, j1, 2, sal, 0, 1000, -1000, NULL);
    -- An invoice's entry on the receivable, to try an item on (j4).
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (j4, a, 91844, '2027-07-10', 'ETB', 'invoice');
    INSERT INTO journal_lines (id, company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, contact_id) VALUES
      (l4, a, j4, 1, ar, 70, 0, 70, c1), (gen_random_uuid(), a, j4, 2, sal, 0, 70, -70, NULL);

    -- e: an item says exactly what its line says, and starts open for its whole amount.
    BEGIN
      INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date)
        VALUES (a, j1, l1, c8, ap, 'payable', 'credit', 'ETB', 1, 999, 1000, 999, '2027-07-10');
      RAISE EXCEPTION 'FAIL T184e: an open item was kept for another amount than its line';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date)
        VALUES (a, j1, l1, c8, ap, 'payable', 'owed', 'ETB', 1, 1000, 1000, 1000, '2027-07-10');
      RAISE EXCEPTION 'FAIL T184e: a debit on the payable was kept as owed to the supplier';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date)
        VALUES (a, j1, l1, '00000000-0000-0000-0000-0000000000c7', ap, 'payable', 'credit', 'ETB', 1, 1000, 1000, 1000, '2027-07-10');
      RAISE EXCEPTION 'FAIL T184e: an open item was kept for another supplier than its line names';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date)
        VALUES (a, j1, l1, c8, ap, 'payable', 'credit', 'ETB', 1, 1000, 1000, 1000, '2027-07-11');
      RAISE EXCEPTION 'FAIL T184e: an open item was dated another day than its journal';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date)
        VALUES (a, j1, l1, c8, ap, 'payable', 'credit', 'ETB', 1, 1000, 1000, 400, '2027-07-10');
      RAISE EXCEPTION 'FAIL T184e: an open item started partly applied';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date)
        VALUES (a, j1, l1b, c8, sal, 'payable', 'credit', 'ETB', 1, 1000, 1000, 1000, '2027-07-10');
      RAISE EXCEPTION 'FAIL T184e: an open item was kept for a line that is not on a control account';
    EXCEPTION WHEN check_violation OR not_null_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date)
        VALUES (a, j4, l1, c8, ap, 'payable', 'credit', 'ETB', 1, 1000, 1000, 1000, '2027-07-10');
      RAISE EXCEPTION 'FAIL T184e: an open item was kept under another journal than its line''s';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date)
        VALUES (a, j4, l4, c1, ar, 'receivable', 'owed', 'ETB', 1, 70, 70, 70, '2027-07-10');
      RAISE EXCEPTION 'FAIL T184e: an invoice''s line was given an open item of a journal';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date, created_by)
      VALUES (a, j1, l1, c8, ap, 'payable', 'credit', 'ETB', 1, 1000, 1000, 1000, '2027-07-10', f1);
    BEGIN
      INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date)
        VALUES (a, j1, l1, c8, ap, 'payable', 'credit', 'ETB', 1, 1000, 1000, 1000, '2027-07-10');
      RAISE EXCEPTION 'FAIL T184e: one line was given two open items';
    EXCEPTION WHEN unique_violation THEN NULL; END;

    -- f: a customer's debit on the receivable is owed, with a due date on or after its own; a dollar journal's item is in dollars.
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (j2, a, 91842, '2027-07-12', 'ETB', 'manual');
    INSERT INTO journal_lines (id, company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, contact_id) VALUES
      (l2, a, j2, 1, ar, 500, 0, 500, c1), (gen_random_uuid(), a, j2, 2, sal, 0, 500, -500, NULL);
    BEGIN
      INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date, due_date)
        VALUES (a, j2, l2, c1, ar, 'receivable', 'owed', 'ETB', 1, 500, 500, 500, '2027-07-12', '2027-07-11');
      RAISE EXCEPTION 'FAIL T184f: an open item fell due before its own date';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date, due_date)
      VALUES (a, j2, l2, c1, ar, 'receivable', 'owed', 'ETB', 1, 500, 500, 500, '2027-07-12', '2027-08-11');
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, fx_rate, source_type) VALUES (j3, a, 91843, '2027-07-13', 'USD', 150, 'manual');
    INSERT INTO journal_lines (id, company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, contact_id) VALUES
      (l3, a, j3, 1, sal, 15000, 0, 100, NULL), (gen_random_uuid(), a, j3, 2, ar, 0, 15000, -100, c1);
    SELECT id INTO acc FROM journal_lines WHERE company_id = a AND journal_entry_id = j3 AND line_no = 2;
    BEGIN
      INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date)
        VALUES (a, j3, acc, c1, ar, 'receivable', 'credit', 'ETB', 1, 15000, 15000, 15000, '2027-07-13');
      RAISE EXCEPTION 'FAIL T184f: a dollar journal''s open item was kept in the company''s currency';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date)
      VALUES (a, j3, acc, c1, ar, 'receivable', 'credit', 'USD', 150, 100, 15000, 100, '2027-07-13');
    -- Every manual line on a control account has its item now: the commit checks pass.
    SET CONSTRAINTS ALL IMMEDIATE;
    SET CONSTRAINTS ALL DEFERRED;

    -- g: only what is open, the due date and the closing change; nothing is removed.
    BEGIN
      UPDATE journal_open_items SET amount = 1 WHERE journal_line_id = l1;
      RAISE EXCEPTION 'FAIL T184g: an open item''s amount was changed';
    EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;
    BEGIN
      UPDATE journal_open_items SET contact_id = '00000000-0000-0000-0000-0000000000c7' WHERE journal_line_id = l1;
      RAISE EXCEPTION 'FAIL T184g: an open item was moved to another supplier';
    EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;
    BEGIN
      DELETE FROM journal_open_items WHERE journal_line_id = l1;
      RAISE EXCEPTION 'FAIL T184g: an open item was removed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      UPDATE journal_open_items SET amount_open = 1000.01 WHERE journal_line_id = l1;
      RAISE EXCEPTION 'FAIL T184g: more was open than the item''s amount';
    EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;
    UPDATE journal_open_items SET due_date = '2027-08-31' WHERE journal_line_id = l2;

    -- h: closing. Not without a reversal of its journal; not while part of it is applied; not on another day than the
    -- reversal's; and a reversed journal leaves no item open by commit.
    BEGIN
      UPDATE journal_open_items SET status = 'closed', closed_on = '2027-07-20' WHERE journal_line_id = l1;
      RAISE EXCEPTION 'FAIL T184h: an open item was closed though its journal stands';
    EXCEPTION WHEN check_violation THEN NULL; END;
    -- The reversal of j1 on 20 Jul: its mirrored line on the payable is no manual journal's, so it needs no item.
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES (r1, a, 91845, '2027-07-20', 'ETB', 'reversal', j1);
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, contact_id) VALUES
      (a, r1, 1, ap, 0, 1000, -1000, c8), (a, r1, 2, sal, 1000, 0, 1000, NULL);
    BEGIN
      UPDATE journal_entries SET status = 'reversed' WHERE company_id = a AND id = j1;
      SET CONSTRAINTS ALL IMMEDIATE;
      RAISE EXCEPTION 'FAIL T184h: a reversed journal kept an open item';
    EXCEPTION WHEN check_violation THEN NULL; END;
    SET CONSTRAINTS ALL DEFERRED;
    -- What is open moves only as the item is applied (141): the application never writes it (not while part of it is
    -- applied: T185).
    BEGIN
      UPDATE journal_open_items SET amount_open = 600 WHERE journal_line_id = l1;
      RAISE EXCEPTION 'FAIL T184h: the application moved what is open on an item by hand';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      UPDATE journal_open_items SET status = 'closed', closed_on = '2027-07-21' WHERE journal_line_id = l1;
      RAISE EXCEPTION 'FAIL T184h: an open item was closed on another day than its journal''s reversal';
    EXCEPTION WHEN check_violation THEN NULL; END;
    UPDATE journal_entries SET status = 'reversed' WHERE company_id = a AND id = j1;
    UPDATE journal_open_items SET status = 'closed', closed_on = '2027-07-20' WHERE journal_line_id = l1;
    SET CONSTRAINTS ALL IMMEDIATE;
    SET CONSTRAINTS ALL DEFERRED;
    IF (SELECT amount_open FROM journal_open_items WHERE journal_line_id = l1) <> 0 THEN RAISE EXCEPTION 'FAIL T184h: a closed item kept an amount open'; END IF;
    IF (SELECT count(*) FROM journal_open_items WHERE journal_entry_id = r1) <> 0 THEN RAISE EXCEPTION 'FAIL T184h: a reversal made an open item'; END IF;
    -- Closed, it never changes again.
    BEGIN
      UPDATE journal_open_items SET due_date = '2027-09-30' WHERE journal_line_id = l1;
      RAISE EXCEPTION 'FAIL T184h: a closed item was changed';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE journal_open_items SET status = 'open', closed_on = NULL WHERE journal_line_id = l1;
      RAISE EXCEPTION 'FAIL T184h: a closed item was opened again';
    EXCEPTION WHEN check_violation THEN NULL; END;
    -- No item for a journal already reversed.
    BEGIN
      INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date)
        VALUES (a, j1, l1b, c8, ap, 'payable', 'credit', 'ETB', 1, 1000, 1000, 1000, '2027-07-10');
      RAISE EXCEPTION 'FAIL T184h: a reversed journal was given an open item';
    EXCEPTION WHEN check_violation THEN NULL; END;

    -- i: another company sees none of it, and adds none to this company's lines.
    PERFORM set_config('app.company_id', b::text, true), set_config('app.user_id', f2::text, true);
    SELECT count(*) INTO n FROM journal_open_items WHERE company_id = a OR journal_entry_id IN (j1, j2, j3);
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL T184i: another company sees % of this company''s open items', n; END IF;
    BEGIN
      INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date)
        VALUES (a, j2, l2, c1, ar, 'receivable', 'owed', 'ETB', 1, 500, 500, 500, '2027-07-12');
      RAISE EXCEPTION 'FAIL T184i: another company wrote an open item into this company';
    EXCEPTION WHEN insufficient_privilege OR check_violation OR unique_violation THEN NULL; END;
    UPDATE journal_open_items SET due_date = NULL WHERE journal_line_id = l2;
    IF FOUND THEN RAISE EXCEPTION 'FAIL T184i: another company changed this company''s open item'; END IF;
    PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
    IF (SELECT due_date FROM journal_open_items WHERE journal_line_id = l2) <> '2027-08-31' THEN RAISE EXCEPTION 'FAIL T184i: the open item''s due date did not stay'; END IF;

    -- j: the application role adds an item and moves only the due date and the closing (what is open: 141); it owns nothing.
    IF NOT (has_table_privilege('ledgerly_app', 'journal_open_items', 'SELECT') AND has_table_privilege('ledgerly_app', 'journal_open_items', 'INSERT')
            AND has_column_privilege('ledgerly_app', 'journal_open_items', 'status', 'UPDATE')
            AND has_column_privilege('ledgerly_app', 'journal_open_items', 'closed_on', 'UPDATE') AND has_column_privilege('ledgerly_app', 'journal_open_items', 'due_date', 'UPDATE')) THEN
      RAISE EXCEPTION 'FAIL T184j: the application role cannot keep open items';
    END IF;
    IF has_table_privilege('ledgerly_app', 'journal_open_items', 'UPDATE') OR has_table_privilege('ledgerly_app', 'journal_open_items', 'DELETE')
       OR has_table_privilege('ledgerly_app', 'journal_open_items', 'TRUNCATE') OR has_table_privilege('ledgerly_app', 'journal_open_items', 'TRIGGER')
       OR has_table_privilege('ledgerly_app', 'journal_open_items', 'REFERENCES')
       OR has_column_privilege('ledgerly_app', 'journal_open_items', 'amount', 'UPDATE') OR has_column_privilege('ledgerly_app', 'journal_open_items', 'amount_open', 'UPDATE')
       OR has_column_privilege('ledgerly_app', 'journal_open_items', 'contact_id', 'UPDATE')
       OR has_column_privilege('ledgerly_app', 'journal_open_items', 'journal_line_id', 'UPDATE') OR has_column_privilege('ledgerly_app', 'journal_open_items', 'company_id', 'UPDATE') THEN
      RAISE EXCEPTION 'FAIL T184j: the application role may do more to open items than add them and move what is open';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_tables WHERE tablename = 'journal_open_items' AND tableowner IN ('ledgerly_app', 'ledgerly_web')) THEN
      RAISE EXCEPTION 'FAIL T184j: the application role owns the open items';
    END IF;
    RAISE SQLSTATE 'P0184';
  EXCEPTION WHEN SQLSTATE 'P0184' THEN NULL; END;
  RAISE NOTICE 'PASS T184 a manual journal line on a control account names its customer or supplier and is their open item, closed only by its journal''s reversal';
END $$;
-- T184k: not even the owner removes or empties the open items.
RESET ROLE;
DO $$ BEGIN
  BEGIN
    TRUNCATE journal_open_items;
    RAISE EXCEPTION 'FAIL T184k: the open items were emptied';
  EXCEPTION WHEN insufficient_privilege OR feature_not_supported THEN NULL;   -- 141: applications refer to them
  END;
  RAISE NOTICE 'PASS T184k the open items of journals are never emptied, even by the owner';
END $$;
SET ROLE ledgerly_web;

-- T185: open items of journals applied, and one settlement un-applied (141). An application joins one credit (a
-- journal's credit item, a payment, a credit note or supplier credit) to one thing owed (an invoice or bill, or a
-- journal's owed item) of the same company, name, side and currency, both open, never for more than either has open,
-- never before the later of their dates and never inside closed books; both sides move with it, and what a payment has
-- not used counts what it paid of items. It is never removed or changed: un-applied once, on a day, both sides get
-- their amounts back and the pair can be applied again. What is open on an item moves no other way, an item partly
-- applied is not closed, and a payment paying an item is not reversed. Each step is a row of the log. One credit
-- application (a credit note's or a supplier credit's) is reversed on its own while both documents stand, and the
-- same pair applies again. Another company sees and does none of it; the application role adds and un-applies, and
-- owns nothing. Company A as f1, customer c1, supplier c8. Rolled back.
DO $$ DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  b    constant uuid := '00000000-0000-0000-0000-00000000000b';
  f1   constant uuid := '00000000-0000-0000-0000-0000000000f1';
  f2   constant uuid := '00000000-0000-0000-0000-0000000000f2';
  c1   constant uuid := '00000000-0000-0000-0000-0000000000c1';
  c8   constant uuid := '00000000-0000-0000-0000-0000000000c8';
  bank constant uuid := '00000000-0000-0000-0000-000000000a10';
  ar   constant uuid := '00000000-0000-0000-0000-000000000a11';
  sal  constant uuid := '00000000-0000-0000-0000-000000000a40';
  vat  constant uuid := '00000000-0000-0000-0000-000000000a22';
  ap   constant uuid := '00000000-0000-0000-0000-000000185a01';
  c2   constant uuid := '00000000-0000-0000-0000-000000185c01';
  bill constant uuid := '00000000-0000-0000-0000-000000185d01';
  inv  constant uuid := '00000000-0000-0000-0000-000000185d02';
  cn   constant uuid := '00000000-0000-0000-0000-000000185d03';
  vc   constant uuid := '00000000-0000-0000-0000-000000185d04';
  p1   constant uuid := '00000000-0000-0000-0000-000000185b01';
  e1   constant uuid := '00000000-0000-0000-0000-000000185e11';
  e2   constant uuid := '00000000-0000-0000-0000-000000185e12';
  e3   constant uuid := '00000000-0000-0000-0000-000000185e13';
  e4   constant uuid := '00000000-0000-0000-0000-000000185e14';
  jc   constant uuid := '00000000-0000-0000-0000-000000185e01';
  jo   constant uuid := '00000000-0000-0000-0000-000000185e02';
  jr   constant uuid := '00000000-0000-0000-0000-000000185e03';
  ju   constant uuid := '00000000-0000-0000-0000-000000185e04';
  j2   constant uuid := '00000000-0000-0000-0000-000000185e05';
  jp   constant uuid := '00000000-0000-0000-0000-000000185e06';
  rv   constant uuid := '00000000-0000-0000-0000-000000185e07';
  lc   constant uuid := '00000000-0000-0000-0000-000000185f01';
  lo   constant uuid := '00000000-0000-0000-0000-000000185f02';
  lr   constant uuid := '00000000-0000-0000-0000-000000185f03';
  lu   constant uuid := '00000000-0000-0000-0000-000000185f04';
  l2   constant uuid := '00000000-0000-0000-0000-000000185f05';
  lp   constant uuid := '00000000-0000-0000-0000-000000185f06';
  ic   uuid;   -- a credit on the payable: supplier c8 paid 1,000.00 by journal
  io   uuid;   -- owed on the receivable: customer c1 charged 500.00 by journal
  ir   uuid;   -- a credit on the receivable: 300.00 taken off customer c1 by journal
  iu   uuid;   -- a credit on the receivable in dollars
  i2   uuid;   -- a credit on the receivable of another customer
  ip   uuid;   -- owed on the payable: supplier c8 owed 400.00 by journal
  x1   uuid;
  x2   uuid;
  x3   uuid;
  x4   uuid;
  app  uuid;
  n    int;
  amt  numeric;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
    INSERT INTO accounts (id, company_id, code, name, type, subtype, system_key) VALUES (ap, a, 'T185AP', 'Accounts payable T185', 'liability', 'payable', 'accounts_payable');
    INSERT INTO contacts (id, company_id, name, is_customer) VALUES (c2, a, 'T185 other customer', true);
    -- A bill of 2,000.00 and a supplier credit of 100.00 on it; an invoice of 800.00 and a credit note of 200.00 on it.
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES
      (e1, a, 91851, '2027-07-01', 'ETB', 'bill'), (e2, a, 91852, '2027-07-01', 'ETB', 'invoice'),
      (e3, a, 91853, '2027-07-03', 'ETB', 'credit_note'), (e4, a, 91854, '2027-07-02', 'ETB', 'vendor_credit');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
      (a, e1, 1, sal, 2000, 0), (a, e1, 2, vat, 0, 2000),
      (a, e2, 1, ar, 800, 0), (a, e2, 2, sal, 0, 800),
      (a, e3, 1, sal, 200, 0), (a, e3, 2, ar, 0, 200),
      (a, e4, 1, vat, 100, 0), (a, e4, 2, sal, 0, 100);
    INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due) VALUES
      (bill, a, 'bill', 'BILL-T185', c8, '2027-07-01', 'ETB', 2000, 2000),
      (inv, a, 'invoice', 'INV-T185', c1, '2027-07-01', 'ETB', 800, 800);
    UPDATE documents SET status = 'posted', journal_entry_id = e1 WHERE id = bill;
    UPDATE documents SET status = 'posted', journal_entry_id = e2 WHERE id = inv;
    INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due, original_document_id) VALUES
      (cn, a, 'credit_note', 'CN-T185', c1, '2027-07-03', 'ETB', 200, 200, inv),
      (vc, a, 'vendor_credit', 'VC-T185', c8, '2027-07-02', 'ETB', 100, 100, bill);
    UPDATE documents SET status = 'posted', journal_entry_id = e3 WHERE id = cn;
    UPDATE documents SET status = 'posted', journal_entry_id = e4 WHERE id = vc;
    INSERT INTO payments (id, company_id, direction, contact_id, account_id, payment_date, method, currency, amount) VALUES
      (p1, a, 'in', c1, bank, '2027-07-05', 'cash', 'ETB', 600);
    -- The journals of 10 Jul 2027 and their open items.
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES
      (jc, a, 91855, '2027-07-10', 'ETB', 'manual'), (jo, a, 91856, '2027-07-10', 'ETB', 'manual'), (jr, a, 91857, '2027-07-10', 'ETB', 'manual'),
      (j2, a, 91859, '2027-07-10', 'ETB', 'manual'), (jp, a, 91860, '2027-07-10', 'ETB', 'manual');
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, fx_rate, source_type) VALUES (ju, a, 91858, '2027-07-10', 'USD', 150, 'manual');
    INSERT INTO journal_lines (id, company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, contact_id) VALUES
      (lc, a, jc, 1, ap, 1000, 0, 1000, c8), (gen_random_uuid(), a, jc, 2, sal, 0, 1000, -1000, NULL),
      (lo, a, jo, 1, ar, 500, 0, 500, c1), (gen_random_uuid(), a, jo, 2, sal, 0, 500, -500, NULL),
      (gen_random_uuid(), a, jr, 1, sal, 300, 0, 300, NULL), (lr, a, jr, 2, ar, 0, 300, -300, c1),
      (gen_random_uuid(), a, ju, 1, sal, 15000, 0, 100, NULL), (lu, a, ju, 2, ar, 0, 15000, -100, c1),
      (gen_random_uuid(), a, j2, 1, sal, 50, 0, 50, NULL), (l2, a, j2, 2, ar, 0, 50, -50, c2),
      (gen_random_uuid(), a, jp, 1, sal, 400, 0, 400, NULL), (lp, a, jp, 2, ap, 0, 400, -400, c8);
    INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date)
      VALUES (a, jc, lc, c8, ap, 'payable', 'credit', 'ETB', 1, 1000, 1000, 1000, '2027-07-10') RETURNING id INTO ic;
    INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date)
      VALUES (a, jo, lo, c1, ar, 'receivable', 'owed', 'ETB', 1, 500, 500, 500, '2027-07-10') RETURNING id INTO io;
    INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date)
      VALUES (a, jr, lr, c1, ar, 'receivable', 'credit', 'ETB', 1, 300, 300, 300, '2027-07-10') RETURNING id INTO ir;
    INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date)
      VALUES (a, ju, lu, c1, ar, 'receivable', 'credit', 'USD', 150, 100, 15000, 100, '2027-07-10') RETURNING id INTO iu;
    INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date)
      VALUES (a, j2, l2, c2, ar, 'receivable', 'credit', 'ETB', 1, 50, 50, 50, '2027-07-10') RETURNING id INTO i2;
    INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date)
      VALUES (a, jp, lp, c8, ap, 'payable', 'owed', 'ETB', 1, 400, 400, 400, '2027-07-10') RETURNING id INTO ip;
    SET CONSTRAINTS ALL IMMEDIATE;
    SET CONSTRAINTS ALL DEFERRED;

    -- a: one credit to one thing owed; an invoice or bill only with a journal's item.
    BEGIN
      INSERT INTO open_item_applications (company_id, document_id, amount, applied_on) VALUES (a, bill, 10, '2027-07-12');
      RAISE EXCEPTION 'FAIL T185a: an application was kept with no credit';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO open_item_applications (company_id, credit_item_id, payment_id, owed_item_id, amount, applied_on) VALUES (a, ir, p1, io, 10, '2027-07-12');
      RAISE EXCEPTION 'FAIL T185a: an application was kept with two credits';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO open_item_applications (company_id, credit_item_id, document_id, owed_item_id, amount, applied_on) VALUES (a, ir, inv, io, 10, '2027-07-12');
      RAISE EXCEPTION 'FAIL T185a: an application was kept settling two things';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO open_item_applications (company_id, payment_id, document_id, amount, applied_on) VALUES (a, p1, inv, 10, '2027-07-12');
      RAISE EXCEPTION 'FAIL T185a: a payment was applied to an invoice here, not as an allocation';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO open_item_applications (company_id, credit_item_id, document_id, amount, applied_on) VALUES (a, ic, bill, 0, '2027-07-12');
      RAISE EXCEPTION 'FAIL T185a: nothing was applied';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO open_item_applications (company_id, credit_item_id, owed_item_id, amount, applied_on) VALUES (a, io, io, 10, '2027-07-12');
      RAISE EXCEPTION 'FAIL T185a: an owed item was applied as a credit';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO open_item_applications (company_id, credit_item_id, owed_item_id, amount, applied_on) VALUES (a, ir, ir, 10, '2027-07-12');
      RAISE EXCEPTION 'FAIL T185a: a credit was settled as if owed';
    EXCEPTION WHEN check_violation THEN NULL; END;

    -- b: never more than either side has open; the same name, side and currency; never before both dates.
    BEGIN
      INSERT INTO open_item_applications (company_id, credit_item_id, document_id, amount, applied_on) VALUES (a, ic, bill, 1000.01, '2027-07-12');
      RAISE EXCEPTION 'FAIL T185b: more was applied than the credit has open';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO open_item_applications (company_id, payment_id, owed_item_id, amount, applied_on) VALUES (a, p1, io, 500.01, '2027-07-12');
      RAISE EXCEPTION 'FAIL T185b: more was applied than the item still owes';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO open_item_applications (company_id, credit_item_id, document_id, amount, applied_on) VALUES (a, i2, inv, 50, '2027-07-12');
      RAISE EXCEPTION 'FAIL T185b: another customer''s credit settled this customer''s invoice';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO open_item_applications (company_id, credit_item_id, document_id, amount, applied_on) VALUES (a, ir, bill, 100, '2027-07-12');
      RAISE EXCEPTION 'FAIL T185b: a credit on the receivable settled a bill';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO open_item_applications (company_id, credit_item_id, owed_item_id, amount, applied_on) VALUES (a, ic, io, 100, '2027-07-12');
      RAISE EXCEPTION 'FAIL T185b: a credit on the payable settled an item on the receivable';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO open_item_applications (company_id, payment_id, owed_item_id, amount, applied_on) VALUES (a, p1, ip, 100, '2027-07-12');
      RAISE EXCEPTION 'FAIL T185b: a payment received paid an item on the payable';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO open_item_applications (company_id, credit_item_id, document_id, amount, applied_on) VALUES (a, iu, inv, 100, '2027-07-12');
      RAISE EXCEPTION 'FAIL T185b: a credit in dollars settled an invoice in birr';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO open_item_applications (company_id, credit_item_id, document_id, amount, applied_on) VALUES (a, ic, bill, 100, '2027-07-09');
      RAISE EXCEPTION 'FAIL T185b: a credit of 10 Jul was applied on 9 Jul';
    EXCEPTION WHEN check_violation THEN NULL; END;

    -- c: a credit item to a bill (the supplier paid by journal). Both move, the bill is part paid, and it is logged.
    INSERT INTO open_item_applications (company_id, credit_item_id, document_id, amount, applied_on) VALUES (a, ic, bill, 1000, '2027-07-12') RETURNING id INTO x1;
    IF (SELECT (amount_due, status) FROM documents WHERE id = bill) <> (1000.00::numeric(20,2), 'part_paid'::text)
       OR (SELECT (amount_open, status) FROM journal_open_items WHERE id = ic) <> (0.00::numeric(20,2), 'open'::text) THEN
      RAISE EXCEPTION 'FAIL T185c: applying 1,000.00 of a credit to a bill of 2,000.00 did not leave 1,000.00 due and nothing open';
    END IF;
    IF (SELECT created_by FROM open_item_applications WHERE id = x1) IS DISTINCT FROM f1 THEN RAISE EXCEPTION 'FAIL T185c: the application does not say who made it'; END IF;
    IF NOT EXISTS (SELECT 1 FROM application_log WHERE kind = 'item_application' AND event = 'applied' AND item_application_id = x1 AND credit_item_id = ic
                      AND document_id = bill AND owed_item_id IS NULL AND payment_id IS NULL AND amount = 1000 AND event_on = '2027-07-12' AND recorded_by = f1) THEN
      RAISE EXCEPTION 'FAIL T185c: the application was not logged as it was made';
    END IF;
    BEGIN
      INSERT INTO open_item_applications (company_id, credit_item_id, document_id, amount, applied_on) VALUES (a, ic, bill, 0.01, '2027-07-12');
      RAISE EXCEPTION 'FAIL T185c: a credit with nothing open was applied again';
    EXCEPTION WHEN check_violation THEN NULL; END;

    -- d: a credit item to an owed item, then a payment to the owed item: what the payment has not used counts it.
    INSERT INTO open_item_applications (company_id, credit_item_id, owed_item_id, amount, applied_on) VALUES (a, ir, io, 200, '2027-07-12') RETURNING id INTO x2;
    IF (SELECT amount_open FROM journal_open_items WHERE id = ir) <> 100 OR (SELECT amount_open FROM journal_open_items WHERE id = io) <> 300 THEN
      RAISE EXCEPTION 'FAIL T185d: 200.00 of a credit applied to an owed item did not leave 100.00 and 300.00 open';
    END IF;
    INSERT INTO open_item_applications (company_id, payment_id, owed_item_id, amount) VALUES (a, p1, io, 300) RETURNING id INTO x3;
    IF (SELECT amount_open FROM journal_open_items WHERE id = io) <> 0 THEN RAISE EXCEPTION 'FAIL T185d: a payment of 300.00 on an item owing 300.00 left it open'; END IF;
    IF (SELECT applied_on FROM open_item_applications WHERE id = x3) <> greatest(current_date, '2027-07-10'::date) THEN
      RAISE EXCEPTION 'FAIL T185d: an application with no date was not dated today or the later of its two dates';
    END IF;
    BEGIN   -- the payment brought 600.00 and paid 300.00 of the item: 300.00 is left for invoices, no more
      INSERT INTO payment_allocations (company_id, payment_id, document_id, amount) VALUES (a, p1, inv, 300.01);
      RAISE EXCEPTION 'FAIL T185d: a payment settled more than it had left after paying an item';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO open_item_applications (company_id, payment_id, owed_item_id, amount, applied_on) VALUES (a, p1, io, 0.01, '2027-07-12');
      RAISE EXCEPTION 'FAIL T185d: an item with nothing owed was paid again';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO payment_allocations (company_id, payment_id, document_id, amount) VALUES (a, p1, inv, 300);
      IF (SELECT amount_due FROM documents WHERE id = inv) <> 500 THEN RAISE EXCEPTION 'FAIL T185d: the rest of the payment did not settle the invoice'; END IF;
      RAISE SQLSTATE 'P1185';
    EXCEPTION WHEN SQLSTATE 'P1185' THEN NULL; END;
    -- A payment paying an item is not reversed until that is un-applied.
    BEGIN
      UPDATE payments SET status = 'reversed' WHERE id = p1;
      RAISE EXCEPTION 'FAIL T185d: a payment was reversed while it paid an open item';
    EXCEPTION WHEN check_violation THEN NULL; END;

    -- e: a supplier credit to an owed item on the payable.
    INSERT INTO open_item_applications (company_id, credit_document_id, owed_item_id, amount, applied_on) VALUES (a, vc, ip, 40, '2027-07-12') RETURNING id INTO x4;
    IF (SELECT (amount_due, status) FROM documents WHERE id = vc) <> (60.00::numeric(20,2), 'part_paid'::text)
       OR (SELECT amount_open FROM journal_open_items WHERE id = ip) <> 360 THEN
      RAISE EXCEPTION 'FAIL T185e: 40.00 of a supplier credit applied to an owed item did not leave 60.00 of credit and 360.00 owed';
    END IF;
    BEGIN
      INSERT INTO open_item_applications (company_id, credit_document_id, owed_item_id, amount, applied_on) VALUES (a, cn, ip, 10, '2027-07-12');
      RAISE EXCEPTION 'FAIL T185e: a customer''s credit note settled what a supplier is owed';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO open_item_applications (company_id, credit_document_id, owed_item_id, amount, applied_on) VALUES (a, inv, io, 10, '2027-07-12');
      RAISE EXCEPTION 'FAIL T185e: an invoice was applied as a credit';
    EXCEPTION WHEN check_violation THEN NULL; END;

    -- f: what is open on an item moves no other way, and an item partly applied is not closed by its journal's reversal.
    BEGIN
      UPDATE journal_open_items SET amount_open = 300 WHERE id = ir;
      RAISE EXCEPTION 'FAIL T185f: the application moved what is open on an item by hand';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES (rv, a, 91861, '2027-07-20', 'ETB', 'reversal', jr);
      INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, contact_id) VALUES
        (a, rv, 1, ar, 300, 0, 300, c1), (a, rv, 2, sal, 0, 300, -300, NULL);
      UPDATE journal_open_items SET status = 'closed', closed_on = '2027-07-20' WHERE id = ir;
      RAISE EXCEPTION 'FAIL T185f: an item was closed while 200.00 of it was applied';
    EXCEPTION WHEN check_violation THEN NULL; END;

    -- g: an application is never removed or changed; un-applied once, on a day on or after it was applied.
    BEGIN
      DELETE FROM open_item_applications WHERE id = x1;
      RAISE EXCEPTION 'FAIL T185g: an application was removed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      UPDATE open_item_applications SET amount = 1 WHERE id = x1;
      RAISE EXCEPTION 'FAIL T185g: an application''s amount was changed';
    EXCEPTION WHEN insufficient_privilege OR check_violation THEN NULL; END;
    BEGIN
      UPDATE open_item_applications SET reversed_on = '2027-07-11' WHERE id = x1;
      RAISE EXCEPTION 'FAIL T185g: an application of 12 Jul was un-applied on 11 Jul';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE open_item_applications SET reversed_by = f1 WHERE id = x1;
      RAISE EXCEPTION 'FAIL T185g: an application was un-applied on no day';
    EXCEPTION WHEN check_violation THEN NULL; END;
    UPDATE open_item_applications SET reversed_on = '2027-07-20', reversed_by = f1 WHERE id = x1;
    IF (SELECT (amount_due, status) FROM documents WHERE id = bill) <> (2000.00::numeric(20,2), 'posted'::text)
       OR (SELECT amount_open FROM journal_open_items WHERE id = ic) <> 1000 THEN
      RAISE EXCEPTION 'FAIL T185g: un-applying did not give the bill and the credit their amounts back';
    END IF;
    IF (SELECT reversed_at FROM open_item_applications WHERE id = x1) IS NULL THEN RAISE EXCEPTION 'FAIL T185g: an un-applied application does not say when'; END IF;
    IF NOT EXISTS (SELECT 1 FROM application_log WHERE kind = 'item_application' AND event = 'removed' AND item_application_id = x1 AND credit_item_id = ic
                      AND document_id = bill AND amount = -1000 AND event_on = '2027-07-20' AND recorded_by = f1) THEN
      RAISE EXCEPTION 'FAIL T185g: the un-applying was not logged';
    END IF;
    BEGIN
      UPDATE open_item_applications SET reversed_on = '2027-07-21' WHERE id = x1;
      RAISE EXCEPTION 'FAIL T185g: an application was un-applied twice';
    EXCEPTION WHEN check_violation THEN NULL; END;
    IF (SELECT amount_due FROM documents WHERE id = bill) <> 2000 THEN RAISE EXCEPTION 'FAIL T185g: a second un-applying moved the bill again'; END IF;
    -- The same pair again, in two parts.
    INSERT INTO open_item_applications (company_id, credit_item_id, document_id, amount, applied_on) VALUES (a, ic, bill, 600, '2027-07-21');
    INSERT INTO open_item_applications (company_id, credit_item_id, document_id, amount, applied_on) VALUES (a, ic, bill, 400, '2027-07-22');
    IF (SELECT amount_due FROM documents WHERE id = bill) <> 1000 OR (SELECT amount_open FROM journal_open_items WHERE id = ic) <> 0 THEN
      RAISE EXCEPTION 'FAIL T185g: the same credit and bill were not applied again';
    END IF;
    -- The payment's and the supplier credit's: the item owes again, the payment and the credit have theirs back.
    UPDATE open_item_applications SET reversed_on = current_date + 400 WHERE id = x3;
    UPDATE open_item_applications SET reversed_on = '2027-07-20' WHERE id = x4;
    IF (SELECT amount_open FROM journal_open_items WHERE id = io) <> 300 OR (SELECT amount_open FROM journal_open_items WHERE id = ip) <> 400
       OR (SELECT amount_due FROM documents WHERE id = vc) <> 100 OR (SELECT reversed_by FROM open_item_applications WHERE id = x4) IS DISTINCT FROM f1 THEN
      RAISE EXCEPTION 'FAIL T185g: un-applying a payment and a supplier credit from their items did not give the amounts back';
    END IF;
    BEGIN   -- the payment has its 600.00 again
      INSERT INTO payment_allocations (company_id, payment_id, document_id, amount) VALUES (a, p1, inv, 600);
      RAISE SQLSTATE 'P1185';
    EXCEPTION WHEN SQLSTATE 'P1185' THEN NULL; END;
    BEGIN   -- and can be reversed now
      UPDATE payments SET status = 'reversed' WHERE id = p1;
      RAISE SQLSTATE 'P1185';
    EXCEPTION WHEN SQLSTATE 'P1185' THEN NULL; END;
    SELECT count(*), sum(amount) INTO n, amt FROM application_log WHERE kind = 'item_application' AND item_application_id IN (x1, x2, x3, x4);
    IF n <> 7 OR amt <> 200 THEN RAISE EXCEPTION 'FAIL T185g: the log holds % rows for % of the four applications, not 7 for 200.00', n, amt; END IF;

    -- h: never inside closed books, applying or un-applying.
    BEGIN
      UPDATE companies SET books_closed_until = '2027-07-31' WHERE id = a;
      BEGIN
        INSERT INTO open_item_applications (company_id, credit_item_id, owed_item_id, amount, applied_on) VALUES (a, ir, io, 50, '2027-07-25');
        RAISE EXCEPTION 'FAIL T185h: a credit was applied inside closed books';
      EXCEPTION WHEN check_violation THEN NULL; END;
      BEGIN
        UPDATE open_item_applications SET reversed_on = '2027-07-25' WHERE id = x2;
        RAISE EXCEPTION 'FAIL T185h: an application was un-applied inside closed books';
      EXCEPTION WHEN check_violation THEN NULL; END;
      INSERT INTO open_item_applications (company_id, credit_item_id, owed_item_id, amount, applied_on) VALUES (a, ir, io, 50, '2027-08-01');
      RAISE SQLSTATE 'P1185';
    EXCEPTION WHEN SQLSTATE 'P1185' THEN NULL; END;

    -- i: one credit application un-applied on its own, a credit note's and a supplier credit's, and the pair applied again.
    INSERT INTO credit_applications (company_id, credit_note_id, invoice_id, amount, applied_on) VALUES (a, cn, inv, 200, '2027-07-03') RETURNING id INTO app;
    PERFORM set_config('ledgerly.removed_on', '2027-07-15', true);
    INSERT INTO credit_application_reversals (company_id, application_id, reversed_by) VALUES (a, app, f1);
    PERFORM set_config('ledgerly.removed_on', '', true);
    SET CONSTRAINTS ALL IMMEDIATE;
    SET CONSTRAINTS ALL DEFERRED;
    IF (SELECT (amount_due, status) FROM documents WHERE id = inv) <> (800.00::numeric(20,2), 'posted'::text)
       OR (SELECT (amount_due, status) FROM documents WHERE id = cn) <> (200.00::numeric(20,2), 'posted'::text)
       OR (SELECT reversed_at FROM credit_applications WHERE id = app) IS NULL THEN
      RAISE EXCEPTION 'FAIL T185i: un-applying a credit note did not give both amounts back and mark the application';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM application_log WHERE application_id = app AND event = 'removed' AND amount = -200 AND event_on = '2027-07-15') THEN
      RAISE EXCEPTION 'FAIL T185i: a credit note un-applied was not logged on its day';
    END IF;
    BEGIN
      INSERT INTO credit_application_reversals (company_id, application_id, reversed_by) VALUES (a, app, f1);
      RAISE EXCEPTION 'FAIL T185i: a credit application was reversed twice';
    EXCEPTION WHEN unique_violation OR check_violation THEN NULL; END;
    INSERT INTO credit_applications (company_id, credit_note_id, invoice_id, amount, applied_on, reversed_at) VALUES (a, cn, inv, 150, '2027-07-16', now());
    IF (SELECT amount_due FROM documents WHERE id = inv) <> 650 OR (SELECT amount_due FROM documents WHERE id = cn) <> 50 THEN
      RAISE EXCEPTION 'FAIL T185i: the same credit note and invoice were not applied again';
    END IF;
    IF (SELECT reversed_at FROM credit_applications WHERE credit_note_id = cn AND invoice_id = inv AND amount = 150) IS NOT NULL THEN
      RAISE EXCEPTION 'FAIL T185i: an application started reversed';
    END IF;
    BEGIN
      INSERT INTO credit_applications (company_id, credit_note_id, invoice_id, amount, applied_on) VALUES (a, cn, inv, 50, '2027-07-16');
      RAISE EXCEPTION 'FAIL T185i: one credit note has two live applications to one invoice';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    INSERT INTO credit_applications (company_id, credit_note_id, invoice_id, amount, applied_on) VALUES (a, vc, bill, 100, '2027-07-12') RETURNING id INTO app;
    INSERT INTO credit_application_reversals (company_id, application_id, reversed_by) VALUES (a, app, f1);
    SET CONSTRAINTS ALL IMMEDIATE;
    SET CONSTRAINTS ALL DEFERRED;
    IF (SELECT amount_due FROM documents WHERE id = bill) <> 1000 OR (SELECT (amount_due, status) FROM documents WHERE id = vc) <> (100.00::numeric(20,2), 'posted'::text) THEN
      RAISE EXCEPTION 'FAIL T185i: un-applying a supplier credit did not give both amounts back';
    END IF;
    INSERT INTO credit_applications (company_id, credit_note_id, invoice_id, amount, applied_on) VALUES (a, vc, bill, 100, '2027-07-13');
    IF (SELECT amount_due FROM documents WHERE id = bill) <> 900 THEN RAISE EXCEPTION 'FAIL T185i: the same supplier credit and bill were not applied again'; END IF;

    -- j: another company sees none of it and does none of it.
    PERFORM set_config('app.company_id', b::text, true), set_config('app.user_id', f2::text, true);
    SELECT count(*) INTO n FROM open_item_applications;
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL T185j: another company sees % of this company''s applications', n; END IF;
    BEGIN
      INSERT INTO open_item_applications (company_id, credit_item_id, owed_item_id, amount, applied_on) VALUES (b, ir, io, 10, '2027-08-01');
      RAISE EXCEPTION 'FAIL T185j: another company applied this company''s credit as its own';
    EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;
    BEGIN
      INSERT INTO open_item_applications (company_id, credit_item_id, owed_item_id, amount, applied_on) VALUES (a, ir, io, 10, '2027-08-01');
      RAISE EXCEPTION 'FAIL T185j: another company applied a credit in this company';
    EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;
    UPDATE open_item_applications SET reversed_on = '2027-08-01' WHERE id = x2;
    IF FOUND THEN RAISE EXCEPTION 'FAIL T185j: another company un-applied this company''s application'; END IF;
    PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
    IF (SELECT amount_open FROM journal_open_items WHERE id = ir) <> 100 OR (SELECT reversed_at FROM open_item_applications WHERE id = x2) IS NOT NULL THEN
      RAISE EXCEPTION 'FAIL T185j: another company moved this company''s open item';
    END IF;

    -- k: the application role adds an application and un-applies it, nothing more, and owns nothing.
    IF NOT (has_table_privilege('ledgerly_app', 'open_item_applications', 'SELECT') AND has_table_privilege('ledgerly_app', 'open_item_applications', 'INSERT')
            AND has_column_privilege('ledgerly_app', 'open_item_applications', 'reversed_on', 'UPDATE')
            AND has_column_privilege('ledgerly_app', 'open_item_applications', 'reversed_by', 'UPDATE')) THEN
      RAISE EXCEPTION 'FAIL T185k: the application role cannot apply and un-apply';
    END IF;
    IF has_table_privilege('ledgerly_app', 'open_item_applications', 'UPDATE') OR has_table_privilege('ledgerly_app', 'open_item_applications', 'DELETE')
       OR has_table_privilege('ledgerly_app', 'open_item_applications', 'TRUNCATE') OR has_table_privilege('ledgerly_app', 'open_item_applications', 'TRIGGER')
       OR has_table_privilege('ledgerly_app', 'open_item_applications', 'REFERENCES')
       OR has_column_privilege('ledgerly_app', 'open_item_applications', 'amount', 'UPDATE') OR has_column_privilege('ledgerly_app', 'open_item_applications', 'applied_on', 'UPDATE')
       OR has_column_privilege('ledgerly_app', 'open_item_applications', 'reversed_at', 'UPDATE') OR has_column_privilege('ledgerly_app', 'open_item_applications', 'company_id', 'UPDATE')
       OR has_column_privilege('ledgerly_app', 'journal_open_items', 'amount_open', 'UPDATE') OR has_table_privilege('ledgerly_app', 'credit_applications', 'UPDATE') THEN
      RAISE EXCEPTION 'FAIL T185k: the application role may do more than apply and un-apply';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_tables WHERE tablename = 'open_item_applications' AND tableowner IN ('ledgerly_app', 'ledgerly_web')) THEN
      RAISE EXCEPTION 'FAIL T185k: the application role owns the applications';
    END IF;
    RAISE SQLSTATE 'P0185';
  EXCEPTION WHEN SQLSTATE 'P0185' THEN NULL; END;
  RAISE NOTICE 'PASS T185 a journal''s open items are applied and any one settlement un-applied by the database''s own rules, once, logged, and within the company';
END $$;
-- T185l: not even the owner removes or empties the applications.
RESET ROLE;
DO $$ BEGIN
  BEGIN
    DELETE FROM open_item_applications;
    IF FOUND THEN RAISE EXCEPTION 'FAIL T185l: the owner removed applications'; END IF;
    TRUNCATE open_item_applications;
    RAISE EXCEPTION 'FAIL T185l: the applications were emptied';
  EXCEPTION WHEN insufficient_privilege OR feature_not_supported THEN NULL; END;
  RAISE NOTICE 'PASS T185l the applications of open items are never emptied, even by the owner';
END $$;
SET ROLE ledgerly_web;

-- T186: an edit replaces an entry in place (142). A posted entry moves only to reversed or, unless it is a reversal, to
-- replaced, and nothing else on it changes; a reversed or replaced entry never changes again. An entry is written
-- posted, or replaced as the mirror of a replaced entry with its date and number; a successor names a replaced entry
-- of its company and kind, under its number; one mirror and one successor each. By commit a replaced entry has both,
-- and it and its mirror cancel on every account. The three share one number, which no other standing entry takes; the
-- journal number of a replaced manual journal is free for its successor only; a journal version is a replaced journal
-- and the entry written in its place; a replaced journal leaves no open item open. Another company sees and does none
-- of it, and the application role changes nothing else on an entry. (A deposit replaced with its entry: T175.)
-- Company A as f1, supplier c8. Rolled back.
DO $$ DECLARE
  a   constant uuid := '00000000-0000-0000-0000-00000000000a';
  b   constant uuid := '00000000-0000-0000-0000-00000000000b';
  f1  constant uuid := '00000000-0000-0000-0000-0000000000f1';
  f2  constant uuid := '00000000-0000-0000-0000-0000000000f2';
  c8  constant uuid := '00000000-0000-0000-0000-0000000000c8';
  sal constant uuid := '00000000-0000-0000-0000-000000000a40';
  vat constant uuid := '00000000-0000-0000-0000-000000000a22';
  ap  constant uuid := '00000000-0000-0000-0000-000000186a01';
  e1  constant uuid := '00000000-0000-0000-0000-000000186e01';   -- a bill's entry, edited
  m1  constant uuid := '00000000-0000-0000-0000-000000186e02';   -- its mirror
  s1  constant uuid := '00000000-0000-0000-0000-000000186e03';   -- its successor
  e2  constant uuid := '00000000-0000-0000-0000-000000186e04';   -- a bill's entry that stands
  r2  constant uuid := '00000000-0000-0000-0000-000000186e05';   -- an ordinary reversal, standing
  x   constant uuid := '00000000-0000-0000-0000-000000186e06';   -- every entry that must be refused
  j1  constant uuid := '00000000-0000-0000-0000-000000186e07';   -- a manual journal with a journal number, edited
  jm  constant uuid := '00000000-0000-0000-0000-000000186e08';
  j2  constant uuid := '00000000-0000-0000-0000-000000186e09';
  jo  constant uuid := '00000000-0000-0000-0000-000000186e0a';   -- a manual journal with an open item, edited
  om  constant uuid := '00000000-0000-0000-0000-000000186e0b';
  os  constant uuid := '00000000-0000-0000-0000-000000186e0c';
  lo  constant uuid := '00000000-0000-0000-0000-000000186f01';
  n   int;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
    INSERT INTO accounts (id, company_id, code, name, type, subtype, system_key) VALUES (ap, a, 'T186AP', 'Accounts payable T186', 'liability', 'payable', 'accounts_payable');
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES
      (e1, a, 91871, '2027-07-25', 'ETB', 'bill'), (e2, a, 91872, '2027-07-25', 'ETB', 'bill');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
      (a, e1, 1, sal, 500, 0), (a, e1, 2, vat, 0, 500), (a, e2, 1, sal, 70, 0), (a, e2, 2, vat, 0, 70);
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES (r2, a, 91873, '2027-07-26', 'ETB', 'reversal', e2);
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES (a, r2, 1, sal, 0, 70), (a, r2, 2, vat, 70, 0);

    -- a: what an entry is written as, and the moves it makes.
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, status) VALUES (x, a, 91879, '2027-07-25', 'ETB', 'bill', 'reversed');
      RAISE EXCEPTION 'FAIL T186a: an entry was written already reversed';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, status) VALUES (x, a, 91879, '2027-07-25', 'ETB', 'bill', 'replaced');
      RAISE EXCEPTION 'FAIL T186a: an entry that cancels nothing was written as replaced';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE journal_entries SET status = 'replaced', memo = 'Rewritten' WHERE company_id = a AND id = e1;
      RAISE EXCEPTION 'FAIL T186a: an entry was rewritten as it was replaced';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      UPDATE journal_entries SET status = 'replaced', replaces_id = e2 WHERE company_id = a AND id = e1;
      RAISE EXCEPTION 'FAIL T186a: an entry was given something to replace as it was replaced';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      UPDATE journal_entries SET status = 'replaced' WHERE company_id = a AND id = r2;
      RAISE EXCEPTION 'FAIL T186a: a standing reversal was marked replaced';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;

    -- d: by commit a replaced entry has its mirror and its successor, and it and its mirror cancel exactly.
    BEGIN
      UPDATE journal_entries SET status = 'replaced' WHERE company_id = a AND id = e1;
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (m1, a, 91871, '2027-07-25', 'ETB', 'reversal', e1, 'replaced');
      INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES (a, m1, 1, sal, 0, 500), (a, m1, 2, vat, 500, 0);
      SET CONSTRAINTS ALL IMMEDIATE;
      RAISE EXCEPTION 'FAIL T186d: an entry was replaced with nothing in its place';
    EXCEPTION WHEN check_violation THEN NULL; END;
    SET CONSTRAINTS ALL DEFERRED;
    BEGIN
      UPDATE journal_entries SET status = 'replaced' WHERE company_id = a AND id = e1;
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, replaces_id) VALUES (s1, a, 91871, '2027-07-25', 'ETB', 'bill', e1);
      INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES (a, s1, 1, sal, 450, 0), (a, s1, 2, vat, 0, 450);
      SET CONSTRAINTS ALL IMMEDIATE;
      RAISE EXCEPTION 'FAIL T186d: an entry was replaced without the entry that cancels it';
    EXCEPTION WHEN check_violation THEN NULL; END;
    SET CONSTRAINTS ALL DEFERRED;
    BEGIN
      UPDATE journal_entries SET status = 'replaced' WHERE company_id = a AND id = e1;
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (m1, a, 91871, '2027-07-25', 'ETB', 'reversal', e1, 'replaced');
      INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES (a, m1, 1, sal, 0, 400), (a, m1, 2, vat, 400, 0);
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, replaces_id) VALUES (s1, a, 91871, '2027-07-25', 'ETB', 'bill', e1);
      INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES (a, s1, 1, sal, 450, 0), (a, s1, 2, vat, 0, 450);
      SET CONSTRAINTS ALL IMMEDIATE;
      RAISE EXCEPTION 'FAIL T186d: an entry was replaced though the entry that cancels it leaves 100.00 standing';
    EXCEPTION WHEN check_violation THEN NULL; END;
    SET CONSTRAINTS ALL DEFERRED;

    -- The edit of e1: replaced, cancelled by m1 on its date, s1 in its place, all under number 91871.
    UPDATE journal_entries SET status = 'replaced' WHERE company_id = a AND id = e1;
    BEGIN
      UPDATE journal_entries SET status = 'posted' WHERE company_id = a AND id = e1;
      RAISE EXCEPTION 'FAIL T186a: a replaced entry stood again';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      UPDATE journal_entries SET status = 'reversed' WHERE company_id = a AND id = e1;
      RAISE EXCEPTION 'FAIL T186a: a replaced entry was marked reversed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;

    -- b: the mirror names the replaced entry, with its date and its number, and replaces nothing itself.
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (x, a, 91871, '2027-07-26', 'ETB', 'reversal', e1, 'replaced');
      RAISE EXCEPTION 'FAIL T186b: an edited entry was cancelled on another date than its own';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (x, a, 91879, '2027-07-25', 'ETB', 'reversal', e1, 'replaced');
      RAISE EXCEPTION 'FAIL T186b: the entry that cancels an edited entry took another number';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (x, a, 91872, '2027-07-25', 'ETB', 'reversal', e2, 'replaced');
      RAISE EXCEPTION 'FAIL T186b: a standing entry was cancelled out of sight';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status, replaces_id) VALUES (x, a, 91871, '2027-07-25', 'ETB', 'reversal', e1, 'replaced', e1);
      RAISE EXCEPTION 'FAIL T186b: the entry that cancels an edited entry also replaced it';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (m1, a, 91871, '2027-07-25', 'ETB', 'reversal', e1, 'replaced');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES (a, m1, 1, sal, 0, 500), (a, m1, 2, vat, 500, 0);
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (x, a, 91871, '2027-07-25', 'ETB', 'reversal', e1, 'replaced');
      RAISE EXCEPTION 'FAIL T186b: an edited entry was cancelled twice';
    EXCEPTION WHEN unique_violation THEN NULL; END;

    -- c: the successor names a replaced entry of its kind, under its number.
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, replaces_id) VALUES (x, a, 91879, '2027-07-25', 'ETB', 'bill', e1);
      RAISE EXCEPTION 'FAIL T186c: an edited entry took a new number';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, replaces_id) VALUES (x, a, 91871, '2027-07-25', 'ETB', 'invoice', e1);
      RAISE EXCEPTION 'FAIL T186c: a bill''s entry was replaced by an invoice''s';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, replaces_id) VALUES (x, a, 91879, '2027-07-25', 'ETB', 'bill', e2);
      RAISE EXCEPTION 'FAIL T186c: a standing entry was replaced';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, replaces_id) VALUES (x, a, 91871, '2027-07-25', 'ETB', 'reversal', e1, m1);
      RAISE EXCEPTION 'FAIL T186c: the entry that cancels an edited entry was itself replaced';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, replaces_id) VALUES (s1, a, 91871, '2027-07-28', 'ETB', 'bill', e1);
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES (a, s1, 1, sal, 450, 0), (a, s1, 2, vat, 0, 450);
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, replaces_id) VALUES (x, a, 91871, '2027-07-25', 'ETB', 'bill', e1);
      RAISE EXCEPTION 'FAIL T186c: an edited entry was replaced twice';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    SET CONSTRAINTS ALL IMMEDIATE;   -- the edit is whole
    SET CONSTRAINTS ALL DEFERRED;

    -- e: one number for the three, and for no other standing entry; the books come to the same as the successor alone.
    SELECT count(*) INTO n FROM journal_entries WHERE company_id = a AND number = 91871;
    IF n <> 3 THEN RAISE EXCEPTION 'FAIL T186e: the edit''s three entries do not share their number (%)', n; END IF;
    SELECT count(*) INTO n FROM journal_entries WHERE company_id = a AND number = 91871 AND status <> 'replaced';
    IF n <> 1 THEN RAISE EXCEPTION 'FAIL T186e: % standing entries have number 91871', n; END IF;
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (x, a, 91871, '2027-07-25', 'ETB', 'bill');
      RAISE EXCEPTION 'FAIL T186e: another standing entry took an edited entry''s number';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    IF (SELECT sum(l.debit - l.credit) FROM journal_lines l JOIN journal_entries e ON e.company_id = l.company_id AND e.id = l.journal_entry_id
         WHERE l.company_id = a AND e.number = 91871 AND l.account_id = sal) <> 450 THEN
      RAISE EXCEPTION 'FAIL T186e: the edited entry and what it replaced do not come to the new figure';
    END IF;
    -- The successor is edited or reversed like any standing entry; an ordinary reversal is still written and marked.
    UPDATE journal_entries SET status = 'reversed' WHERE company_id = a AND id = e2;

    -- f: a replaced manual journal's journal number is free for the journal written in its place, and its version is kept.
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, reference) VALUES (j1, a, 91874, '2027-07-25', 'ETB', 'manual', 'JE-T186');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES (a, j1, 1, sal, 30, 0), (a, j1, 2, vat, 0, 30);
    UPDATE journal_entries SET status = 'replaced' WHERE company_id = a AND id = j1;
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (jm, a, 91874, '2027-07-25', 'ETB', 'reversal', j1, 'replaced');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES (a, jm, 1, sal, 0, 30), (a, jm, 2, vat, 30, 0);
    BEGIN
      INSERT INTO journal_versions (company_id, chain_id, version, journal_entry_id, replaced_by, snapshot, reason, edited_by)
      VALUES (a, j1, 1, j1, s1, '{}', 'Not its successor', f1);
      RAISE EXCEPTION 'FAIL T186f: a journal version named an entry that did not replace it';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, reference, replaces_id) VALUES (j2, a, 91874, '2027-07-25', 'ETB', 'manual', 'JE-T186', j1);
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES (a, j2, 1, sal, 35, 0), (a, j2, 2, vat, 0, 35);
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, reference) VALUES (x, a, 91879, '2027-07-25', 'ETB', 'manual', 'je-t186');
      RAISE EXCEPTION 'FAIL T186f: another journal took the edited journal''s number';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    INSERT INTO journal_versions (company_id, chain_id, version, journal_entry_id, replaced_by, snapshot, reason, edited_by)
    VALUES (a, j1, 1, j1, j2, '{"memo": "as it was"}', 'Amount corrected', f1);
    SET CONSTRAINTS ALL IMMEDIATE;
    SET CONSTRAINTS ALL DEFERRED;

    -- g: a replaced journal leaves no open item open; its item closes on its own date, with the entry that cancels it.
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (jo, a, 91875, '2027-07-25', 'ETB', 'manual');
    INSERT INTO journal_lines (id, company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, contact_id) VALUES
      (lo, a, jo, 1, ap, 1000, 0, 1000, c8), (gen_random_uuid(), a, jo, 2, sal, 0, 1000, -1000, NULL);
    INSERT INTO journal_open_items (company_id, journal_entry_id, journal_line_id, contact_id, account_id, side, direction, currency, fx_rate, amount, base_amount, amount_open, item_date)
      VALUES (a, jo, lo, c8, ap, 'payable', 'credit', 'ETB', 1, 1000, 1000, 1000, '2027-07-25');
    UPDATE journal_entries SET status = 'replaced' WHERE company_id = a AND id = jo;
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (om, a, 91875, '2027-07-25', 'ETB', 'reversal', jo, 'replaced');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, contact_id) VALUES
      (a, om, 1, ap, 0, 1000, -1000, c8), (a, om, 2, sal, 1000, 0, 1000, NULL);
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, replaces_id) VALUES (os, a, 91875, '2027-07-25', 'ETB', 'manual', jo);
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES (a, os, 1, vat, 900, 0, 900), (a, os, 2, sal, 0, 900, -900);
    BEGIN
      SET CONSTRAINTS ALL IMMEDIATE;
      RAISE EXCEPTION 'FAIL T186g: a replaced journal kept an open item';
    EXCEPTION WHEN check_violation THEN NULL; END;
    SET CONSTRAINTS ALL DEFERRED;
    UPDATE journal_open_items SET status = 'closed', closed_on = '2027-07-25' WHERE company_id = a AND journal_line_id = lo;
    SET CONSTRAINTS ALL IMMEDIATE;
    SET CONSTRAINTS ALL DEFERRED;
    IF (SELECT count(*) FROM journal_open_items WHERE company_id = a AND journal_entry_id = om) <> 0 THEN
      RAISE EXCEPTION 'FAIL T186g: the entry that cancels an edited journal made an open item';
    END IF;

    -- i: the application role moves a status and nothing else, removes nothing and owns nothing.
    BEGIN
      UPDATE journal_entries SET replaces_id = e1 WHERE company_id = a AND id = j2;
      RAISE EXCEPTION 'FAIL T186i: the application pointed a standing entry at another one';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      UPDATE journal_entries SET number = 91879 WHERE company_id = a AND id = s1;
      RAISE EXCEPTION 'FAIL T186i: the application renumbered an entry';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      DELETE FROM journal_entries WHERE company_id = a AND id = m1;
      RAISE EXCEPTION 'FAIL T186i: the application removed the entry that cancels an edited one';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      UPDATE journal_lines SET debit = 1 WHERE company_id = a AND journal_entry_id = e1 AND line_no = 1;
      RAISE EXCEPTION 'FAIL T186i: a line of a replaced entry was changed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    IF has_table_privilege('ledgerly_app', 'journal_entries', 'DELETE') OR has_table_privilege('ledgerly_app', 'journal_entries', 'TRUNCATE')
       OR has_table_privilege('ledgerly_app', 'journal_entries', 'TRIGGER') OR has_table_privilege('ledgerly_app', 'journal_lines', 'UPDATE') THEN
      RAISE EXCEPTION 'FAIL T186i: the application role may do more to the ledger than write it and mark it';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_tables WHERE tablename = 'journal_entries' AND tableowner IN ('ledgerly_app', 'ledgerly_web')) THEN
      RAISE EXCEPTION 'FAIL T186i: the application role owns the ledger';
    END IF;

    -- j: another company sees none of it, and neither cancels nor replaces this company's entries.
    PERFORM set_config('app.company_id', b::text, true), set_config('app.user_id', f2::text, true);
    SELECT count(*) INTO n FROM journal_entries WHERE id IN (e1, m1, s1, j1, jm, j2);
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL T186j: another company saw an edited entry'; END IF;
    UPDATE journal_entries SET status = 'replaced' WHERE id = e2;
    IF FOUND THEN RAISE EXCEPTION 'FAIL T186j: another company replaced this company''s entry'; END IF;
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, replaces_id) VALUES (x, b, 91871, '2027-07-25', 'KES', 'bill', e1);
      RAISE EXCEPTION 'FAIL T186j: another company''s entry replaced this company''s';
    EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (x, b, 91871, '2027-07-25', 'KES', 'reversal', e1, 'replaced');
      RAISE EXCEPTION 'FAIL T186j: another company''s entry cancelled this company''s';
    EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL; END;
    BEGIN
      INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, replaces_id) VALUES (x, a, 91879, '2027-07-25', 'ETB', 'bill', e1);
      RAISE EXCEPTION 'FAIL T186j: an entry was written into another company';
    EXCEPTION WHEN insufficient_privilege OR check_violation THEN NULL; END;
    PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);

    -- k: the moves are the configured ones.
    IF NOT state_transition_allowed('journal_entry', 'posted', 'replaced') OR NOT state_transition_allowed('journal_entry', '', 'replaced')
       OR state_transition_allowed('journal_entry', 'replaced', 'posted') OR state_transition_allowed('journal_entry', 'reversed', 'replaced')
       OR state_transition_allowed('journal_entry', 'replaced', 'reversed') THEN
      RAISE EXCEPTION 'FAIL T186k: journal_entry''s transitions are not as configured';
    END IF;
    RAISE SQLSTATE 'P0186';
  EXCEPTION WHEN SQLSTATE 'P0186' THEN NULL; END;
  RAISE NOTICE 'PASS T186 an edit replaces an entry in place: one number, one mirror, one successor, cancelling exactly, within the company';
END $$;

-- T187: an edit's stock moves are marked, not returned (143). The move an edit writes to take back a move names it:
-- a move of the same company, document, item, warehouse and date, not itself a taking-back, with exactly the opposite
-- quantity; goods sold come back or goods bought go out, on a posted invoice or bill; a move is taken back once. The
-- two come to no quantity, the balance is the sum of every move as before, and the mark is written with the row and
-- never changed. Another company sees and marks none of it. Company A as f1, warehouse a1, an item of its own.
-- Rolled back.
DO $$ DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  b    constant uuid := '00000000-0000-0000-0000-00000000000b';
  f1   constant uuid := '00000000-0000-0000-0000-0000000000f1';
  f2   constant uuid := '00000000-0000-0000-0000-0000000000f2';
  c1   constant uuid := '00000000-0000-0000-0000-0000000000c1';
  c8   constant uuid := '00000000-0000-0000-0000-0000000000c8';
  a1   constant uuid := '00000000-0000-0000-0000-0000000000a1';
  ar   constant uuid := '00000000-0000-0000-0000-000000000a11';
  sal  constant uuid := '00000000-0000-0000-0000-000000000a40';
  vat  constant uuid := '00000000-0000-0000-0000-000000000a22';
  ap   constant uuid := '00000000-0000-0000-0000-000000187a01';
  it   constant uuid := '00000000-0000-0000-0000-000000187b01';
  bill constant uuid := '00000000-0000-0000-0000-000000187d01';
  inv  constant uuid := '00000000-0000-0000-0000-000000187d02';
  dft  constant uuid := '00000000-0000-0000-0000-000000187d03';   -- an invoice still in draft
  e1   constant uuid := '00000000-0000-0000-0000-000000187e01';
  e2   constant uuid := '00000000-0000-0000-0000-000000187e02';
  s0   constant uuid := '00000000-0000-0000-0000-000000187f00';   -- stock counted in
  s1   constant uuid := '00000000-0000-0000-0000-000000187f01';   -- sold on the invoice
  p1   constant uuid := '00000000-0000-0000-0000-000000187f02';   -- bought on the bill
  s2   constant uuid := '00000000-0000-0000-0000-000000187f03';   -- on the draft
  r1   constant uuid := '00000000-0000-0000-0000-000000187f04';   -- the edit takes the sale back
  r2   constant uuid := '00000000-0000-0000-0000-000000187f05';   -- the edit takes the purchase back
  x    constant uuid := '00000000-0000-0000-0000-000000187f06';   -- every move that must be refused
  n    int;
  amt  numeric;
  qty  numeric;
  bal  record;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
    INSERT INTO accounts (id, company_id, code, name, type, subtype, system_key) VALUES (ap, a, 'T187AP', 'Accounts payable T187', 'liability', 'payable', 'accounts_payable');
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES
      (e1, a, 91881, '2027-07-01', 'ETB', 'bill'), (e2, a, 91882, '2027-07-01', 'ETB', 'invoice');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
      (a, e1, 1, sal, 150, 0), (a, e1, 2, vat, 0, 150), (a, e2, 1, ar, 800, 0), (a, e2, 2, sal, 0, 800);
    INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due) VALUES
      (bill, a, 'bill', 'BILL-T187', c8, '2027-07-01', 'ETB', 150, 150),
      (inv, a, 'invoice', 'INV-T187', c1, '2027-07-01', 'ETB', 800, 800);
    UPDATE documents SET status = 'posted', journal_entry_id = e1 WHERE id = bill;
    UPDATE documents SET status = 'posted', journal_entry_id = e2 WHERE id = inv;
    INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency) VALUES (dft, a, 'invoice', c1, '2027-07-01', 'ETB');
    INSERT INTO items (id, company_id, name, type) VALUES (it, a, 'T187 beans', 'inventory');
    -- 10 at 10.00; 4 sold on the invoice (40.00); 5 bought on the bill at 30.00; 1 on the draft.
    INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost) VALUES (s0, a, it, a1, '2027-07-01', 'adjustment', 10, 10);
    INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id) VALUES
      (s1, a, it, a1, '2027-07-01', 'sale', -4, 0, inv);
    INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id) VALUES
      (p1, a, it, a1, '2027-07-01', 'purchase', 5, 30, bill);
    INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id) VALUES
      (s2, a, it, a1, '2027-07-01', 'sale', -1, 0, dft);
    IF (SELECT amount FROM stock_moves WHERE company_id = a AND id = s1) <> -40 THEN RAISE EXCEPTION 'FAIL T187: 4 of 10 at 10.00 did not leave at 40.00'; END IF;

    -- a: what an edit may take back.
    BEGIN
      INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount, undoes_id) VALUES
        (x, a, it, a1, '2027-07-01', 'sale_return', 4, 0, inv, 40, x);
      RAISE EXCEPTION 'FAIL T187a: a move took itself back';
    EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL; END;
    BEGIN
      INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount, undoes_id) VALUES
        (x, a, it, a1, '2027-07-01', 'sale_return', 4, 0, inv, 40, '00000000-0000-0000-0000-000000187fff');
      RAISE EXCEPTION 'FAIL T187a: a move that does not exist was taken back';
    EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL; END;
    BEGIN
      INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, undoes_id) VALUES
        (x, a, it, a1, '2027-07-01', 'adjustment', -10, 0, s0);
      RAISE EXCEPTION 'FAIL T187a: a move of no document was taken back as an edit';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount, undoes_id) VALUES
        (x, a, it, a1, '2027-07-01', 'adjustment', 4, 0, inv, 40, s1);
      RAISE EXCEPTION 'FAIL T187a: an adjustment took back goods sold';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount, undoes_id) VALUES
        (x, a, it, a1, '2027-07-01', 'sale_return', 3, 0, inv, 30, s1);
      RAISE EXCEPTION 'FAIL T187a: an edit took back a part of a move';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount, undoes_id) VALUES
        (x, a, it, a1, '2027-07-02', 'sale_return', 4, 0, inv, 40, s1);
      RAISE EXCEPTION 'FAIL T187a: an edit took a move back on another day';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount, undoes_id) VALUES
        (x, a, it, a1, '2027-07-01', 'sale_return', 4, 0, bill, 40, s1);
      RAISE EXCEPTION 'FAIL T187a: an edit of one document took back a move of another';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount, undoes_id) VALUES
        (x, a, it, a1, '2027-07-01', 'sale_return', 1, 0, dft, 10, s2);
      RAISE EXCEPTION 'FAIL T187a: a draft''s move was taken back as an edit';
    EXCEPTION WHEN check_violation THEN NULL; END;

    -- b: the invoice is edited: its goods come back as they left, marked. Once, and the taking-back is not taken back.
    INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount, undoes_id) VALUES
      (r1, a, it, a1, '2027-07-01', 'sale_return', 4, 0, inv, 40, s1);
    SELECT sum(quantity), sum(amount) INTO qty, amt FROM stock_moves WHERE company_id = a AND id IN (s1, r1);
    IF qty <> 0 OR amt <> 0 THEN RAISE EXCEPTION 'FAIL T187b: goods sold and taken back at their cost do not come to nothing (% and %)', qty, amt; END IF;
    BEGIN
      INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount, undoes_id) VALUES
        (x, a, it, a1, '2027-07-01', 'sale_return', 4, 0, inv, 40, s1);
      RAISE EXCEPTION 'FAIL T187b: a move was taken back twice';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    BEGIN
      INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, undoes_id) VALUES
        (x, a, it, a1, '2027-07-01', 'sale', -4, 0, inv, r1);
      RAISE EXCEPTION 'FAIL T187b: the move that takes one back was itself taken back';
    EXCEPTION WHEN check_violation THEN NULL; END;

    -- c: the bill is edited: its goods go out at the average of the day, which is not what they came in at. The
    -- quantity comes to nothing; the value that does not is kept, and the balance is still the sum of every move.
    INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, undoes_id) VALUES
      (r2, a, it, a1, '2027-07-01', 'purchase_return', -5, 0, bill, p1);
    SELECT sum(quantity), sum(amount) INTO qty, amt FROM stock_moves WHERE company_id = a AND id IN (p1, r2);
    IF qty <> 0 THEN RAISE EXCEPTION 'FAIL T187c: goods bought and taken back do not come to no quantity (%)', qty; END IF;
    IF amt = 0 THEN RAISE EXCEPTION 'FAIL T187c: 5 bought at 30.00 left at 30.00, not at the average'; END IF;
    SELECT quantity, value INTO bal FROM stock_balances WHERE company_id = a AND item_id = it AND warehouse_id = a1;
    SELECT sum(quantity), sum(amount) INTO qty, amt FROM stock_moves WHERE company_id = a AND item_id = it AND warehouse_id = a1;
    IF bal.quantity <> qty OR bal.value <> amt OR qty <> 9 THEN
      RAISE EXCEPTION 'FAIL T187c: the stock on hand (% worth %) is not the sum of every move (% worth %)', bal.quantity, bal.value, qty, amt;
    END IF;
    -- A void and a real return carry no mark, and are written as before.
    INSERT INTO stock_moves (company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount) VALUES
      (a, it, a1, '2027-07-03', 'sale_return', 1, 0, dft, 10);

    -- d: the mark is written with the row and never changed; nothing is removed.
    BEGIN
      UPDATE stock_moves SET undoes_id = NULL WHERE company_id = a AND id = r1;
      RAISE EXCEPTION 'FAIL T187d: the mark was taken off a move';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      UPDATE stock_moves SET undoes_id = s2 WHERE company_id = a AND kind = 'sale_return' AND document_id = dft;
      RAISE EXCEPTION 'FAIL T187d: a move already written was marked as an edit''s';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      DELETE FROM stock_moves WHERE company_id = a AND id IN (s1, r1);
      RAISE EXCEPTION 'FAIL T187d: an edited move and the move that takes it back were removed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    IF has_table_privilege('ledgerly_app', 'stock_moves', 'UPDATE') OR has_table_privilege('ledgerly_app', 'stock_moves', 'DELETE')
       OR has_table_privilege('ledgerly_app', 'stock_moves', 'TRUNCATE') OR has_table_privilege('ledgerly_app', 'stock_moves', 'TRIGGER') THEN
      RAISE EXCEPTION 'FAIL T187d: the application role may do more to the stock moves than write them';
    END IF;

    -- e: another company sees none of it and takes back none of it.
    PERFORM set_config('app.company_id', b::text, true), set_config('app.user_id', f2::text, true);
    SELECT count(*) INTO n FROM stock_moves WHERE id IN (s0, s1, p1, r1, r2);
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL T187e: another company saw these stock moves'; END IF;
    BEGIN
      INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount, undoes_id) VALUES
        (x, b, it, a1, '2027-07-01', 'sale_return', 1, 0, dft, 10, s2);
      RAISE EXCEPTION 'FAIL T187e: another company took back this company''s move';
    EXCEPTION WHEN check_violation OR foreign_key_violation OR insufficient_privilege THEN NULL; END;
    BEGIN
      INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount, undoes_id) VALUES
        (x, a, it, a1, '2027-07-01', 'sale_return', 1, 0, dft, 10, s2);
      RAISE EXCEPTION 'FAIL T187e: a move was written into another company';
    EXCEPTION WHEN insufficient_privilege OR check_violation THEN NULL; END;
    PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
    RAISE SQLSTATE 'P0187';
  EXCEPTION WHEN SQLSTATE 'P0187' THEN NULL; END;
  RAISE NOTICE 'PASS T187 an edit''s stock moves are marked: the whole of a move of its document, once, on its day, the sums unchanged, within the company';
END $$;

-- T188: an edited credit note's taking-back is marked too (144). Goods that came back on a posted credit note going out
-- again name the move that brought them in: the whole of it, once, on its day. Goods sold are still not taken back by
-- a sale, and nothing of 143 is loosened. Company A as f1, warehouse a1, an item of its own. Rolled back.
DO $$ DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  f1   constant uuid := '00000000-0000-0000-0000-0000000000f1';
  c1   constant uuid := '00000000-0000-0000-0000-0000000000c1';
  a1   constant uuid := '00000000-0000-0000-0000-0000000000a1';
  ar   constant uuid := '00000000-0000-0000-0000-000000000a11';
  sal  constant uuid := '00000000-0000-0000-0000-000000000a40';
  it   constant uuid := '00000000-0000-0000-0000-000000188b01';
  inv  constant uuid := '00000000-0000-0000-0000-000000188d01';
  cn   constant uuid := '00000000-0000-0000-0000-000000188d02';
  e1   constant uuid := '00000000-0000-0000-0000-000000188e01';
  e2   constant uuid := '00000000-0000-0000-0000-000000188e02';
  s0   constant uuid := '00000000-0000-0000-0000-000000188f00';   -- stock counted in
  s1   constant uuid := '00000000-0000-0000-0000-000000188f01';   -- sold on the invoice
  r1   constant uuid := '00000000-0000-0000-0000-000000188f02';   -- back on the credit note
  u1   constant uuid := '00000000-0000-0000-0000-000000188f03';   -- the edit takes the return back
  x    constant uuid := '00000000-0000-0000-0000-000000188f04';   -- every move that must be refused
  qty  numeric;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES
      (e1, a, 91891, '2027-07-02', 'ETB', 'invoice'), (e2, a, 91892, '2027-07-02', 'ETB', 'credit_note');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
      (a, e1, 1, ar, 800, 0), (a, e1, 2, sal, 0, 800), (a, e2, 1, sal, 200, 0), (a, e2, 2, ar, 0, 200);
    INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due) VALUES
      (inv, a, 'invoice', 'INV-T188', c1, '2027-07-02', 'ETB', 800, 800);
    UPDATE documents SET status = 'posted', journal_entry_id = e1 WHERE id = inv;
    INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due, original_document_id) VALUES
      (cn, a, 'credit_note', 'CN-T188', c1, '2027-07-02', 'ETB', 200, 200, inv);
    INSERT INTO items (id, company_id, name, type) VALUES (it, a, 'T188 beans', 'inventory');
    -- 10 at 10.00; 4 sold on the invoice; 2 of them back on the credit note, still a draft.
    INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost) VALUES (s0, a, it, a1, '2027-07-02', 'adjustment', 10, 10);
    INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id) VALUES
      (s1, a, it, a1, '2027-07-02', 'sale', -4, 0, inv);
    INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount) VALUES
      (r1, a, it, a1, '2027-07-02', 'sale_return', 2, 0, cn, 20);

    -- a: not while the credit note is a draft.
    BEGIN
      INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, undoes_id) VALUES
        (x, a, it, a1, '2027-07-02', 'sale', -2, 0, cn, r1);
      RAISE EXCEPTION 'FAIL T188a: a draft credit note''s goods were taken back as an edit';
    EXCEPTION WHEN check_violation THEN NULL; END;
    UPDATE documents SET status = 'posted', journal_entry_id = e2 WHERE id = cn;

    -- b: the whole of the return, on its day; and goods sold are not taken back by a sale.
    BEGIN
      INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, undoes_id) VALUES
        (x, a, it, a1, '2027-07-02', 'sale', -1, 0, cn, r1);
      RAISE EXCEPTION 'FAIL T188b: an edit took back a part of a credit note''s goods';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, undoes_id) VALUES
        (x, a, it, a1, '2027-07-03', 'sale', -2, 0, cn, r1);
      RAISE EXCEPTION 'FAIL T188b: an edit took a credit note''s goods back on another day';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, undoes_id) VALUES
        (x, a, it, a1, '2027-07-02', 'sale', 4, 0, inv, s1);
      RAISE EXCEPTION 'FAIL T188b: goods sold were taken back by a sale';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, undoes_id) VALUES
        (x, a, it, a1, '2027-07-02', 'purchase_return', -2, 0, cn, r1);
      RAISE EXCEPTION 'FAIL T188b: a credit note''s goods were taken back as goods sent to a supplier';
    EXCEPTION WHEN check_violation THEN NULL; END;

    -- c: the credit note is edited: its goods go out again, marked. Once.
    INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, undoes_id) VALUES
      (u1, a, it, a1, '2027-07-02', 'sale', -2, 0, cn, r1);
    SELECT sum(quantity) INTO qty FROM stock_moves WHERE company_id = a AND id IN (r1, u1);
    IF qty <> 0 THEN RAISE EXCEPTION 'FAIL T188c: goods returned and taken back do not come to no quantity (%)', qty; END IF;
    BEGIN
      INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, undoes_id) VALUES
        (x, a, it, a1, '2027-07-02', 'sale', -2, 0, cn, r1);
      RAISE EXCEPTION 'FAIL T188c: a credit note''s goods were taken back twice';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    -- The goods the edit brings in for the lines as edited are within what the invoice sold: 4 sold, none back now.
    INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount) VALUES
      (x, a, it, a1, '2027-07-02', 'sale_return', 4, 0, cn, 40);
    RAISE SQLSTATE 'P0188';
  EXCEPTION WHEN SQLSTATE 'P0188' THEN NULL; END;
  RAISE NOTICE 'PASS T188 an edited credit note''s goods are taken back marked: the whole of the return, once, on its day';
END $$;

-- T189: support staff reset a lost authenticator (145). Only with a valid staff token, a reason and how the person's
-- identity was checked; the account is found by its exact email; the staff member's own account and an account without
-- an authenticator are refused; the reset clears the authenticator, the recovery codes and every sign-in, and leaves the
-- password, the memberships and everyone else alone; it is in the staff log and in each of the person's companies'
-- audit log; a staff member resets at most 10 in an hour. Staff 5f3 (password only, T172); the framework's token table
-- is not part of the schema files, so it is made here and dropped again.
RESET ROLE;
CREATE TABLE personal_access_tokens (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, tokenable_type text NOT NULL, tokenable_id uuid NOT NULL, name text NOT NULL, token text NOT NULL UNIQUE);
INSERT INTO users (id, name, email, password, mfa_secret, mfa_confirmed_at, mfa_last_step) VALUES
  ('00000000-0000-0000-0000-0000000189a1', 'Lost Phone', 'lost.phone@example.test', 'kept-password', repeat('s', 40), now(), 5000),
  ('00000000-0000-0000-0000-0000000189a2', 'Has Phone', 'has.phone@example.test', 'kept-password', repeat('t', 40), now(), 5000),
  ('00000000-0000-0000-0000-0000000189a3', 'Password Only', 'password.only@ledgerly.example', 'kept-password', repeat('u', 40), now(), 5000);
INSERT INTO memberships (company_id, user_id, role) VALUES
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000189a1', 'viewer'),
  ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000189a1', 'bookkeeper'),
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000189a2', 'viewer');
INSERT INTO user_recovery_codes (user_id, code_hash) VALUES
  ('00000000-0000-0000-0000-0000000189a1', 't189-code-1'), ('00000000-0000-0000-0000-0000000189a1', 't189-code-2'),
  ('00000000-0000-0000-0000-0000000189a2', 't189-code-3');
INSERT INTO personal_access_tokens (tokenable_type, tokenable_id, name, token) VALUES
  ('user', '00000000-0000-0000-0000-0000000189a1', 'web', 't189-token-1'), ('user', '00000000-0000-0000-0000-0000000189a1', 'web', 't189-token-2'),
  ('user', '00000000-0000-0000-0000-0000000189a2', 'web', 't189-token-3');
SET ROLE ledgerly_web;
SELECT set_config('app.user_id', '', false), set_config('app.company_id', '', false) \gset ignore_
DO $$
DECLARE
  s3  constant uuid := '00000000-0000-0000-0000-0000000005f3';
  tok constant text := repeat('9a', 32);
  why constant text := 'Phone stolen on 9 Dec, no recovery codes left';
  how constant text := 'Called back on the number on the company profile';
  r   record;
BEGIN
  PERFORM staff_sign_in_complete(s3, NULL, tok, 8, '192.0.2.12');
  IF EXISTS (SELECT 1 FROM staff_user_find(repeat('00', 32), 'lost.phone@example.test')) THEN
    RAISE EXCEPTION 'FAIL T189a: an account was looked up without a staff token';
  END IF;
  BEGIN
    PERFORM 1 FROM staff_reset_authenticator(repeat('00', 32), 'lost.phone@example.test', why, how, '192.0.2.12');
    RAISE EXCEPTION 'FAIL T189a: an authenticator was reset without a staff token';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM 1 FROM staff_reset_authenticator(tok, 'lost.phone@example.test', 'lost', how, '192.0.2.12');
    RAISE EXCEPTION 'FAIL T189b: an authenticator was reset without a reason';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM 1 FROM staff_reset_authenticator(tok, 'lost.phone@example.test', why, NULL, '192.0.2.12');
    RAISE EXCEPTION 'FAIL T189b: an authenticator was reset without saying how the person was checked';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM 1 FROM staff_reset_authenticator(tok, 'nobody@example.test', why, how, '192.0.2.12');
    RAISE EXCEPTION 'FAIL T189c: an account that does not exist was reset';
  EXCEPTION WHEN no_data_found THEN NULL; END;
  BEGIN
    PERFORM 1 FROM staff_reset_authenticator(tok, 'password.only@ledgerly.example', why, how, '192.0.2.12');
    RAISE EXCEPTION 'FAIL T189d: a staff member reset their own account';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM 1 FROM staff_reset_authenticator(tok, 'admin@access.test', why, how, '192.0.2.12');
    RAISE EXCEPTION 'FAIL T189e: an account without an authenticator was reset';
  EXCEPTION WHEN check_violation THEN NULL; END;

  SELECT * INTO r FROM staff_user_find(tok, ' Lost.Phone@Example.test ');
  IF r.account_name IS DISTINCT FROM 'Lost Phone' OR NOT r.authenticator OR r.recovery_codes <> 2 OR jsonb_array_length(r.companies) <> 2 THEN
    RAISE EXCEPTION 'FAIL T189f: the account to reset was not named as it is';
  END IF;
  SELECT * INTO r FROM staff_reset_authenticator(tok, ' Lost.Phone@Example.test ', why, how, '192.0.2.12');
  IF r.account_email IS DISTINCT FROM 'lost.phone@example.test' OR r.sign_ins_ended <> 2 OR r.recovery_codes_removed <> 2 OR r.companies_told <> 2 THEN
    RAISE EXCEPTION 'FAIL T189g: the reset did not end what it should (% sign-ins, % codes, % companies)', r.sign_ins_ended, r.recovery_codes_removed, r.companies_told;
  END IF;
  BEGIN
    PERFORM 1 FROM staff_reset_authenticator(tok, 'lost.phone@example.test', why, how, '192.0.2.12');
    RAISE EXCEPTION 'FAIL T189h: an authenticator already reset was reset again';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;
DO $$
DECLARE
  s3   constant uuid := '00000000-0000-0000-0000-0000000005f3';
  lost constant uuid := '00000000-0000-0000-0000-0000000189a1';
  has  constant uuid := '00000000-0000-0000-0000-0000000189a2';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = lost AND mfa_secret IS NULL AND mfa_confirmed_at IS NULL AND mfa_last_step IS NULL AND password = 'kept-password')
     OR EXISTS (SELECT 1 FROM user_recovery_codes WHERE user_id = lost) OR EXISTS (SELECT 1 FROM personal_access_tokens WHERE tokenable_id = lost) THEN
    RAISE EXCEPTION 'FAIL T189i: the authenticator, the recovery codes or a sign-in outlived the reset, or the password changed';
  END IF;
  IF (SELECT count(*) FROM memberships WHERE user_id = lost AND status = 'active' AND role IN ('viewer', 'bookkeeper')) <> 2 THEN
    RAISE EXCEPTION 'FAIL T189j: the reset changed a membership';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = has AND mfa_secret = repeat('t', 40) AND mfa_confirmed_at IS NOT NULL AND mfa_last_step = 5000)
     OR (SELECT count(*) FROM user_recovery_codes WHERE user_id = has) <> 1 OR (SELECT count(*) FROM personal_access_tokens WHERE tokenable_id = has) <> 1 THEN
    RAISE EXCEPTION 'FAIL T189k: the reset touched another person''s account';
  END IF;
  IF (SELECT count(*) FROM audit_log a JOIN memberships m ON m.id = a.subject_id AND m.company_id = a.company_id
       WHERE a.action = 'authenticator_reset' AND a.subject_type = 'membership' AND a.actor_type = 'system' AND m.user_id = lost
         AND a.company_id IN ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b')) <> 2
     OR (SELECT count(*) FROM audit_log WHERE action = 'authenticator_reset') <> 2 THEN
    RAISE EXCEPTION 'FAIL T189l: the reset is not in each of the person''s companies'' audit log, once';
  END IF;
  IF (SELECT count(*) FROM staff_log WHERE staff_id = s3 AND action = 'authenticator_reset' AND ip = '192.0.2.12'
        AND detail->>'user_id' = lost::text AND detail->>'email' = 'lost.phone@example.test'
        AND detail->>'reason' = 'Phone stolen on 9 Dec, no recovery codes left'
        AND detail->>'checked' = 'Called back on the number on the company profile') <> 1
     OR (SELECT count(*) FROM staff_log WHERE action = 'authenticator_reset') <> 1 THEN
    RAISE EXCEPTION 'FAIL T189m: the reset is not in the staff log with its reason and how the person was checked';
  END IF;
  -- Nine more in the log within the hour: the tenth was the last this staff member may do for now.
  INSERT INTO staff_log (staff_id, action, detail) SELECT s3, 'authenticator_reset', '{}'::jsonb FROM generate_series(1, 9);
END $$;
SET ROLE ledgerly_web;
DO $$ BEGIN
  BEGIN
    PERFORM 1 FROM staff_reset_authenticator(repeat('9a', 32), 'has.phone@example.test', 'Phone stolen on 9 Dec, no recovery codes left',
                                             'Called back on the number on the company profile', '192.0.2.12');
    RAISE EXCEPTION 'FAIL T189n: a staff member reset more than 10 authenticators in an hour';
  EXCEPTION WHEN program_limit_exceeded THEN NULL; END;
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = '00000000-0000-0000-0000-0000000189a2' AND mfa_confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'FAIL T189n: a refused reset still cleared an authenticator';
  END IF;
  PERFORM staff_sign_out(repeat('9a', 32));
  RAISE NOTICE 'PASS T189 support resets a lost authenticator only with a staff token, a reason and a check; the reset ends every sign-in, touches nobody else and is on record';
END $$;
RESET ROLE;
DROP TABLE personal_access_tokens;
SET ROLE ledgerly_web;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', false),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', false) \gset ignore_

-- T190: published exchange rates (146) are public reference data every company reads and no company writes. The
-- application role has no INSERT, UPDATE or DELETE on the table; rows come only through publish_rate(), outside any
-- company, one checked rate at a time; the same source, day, pair and figure again corrects the rate; nothing is deleted.
DO $$
DECLARE
  bad record;
BEGIN
  BEGIN
    INSERT INTO published_rates (source, rate_date, base_currency, currency, figure, rate) VALUES ('nbe', '2026-01-05', 'ETB', 'USD', 'weighted_average', 150);
    RAISE EXCEPTION 'FAIL T190a: the application role wrote a published rate directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE published_rates SET rate = 1;
    RAISE EXCEPTION 'FAIL T190b: the application role changed published rates directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM published_rates;
    RAISE EXCEPTION 'FAIL T190c: the application role deleted published rates';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM publish_rate('nbe', '2026-01-05', 'ETB', 'USD', 'weighted_average', 150.1234);
    RAISE EXCEPTION 'FAIL T190d: a rate was published inside a company''s context';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('app.company_id', '', true), set_config('app.user_id', '', true);
  PERFORM publish_rate('nbe', '2026-01-05', 'ETB', 'USD', 'weighted_average', 150.1234);
  PERFORM publish_rate('nbe', '2026-01-05', 'ETB', 'USD', 'buying', 150.1234);
  PERFORM publish_rate('nbe', '2026-01-05', 'ETB', 'USD', 'weighted_average', 150.123456);   -- the same key again corrects it
  PERFORM publish_rate('frankfurter', '2026-01-05', 'USD', 'ETB', 'reference', 150.12);
  PERFORM publish_rate('frankfurter_nbe', '2026-01-05', 'USD', 'ETB', 'reference', 150.1234);
  IF (SELECT count(*) FROM published_rates) <> 4 THEN
    RAISE EXCEPTION 'FAIL T190e: four published rates expected, % found', (SELECT count(*) FROM published_rates);
  END IF;
  IF (SELECT rate FROM published_rates WHERE source = 'nbe' AND figure = 'weighted_average') <> 150.123456 THEN
    RAISE EXCEPTION 'FAIL T190f: the same source, day, pair and figure again did not correct the rate';
  END IF;

  -- Each of these is refused: an unknown source, a lower-case or equal currency, an unknown figure, a figure or base
  -- the source does not publish, no rate, a negative one, more than 6 places, a date before 2024 or in the future.
  FOR bad IN SELECT * FROM (VALUES
      ('ecb', DATE '2026-01-05', 'USD', 'ETB', 'reference', 150::numeric),
      ('frankfurter_', DATE '2026-01-05', 'USD', 'ETB', 'reference', 150),
      ('nbe', DATE '2026-01-05', 'ETB', 'usd', 'buying', 150),
      ('nbe', DATE '2026-01-05', 'ETB', 'ETB', 'buying', 150),
      ('nbe', DATE '2026-01-05', 'ETB', 'USD', 'middle', 150),
      ('nbe', DATE '2026-01-05', 'ETB', 'USD', 'reference', 150),
      ('nbe', DATE '2026-01-05', 'USD', 'EUR', 'buying', 150),
      ('frankfurter', DATE '2026-01-05', 'USD', 'ETB', 'buying', 150),
      ('frankfurter', DATE '2026-01-05', 'EUR', 'ETB', 'reference', 150),
      ('nbe', DATE '2026-01-05', 'ETB', 'USD', 'buying', NULL),
      ('nbe', DATE '2026-01-05', 'ETB', 'USD', 'buying', 0),
      ('nbe', DATE '2026-01-05', 'ETB', 'USD', 'buying', -150),
      ('nbe', DATE '2026-01-05', 'ETB', 'USD', 'buying', 150.1234567),
      ('nbe', DATE '2023-12-31', 'ETB', 'USD', 'buying', 150),
      ('nbe', DATE '2999-01-01', 'ETB', 'USD', 'buying', 150)
    ) AS t (source, day, base, currency, figure, rate) LOOP
    BEGIN
      PERFORM publish_rate(bad.source, bad.day, bad.base, bad.currency, bad.figure, bad.rate);
      RAISE EXCEPTION 'FAIL T190g: a rate that is not one was published (%, %, %, %, %, %)', bad.source, bad.day, bad.base, bad.currency, bad.figure, bad.rate;
    EXCEPTION WHEN check_violation THEN NULL; END;
  END LOOP;
  IF (SELECT count(*) FROM published_rates) <> 4 THEN
    RAISE EXCEPTION 'FAIL T190h: a refused rate was kept';
  END IF;

  -- Inside a company the rates are read, the same for every company.
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  IF (SELECT count(*) FROM published_rates) <> 4 THEN
    RAISE EXCEPTION 'FAIL T190i: a company does not read the published rates';
  END IF;
  RAISE NOTICE 'PASS T190 published rates are read by every company and written only through the checked function, outside any company';
END $$;
RESET ROLE;
DELETE FROM published_rates;
SET ROLE ledgerly_web;

-- T192: transfers between accounts (148). A transfer is between two different active bank, wallet or cash accounts of
-- the company, each amount in its account's currency, made by the person signed in, on its own posted entry of its
-- date; it agrees with that entry (the account it left moved by the amount sent and the fee, the account it reached by
-- the amount received). A posted transfer is not rewritten or removed; it is voided only once its entry is reversed
-- and replaced only once its entry is replaced by the edit (142), and the replacement is the next version under its
-- number, on the entry written in place of the old one. Another company sees and writes none of it. The application
-- role cannot run the one-time fill. Company A as f1. Rolled back.
DO $$
DECLARE
  a   constant uuid := '00000000-0000-0000-0000-00000000000a';
  f1  constant uuid := '00000000-0000-0000-0000-0000000000f1';
  f2  constant uuid := '00000000-0000-0000-0000-0000000000f2';
  ba  constant uuid := '00000000-0000-0000-0000-000000192a01';   -- a bank account
  ca  constant uuid := '00000000-0000-0000-0000-000000192a02';   -- a cash account
  ex  constant uuid := '00000000-0000-0000-0000-000000192a03';   -- bank charges
  inc constant uuid := '00000000-0000-0000-0000-000000192a04';   -- not a money account
  t1  constant uuid := '00000000-0000-0000-0000-000000192d01';   -- 300.00 and a 5.00 fee, edited
  t2  constant uuid := '00000000-0000-0000-0000-000000192d02';   -- every transfer that must be refused
  t3  constant uuid := '00000000-0000-0000-0000-000000192d03';   -- t1 as edited: 350.00, then voided
  e1  constant uuid := '00000000-0000-0000-0000-000000192e01';   -- t1's entry
  m1  constant uuid := '00000000-0000-0000-0000-000000192e02';   -- its mirror
  s1  constant uuid := '00000000-0000-0000-0000-000000192e03';   -- its successor, t3's entry
  e2  constant uuid := '00000000-0000-0000-0000-000000192e04';   -- t2's entry: 90.00
  e9  constant uuid := '00000000-0000-0000-0000-000000192e05';   -- a manual journal
  r1  constant uuid := '00000000-0000-0000-0000-000000192e06';   -- the reversal of s1
  n int;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
    INSERT INTO accounts (id, company_id, code, name, type, subtype) VALUES
      (ba, a, '19201', 'Bank T192', 'asset', 'bank'), (ca, a, '19202', 'Till T192', 'asset', 'cash'),
      (ex, a, '19203', 'Bank charges T192', 'expense', NULL), (inc, a, '19204', 'Other income T192', 'income', NULL);
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
      (e1, a, 91921, '2027-07-28', 'ETB', 'transfer', t1), (e2, a, 91922, '2027-07-28', 'ETB', 'transfer', t2);
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (e9, a, 91923, '2027-07-28', 'ETB', 'manual');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, description, debit, credit, amount_txn) VALUES
      (a, e1, 1, ca, 'Transfer in', 300, 0, 300), (a, e1, 2, ba, 'Transfer out', 0, 300, -300),
      (a, e1, 3, ex, 'Transfer fee', 5, 0, 5), (a, e1, 4, ba, 'Transfer fee', 0, 5, -5),
      (a, e2, 1, ca, 'Transfer in', 90, 0, 90), (a, e2, 2, ba, 'Transfer out', 0, 90, -90),
      (a, e9, 1, ca, NULL, 10, 0, 10), (a, e9, 2, inc, NULL, 0, 10, -10);

    -- a: what a transfer is made of.
    BEGIN
      INSERT INTO transfers (id, company_id, number, transfer_date, from_account_id, to_account_id, currency, received_currency, amount, amount_received, journal_entry_id, created_by)
      VALUES (t2, a, 2, '2027-07-28', ba, inc, 'ETB', 'ETB', 90, 90, e2, f1);
      RAISE EXCEPTION 'FAIL T192a: money was transferred into an account that is not a bank, wallet or cash account';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO transfers (id, company_id, number, transfer_date, from_account_id, to_account_id, currency, received_currency, amount, amount_received, journal_entry_id, created_by)
      VALUES (t2, a, 2, '2027-07-28', ba, ba, 'ETB', 'ETB', 90, 90, e2, f1);
      RAISE EXCEPTION 'FAIL T192a: a transfer went from an account to itself';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO transfers (id, company_id, number, transfer_date, from_account_id, to_account_id, currency, received_currency, amount, amount_received, journal_entry_id, created_by)
      VALUES (t2, a, 2, '2027-07-28', ba, ca, 'USD', 'ETB', 90, 90, e2, f1);
      RAISE EXCEPTION 'FAIL T192a: an amount was kept in a currency that is not its account''s';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO transfers (id, company_id, number, transfer_date, from_account_id, to_account_id, currency, received_currency, amount, amount_received, journal_entry_id, created_by)
      VALUES (t2, a, 2, '2027-07-28', ba, ca, 'ETB', 'ETB', 90, 80, e2, f1);
      RAISE EXCEPTION 'FAIL T192a: within one currency less arrived than was sent';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO transfers (id, company_id, number, transfer_date, from_account_id, to_account_id, currency, received_currency, amount, amount_received, journal_entry_id, created_by)
      VALUES (t2, a, 2, '2027-07-28', ba, ca, 'ETB', 'ETB', 90, 90, e2, f2);
      RAISE EXCEPTION 'FAIL T192a: a transfer was made in the name of someone not signed in';
    EXCEPTION WHEN check_violation THEN NULL; END;

    -- b: its entry is its own, posted, of its date.
    BEGIN
      INSERT INTO transfers (id, company_id, number, transfer_date, from_account_id, to_account_id, currency, received_currency, amount, amount_received, journal_entry_id, created_by)
      VALUES (t2, a, 2, '2027-07-29', ba, ca, 'ETB', 'ETB', 90, 90, e2, f1);
      RAISE EXCEPTION 'FAIL T192b: a transfer was dated off its entry';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO transfers (id, company_id, number, transfer_date, from_account_id, to_account_id, currency, received_currency, amount, amount_received, journal_entry_id, created_by)
      VALUES (t2, a, 2, '2027-07-28', ba, ca, 'ETB', 'ETB', 300, 300, e1, f1);
      RAISE EXCEPTION 'FAIL T192b: a transfer took another transfer''s entry';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO transfers (id, company_id, number, transfer_date, from_account_id, to_account_id, currency, received_currency, amount, amount_received, journal_entry_id, created_by)
      VALUES (t2, a, 2, '2027-07-28', ba, ca, 'ETB', 'ETB', 10, 10, e9, f1);
      RAISE EXCEPTION 'FAIL T192b: a transfer took a manual journal as its entry';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO transfers (id, company_id, number, transfer_date, from_account_id, to_account_id, currency, received_currency, amount, amount_received, journal_entry_id, out_entry_id, created_by)
      VALUES (t2, a, 2, '2027-07-28', ba, ca, 'ETB', 'ETB', 90, 90, e2, e1, f1);
      RAISE EXCEPTION 'FAIL T192b: a transfer in one currency was given two entries';
    EXCEPTION WHEN check_violation THEN NULL; END;

    -- c: it agrees with its entry.
    INSERT INTO transfers (id, company_id, number, transfer_date, from_account_id, to_account_id, currency, received_currency, amount, amount_received, fee, memo, journal_entry_id, created_by)
    VALUES (t1, a, 1, '2027-07-28', ba, ca, 'ETB', 'ETB', 300, 300, 5, 'Float', e1, f1);
    SET CONSTRAINTS transfers_add_up IMMEDIATE;   -- t1 adds up
    BEGIN
      INSERT INTO transfers (id, company_id, number, transfer_date, from_account_id, to_account_id, currency, received_currency, amount, amount_received, journal_entry_id, created_by)
      VALUES (t2, a, 2, '2027-07-28', ba, ca, 'ETB', 'ETB', 100, 100, e2, f1);
      RAISE EXCEPTION 'FAIL T192c: a transfer says 100.00 and its entry 90.00';
    EXCEPTION WHEN check_violation THEN
      IF SQLERRM NOT LIKE '%not the amount sent%' THEN RAISE; END IF;
    END;
    BEGIN
      INSERT INTO transfers (id, company_id, number, transfer_date, from_account_id, to_account_id, currency, received_currency, amount, amount_received, fee, journal_entry_id, created_by)
      VALUES (t2, a, 2, '2027-07-28', ba, ca, 'ETB', 'ETB', 85, 85, 5, e2, f1);
      RAISE EXCEPTION 'FAIL T192c: a transfer says 85.00 arrived and its entry 90.00';
    EXCEPTION WHEN check_violation THEN
      IF SQLERRM NOT LIKE '%not the amount received%' THEN RAISE; END IF;
    END;
    SET CONSTRAINTS transfers_add_up DEFERRED;
    BEGIN
      INSERT INTO transfers (id, company_id, number, transfer_date, from_account_id, to_account_id, currency, received_currency, amount, amount_received, journal_entry_id, created_by)
      VALUES (t2, a, 1, '2027-07-28', ba, ca, 'ETB', 'ETB', 90, 90, e2, f1);
      RAISE EXCEPTION 'FAIL T192c: two transfers took one number';
    EXCEPTION WHEN unique_violation THEN NULL; END;

    -- d: a posted transfer is not rewritten or removed, and moves only with its entry.
    BEGIN
      UPDATE transfers SET memo = 'Rewritten' WHERE id = t1;
      RAISE EXCEPTION 'FAIL T192d: a posted transfer was rewritten';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE transfers SET amount = 301 WHERE id = t1;
      RAISE EXCEPTION 'FAIL T192d: a posted transfer''s amount was changed';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      DELETE FROM transfers WHERE id = t1;
      RAISE EXCEPTION 'FAIL T192d: a transfer was removed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      UPDATE transfers SET status = 'voided', voided_at = now(), voided_by = f1, void_reason = 'Not sent' WHERE id = t1;
      RAISE EXCEPTION 'FAIL T192d: a transfer was voided with its entry standing';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE transfers SET status = 'replaced' WHERE id = t1;
      RAISE EXCEPTION 'FAIL T192d: a transfer was replaced with its entry standing';
    EXCEPTION WHEN check_violation THEN NULL; END;

    -- e: the edit (142). t1's entry replaced, cancelled by m1 on its date, and s1 written in its place under its number;
    -- t1 replaced by t3, version 2 under number 1.
    UPDATE journal_entries SET status = 'replaced' WHERE company_id = a AND id = e1;
    BEGIN
      UPDATE transfers SET status = 'voided', voided_at = now(), voided_by = f1, void_reason = 'Not sent' WHERE id = t1;
      RAISE EXCEPTION 'FAIL T192e: a transfer was voided though its entry was replaced by an edit, not reversed';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (m1, a, 91921, '2027-07-28', 'ETB', 'reversal', e1, 'replaced');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, description, debit, credit, amount_txn) VALUES
      (a, m1, 1, ca, 'Transfer in', 0, 300, -300), (a, m1, 2, ba, 'Transfer out', 300, 0, 300),
      (a, m1, 3, ex, 'Transfer fee', 0, 5, -5), (a, m1, 4, ba, 'Transfer fee', 5, 0, 5);
    UPDATE transfers SET status = 'replaced' WHERE id = t1;
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, replaces_id) VALUES (s1, a, 91921, '2027-07-29', 'ETB', 'transfer', t3, e1);
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, description, debit, credit, amount_txn) VALUES
      (a, s1, 1, ca, 'Transfer in', 350, 0, 350), (a, s1, 2, ba, 'Transfer out', 0, 350, -350);
    BEGIN
      INSERT INTO transfers (id, company_id, number, version, replaces_id, edit_reason, transfer_date, from_account_id, to_account_id, currency, received_currency, amount, amount_received, journal_entry_id, created_by)
      VALUES (t3, a, 1, 3, t1, 'It was 350', '2027-07-29', ba, ca, 'ETB', 'ETB', 350, 350, s1, f1);
      RAISE EXCEPTION 'FAIL T192e: an edit skipped a version';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO transfers (id, company_id, number, version, replaces_id, edit_reason, transfer_date, from_account_id, to_account_id, currency, received_currency, amount, amount_received, journal_entry_id, created_by)
      VALUES (t3, a, 7, 2, t1, 'It was 350', '2027-07-29', ba, ca, 'ETB', 'ETB', 350, 350, s1, f1);
      RAISE EXCEPTION 'FAIL T192e: an edit took another number';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO transfers (id, company_id, number, version, transfer_date, from_account_id, to_account_id, currency, received_currency, amount, amount_received, journal_entry_id, created_by)
      VALUES (t3, a, 1, 2, '2027-07-29', ba, ca, 'ETB', 'ETB', 350, 350, s1, f1);
      RAISE EXCEPTION 'FAIL T192e: a second version was kept without the version it replaces and the reason';
    EXCEPTION WHEN check_violation OR unique_violation THEN NULL; END;
    INSERT INTO transfers (id, company_id, number, version, replaces_id, edit_reason, transfer_date, from_account_id, to_account_id, currency, received_currency, amount, amount_received, journal_entry_id, created_by)
    VALUES (t3, a, 1, 2, t1, 'It was 350', '2027-07-29', ba, ca, 'ETB', 'ETB', 350, 350, s1, f1);
    SET CONSTRAINTS transfers_add_up IMMEDIATE;   -- t3 adds up
    SET CONSTRAINTS transfers_add_up DEFERRED;
    BEGIN
      UPDATE transfers SET status = 'posted' WHERE id = t1;
      RAISE EXCEPTION 'FAIL T192e: a replaced transfer stood again';
    EXCEPTION WHEN check_violation OR unique_violation THEN NULL; END;
    IF (SELECT count(*) FROM transfers WHERE company_id = a AND number = 1 AND status = 'posted') <> 1 THEN
      RAISE EXCEPTION 'FAIL T192e: not one standing transfer under the number';
    END IF;

    -- f: the void. t3's entry reversed by r1, then t3 voided by the person signed in; a voided transfer stays voided.
    UPDATE journal_entries SET status = 'reversed' WHERE company_id = a AND id = s1;
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES (r1, a, 91924, '2027-07-29', 'ETB', 'reversal', s1);
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, description, debit, credit, amount_txn) VALUES
      (a, r1, 1, ca, 'Transfer in', 0, 350, -350), (a, r1, 2, ba, 'Transfer out', 350, 0, 350);
    BEGIN
      UPDATE transfers SET status = 'voided', voided_at = now(), voided_by = f2, void_reason = 'Not sent' WHERE id = t3;
      RAISE EXCEPTION 'FAIL T192f: a transfer was voided in the name of someone not signed in';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE transfers SET status = 'voided' WHERE id = t3;
      RAISE EXCEPTION 'FAIL T192f: a transfer was voided without when and why';
    EXCEPTION WHEN check_violation THEN NULL; END;
    UPDATE transfers SET status = 'voided', voided_at = now(), voided_by = f1, void_reason = 'Not sent' WHERE id = t3;
    BEGIN
      UPDATE transfers SET status = 'posted', voided_at = NULL, voided_by = NULL, void_reason = NULL WHERE id = t3;
      RAISE EXCEPTION 'FAIL T192f: a voided transfer stood again';
    EXCEPTION WHEN check_violation THEN NULL; END;
    IF NOT state_transition_allowed('transfer', 'posted', 'voided') OR NOT state_transition_allowed('transfer', 'posted', 'replaced')
       OR state_transition_allowed('transfer', 'voided', 'posted') OR state_transition_allowed('transfer', 'replaced', 'posted') THEN
      RAISE EXCEPTION 'FAIL T192f: transfer''s transitions are not as configured';
    END IF;

    -- g: another company sees none of it and writes none of it; the application role does not run the fill.
    PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', f2::text, true);
    SELECT count(*) INTO n FROM transfers WHERE id IN (t1, t3);
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL T192g: another company saw a transfer'; END IF;
    UPDATE transfers SET status = 'posted' WHERE id IN (t1, t3);
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL T192g: another company changed a transfer'; END IF;
    BEGIN
      INSERT INTO transfers (id, company_id, number, transfer_date, from_account_id, to_account_id, currency, received_currency, amount, amount_received, journal_entry_id, created_by)
      VALUES (t2, a, 2, '2027-07-28', ba, ca, 'ETB', 'ETB', 90, 90, e2, f2);
      RAISE EXCEPTION 'FAIL T192g: another company wrote a transfer into this one';
    EXCEPTION WHEN insufficient_privilege OR check_violation THEN NULL; END;
    PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
    BEGIN
      PERFORM transfers_fill();
      RAISE EXCEPTION 'FAIL T192g: the application role ran the fill';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace JOIN pg_roles r ON r.oid = c.relowner
                WHERE s.nspname = 'public' AND c.relname = 'transfers' AND r.rolname IN ('ledgerly_app', 'ledgerly_web')) THEN
      RAISE EXCEPTION 'FAIL T192g: the application role owns transfers';
    END IF;
    RAISE SQLSTATE 'P0192';
  EXCEPTION WHEN SQLSTATE 'P0192' THEN NULL; END;
  RAISE NOTICE 'PASS T192 transfers name their own entry, agree with it, are never rewritten, and are voided with their entry reversed or replaced with it replaced';
END $$;

-- T192 (the fill): transfers posted before 148 had no record. transfers_fill() gives each one: one for an entry with
-- its line out and its line in, one for the two entries between two foreign currencies (the entry out, and the entry in
-- of the same day under the next number that takes the same amount off "Money between currencies"), numbered by date
-- and then entry number, each entry given its transfer and nothing else changed; the ledger's guard is back as it was
-- afterwards. Half a pair stops it. Run as the owner role, as the migration does, on entries planted in company A.
-- Rolled back.
RESET ROLE;
DO $$
DECLARE
  a   constant uuid := '00000000-0000-0000-0000-00000000000a';
  ba  constant uuid := '00000000-0000-0000-0000-000000192b01';
  ca  constant uuid := '00000000-0000-0000-0000-000000192b02';
  ex  constant uuid := '00000000-0000-0000-0000-000000192b03';
  us  constant uuid := '00000000-0000-0000-0000-000000192b04';   -- a dollar account
  eu  constant uuid := '00000000-0000-0000-0000-000000192b05';   -- a euro account
  tr  constant uuid := '00000000-0000-0000-0000-000000192b06';   -- money between currencies
  fx  constant uuid := '00000000-0000-0000-0000-000000192b07';   -- exchange gain or loss
  l1  constant uuid := '00000000-0000-0000-0000-000000192f01';   -- 200.00 and a 3.00 fee, bank to till, 20 July
  l2  constant uuid := '00000000-0000-0000-0000-000000192f02';   -- 100.00 dollars out, 19 July
  l3  constant uuid := '00000000-0000-0000-0000-000000192f03';   -- 90.00 euros in, 19 July
  l4  constant uuid := '00000000-0000-0000-0000-000000192f04';   -- 10.00 dollars out with nothing in
  first_number int;
  pair record;
  single record;
  n int;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', '', true);
    SELECT coalesce(max(number), 0) INTO first_number FROM transfers WHERE company_id = a;
    INSERT INTO company_currencies (company_id, currency) VALUES (a, 'USD'), (a, 'EUR') ON CONFLICT DO NOTHING;
    INSERT INTO accounts (id, company_id, code, name, type, subtype, currency, system_key) VALUES
      (ba, a, '19211', 'Bank T192', 'asset', 'bank', NULL, NULL), (ca, a, '19212', 'Till T192', 'asset', 'cash', NULL, NULL),
      (ex, a, '19213', 'Bank charges T192', 'expense', NULL, NULL, NULL),
      (us, a, '19214', 'Dollars T192', 'asset', 'bank', 'USD', NULL), (eu, a, '19215', 'Euros T192', 'asset', 'bank', 'EUR', NULL),
      (tr, a, '19216', 'Money between currencies T192', 'asset', NULL, NULL, 'currency_transit'),
      (fx, a, '19217', 'Exchange differences T192', 'income', NULL, NULL, NULL);
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, fx_rate, memo, source_type) VALUES
      (l1, a, 91931, '2027-07-20', 'ETB', 1, 'Float for the till', 'transfer'),
      (l2, a, 91932, '2027-07-19', 'USD', 150, 'Dollars to euros (USD out)', 'transfer'),
      (l3, a, 91933, '2027-07-19', 'EUR', 170, 'Dollars to euros (EUR in)', 'transfer');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, description, debit, credit, amount_txn) VALUES
      (a, l1, 1, ca, 'Transfer in', 200, 0, 200), (a, l1, 2, ba, 'Transfer out', 0, 200, -200),
      (a, l1, 3, ex, 'Transfer fee', 3, 0, 3), (a, l1, 4, ba, 'Transfer fee', 0, 3, -3),
      (a, l2, 1, us, 'Transfer out', 0, 15000, -100), (a, l2, 2, tr, 'To Euros T192 in EUR', 15000, 0, 0),
      (a, l3, 1, eu, 'Transfer in', 15300, 0, 90), (a, l3, 2, tr, 'From Dollars T192 in USD', 0, 15000, 0),
      (a, l3, 3, fx, 'Exchange gain on transfer', 0, 300, 0);

    n := transfers_fill();
    IF n <> 2 THEN RAISE EXCEPTION 'FAIL T192h: the fill made % transfers of one entry and one pair, not 2', n; END IF;
    SELECT * INTO pair FROM transfers WHERE company_id = a AND journal_entry_id = l3;
    SELECT * INTO single FROM transfers WHERE company_id = a AND journal_entry_id = l1;
    IF pair.out_entry_id IS DISTINCT FROM l2 OR pair.number <> first_number + 1 OR pair.status <> 'posted'
       OR pair.from_account_id <> us OR pair.to_account_id <> eu OR pair.currency <> 'USD' OR pair.received_currency <> 'EUR'
       OR pair.amount <> 100 OR pair.amount_received <> 90 OR pair.fee <> 0 OR pair.fx_rate <> 150 OR pair.fx_rate_to <> 170
       OR pair.memo IS DISTINCT FROM 'Dollars to euros' OR pair.transfer_date <> '2027-07-19' THEN
      RAISE EXCEPTION 'FAIL T192h: the two entries between two currencies were not filled in as one transfer: %', to_jsonb(pair);
    END IF;
    IF single.out_entry_id IS NOT NULL OR single.number <> first_number + 2 OR single.status <> 'posted'
       OR single.from_account_id <> ba OR single.to_account_id <> ca OR single.currency <> 'ETB' OR single.received_currency <> 'ETB'
       OR single.amount <> 200 OR single.amount_received <> 200 OR single.fee <> 3 OR single.fx_rate IS NOT NULL
       OR single.memo IS DISTINCT FROM 'Float for the till' THEN
      RAISE EXCEPTION 'FAIL T192h: the entry was not filled in as its transfer: %', to_jsonb(single);
    END IF;
    IF (SELECT count(*) FROM journal_entries WHERE company_id = a AND (id, source_id) IN ((l1, single.id), (l2, pair.id), (l3, pair.id))
           AND status = 'posted' AND source_type = 'transfer') <> 3 THEN
      RAISE EXCEPTION 'FAIL T192h: the entries were not given their transfer, or something else on them changed';
    END IF;
    IF (SELECT next_value FROM company_sequences WHERE company_id = a AND key = 'transfer') <> first_number + 3 THEN
      RAISE EXCEPTION 'FAIL T192h: the next transfer number does not follow the filled ones';
    END IF;
    SET CONSTRAINTS ALL IMMEDIATE;   -- every entry balances, and each transfer agrees with its entries
    SET CONSTRAINTS ALL DEFERRED;
    IF transfers_fill() <> 0 THEN RAISE EXCEPTION 'FAIL T192h: the fill, run again, made a transfer'; END IF;

    -- The ledger's guard is back: an entry's source is not changed again, by anyone.
    BEGIN
      UPDATE journal_entries SET source_id = NULL WHERE company_id = a AND id = l1;
      RAISE EXCEPTION 'FAIL T192i: an entry''s source was changed after the fill';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      UPDATE journal_entries SET source_id = pair.id WHERE company_id = a AND id = l1;
      RAISE EXCEPTION 'FAIL T192i: an entry was moved to another transfer after the fill';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;

    -- Half a pair (dollars out, nothing in): the fill stops, and nothing it did is kept.
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, fx_rate, memo, source_type) VALUES (l4, a, 91940, '2027-07-21', 'USD', 150, 'Dollars out', 'transfer');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, description, debit, credit, amount_txn) VALUES
      (a, l4, 1, us, 'Transfer out', 0, 1500, -10), (a, l4, 2, tr, 'To Euros T192 in EUR', 1500, 0, 0);
    BEGIN
      PERFORM transfers_fill();
      RAISE EXCEPTION 'FAIL T192j: the fill passed over an entry it could not read';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM NOT LIKE '%without their transfer%' THEN RAISE; END IF;
    END;
    BEGIN
      UPDATE journal_entries SET source_id = pair.id WHERE company_id = a AND id = l4;
      RAISE EXCEPTION 'FAIL T192j: the ledger''s guard was left aside by a fill that stopped';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    RAISE SQLSTATE 'P0192';
  EXCEPTION WHEN SQLSTATE 'P0192' THEN NULL; END;
  RAISE NOTICE 'PASS T192 the fill gives every earlier transfer its record, pairs the two entries between two currencies, and stops at what it cannot read';
END $$;
SET ROLE ledgerly_web;

-- T193: a posted expense is edited more than once (149). An expense is paid on the spot, so saved again it stays
-- 'posted' (it used to turn 'paid', and a paid document is neither edited nor voided); an expense left 'paid' before
-- 149 is edited too, on the same terms as a posted one: its current version saved, re-posted with another entry. A
-- paid invoice and a paid bill are still refused, and the application role changes a posted expense no other way.
-- One transaction, rolled back: the owner switches the state machine off for one statement to leave an expense
-- 'paid' as before 149, which the application role can no longer do.
BEGIN;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  c1   constant uuid := '00000000-0000-0000-0000-0000000000c1';   -- a customer
  c8   constant uuid := '00000000-0000-0000-0000-0000000000c8';   -- a supplier (T40)
  bank constant uuid := '00000000-0000-0000-0000-000000000a10';
  ar   constant uuid := '00000000-0000-0000-0000-000000000a11';
  ap   constant uuid := '00000000-0000-0000-0000-000000000a22';
  sal  constant uuid := '00000000-0000-0000-0000-000000000a40';
  ex   constant uuid := '00000000-0000-0000-0000-000000193d01';
  iv   constant uuid := '00000000-0000-0000-0000-000000193d02';
  bl   constant uuid := '00000000-0000-0000-0000-000000193d03';
  e1   constant uuid := '00000000-0000-0000-0000-000000193e01';   -- the expense as first posted
  e2   constant uuid := '00000000-0000-0000-0000-000000193e02';   -- after its first edit
  e3   constant uuid := '00000000-0000-0000-0000-000000193e03';   -- after its second
  ei   constant uuid := '00000000-0000-0000-0000-000000193e05';
  eb   constant uuid := '00000000-0000-0000-0000-000000193e06';
BEGIN
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES
    (e1, a, 91931, '2027-07-02', 'ETB', 'expense'), (e2, a, 91932, '2027-07-02', 'ETB', 'expense'),
    (e3, a, 91933, '2027-07-02', 'ETB', 'expense'),
    (ei, a, 91935, '2027-07-02', 'ETB', 'invoice'), (eb, a, 91936, '2027-07-02', 'ETB', 'bill');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (a, e1, 1, sal, 250, 0), (a, e1, 2, bank, 0, 250), (a, e2, 1, sal, 300, 0), (a, e2, 2, bank, 0, 300),
    (a, e3, 1, sal, 320, 0), (a, e3, 2, bank, 0, 320),
    (a, ei, 1, ar, 100, 0), (a, ei, 2, sal, 0, 100), (a, eb, 1, sal, 100, 0), (a, eb, 2, ap, 0, 100);
  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due, paid_from_account_id, payment_method) VALUES
    (ex, a, 'expense', 'EXP-T193', c8, '2027-07-02', 'ETB', 250, 250, bank, 'cash');
  UPDATE documents SET status = 'posted', amount_due = 0, journal_entry_id = e1 WHERE id = ex;
  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due) VALUES
    (iv, a, 'invoice', 'INV-T193', c1, '2027-07-02', 'ETB', 100, 100), (bl, a, 'bill', 'BILL-T193', c8, '2027-07-02', 'ETB', 100, 100);
  UPDATE documents SET status = 'posted', journal_entry_id = ei WHERE id = iv;
  UPDATE documents SET status = 'posted', journal_entry_id = eb WHERE id = bl;

  -- a, b, c: the application role changes a posted expense in no other way than the edit.
  BEGIN
    UPDATE documents SET notes = 'T193' WHERE id = ex;
    RAISE EXCEPTION 'FAIL T193a: a posted expense was changed with no version saved and no new entry';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE documents SET total = 300, journal_entry_id = e2 WHERE id = ex;
    RAISE EXCEPTION 'FAIL T193b: a posted expense was re-posted before its version was saved';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  INSERT INTO document_versions (company_id, document_id, version, journal_entry_id, snapshot, reason, edited_by)
  SELECT a, d.id, 1, d.journal_entry_id, to_jsonb(d), 'T193 first edit', app_user_id() FROM documents d WHERE d.id = ex;
  BEGIN
    UPDATE documents SET total = 300 WHERE id = ex;
    RAISE EXCEPTION 'FAIL T193c: a posted expense was changed and kept its entry';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM documents WHERE id = ex;
    RAISE EXCEPTION 'FAIL T193c: a posted expense was deleted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- d: the first edit. Nothing is due on a total that is not nothing, and the expense is still 'posted'.
  UPDATE documents SET total = 300, journal_entry_id = e2 WHERE id = ex;
  IF (SELECT status FROM documents WHERE id = ex) <> 'posted' THEN
    RAISE EXCEPTION 'FAIL T193d: an edited expense is %, not posted', (SELECT status FROM documents WHERE id = ex);
  END IF;
  -- e: so the second edit goes the same way, and asks for its own version (the one saved is for the entry before).
  BEGIN
    UPDATE documents SET total = 320, journal_entry_id = e3 WHERE id = ex;
    RAISE EXCEPTION 'FAIL T193e: a second edit went through on the first edit''s saved version';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  INSERT INTO document_versions (company_id, document_id, version, journal_entry_id, snapshot, reason, edited_by)
  SELECT a, d.id, 2, d.journal_entry_id, to_jsonb(d), 'T193 second edit', app_user_id() FROM documents d WHERE d.id = ex;
  UPDATE documents SET total = 320, journal_entry_id = e3 WHERE id = ex;
  IF (SELECT status || ' ' || total::text FROM documents WHERE id = ex) <> 'posted 320.00' THEN
    RAISE EXCEPTION 'FAIL T193e: after two edits the expense is %', (SELECT status || ' ' || total::text FROM documents WHERE id = ex);
  END IF;
  -- f: an expense's paid states cannot be set by hand either.
  UPDATE documents SET status = 'paid' WHERE id = ex;
  IF (SELECT status FROM documents WHERE id = ex) <> 'posted' THEN
    RAISE EXCEPTION 'FAIL T193f: the application role set an expense paid';
  END IF;

  -- An invoice and a bill, paid in full: the paid states follow amount_due for them as they always did.
  UPDATE documents SET amount_due = 0 WHERE id IN (iv, bl);
  IF (SELECT count(*) FROM documents WHERE id IN (iv, bl) AND status = 'paid') <> 2 THEN
    RAISE EXCEPTION 'FAIL T193g: an invoice and a bill with nothing due are not paid';
  END IF;
END $$;

-- An expense left 'paid' by an edit before 149. (The table's one deferred check is run first: a table with checks
-- waiting cannot have a trigger switched off.)
SET CONSTRAINTS documents_out_of_scope_lines IMMEDIATE;
RESET ROLE;
ALTER TABLE documents DISABLE TRIGGER documents_state_machine;
UPDATE documents SET status = 'paid' WHERE id = '00000000-0000-0000-0000-000000193d01';
ALTER TABLE documents ENABLE TRIGGER documents_state_machine;
SET ROLE ledgerly_web;

DO $$
DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  bank constant uuid := '00000000-0000-0000-0000-000000000a10';
  ar   constant uuid := '00000000-0000-0000-0000-000000000a11';
  ap   constant uuid := '00000000-0000-0000-0000-000000000a22';
  sal  constant uuid := '00000000-0000-0000-0000-000000000a40';
  ex   constant uuid := '00000000-0000-0000-0000-000000193d01';
  iv   constant uuid := '00000000-0000-0000-0000-000000193d02';
  bl   constant uuid := '00000000-0000-0000-0000-000000193d03';
  e4   constant uuid := '00000000-0000-0000-0000-000000193e04';   -- the paid expense after its edit
  ei2  constant uuid := '00000000-0000-0000-0000-000000193e07';
  eb2  constant uuid := '00000000-0000-0000-0000-000000193e08';
BEGIN
  IF (SELECT status FROM documents WHERE id = ex) <> 'paid' THEN
    RAISE EXCEPTION 'FAIL T193h: the expense was not left paid for the test';
  END IF;
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES
    (e4, a, 91934, '2027-07-02', 'ETB', 'expense'), (ei2, a, 91937, '2027-07-02', 'ETB', 'invoice'), (eb2, a, 91938, '2027-07-02', 'ETB', 'bill');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (a, e4, 1, sal, 400, 0), (a, e4, 2, bank, 0, 400),
    (a, ei2, 1, ar, 90, 0), (a, ei2, 2, sal, 0, 90), (a, eb2, 1, sal, 90, 0), (a, eb2, 2, ap, 0, 90);

  -- h: a paid expense with no version saved for the entry it has is refused, with or without a new entry.
  BEGIN
    UPDATE documents SET total = 400, journal_entry_id = e4 WHERE id = ex;
    RAISE EXCEPTION 'FAIL T193h: a paid expense was edited before its version was saved';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE documents SET notes = 'T193' WHERE id = ex;
    RAISE EXCEPTION 'FAIL T193h: a paid expense was changed with no version saved and no new entry';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  INSERT INTO document_versions (company_id, document_id, version, journal_entry_id, snapshot, reason, edited_by)
  SELECT a, d.id, 3, d.journal_entry_id, to_jsonb(d), 'T193 third edit', app_user_id() FROM documents d WHERE d.id = ex;
  BEGIN
    UPDATE documents SET total = 400 WHERE id = ex;
    RAISE EXCEPTION 'FAIL T193h: a paid expense was changed and kept its entry';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE documents SET type = 'bill', paid_from_account_id = NULL, payment_method = NULL, journal_entry_id = e4 WHERE id = ex;
    RAISE EXCEPTION 'FAIL T193h: a paid expense was turned into a bill';
  EXCEPTION WHEN insufficient_privilege OR check_violation THEN NULL; END;

  -- i: with its version saved and a new entry it is edited, and is 'posted' again.
  UPDATE documents SET total = 400, journal_entry_id = e4 WHERE id = ex;
  IF (SELECT status || ' ' || total::text FROM documents WHERE id = ex) <> 'posted 400.00' THEN
    RAISE EXCEPTION 'FAIL T193i: the edited expense is %', (SELECT status || ' ' || total::text FROM documents WHERE id = ex);
  END IF;
  IF (SELECT count(*) FROM document_versions WHERE document_id = ex) <> 3 THEN
    RAISE EXCEPTION 'FAIL T193i: three versions expected for three edits';
  END IF;

  -- j, k: a paid invoice and a paid bill, version saved and a new entry at hand, are still refused.
  INSERT INTO document_versions (company_id, document_id, version, journal_entry_id, snapshot, reason, edited_by)
  SELECT a, d.id, 1, d.journal_entry_id, to_jsonb(d), 'T193', app_user_id() FROM documents d WHERE d.id IN (iv, bl);
  BEGIN
    UPDATE documents SET total = 90, journal_entry_id = ei2 WHERE id = iv;
    RAISE EXCEPTION 'FAIL T193j: a paid invoice was edited';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE documents SET total = 90, journal_entry_id = eb2 WHERE id = bl;
    RAISE EXCEPTION 'FAIL T193k: a paid bill was edited';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE documents SET type = 'expense', paid_from_account_id = bank, payment_method = 'cash', total = 90, journal_entry_id = eb2 WHERE id = bl;
    RAISE EXCEPTION 'FAIL T193k: a paid bill was edited by calling it an expense';
  EXCEPTION WHEN insufficient_privilege OR check_violation THEN NULL; END;

  -- l: and the edited expense is voided as any posted document is.
  UPDATE documents SET status = 'void' WHERE id = ex;
  IF (SELECT status FROM documents WHERE id = ex) <> 'void' THEN
    RAISE EXCEPTION 'FAIL T193l: an edited expense was not voided';
  END IF;
END $$;
ROLLBACK;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM documents WHERE number IN ('EXP-T193', 'INV-T193', 'BILL-T193')) THEN
    RAISE EXCEPTION 'FAIL T193m: the test left its documents behind';
  END IF;
  RAISE NOTICE 'PASS T193 a posted expense stays posted and is edited again and again; one left paid is edited too; a paid invoice or bill is not';
END $$;

-- T191: a posted payment or refund is edited in place (147). Every change the rule of 016 and 029 refused is still
-- refused: a column rewritten on its own, an entry taken away or swapped for one that is not written in its place, a
-- pinned column changed with the edit, a status moved with anything else, a delete. An edit is let through only as the
-- edit: the version before saved first (by the person signed in, numbered in turn, naming the entry the payment has),
-- the entry replaced by the edit of 142, the payment on its new entry's date. It is not edited below what was refunded
-- out of it; a refund is not edited above what its payment has unused; a payment on a standing bank deposit is not
-- edited. Versions are never changed or removed; another company sees and does none of it; the application role reads
-- and adds versions, nothing more, and owns nothing. Company A as f1, customer c1. Rolled back.
DO $$ DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  b    constant uuid := '00000000-0000-0000-0000-00000000000b';
  f1   constant uuid := '00000000-0000-0000-0000-0000000000f1';
  f2   constant uuid := '00000000-0000-0000-0000-0000000000f2';
  c1   constant uuid := '00000000-0000-0000-0000-0000000000c1';
  bank constant uuid := '00000000-0000-0000-0000-000000000a10';
  ar   constant uuid := '00000000-0000-0000-0000-000000000a11';
  ba   constant uuid := '00000000-0000-0000-0000-000000191a01';   -- a bank account deposits go into
  uf   constant uuid := '00000000-0000-0000-0000-000000191a02';   -- undeposited funds
  p1   constant uuid := '00000000-0000-0000-0000-000000191b01';   -- a payment received, edited
  r1   constant uuid := '00000000-0000-0000-0000-000000191b02';   -- a refund out of it, edited
  p2   constant uuid := '00000000-0000-0000-0000-000000191b03';   -- a payment on a bank deposit
  d1   constant uuid := '00000000-0000-0000-0000-000000191d01';
  e1   constant uuid := '00000000-0000-0000-0000-000000191e01';   -- p1's entry, its mirror, its successor
  m1   constant uuid := '00000000-0000-0000-0000-000000191e02';
  s1   constant uuid := '00000000-0000-0000-0000-000000191e03';
  er   constant uuid := '00000000-0000-0000-0000-000000191e04';   -- r1's
  mr   constant uuid := '00000000-0000-0000-0000-000000191e05';
  sr   constant uuid := '00000000-0000-0000-0000-000000191e06';
  e2   constant uuid := '00000000-0000-0000-0000-000000191e07';   -- p2's
  m2   constant uuid := '00000000-0000-0000-0000-000000191e08';
  s2   constant uuid := '00000000-0000-0000-0000-000000191e09';
  ed   constant uuid := '00000000-0000-0000-0000-000000191e0a';   -- the deposit's entry
  ex   constant uuid := '00000000-0000-0000-0000-000000191e0b';   -- an entry that replaces nothing
  n    int;
BEGIN
  BEGIN
    PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
    INSERT INTO accounts (id, company_id, code, name, type, subtype, system_key) VALUES
      (ba, a, 'T191B', 'Deposit bank T191', 'asset', 'bank', NULL), (uf, a, 'T191U', 'Undeposited funds T191', 'asset', NULL, 'undeposited_funds');
    INSERT INTO payments (id, company_id, direction, contact_id, account_id, payment_date, method, currency, amount) VALUES
      (p1, a, 'in', c1, bank, '2027-07-05', 'cash', 'ETB', 600), (p2, a, 'in', c1, uf, '2027-07-05', 'cheque', 'ETB', 1000);
    INSERT INTO payments (id, company_id, direction, kind, contact_id, account_id, payment_date, method, currency, amount, refunds_payment_id) VALUES
      (r1, a, 'out', 'refund', c1, bank, '2027-07-07', 'cash', 'ETB', 200, p1);
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES
      (e1, a, 91911, '2027-07-05', 'ETB', 'payment', p1), (er, a, 91912, '2027-07-07', 'ETB', 'payment', r1), (e2, a, 91913, '2027-07-05', 'ETB', 'payment', p2);
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (ex, a, 91914, '2027-07-06', 'ETB', 'manual');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
      (a, e1, 1, bank, 600, 0), (a, e1, 2, ar, 0, 600), (a, er, 1, ar, 200, 0), (a, er, 2, bank, 0, 200),
      (a, e2, 1, uf, 1000, 0), (a, e2, 2, ar, 0, 1000), (a, ex, 1, bank, 5, 0), (a, ex, 2, ba, 0, 5);
    UPDATE payments SET journal_entry_id = e1 WHERE id = p1;
    UPDATE payments SET journal_entry_id = er WHERE id = r1;
    UPDATE payments SET journal_entry_id = e2 WHERE id = p2;

    -- a: what was refused is refused: a column rewritten on its own, the entry taken away, a delete.
    BEGIN
      UPDATE payments SET amount = 700 WHERE id = p1;
      RAISE EXCEPTION 'FAIL T191a: the amount of a recorded payment was rewritten';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE payments SET payment_date = '2027-07-06', reference = 'TT-9' WHERE id = p1;
      RAISE EXCEPTION 'FAIL T191a: the date and reference of a recorded payment were rewritten';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE payments SET account_id = ba, method = 'bank_transfer' WHERE id = p1;
      RAISE EXCEPTION 'FAIL T191a: the account of a recorded payment was rewritten';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE payments SET journal_entry_id = NULL WHERE id = p1;
      RAISE EXCEPTION 'FAIL T191a: a recorded payment lost its entry';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      DELETE FROM payments WHERE id = p1;
      RAISE EXCEPTION 'FAIL T191a: a payment was deleted';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;

    -- b: an entry that is not written in the place of the payment's own is not an edit, with or without a version.
    BEGIN
      UPDATE payments SET journal_entry_id = ex, amount = 700, payment_date = '2027-07-06' WHERE id = p1;
      RAISE EXCEPTION 'FAIL T191b: a payment was moved onto an entry that replaces nothing';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE payments SET journal_entry_id = e2 WHERE id = p1;
      RAISE EXCEPTION 'FAIL T191b: a payment was moved onto another payment''s entry';
    EXCEPTION WHEN check_violation THEN NULL; END;

    -- The edit of 142 on p1's entry: replaced, cancelled by m1 on its date, s1 in its place on 6 Jul for 700.00.
    UPDATE journal_entries SET status = 'replaced' WHERE company_id = a AND id = e1;
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (m1, a, 91911, '2027-07-05', 'ETB', 'reversal', e1, 'replaced');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES (a, m1, 1, bank, 0, 600), (a, m1, 2, ar, 600, 0);
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, replaces_id) VALUES (s1, a, 91911, '2027-07-06', 'ETB', 'payment', p1, e1);
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES (a, s1, 1, bank, 700, 0), (a, s1, 2, ar, 0, 700);

    -- c: the version before is saved first.
    BEGIN
      UPDATE payments SET journal_entry_id = s1, amount = 700, payment_date = '2027-07-06' WHERE id = p1;
      RAISE EXCEPTION 'FAIL T191c: a payment was edited with no version of it saved';
    EXCEPTION WHEN check_violation THEN
      IF SQLERRM NOT LIKE '%version before%' THEN RAISE; END IF;
    END;

    -- d: a version is the payment as it stands, numbered in turn, saved by the person signed in.
    BEGIN
      INSERT INTO payment_versions (company_id, payment_id, version, journal_entry_id, snapshot, reason, edited_by) VALUES (a, p1, 1, s1, '{"amount": "600.00"}', 'The bank shows 700', f1);
      RAISE EXCEPTION 'FAIL T191d: a version was saved with an entry the payment does not have';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO payment_versions (company_id, payment_id, version, journal_entry_id, snapshot, reason, edited_by) VALUES (a, p1, 2, e1, '{"amount": "600.00"}', 'The bank shows 700', f1);
      RAISE EXCEPTION 'FAIL T191d: the first version saved was numbered 2';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO payment_versions (company_id, payment_id, version, journal_entry_id, snapshot, reason, edited_by) VALUES (a, p1, 1, e1, '{"amount": "600.00"}', 'The bank shows 700', f2);
      RAISE EXCEPTION 'FAIL T191d: a version was saved in another person''s name';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO payment_versions (company_id, payment_id, version, journal_entry_id, snapshot, reason, edited_by) VALUES (a, p1, 1, e1, '{"amount": "600.00"}', 'x', f1);
      RAISE EXCEPTION 'FAIL T191d: a version was saved without a reason';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO payment_versions (company_id, payment_id, version, journal_entry_id, snapshot, reason, edited_by) VALUES (a, p1, 1, e1, '{"amount": "600.00"}', 'The bank shows 700', f1);
    BEGIN
      INSERT INTO payment_versions (company_id, payment_id, version, journal_entry_id, snapshot, reason, edited_by) VALUES (a, p1, 2, e1, '{"amount": "600.00"}', 'Saved twice', f1);
      RAISE EXCEPTION 'FAIL T191d: one entry was saved as two versions';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    BEGIN
      UPDATE payment_versions SET reason = 'Rewritten' WHERE payment_id = p1;
      RAISE EXCEPTION 'FAIL T191d: a payment version was rewritten';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      DELETE FROM payment_versions WHERE payment_id = p1;
      RAISE EXCEPTION 'FAIL T191d: a payment version was removed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;

    -- e: with the version saved and the entry replaced, the edit is still only the edit.
    BEGIN
      UPDATE payments SET journal_entry_id = s1, amount = 700, payment_date = '2027-07-06', provider_txn_id = 'TXN-1' WHERE id = p1;
      RAISE EXCEPTION 'FAIL T191e: an edit changed the provider''s id';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE payments SET journal_entry_id = s1, amount = 700, payment_date = '2027-07-06', currency = 'USD' WHERE id = p1;
      RAISE EXCEPTION 'FAIL T191e: an edit changed the currency';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE payments SET journal_entry_id = s1, amount = 700, payment_date = '2027-07-06', direction = 'out' WHERE id = p1;
      RAISE EXCEPTION 'FAIL T191e: an edit changed the direction';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE payments SET journal_entry_id = s1, amount = 700, payment_date = '2027-07-06', contact_id = NULL WHERE id = p1;
      RAISE EXCEPTION 'FAIL T191e: an edit changed the customer';
    EXCEPTION WHEN check_violation OR not_null_violation THEN NULL; END;
    BEGIN
      UPDATE payments SET journal_entry_id = s1, amount = 700, payment_date = '2027-07-06', created_at = now() + interval '1 day' WHERE id = p1;
      RAISE EXCEPTION 'FAIL T191e: an edit changed when the payment was recorded';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE payments SET journal_entry_id = s1, amount = 700, payment_date = '2027-07-06', status = 'reversed' WHERE id = p1;
      RAISE EXCEPTION 'FAIL T191e: a payment was edited and reversed at once';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE payments SET status = 'reversed', amount = 700 WHERE id = p1;
      RAISE EXCEPTION 'FAIL T191e: a payment was rewritten as it was reversed';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE payments SET journal_entry_id = s1, amount = 700 WHERE id = p1;
      RAISE EXCEPTION 'FAIL T191e: an edited payment was left off its entry''s date';
    EXCEPTION WHEN check_violation THEN
      IF SQLERRM NOT LIKE '%on its date%' THEN RAISE; END IF;
    END;
    -- 200.00 of it was refunded: it is not edited below that.
    BEGIN
      UPDATE payments SET journal_entry_id = s1, amount = 150, payment_date = '2027-07-06' WHERE id = p1;
      RAISE EXCEPTION 'FAIL T191e: a payment was edited below what was refunded out of it';
    EXCEPTION WHEN check_violation THEN
      IF SQLERRM NOT LIKE '%below what it has settled%' THEN RAISE; END IF;
    END;

    -- f: the edit.
    UPDATE payments SET journal_entry_id = s1, amount = 700, payment_date = '2027-07-06', method = 'bank_transfer', reference = 'TT-9' WHERE id = p1;
    SELECT count(*) INTO n FROM payments WHERE id = p1 AND journal_entry_id = s1 AND amount = 700 AND payment_date = '2027-07-06' AND method = 'bank_transfer'
                                             AND reference = 'TT-9' AND status = 'posted' AND contact_id = c1 AND currency = 'ETB';
    IF n <> 1 THEN
      RAISE EXCEPTION 'FAIL T191f: the edit did not leave the payment as edited';
    END IF;
    -- Edited, it is frozen as before; it does not go back to the entry it had, and the next version is the second.
    BEGIN
      UPDATE payments SET amount = 800 WHERE id = p1;
      RAISE EXCEPTION 'FAIL T191f: an edited payment was rewritten';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE payments SET journal_entry_id = e1, amount = 600, payment_date = '2027-07-05' WHERE id = p1;
      RAISE EXCEPTION 'FAIL T191f: an edited payment went back to the entry it had';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      INSERT INTO payment_versions (company_id, payment_id, version, journal_entry_id, snapshot, reason, edited_by) VALUES (a, p1, 1, s1, '{"amount": "700.00"}', 'Numbered again', f1);
      RAISE EXCEPTION 'FAIL T191f: two versions took one number';
    EXCEPTION WHEN check_violation OR unique_violation THEN NULL; END;
    INSERT INTO payment_versions (company_id, payment_id, version, journal_entry_id, snapshot, reason, edited_by) VALUES (a, p1, 2, s1, '{"amount": "700.00"}', 'Saved for the next edit', f1);

    -- g: the refund out of p1 (700.00, 200.00 of it refunded): not above what p1 has unused, then edited to 300.00.
    UPDATE journal_entries SET status = 'replaced' WHERE company_id = a AND id = er;
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (mr, a, 91912, '2027-07-07', 'ETB', 'reversal', er, 'replaced');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES (a, mr, 1, ar, 0, 200), (a, mr, 2, bank, 200, 0);
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, replaces_id) VALUES (sr, a, 91912, '2027-07-07', 'ETB', 'payment', r1, er);
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES (a, sr, 1, ar, 300, 0), (a, sr, 2, bank, 0, 300);
    INSERT INTO payment_versions (company_id, payment_id, version, journal_entry_id, snapshot, reason, edited_by) VALUES (a, r1, 1, er, '{"amount": "200.00"}', 'The customer got 300 back', f1);
    BEGIN
      UPDATE payments SET journal_entry_id = sr, amount = 900 WHERE id = r1;
      RAISE EXCEPTION 'FAIL T191g: a refund was edited above what its payment has unused';
    EXCEPTION WHEN check_violation THEN
      IF SQLERRM NOT LIKE '%more than is still unused%' THEN RAISE; END IF;
    END;
    BEGIN
      UPDATE payments SET journal_entry_id = sr, amount = 300, refunds_payment_id = NULL WHERE id = r1;
      RAISE EXCEPTION 'FAIL T191g: an edit took a refund off its payment';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE payments SET journal_entry_id = sr, amount = 300, kind = 'payment' WHERE id = r1;
      RAISE EXCEPTION 'FAIL T191g: an edit made a refund a payment';
    EXCEPTION WHEN check_violation THEN NULL; END;
    UPDATE payments SET journal_entry_id = sr, amount = 300 WHERE id = r1;
    IF (SELECT amount FROM payments WHERE id = r1) <> 300 THEN
      RAISE EXCEPTION 'FAIL T191g: the refund was not edited';
    END IF;

    -- h: a payment on a standing bank deposit is not edited.
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES (ed, a, 91915, '2027-07-08', 'ETB', 'deposit', d1);
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES (a, ed, 1, ba, 1000, 0), (a, ed, 2, uf, 0, 1000);
    INSERT INTO bank_deposits (id, company_id, number, deposit_date, bank_account_id, currency, total, journal_entry_id, created_by) VALUES (d1, a, 1, '2027-07-08', ba, 'ETB', 1000, ed, f1);
    INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, payment_id, amount) VALUES (a, d1, 1, 'payment', p2, 1000);
    UPDATE journal_entries SET status = 'replaced' WHERE company_id = a AND id = e2;
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (m2, a, 91913, '2027-07-05', 'ETB', 'reversal', e2, 'replaced');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES (a, m2, 1, uf, 0, 1000), (a, m2, 2, ar, 1000, 0);
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, replaces_id) VALUES (s2, a, 91913, '2027-07-05', 'ETB', 'payment', p2, e2);
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES (a, s2, 1, uf, 900, 0), (a, s2, 2, ar, 0, 900);
    INSERT INTO payment_versions (company_id, payment_id, version, journal_entry_id, snapshot, reason, edited_by) VALUES (a, p2, 1, e2, '{"amount": "1000.00"}', 'The cheque says 900', f1);
    BEGIN
      UPDATE payments SET journal_entry_id = s2, amount = 900 WHERE id = p2;
      RAISE EXCEPTION 'FAIL T191h: a payment on a bank deposit was edited';
    EXCEPTION WHEN check_violation THEN
      IF SQLERRM NOT LIKE '%is on bank deposit%' THEN RAISE; END IF;
    END;

    -- i: another company sees none of it and does none of it.
    PERFORM set_config('app.company_id', b::text, true), set_config('app.user_id', f2::text, true);
    IF (SELECT count(*) FROM payment_versions) <> 0 THEN
      RAISE EXCEPTION 'FAIL T191i: another company read the payment''s versions';
    END IF;
    BEGIN
      INSERT INTO payment_versions (company_id, payment_id, version, journal_entry_id, snapshot, reason, edited_by) VALUES (a, p1, 3, s1, '{}', 'Not theirs', f2);
      RAISE EXCEPTION 'FAIL T191i: another company saved a version of the payment';
    EXCEPTION WHEN insufficient_privilege OR check_violation OR foreign_key_violation THEN NULL; END;
    BEGIN
      INSERT INTO payment_versions (company_id, payment_id, version, journal_entry_id, snapshot, reason, edited_by) VALUES (b, p1, 1, s1, '{}', 'Not theirs', f2);
      RAISE EXCEPTION 'FAIL T191i: a version of another company''s payment was saved';
    EXCEPTION WHEN insufficient_privilege OR check_violation OR foreign_key_violation THEN NULL; END;
    UPDATE payments SET status = 'reversed' WHERE id = p1;
    PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
    IF (SELECT status FROM payments WHERE id = p1) <> 'posted' OR (SELECT count(*) FROM payment_versions WHERE payment_id = p1) <> 2 THEN
      RAISE EXCEPTION 'FAIL T191i: another company changed the payment or its versions';
    END IF;

    -- j: the application role reads and adds versions and nothing more, and owns neither table.
    IF has_table_privilege('ledgerly_app', 'payment_versions', 'UPDATE') OR has_table_privilege('ledgerly_app', 'payment_versions', 'DELETE')
       OR has_table_privilege('ledgerly_app', 'payment_versions', 'TRUNCATE') OR has_table_privilege('ledgerly_app', 'payment_versions', 'TRIGGER')
       OR NOT has_table_privilege('ledgerly_app', 'payment_versions', 'SELECT') OR NOT has_table_privilege('ledgerly_app', 'payment_versions', 'INSERT')
       OR has_table_privilege('ledgerly_app', 'payments', 'DELETE') THEN
      RAISE EXCEPTION 'FAIL T191j: the application role''s rights on payment versions are not select and insert only';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_tables WHERE tablename IN ('payment_versions', 'payments') AND tableowner IN ('ledgerly_app', 'ledgerly_web')) THEN
      RAISE EXCEPTION 'FAIL T191j: the application role owns the payments or their versions';
    END IF;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'payment_versions'::regclass) THEN
      RAISE EXCEPTION 'FAIL T191j: payment versions are not under row-level security';
    END IF;
    RAISE SQLSTATE 'P0191';
  EXCEPTION WHEN SQLSTATE 'P0191' THEN NULL; END;
  RAISE NOTICE 'PASS T191 a posted payment is edited only as the edit: version saved, entry replaced, nothing pinned changed, within the company';
END $$;

-- T195: a company has at most one main warehouse, and it is an active one (151). The application role marks its own
-- company's warehouse, never another company's, and still cannot delete one. One transaction, rolled back.
BEGIN;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  w1 constant uuid := '00000000-0000-0000-0000-000000195a01';
  w2 constant uuid := '00000000-0000-0000-0000-000000195a02';
  bw constant uuid := '00000000-0000-0000-0000-0000000000b9';   -- company B's store (T52)
  n  int;
BEGIN
  UPDATE warehouses SET is_default = false WHERE is_default;
  INSERT INTO warehouses (id, company_id, name, is_default) VALUES (w1, app_company_id(), 'T195 main', true), (w2, app_company_id(), 'T195 shop', false);
  BEGIN
    UPDATE warehouses SET is_default = true WHERE id = w2;
    RAISE EXCEPTION 'FAIL T195a: a company has two main warehouses';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    UPDATE warehouses SET is_active = false WHERE id = w1;
    RAISE EXCEPTION 'FAIL T195b: the main warehouse was archived';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- The mark moves: off the one, then on the other.
  UPDATE warehouses SET is_default = false WHERE id = w1;
  UPDATE warehouses SET is_default = true WHERE id = w2;
  UPDATE warehouses SET is_active = false WHERE id = w1;
  BEGIN
    UPDATE warehouses SET is_default = true, is_active = false WHERE id = w1;
    RAISE EXCEPTION 'FAIL T195c: an archived warehouse was made the main one';
  EXCEPTION WHEN check_violation OR unique_violation THEN NULL; END;
  -- Another company's warehouse is not seen, so not marked.
  UPDATE warehouses SET is_default = true WHERE id = bw;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL T195d: the application role marked another company''s warehouse';
  END IF;
  BEGIN
    INSERT INTO warehouses (company_id, name, is_default) VALUES ('00000000-0000-0000-0000-00000000000b', 'T195 theirs', true);
    RAISE EXCEPTION 'FAIL T195e: the application role added a warehouse to another company';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM warehouses WHERE id = w1;
    RAISE EXCEPTION 'FAIL T195f: the application role deleted a warehouse';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;
DO $$ BEGIN
  IF (SELECT count(*) FROM pg_indexes WHERE indexname = 'warehouses_one_default') <> 1 THEN
    RAISE EXCEPTION 'FAIL T195g: the one-main-warehouse index is missing';
  END IF;
  RAISE NOTICE 'PASS T195 a company has at most one main warehouse, an active one of its own';
END $$;

-- T196: the balance sheet accounts marked as ones that can pay bills (152). Only a General, prepayment, deposit,
-- accrual, loan, capital or drawings account takes the mark; one that becomes another kind loses it. A payment to a
-- supplier comes out of a bank, wallet or cash account, or an active marked one, never by cheque from that, and never
-- out of another company's account. One transaction, rolled back.
BEGIN;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  c8   constant uuid := '00000000-0000-0000-0000-0000000000c8';   -- a supplier (T40)
  bank constant uuid := '00000000-0000-0000-0000-000000000a10';
  cap  constant uuid := '00000000-0000-0000-0000-000000196a01';   -- owner's capital
  gen  constant uuid := '00000000-0000-0000-0000-000000196a02';   -- a General asset
  exp_ constant uuid := '00000000-0000-0000-0000-000000196a03';
  plain constant uuid := '00000000-0000-0000-0000-000000196a04';  -- a loan without the mark
  k    text;
  r    record;
BEGIN
  -- a: off unless asked for, and only the kinds it is for.
  INSERT INTO accounts (id, company_id, code, name, type, subtype) VALUES
    (cap, a, '9961', 'T196 capital', 'equity', 'capital'), (gen, a, '9962', 'T196 general', 'asset', NULL),
    (exp_, a, '9963', 'T196 expense', 'expense', 'operating'), (plain, a, '9964', 'T196 loan', 'liability', 'loan');
  IF EXISTS (SELECT 1 FROM accounts WHERE company_id = a AND pays_bills) THEN
    RAISE EXCEPTION 'FAIL T196a: an account pays bills without being marked';
  END IF;
  UPDATE accounts SET pays_bills = true WHERE id IN (cap, gen);
  BEGIN
    UPDATE accounts SET pays_bills = true WHERE id = exp_;
    RAISE EXCEPTION 'FAIL T196b: an expense account was marked';
  EXCEPTION WHEN check_violation THEN NULL; END;
  FOR r IN SELECT id, code FROM accounts WHERE company_id = a AND (system_key IS NOT NULL OR subtype IN ('bank', 'cash', 'mobile_money', 'receivable', 'payable', 'inventory')) LOOP
    BEGIN
      UPDATE accounts SET pays_bills = true WHERE id = r.id;
      RAISE EXCEPTION 'FAIL T196c: account % was marked', r.code;
    EXCEPTION WHEN check_violation THEN NULL; END;
  END LOOP;
  FOREACH k IN ARRAY ARRAY['fixed_asset', 'contra_asset', 'tax_receivable'] LOOP
    BEGIN
      INSERT INTO accounts (company_id, code, name, type, subtype, pays_bills) VALUES (a, '9965', 'T196 ' || k, 'asset', k, true);
      RAISE EXCEPTION 'FAIL T196d: a % account was opened with the mark', k;
    EXCEPTION WHEN check_violation THEN NULL; END;
  END LOOP;

  -- e: a payment to a supplier out of a marked account goes through, and out of the bank as before.
  INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, currency, fx_rate, amount) VALUES
    (a, 'out', c8, cap, '2027-07-02', 'other', 'ETB', 1, 10), (a, 'out', c8, bank, '2027-07-02', 'bank_transfer', 'ETB', 1, 10);
  -- f: never by cheque from it, nor out of an account without the mark, an expense account, or another company's bank.
  BEGIN
    INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, currency, fx_rate, amount) VALUES (a, 'out', c8, cap, '2027-07-02', 'cheque', 'ETB', 1, 10);
    RAISE EXCEPTION 'FAIL T196f: a cheque was written on a capital account';
  EXCEPTION WHEN check_violation THEN NULL; END;
  FOREACH r.id IN ARRAY ARRAY[plain, exp_, '00000000-0000-0000-0000-000000000b11'::uuid] LOOP
    BEGIN
      INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, currency, fx_rate, amount) VALUES (a, 'out', c8, r.id, '2027-07-02', 'other', 'ETB', 1, 10);
      RAISE EXCEPTION 'FAIL T196g: a supplier was paid from %', r.id;
    EXCEPTION WHEN check_violation THEN NULL; END;
  END LOOP;
  -- h: nor out of a marked one that is archived.
  UPDATE accounts SET is_active = false WHERE id = gen;
  BEGIN
    INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, currency, fx_rate, amount) VALUES (a, 'out', c8, gen, '2027-07-02', 'other', 'ETB', 1, 10);
    RAISE EXCEPTION 'FAIL T196h: a supplier was paid from an archived account';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE accounts SET is_active = true WHERE id = gen;
  -- i: one that becomes a fixed asset loses the mark; the change itself is not refused.
  UPDATE accounts SET subtype = 'fixed_asset' WHERE id = gen;
  IF (SELECT pays_bills FROM accounts WHERE id = gen) THEN
    RAISE EXCEPTION 'FAIL T196i: a fixed asset account kept the mark';
  END IF;
END $$;
ROLLBACK;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM accounts WHERE code IN ('9961', '9962', '9963', '9964', '9965')) THEN
    RAISE EXCEPTION 'FAIL T196j: the test left its accounts behind';
  END IF;
  RAISE NOTICE 'PASS T196 only marked balance sheet accounts pay bills beside the money accounts, never by cheque, and only the company''s own';
END $$;

-- T194: a reconciled or matched entry is edited or reversed only under an acknowledgement on record (150). A plain
-- entry in a reconciled period is refused as ever. The entries that cancel and replace an entry pass only with an
-- acknowledgement of this transaction, this company and this entry, naming 'reconciled'. A tick moves only from a
-- line of the replaced entry to the line written in its place on the same account for the same amount, and comes off
-- only once the entry is replaced or reversed; each leaves its record by commit, with the lines' own amounts and
-- dates. A statement match moves and is released the same way. The completed reconciliation's own row never changes.
-- Both new tables are append-only (the owner included) and seen by their company alone.
-- A new wallet of company A with four entries (400, 250, 100, 50 in), all on one completed reconciliation to 10 Jul,
-- three of them matched to statement lines. One transaction, rolled back.
BEGIN;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a   constant uuid := '00000000-0000-0000-0000-00000000000a';
  b   constant uuid := '00000000-0000-0000-0000-00000000000b';
  f1  constant uuid := '00000000-0000-0000-0000-0000000000f1';
  f2  constant uuid := '00000000-0000-0000-0000-0000000000f2';
  sal constant uuid := '00000000-0000-0000-0000-000000000a40';
  w   constant uuid := '00000000-0000-0000-0000-000000194a01';   -- the wallet
  r   constant uuid := '00000000-0000-0000-0000-000000194c01';   -- its reconciliation to 10 Jul
  e1  constant uuid := '00000000-0000-0000-0000-000000194e01';   -- 400 in: edited, the wallet's side unchanged
  e2  constant uuid := '00000000-0000-0000-0000-000000194e02';   -- 250 in: edited to 300
  e3  constant uuid := '00000000-0000-0000-0000-000000194e03';   -- 100 in: reversed
  e4  constant uuid := '00000000-0000-0000-0000-000000194e04';   -- 50 in: never acknowledged
  m1  constant uuid := '00000000-0000-0000-0000-000000194e11';   -- the mirrors
  m2  constant uuid := '00000000-0000-0000-0000-000000194e12';
  s1  constant uuid := '00000000-0000-0000-0000-000000194e21';   -- the successors
  s2  constant uuid := '00000000-0000-0000-0000-000000194e22';
  v3  constant uuid := '00000000-0000-0000-0000-000000194e13';   -- the reversal of e3
  x   constant uuid := '00000000-0000-0000-0000-000000194e0f';   -- every entry that must be refused
  l1  constant uuid := '00000000-0000-0000-0000-000000194f01';   -- the wallet lines of e1 to e4
  l2  constant uuid := '00000000-0000-0000-0000-000000194f02';
  l3  constant uuid := '00000000-0000-0000-0000-000000194f03';
  l4  constant uuid := '00000000-0000-0000-0000-000000194f04';
  k1  constant uuid := '00000000-0000-0000-0000-000000194f11';   -- the wallet line of m1
  n1  constant uuid := '00000000-0000-0000-0000-000000194f21';   -- the wallet lines of s1 and s2
  n2  constant uuid := '00000000-0000-0000-0000-000000194f22';
  o1  constant uuid := '00000000-0000-0000-0000-000000194f31';   -- the sales line of s1
  b1  constant uuid := '00000000-0000-0000-0000-000000194b01';   -- the statement lines of e1, e2 and e4
  b2  constant uuid := '00000000-0000-0000-0000-000000194b02';
  b4  constant uuid := '00000000-0000-0000-0000-000000194b04';
  head jsonb;
  ch   record;
BEGIN
  INSERT INTO accounts (id, company_id, code, name, type, subtype) VALUES (w, a, '1194', 'T194 wallet', 'asset', 'mobile_money');
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES
    (e1, a, 91941, '2027-07-05', 'ETB', 'test'), (e2, a, 91942, '2027-07-06', 'ETB', 'test'),
    (e3, a, 91943, '2027-07-07', 'ETB', 'test'), (e4, a, 91944, '2027-07-08', 'ETB', 'test');
  INSERT INTO journal_lines (id, company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (l1, a, e1, 1, w, 400, 0, 400), (gen_random_uuid(), a, e1, 2, sal, 0, 400, -400),
    (l2, a, e2, 1, w, 250, 0, 250), (gen_random_uuid(), a, e2, 2, sal, 0, 250, -250),
    (l3, a, e3, 1, w, 100, 0, 100), (gen_random_uuid(), a, e3, 2, sal, 0, 100, -100),
    (l4, a, e4, 1, w, 50, 0, 50),   (gen_random_uuid(), a, e4, 2, sal, 0, 50, -50);
  INSERT INTO bank_transactions (id, company_id, account_id, posted_on, description, amount, source) VALUES
    (b1, a, w, '2027-07-05', 'T194 in 400', 400, 'statement'), (b2, a, w, '2027-07-06', 'T194 in 250', 250, 'statement'),
    (b4, a, w, '2027-07-08', 'T194 in 50', 50, 'statement');
  UPDATE bank_transactions SET status = 'matched', journal_line_id = l1 WHERE id = b1;
  UPDATE bank_transactions SET status = 'matched', journal_line_id = l2 WHERE id = b2;
  UPDATE bank_transactions SET status = 'matched', journal_line_id = l4 WHERE id = b4;
  INSERT INTO reconciliations (id, company_id, account_id, statement_date, opening_balance, ending_balance) VALUES (r, a, w, '2027-07-10', 0, 800);
  INSERT INTO reconciliation_lines (company_id, reconciliation_id, journal_line_id) VALUES (a, r, l1), (a, r, l2), (a, r, l3), (a, r, l4);
  UPDATE reconciliations SET status = 'completed', report = '{"cleared": 4}', completed_at = now() WHERE id = r;
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  IF (SELECT count(*) FROM bank_transactions WHERE id IN (b1, b2, b4) AND status = 'reconciled') <> 3 THEN
    RAISE EXCEPTION 'FAIL T194: the statement lines were not reconciled with their entries';
  END IF;
  SELECT to_jsonb(t) INTO head FROM reconciliations t WHERE t.id = r;

  -- a: a plain new entry in the reconciled period is refused, as before.
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (x, a, 91949, '2027-07-09', 'ETB', 'test');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES (a, x, 1, w, 5, 0, 5), (a, x, 2, sal, 0, 5, -5);
    RAISE EXCEPTION 'FAIL T194a: an entry was posted into the reconciled period';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%reconciled through%' THEN RAISE EXCEPTION 'FAIL T194a: refused for another reason: %', SQLERRM; END IF;
  END;

  -- b: so is the entry that cancels an edited entry, with no acknowledgement.
  BEGIN
    UPDATE journal_entries SET status = 'replaced' WHERE company_id = a AND id = e1;
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (m1, a, 91941, '2027-07-05', 'ETB', 'reversal', e1, 'replaced');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES (a, m1, 1, w, 0, 400, -400), (a, m1, 2, sal, 400, 0, 400);
    RAISE EXCEPTION 'FAIL T194b: a reconciled entry was edited with no acknowledgement';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%reconciled through%' THEN RAISE EXCEPTION 'FAIL T194b: refused for another reason: %', SQLERRM; END IF;
  END;
  -- ... and a reversal.
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES (v3, a, 91945, '2027-07-07', 'ETB', 'reversal', e3);
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES (a, v3, 1, w, 0, 100, -100), (a, v3, 2, sal, 100, 0, 100);
    RAISE EXCEPTION 'FAIL T194b: a reconciled entry was reversed with no acknowledgement';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%reconciled through%' THEN RAISE EXCEPTION 'FAIL T194b: refused for another reason: %', SQLERRM; END IF;
  END;

  -- c: what an acknowledgement is: the person signed in, known kinds and at least one, a reason, a standing entry of
  -- the company.
  BEGIN
    INSERT INTO edit_overrides (company_id, journal_entry_id, kinds, reason, user_id) VALUES (a, e1, '{reconciled}', 'T194 confirmed', f2);
    RAISE EXCEPTION 'FAIL T194c: an acknowledgement was written in another person''s name';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO edit_overrides (company_id, journal_entry_id, kinds, reason, user_id) VALUES (a, e1, '{}', 'T194 confirmed', f1);
    RAISE EXCEPTION 'FAIL T194c: an acknowledgement of nothing was written';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO edit_overrides (company_id, journal_entry_id, kinds, reason, user_id) VALUES (a, e1, '{reconciled,everything}', 'T194 confirmed', f1);
    RAISE EXCEPTION 'FAIL T194c: an acknowledgement of an unknown kind was written';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO edit_overrides (company_id, journal_entry_id, kinds, reason, user_id) VALUES (a, e1, ARRAY['reconciled', NULL], 'T194 confirmed', f1);
    RAISE EXCEPTION 'FAIL T194c: an acknowledgement with an empty kind was written';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO edit_overrides (company_id, journal_entry_id, kinds, reason, user_id) VALUES (a, e1, '{reconciled}', ' x ', f1);
    RAISE EXCEPTION 'FAIL T194c: an acknowledgement was written without a reason';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO edit_overrides (company_id, journal_entry_id, kinds, reason, user_id) VALUES (a, x, '{reconciled}', 'T194 confirmed', f1);
    RAISE EXCEPTION 'FAIL T194c: an acknowledgement was written for an entry that does not exist';
  EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL; END;
  -- Another company writes none for this company's entry, in its own name or in this company's.
  PERFORM set_config('app.company_id', b::text, true), set_config('app.user_id', f2::text, true);
  BEGIN
    INSERT INTO edit_overrides (company_id, journal_entry_id, kinds, reason, user_id) VALUES (b, e1, '{reconciled,matched}', 'T194 confirmed', f2);
    RAISE EXCEPTION 'FAIL T194c: another company acknowledged a change to this company''s entry';
  EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO edit_overrides (company_id, journal_entry_id, kinds, reason, user_id) VALUES (a, e1, '{reconciled,matched}', 'T194 confirmed', f2);
    RAISE EXCEPTION 'FAIL T194c: an acknowledgement was written into another company';
  EXCEPTION WHEN insufficient_privilege OR check_violation THEN NULL; END;
  PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
  -- One that does not name 'reconciled', and one for another entry, open nothing for e1.
  BEGIN
    INSERT INTO edit_overrides (company_id, journal_entry_id, kinds, reason, user_id) VALUES (a, e1, '{matched,closed_period,closed_year}', 'T194 confirmed', f1);
    INSERT INTO edit_overrides (company_id, journal_entry_id, kinds, reason, user_id) VALUES (a, e4, '{reconciled,matched}', 'T194 confirmed', f1);
    UPDATE journal_entries SET status = 'replaced' WHERE company_id = a AND id = e1;
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (m1, a, 91941, '2027-07-05', 'ETB', 'reversal', e1, 'replaced');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES (a, m1, 1, w, 0, 400, -400), (a, m1, 2, sal, 400, 0, 400);
    RAISE EXCEPTION 'FAIL T194c: an acknowledgement that does not name the reconciliation, or names another entry, opened the reconciled period';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%reconciled through%' THEN RAISE EXCEPTION 'FAIL T194c: refused for another reason: %', SQLERRM; END IF;
  END;

  -- d: e1 edited under its acknowledgement, the wallet's side as it was. The database stamps the transaction and the time.
  INSERT INTO edit_overrides (company_id, journal_entry_id, kinds, reason, user_id, txid, created_at)
    VALUES (a, e1, '{reconciled,matched}', 'T194 the memo was wrong', f1, 1, '2000-01-01');
  IF (SELECT o.txid <> txid_current() OR o.created_at <> now() FROM edit_overrides o WHERE o.journal_entry_id = e1) THEN
    RAISE EXCEPTION 'FAIL T194d: the caller chose an acknowledgement''s transaction or time';
  END IF;
  BEGIN
    DELETE FROM reconciliation_lines WHERE company_id = a AND journal_line_id = l1;
    RAISE EXCEPTION 'FAIL T194d: a tick came off an entry that still stands';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE journal_entries SET status = 'replaced' WHERE company_id = a AND id = e1;
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (m1, a, 91941, '2027-07-05', 'ETB', 'reversal', e1, 'replaced');
  INSERT INTO journal_lines (id, company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (k1, a, m1, 1, w, 0, 400, -400), (gen_random_uuid(), a, m1, 2, sal, 400, 0, 400);
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, replaces_id) VALUES (s1, a, 91941, '2027-07-05', 'ETB', 'test', e1);
  INSERT INTO journal_lines (id, company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (n1, a, s1, 1, w, 400, 0, 400), (o1, a, s1, 2, sal, 0, 400, -400);
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  -- It opened the period for those two entries only.
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (x, a, 91949, '2027-07-09', 'ETB', 'test');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES (a, x, 1, w, 5, 0, 5), (a, x, 2, sal, 0, 5, -5);
    RAISE EXCEPTION 'FAIL T194d: an acknowledged edit let another entry into the reconciled period';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- The tick goes to the line written in its place, and nowhere else.
  BEGIN
    UPDATE reconciliation_lines SET journal_line_id = k1 WHERE company_id = a AND journal_line_id = l1;
    RAISE EXCEPTION 'FAIL T194d: a tick moved to the line that cancels its entry';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE reconciliation_lines SET journal_line_id = o1 WHERE company_id = a AND journal_line_id = l1;
    RAISE EXCEPTION 'FAIL T194d: a tick moved to a line on another account';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE reconciliation_lines SET journal_line_id = l2 WHERE company_id = a AND journal_line_id = l1;
    RAISE EXCEPTION 'FAIL T194d: a tick moved to a line of another entry';
  EXCEPTION WHEN check_violation OR unique_violation THEN NULL; END;
  BEGIN
    UPDATE reconciliation_lines SET journal_line_id = n1 WHERE company_id = a AND journal_line_id = l1;
    SET CONSTRAINTS ALL IMMEDIATE;
    RAISE EXCEPTION 'FAIL T194d: a tick moved on a completed reconciliation and left no record';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%recorded among its changes%' THEN RAISE EXCEPTION 'FAIL T194d: refused for another reason: %', SQLERRM; END IF;
  END;
  SET CONSTRAINTS ALL DEFERRED;
  UPDATE reconciliation_lines SET journal_line_id = n1 WHERE company_id = a AND journal_line_id = l1;
  -- Its record: by the person signed in, for the acknowledged entry's line and the line in its place; the figures are the lines' own.
  BEGIN
    INSERT INTO reconciliation_changes (company_id, reconciliation_id, account_id, kind, old_journal_line_id, new_journal_line_id, reason, user_id)
      VALUES (a, r, w, 'carried', l1, n1, 'T194 the memo was wrong', f2);
    RAISE EXCEPTION 'FAIL T194d: a change was recorded in another person''s name';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO reconciliation_changes (company_id, reconciliation_id, account_id, kind, old_journal_line_id, new_journal_line_id, reason, user_id)
      VALUES (a, r, w, 'carried', l1, k1, 'T194 the memo was wrong', f1);
    RAISE EXCEPTION 'FAIL T194d: a change was recorded to the line that cancels the entry';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO reconciliation_changes (company_id, reconciliation_id, account_id, kind, old_journal_line_id, reason, user_id)
      VALUES (a, r, w, 'released', l4, 'T194 the memo was wrong', f1);
    RAISE EXCEPTION 'FAIL T194d: a change was recorded for an entry nobody acknowledged';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO reconciliation_changes (company_id, reconciliation_id, account_id, kind, old_journal_line_id, new_journal_line_id, reason, user_id)
      VALUES (a, r, sal, 'carried', l1, n1, 'T194 the memo was wrong', f1);
    RAISE EXCEPTION 'FAIL T194d: a change was recorded on an account the reconciliation is not of';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO reconciliation_changes (company_id, reconciliation_id, account_id, kind, old_journal_line_id, new_journal_line_id,
                                      old_amount, new_amount, old_date, new_date, reason, user_id)
    VALUES (a, r, w, 'carried', l1, n1, 1, 1, '2000-01-01', '2000-01-01', 'T194 the memo was wrong', f1);
  SELECT * INTO ch FROM reconciliation_changes WHERE company_id = a AND old_journal_line_id = l1;
  IF (ch.old_amount, ch.new_amount, ch.old_date, ch.new_date) IS DISTINCT FROM (400::numeric, 400::numeric, DATE '2027-07-05', DATE '2027-07-05') THEN
    RAISE EXCEPTION 'FAIL T194d: a change kept the caller''s figures (%, %, %, %)', ch.old_amount, ch.new_amount, ch.old_date, ch.new_date;
  END IF;
  -- The statement line follows its entry the same way, and stays reconciled.
  BEGIN
    UPDATE bank_transactions SET journal_line_id = k1 WHERE id = b1;
    RAISE EXCEPTION 'FAIL T194d: a statement match moved to the line that cancels its entry';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE bank_transactions SET journal_line_id = n1 WHERE id = b1;
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  IF (SELECT status FROM bank_transactions WHERE id = b1) <> 'reconciled'
     OR (SELECT sum(jl.debit - jl.credit) FROM reconciliation_lines rl JOIN journal_lines jl ON jl.company_id = rl.company_id AND jl.id = rl.journal_line_id
          WHERE rl.company_id = a AND rl.reconciliation_id = r) <> 800 THEN
    RAISE EXCEPTION 'FAIL T194d: a carried tick changed what the reconciliation cleared';
  END IF;

  -- e: e2 edited to 300 under its acknowledgement. The amount changed: the tick cannot be carried; it is released, on record.
  INSERT INTO edit_overrides (company_id, journal_entry_id, kinds, reason, user_id) VALUES (a, e2, '{reconciled,matched}', 'T194 the slip says 300', f1);
  UPDATE journal_entries SET status = 'replaced' WHERE company_id = a AND id = e2;
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (m2, a, 91942, '2027-07-06', 'ETB', 'reversal', e2, 'replaced');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES (a, m2, 1, w, 0, 250, -250), (a, m2, 2, sal, 250, 0, 250);
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, replaces_id) VALUES (s2, a, 91942, '2027-07-06', 'ETB', 'test', e2);
  INSERT INTO journal_lines (id, company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (n2, a, s2, 1, w, 300, 0, 300), (gen_random_uuid(), a, s2, 2, sal, 0, 300, -300);
  BEGIN
    UPDATE reconciliation_lines SET journal_line_id = n2 WHERE company_id = a AND journal_line_id = l2;
    RAISE EXCEPTION 'FAIL T194e: a tick was carried to a line for another amount';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE bank_transactions SET journal_line_id = n2 WHERE id = b2;
    RAISE EXCEPTION 'FAIL T194e: a statement match was carried to a line for another amount';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO reconciliation_changes (company_id, reconciliation_id, account_id, kind, old_journal_line_id, new_journal_line_id, reason, user_id)
      VALUES (a, r, w, 'carried', l2, n2, 'T194 the slip says 300', f1);
    RAISE EXCEPTION 'FAIL T194e: a changed amount was recorded as carried';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    DELETE FROM reconciliation_lines WHERE company_id = a AND journal_line_id = l2;
    SET CONSTRAINTS ALL IMMEDIATE;
    RAISE EXCEPTION 'FAIL T194e: a tick came off a completed reconciliation and left no record';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%recorded among its changes%' THEN RAISE EXCEPTION 'FAIL T194e: refused for another reason: %', SQLERRM; END IF;
  END;
  SET CONSTRAINTS ALL DEFERRED;
  DELETE FROM reconciliation_lines WHERE company_id = a AND journal_line_id = l2;
  INSERT INTO reconciliation_changes (company_id, reconciliation_id, account_id, kind, old_journal_line_id, new_journal_line_id, reason, user_id)
    VALUES (a, r, w, 'released', l2, n2, 'T194 the slip says 300', f1);
  SELECT * INTO ch FROM reconciliation_changes WHERE company_id = a AND old_journal_line_id = l2;
  IF (ch.old_amount, ch.new_amount, ch.old_date, ch.new_date) IS DISTINCT FROM (250::numeric, 300::numeric, DATE '2027-07-06', DATE '2027-07-06') THEN
    RAISE EXCEPTION 'FAIL T194e: a released tick is recorded as (%, %, %, %)', ch.old_amount, ch.new_amount, ch.old_date, ch.new_date;
  END IF;
  -- Its statement line goes back to review.
  UPDATE bank_transactions SET status = 'imported', journal_line_id = NULL WHERE id = b2;
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;

  -- f: e4, which nobody acknowledged, keeps its tick and its match.
  BEGIN
    DELETE FROM reconciliation_lines WHERE company_id = a AND journal_line_id = l4;
    RAISE EXCEPTION 'FAIL T194f: a tick came off a completed reconciliation with no acknowledgement';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE reconciliation_lines SET journal_line_id = l2 WHERE company_id = a AND journal_line_id = l4;
    RAISE EXCEPTION 'FAIL T194f: a tick moved on a completed reconciliation with no acknowledgement';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO reconciliation_lines (company_id, reconciliation_id, journal_line_id) VALUES (a, r, n2);
    RAISE EXCEPTION 'FAIL T194f: a tick was added to a completed reconciliation';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE bank_transactions SET status = 'imported', journal_line_id = NULL WHERE id = b4;
    RAISE EXCEPTION 'FAIL T194f: a reconciled statement line went back to review with no acknowledgement';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE bank_transactions SET journal_line_id = n2 WHERE id = b4;
    RAISE EXCEPTION 'FAIL T194f: a statement match moved with no acknowledgement';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- g: e3 reversed under its acknowledgement, on its own date: the reversal posts, and the tick is released with no line in its place.
  INSERT INTO edit_overrides (company_id, journal_entry_id, kinds, reason, user_id) VALUES (a, e3, '{reconciled}', 'T194 entered twice', f1);
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES (v3, a, 91945, '2027-07-07', 'ETB', 'reversal', e3);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES (a, v3, 1, w, 0, 100, -100), (a, v3, 2, sal, 100, 0, 100);
  UPDATE journal_entries SET status = 'reversed' WHERE company_id = a AND id = e3;
  DELETE FROM reconciliation_lines WHERE company_id = a AND journal_line_id = l3;
  INSERT INTO reconciliation_changes (company_id, reconciliation_id, account_id, kind, old_journal_line_id, reason, user_id)
    VALUES (a, r, w, 'released', l3, 'T194 entered twice', f1);
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  SELECT * INTO ch FROM reconciliation_changes WHERE company_id = a AND old_journal_line_id = l3;
  IF ch.old_amount <> 100 OR ch.new_amount IS NOT NULL OR ch.new_date IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL T194g: a reversed entry''s released tick is recorded as (%, %, %)', ch.old_amount, ch.new_amount, ch.new_date;
  END IF;

  -- h: through all of it the completed reconciliation's own row is what it was, and does not change.
  BEGIN
    UPDATE reconciliations SET ending_balance = 850 WHERE id = r;
    RAISE EXCEPTION 'FAIL T194h: a completed reconciliation''s ending balance changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE reconciliations SET report = '{"cleared": 2}' WHERE id = r;
    RAISE EXCEPTION 'FAIL T194h: a completed reconciliation''s saved report changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF (SELECT to_jsonb(t) FROM reconciliations t WHERE t.id = r) IS DISTINCT FROM head THEN
    RAISE EXCEPTION 'FAIL T194h: the completed reconciliation is not as it was completed';
  END IF;

  -- i: the application role adds to both tables and reads them; it changes and removes nothing, and owns neither.
  BEGIN
    UPDATE edit_overrides SET reason = 'T194 rewritten' WHERE company_id = a;
    RAISE EXCEPTION 'FAIL T194i: an acknowledgement was rewritten';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM edit_overrides WHERE company_id = a;
    RAISE EXCEPTION 'FAIL T194i: an acknowledgement was removed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE reconciliation_changes SET new_amount = old_amount WHERE company_id = a;
    RAISE EXCEPTION 'FAIL T194i: a change to a reconciliation was rewritten';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM reconciliation_changes WHERE company_id = a;
    RAISE EXCEPTION 'FAIL T194i: a change to a reconciliation was removed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF NOT has_table_privilege('ledgerly_app', 'edit_overrides', 'SELECT') OR NOT has_table_privilege('ledgerly_app', 'edit_overrides', 'INSERT')
     OR NOT has_table_privilege('ledgerly_app', 'reconciliation_changes', 'SELECT') OR NOT has_table_privilege('ledgerly_app', 'reconciliation_changes', 'INSERT') THEN
    RAISE EXCEPTION 'FAIL T194i: the application role cannot keep the acknowledgements and the changes';
  END IF;
  IF has_table_privilege('ledgerly_app', 'edit_overrides', 'UPDATE') OR has_table_privilege('ledgerly_app', 'edit_overrides', 'DELETE')
     OR has_table_privilege('ledgerly_app', 'edit_overrides', 'TRUNCATE') OR has_table_privilege('ledgerly_app', 'edit_overrides', 'TRIGGER')
     OR has_table_privilege('ledgerly_app', 'reconciliation_changes', 'UPDATE') OR has_table_privilege('ledgerly_app', 'reconciliation_changes', 'DELETE')
     OR has_table_privilege('ledgerly_app', 'reconciliation_changes', 'TRUNCATE') OR has_table_privilege('ledgerly_app', 'reconciliation_changes', 'TRIGGER')
     OR has_table_privilege('ledgerly_app', 'reconciliation_lines', 'UPDATE')
     OR has_column_privilege('ledgerly_app', 'reconciliation_lines', 'reconciliation_id', 'UPDATE')
     OR has_column_privilege('ledgerly_app', 'reconciliation_lines', 'company_id', 'UPDATE') THEN
    RAISE EXCEPTION 'FAIL T194i: the application role may do more than add to the two tables and move a tick''s line';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_tables WHERE tablename IN ('edit_overrides', 'reconciliation_changes') AND tableowner IN ('ledgerly_app', 'ledgerly_web')) THEN
    RAISE EXCEPTION 'FAIL T194i: the application role owns the acknowledgements or the changes';
  END IF;

  -- j: another company sees none of it and records nothing against this company's reconciliation.
  PERFORM set_config('app.company_id', b::text, true), set_config('app.user_id', f2::text, true);
  IF (SELECT count(*) FROM edit_overrides) <> 0 OR (SELECT count(*) FROM reconciliation_changes) <> 0 THEN
    RAISE EXCEPTION 'FAIL T194j: another company sees this company''s acknowledgements or changes';
  END IF;
  BEGIN
    INSERT INTO reconciliation_changes (company_id, reconciliation_id, account_id, kind, old_journal_line_id, reason, user_id)
      VALUES (b, r, w, 'released', l4, 'T194 planted', f2);
    RAISE EXCEPTION 'FAIL T194j: another company recorded a change to this company''s reconciliation';
  EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO reconciliation_changes (company_id, reconciliation_id, account_id, kind, old_journal_line_id, new_journal_line_id, reason, user_id)
      VALUES (a, r, w, 'carried', l1, n1, 'T194 planted', f2);
    RAISE EXCEPTION 'FAIL T194j: a change was recorded into another company';
  EXCEPTION WHEN insufficient_privilege OR check_violation THEN NULL; END;
  PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
  IF (SELECT count(*) FROM edit_overrides) <> 3 OR (SELECT count(*) FROM reconciliation_changes) <> 3 THEN
    RAISE EXCEPTION 'FAIL T194j: the company does not read its own three acknowledgements and three changes';
  END IF;

  -- k: the one new move of a statement line is the configured one.
  IF NOT state_transition_allowed('bank_transaction', 'reconciled', 'imported') OR state_transition_allowed('bank_transaction', 'reconciled', 'excluded') THEN
    RAISE EXCEPTION 'FAIL T194k: bank_transaction''s transitions are not as configured';
  END IF;
END $$;

-- An acknowledgement of an earlier transaction, for e4. The application role cannot write one (the database stamps the
-- transaction), so the owner sets that stamp aside for one row.
RESET ROLE;
ALTER TABLE edit_overrides DISABLE TRIGGER edit_overrides_valid;
INSERT INTO edit_overrides (company_id, journal_entry_id, kinds, reason, user_id, txid)
  VALUES ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000194e04', '{reconciled,matched}', 'T194 confirmed yesterday',
          '00000000-0000-0000-0000-0000000000f1', txid_current() - 1);
ALTER TABLE edit_overrides ENABLE TRIGGER edit_overrides_valid;
-- m: not even the owner rewrites, removes or empties either table.
DO $$ BEGIN
  BEGIN
    UPDATE edit_overrides SET reason = 'T194 rewritten';
    RAISE EXCEPTION 'FAIL T194m: the owner rewrote an acknowledgement';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM edit_overrides;
    RAISE EXCEPTION 'FAIL T194m: the owner removed an acknowledgement';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    TRUNCATE edit_overrides;
    RAISE EXCEPTION 'FAIL T194m: the acknowledgements were emptied';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE reconciliation_changes SET reason = 'T194 rewritten';
    RAISE EXCEPTION 'FAIL T194m: the owner rewrote a change to a reconciliation';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM reconciliation_changes;
    RAISE EXCEPTION 'FAIL T194m: the owner removed a change to a reconciliation';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    TRUNCATE reconciliation_changes;
    RAISE EXCEPTION 'FAIL T194m: the changes to reconciliations were emptied';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET ROLE ledgerly_web;

DO $$
DECLARE
  a   constant uuid := '00000000-0000-0000-0000-00000000000a';
  sal constant uuid := '00000000-0000-0000-0000-000000000a40';
  w   constant uuid := '00000000-0000-0000-0000-000000194a01';
  e4  constant uuid := '00000000-0000-0000-0000-000000194e04';
  m4  constant uuid := '00000000-0000-0000-0000-000000194e14';
  l4  constant uuid := '00000000-0000-0000-0000-000000194f04';
BEGIN
  -- l: an acknowledgement opens nothing a transaction later.
  IF (SELECT count(*) FROM edit_overrides WHERE journal_entry_id = e4 AND txid < txid_current()) <> 1 THEN
    RAISE EXCEPTION 'FAIL T194l: the earlier acknowledgement was not left for the test';
  END IF;
  BEGIN
    UPDATE journal_entries SET status = 'replaced' WHERE company_id = a AND id = e4;
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (m4, a, 91944, '2027-07-08', 'ETB', 'reversal', e4, 'replaced');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES (a, m4, 1, w, 0, 50, -50), (a, m4, 2, sal, 50, 0, 50);
    RAISE EXCEPTION 'FAIL T194l: an acknowledgement of an earlier transaction opened the reconciled period';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%reconciled through%' THEN RAISE EXCEPTION 'FAIL T194l: refused for another reason: %', SQLERRM; END IF;
  END;
  BEGIN
    UPDATE journal_entries SET status = 'reversed' WHERE company_id = a AND id = e4;
    DELETE FROM reconciliation_lines WHERE company_id = a AND journal_line_id = l4;
    RAISE EXCEPTION 'FAIL T194l: an acknowledgement of an earlier transaction released a tick';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
ROLLBACK;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM accounts WHERE code = '1194') OR EXISTS (SELECT 1 FROM edit_overrides) OR EXISTS (SELECT 1 FROM reconciliation_changes) THEN
    RAISE EXCEPTION 'FAIL T194n: the test left its wallet, acknowledgements or changes behind';
  END IF;
  RAISE NOTICE 'PASS T194 a reconciled or matched entry changes only under an acknowledgement of the same transaction; ticks and matches are carried or released on record; the reconciliation itself never changes';
END $$;

-- T197: an edit inside a filed tax return's period (154). A line on VAT payable dated in a filed period is refused, as
-- 039 refuses it, except the lines of an edit's mirror and successor; those are taken when the transaction commits
-- only if the return's VAT is as it was. Changed, moved out of the period, a mirror with no successor, a second
-- successor and a reversal are refused. Company A, a VAT return for August 2027 filed after four sales in it
-- (a till of its own, a40 sales, a22 VAT payable). One transaction, rolled back.
BEGIN;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a   constant uuid := '00000000-0000-0000-0000-00000000000a';
  ar  constant uuid := '00000000-0000-0000-0000-000000197a01';   -- the till the sales are paid into
  sal constant uuid := '00000000-0000-0000-0000-000000000a40';
  vat constant uuid := '00000000-0000-0000-0000-000000000a22';
  e1  constant uuid := '00000000-0000-0000-0000-000000197e01';   -- edited, the VAT as it was
  e2  constant uuid := '00000000-0000-0000-0000-000000197e02';   -- edited to more VAT
  e3  constant uuid := '00000000-0000-0000-0000-000000197e03';   -- edited to a day after the period
  e4  constant uuid := '00000000-0000-0000-0000-000000197e04';   -- reversed
  m   constant uuid := '00000000-0000-0000-0000-000000197e11';   -- a mirror
  s   constant uuid := '00000000-0000-0000-0000-000000197e21';   -- a successor
  x   constant uuid := '00000000-0000-0000-0000-000000197e0f';   -- every entry that must be refused
BEGIN
  INSERT INTO accounts (id, company_id, code, name, type) VALUES (ar, a, '1197', 'T197 till', 'asset');
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES
    (e1, a, 91971, '2027-08-05', 'ETB', 'test'), (e2, a, 91972, '2027-08-06', 'ETB', 'test'),
    (e3, a, 91973, '2027-08-07', 'ETB', 'test'), (e4, a, 91974, '2027-08-08', 'ETB', 'test');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn)
    SELECT a, e, n, acct, d, c, d - c FROM unnest(ARRAY[e1, e2, e3, e4]) AS e,
      (VALUES (1, ar, 1150, 0), (2, sal, 0, 1000), (3, vat, 0, 150)) AS l(n, acct, d, c);
  INSERT INTO tax_returns (company_id, kind, period_start, period_end, filed_on, output_tax, input_tax, net, figures, filed_by) VALUES
    (a, 'vat', '2027-08-01', '2027-08-31', '2027-09-10', 600, 0, 600, '{"boxes": []}', '00000000-0000-0000-0000-0000000000f1');

  -- a: a plain entry with VAT in the filed period is refused, as before 154.
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (x, a, 91979, '2027-08-20', 'ETB', 'test');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
      (a, x, 1, ar, 115, 0, 115), (a, x, 2, sal, 0, 100, -100), (a, x, 3, vat, 0, 15, -15);
    RAISE EXCEPTION 'FAIL T197a: an entry posted VAT into a filed period';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%is filed%' THEN RAISE EXCEPTION 'FAIL T197a: refused for another reason: %', SQLERRM; END IF;
  END;

  -- b: e2 edited to 2,000 and VAT of 300: written, and refused when the transaction commits.
  BEGIN
    UPDATE journal_entries SET status = 'replaced' WHERE company_id = a AND id = e2;
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (m, a, 91972, '2027-08-06', 'ETB', 'reversal', e2, 'replaced');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
      (a, m, 1, ar, 0, 1150, -1150), (a, m, 2, sal, 1000, 0, 1000), (a, m, 3, vat, 150, 0, 150);
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, replaces_id) VALUES (s, a, 91972, '2027-08-06', 'ETB', 'test', e2);
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
      (a, s, 1, ar, 2300, 0, 2300), (a, s, 2, sal, 0, 2000, -2000), (a, s, 3, vat, 0, 300, -300);
    SET CONSTRAINTS ALL IMMEDIATE;
    RAISE EXCEPTION 'FAIL T197b: an edit changed the VAT of a filed return';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%this edit changes its tax%' THEN RAISE EXCEPTION 'FAIL T197b: refused for another reason: %', SQLERRM; END IF;
  END;
  SET CONSTRAINTS ALL DEFERRED;

  -- c: e3 edited to 5 September, after the period: its VAT would leave the filed return. Refused at commit.
  BEGIN
    UPDATE journal_entries SET status = 'replaced' WHERE company_id = a AND id = e3;
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (m, a, 91973, '2027-08-07', 'ETB', 'reversal', e3, 'replaced');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
      (a, m, 1, ar, 0, 1150, -1150), (a, m, 2, sal, 1000, 0, 1000), (a, m, 3, vat, 150, 0, 150);
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, replaces_id) VALUES (s, a, 91973, '2027-09-05', 'ETB', 'test', e3);
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
      (a, s, 1, ar, 1150, 0, 1150), (a, s, 2, sal, 0, 1000, -1000), (a, s, 3, vat, 0, 150, -150);
    SET CONSTRAINTS ALL IMMEDIATE;
    RAISE EXCEPTION 'FAIL T197c: an edit moved VAT out of a filed return';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%this edit changes its tax%' THEN RAISE EXCEPTION 'FAIL T197c: refused for another reason: %', SQLERRM; END IF;
  END;
  SET CONSTRAINTS ALL DEFERRED;

  -- d: a mirror with no successor takes the VAT out of the return: refused at commit.
  BEGIN
    UPDATE journal_entries SET status = 'replaced' WHERE company_id = a AND id = e3;
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (m, a, 91973, '2027-08-07', 'ETB', 'reversal', e3, 'replaced');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
      (a, m, 1, ar, 0, 1150, -1150), (a, m, 2, sal, 1000, 0, 1000), (a, m, 3, vat, 150, 0, 150);
    SET CONSTRAINTS ALL IMMEDIATE;
    RAISE EXCEPTION 'FAIL T197d: an edit''s mirror took VAT out of a filed return with nothing in its place';
  EXCEPTION WHEN check_violation THEN NULL; END;
  SET CONSTRAINTS ALL DEFERRED;

  -- e: a reversal (a void) is refused as ever.
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES (x, a, 91979, '2027-08-08', 'ETB', 'reversal', e4);
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
      (a, x, 1, ar, 0, 1150, -1150), (a, x, 2, sal, 1000, 0, 1000), (a, x, 3, vat, 150, 0, 150);
    RAISE EXCEPTION 'FAIL T197e: a reversal took VAT out of a filed return';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%is filed%' THEN RAISE EXCEPTION 'FAIL T197e: refused for another reason: %', SQLERRM; END IF;
  END;

  -- f: e1 edited with its VAT as it was (the income on another day of the period, the VAT in two lines): taken.
  UPDATE journal_entries SET status = 'replaced' WHERE company_id = a AND id = e1;
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (m, a, 91971, '2027-08-05', 'ETB', 'reversal', e1, 'replaced');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (a, m, 1, ar, 0, 1150, -1150), (a, m, 2, sal, 1000, 0, 1000), (a, m, 3, vat, 150, 0, 150);
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, replaces_id, memo) VALUES (s, a, 91971, '2027-08-12', 'ETB', 'test', e1, 'T197 the memo was wrong');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (a, s, 1, ar, 1150, 0, 1150), (a, s, 2, sal, 0, 1000, -1000), (a, s, 3, vat, 0, 100, -100), (a, s, 4, vat, 0, 50, -50);
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  IF (SELECT sum(l.credit - l.debit) FROM journal_lines l JOIN journal_entries e ON e.company_id = l.company_id AND e.id = l.journal_entry_id
       WHERE l.company_id = a AND l.account_id = vat AND e.entry_date BETWEEN '2027-08-01' AND '2027-08-31' AND e.number BETWEEN 91971 AND 91974) <> 600 THEN
    RAISE EXCEPTION 'FAIL T197f: the filed period''s VAT is not 600 after an edit that kept it';
  END IF;

  -- g: it opened the period for that edit only: a second successor of e1 adding VAT is refused at commit.
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, replaces_id) VALUES (x, a, 91979, '2027-08-12', 'ETB', 'test', e1);
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
      (a, x, 1, ar, 115, 0, 115), (a, x, 2, sal, 0, 100, -100), (a, x, 3, vat, 0, 15, -15);
    SET CONSTRAINTS ALL IMMEDIATE;
    RAISE EXCEPTION 'FAIL T197g: a second entry in the place of an edited one put VAT into a filed return';
  EXCEPTION WHEN check_violation OR unique_violation THEN NULL; END;
  SET CONSTRAINTS ALL DEFERRED;
END $$;
ROLLBACK;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM journal_entries WHERE number BETWEEN 91971 AND 91979) OR EXISTS (SELECT 1 FROM tax_returns WHERE period_start = '2027-08-01')
     OR EXISTS (SELECT 1 FROM accounts WHERE code = '1197') THEN
    RAISE EXCEPTION 'FAIL T197h: the test left its till, entries or return behind';
  END IF;
  RAISE NOTICE 'PASS T197 an edit inside a filed tax return''s period is taken only when the return''s tax is as it was; any other line there is refused as before';
END $$;

-- T198: a posted cash sale is edited in place, more than once (155). Paid on the spot like an expense, saved again it
-- stays 'posted'; one left 'paid' before 155 is edited on the same terms: its current version saved, re-posted with
-- another entry; then voided as any posted document is. Its edit takes back the goods it sold, marked: the whole move,
-- once, and only while the sale is posted. The application role changes a posted cash sale in no other way, and an
-- invoice is still taken back only as before. One transaction, rolled back: the owner switches the state machine off for
-- one statement to leave a cash sale 'paid' as before 155, which the application role cannot do.
BEGIN;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  c1   constant uuid := '00000000-0000-0000-0000-0000000000c1';
  a1   constant uuid := '00000000-0000-0000-0000-0000000000a1';   -- a warehouse
  bank constant uuid := '00000000-0000-0000-0000-000000000a10';
  sal  constant uuid := '00000000-0000-0000-0000-000000000a40';
  sr   constant uuid := '00000000-0000-0000-0000-000000198d01';
  dr   constant uuid := '00000000-0000-0000-0000-000000198d02';   -- a cash sale still a draft
  it   constant uuid := '00000000-0000-0000-0000-000000198b01';
  e1   constant uuid := '00000000-0000-0000-0000-000000198e01';   -- the sale as first posted
  e2   constant uuid := '00000000-0000-0000-0000-000000198e02';   -- after its first edit
  e3   constant uuid := '00000000-0000-0000-0000-000000198e03';   -- after its second
  s0   constant uuid := '00000000-0000-0000-0000-000000198f00';   -- stock counted in
  s1   constant uuid := '00000000-0000-0000-0000-000000198f01';   -- sold on the cash sale
  s2   constant uuid := '00000000-0000-0000-0000-000000198f02';   -- sold on the draft (made up: a draft moves nothing)
  u1   constant uuid := '00000000-0000-0000-0000-000000198f03';   -- the edit takes the sale back
  x    constant uuid := '00000000-0000-0000-0000-000000198f0f';   -- every move that must be refused
BEGIN
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES
    (e1, a, 91981, '2027-07-02', 'ETB', 'sales_receipt'), (e2, a, 91982, '2027-07-02', 'ETB', 'sales_receipt'),
    (e3, a, 91983, '2027-07-02', 'ETB', 'sales_receipt');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (a, e1, 1, bank, 250, 0), (a, e1, 2, sal, 0, 250), (a, e2, 1, bank, 300, 0), (a, e2, 2, sal, 0, 300),
    (a, e3, 1, bank, 320, 0), (a, e3, 2, sal, 0, 320);
  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due, paid_from_account_id, payment_method) VALUES
    (sr, a, 'sales_receipt', 'SR-T198', c1, '2027-07-02', 'ETB', 250, 250, bank, 'cash'),
    (dr, a, 'sales_receipt', 'SR-T198-D', c1, '2027-07-02', 'ETB', 100, 100, bank, 'cash');
  UPDATE documents SET status = 'posted', amount_due = 0, journal_entry_id = e1 WHERE id = sr;
  INSERT INTO items (id, company_id, name, type) VALUES (it, a, 'T198 beans', 'inventory');
  INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost) VALUES (s0, a, it, a1, '2027-07-02', 'adjustment', 10, 10);
  INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id) VALUES
    (s1, a, it, a1, '2027-07-02', 'sale', -3, 0, sr), (s2, a, it, a1, '2027-07-02', 'sale', -1, 0, dr);

  -- a, b, c: the application role changes a posted cash sale in no other way than the edit.
  BEGIN
    UPDATE documents SET notes = 'T198' WHERE id = sr;
    RAISE EXCEPTION 'FAIL T198a: a posted cash sale was changed with no version saved and no new entry';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE documents SET total = 300, journal_entry_id = e2 WHERE id = sr;
    RAISE EXCEPTION 'FAIL T198b: a posted cash sale was re-posted before its version was saved';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  INSERT INTO document_versions (company_id, document_id, version, journal_entry_id, snapshot, reason, edited_by)
  SELECT a, d.id, 1, d.journal_entry_id, to_jsonb(d), 'T198 first edit', app_user_id() FROM documents d WHERE d.id = sr;
  BEGIN
    UPDATE documents SET total = 300 WHERE id = sr;
    RAISE EXCEPTION 'FAIL T198c: a posted cash sale was changed and kept its entry';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- d: the goods it sold are taken back by its edit, marked: the whole move, on its day, once. Not a draft's goods,
  -- not a part, and not by a move of another kind.
  BEGIN
    INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount, undoes_id) VALUES
      (x, a, it, a1, '2027-07-02', 'sale_return', 1, 0, dr, 10, s2);
    RAISE EXCEPTION 'FAIL T198d: a draft cash sale''s goods were taken back as an edit';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount, undoes_id) VALUES
      (x, a, it, a1, '2027-07-02', 'sale_return', 2, 0, sr, 20, s1);
    RAISE EXCEPTION 'FAIL T198d: an edit took back a part of a cash sale''s goods';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount, undoes_id) VALUES
      (x, a, it, a1, '2027-07-02', 'adjustment', 3, 0, sr, 30, s1);
    RAISE EXCEPTION 'FAIL T198d: an adjustment took back a cash sale''s goods';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount, undoes_id) VALUES
    (u1, a, it, a1, '2027-07-02', 'sale_return', 3, 0, sr, 30, s1);
  BEGIN
    INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, amount, undoes_id) VALUES
      (x, a, it, a1, '2027-07-02', 'sale_return', 3, 0, sr, 30, s1);
    RAISE EXCEPTION 'FAIL T198d: a cash sale''s goods were taken back twice';
  EXCEPTION WHEN unique_violation THEN NULL; END;

  -- e: the first edit. Nothing is due on a total that is not nothing, and the cash sale is still 'posted'.
  UPDATE documents SET total = 300, journal_entry_id = e2 WHERE id = sr;
  IF (SELECT status FROM documents WHERE id = sr) <> 'posted' THEN
    RAISE EXCEPTION 'FAIL T198e: an edited cash sale is %, not posted', (SELECT status FROM documents WHERE id = sr);
  END IF;
  -- f: so the second edit goes the same way, and asks for its own version.
  BEGIN
    UPDATE documents SET total = 320, journal_entry_id = e3 WHERE id = sr;
    RAISE EXCEPTION 'FAIL T198f: a second edit went through on the first edit''s saved version';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  INSERT INTO document_versions (company_id, document_id, version, journal_entry_id, snapshot, reason, edited_by)
  SELECT a, d.id, 2, d.journal_entry_id, to_jsonb(d), 'T198 second edit', app_user_id() FROM documents d WHERE d.id = sr;
  UPDATE documents SET total = 320, journal_entry_id = e3 WHERE id = sr;
  IF (SELECT status || ' ' || total::text FROM documents WHERE id = sr) <> 'posted 320.00' THEN
    RAISE EXCEPTION 'FAIL T198f: after two edits the cash sale is %', (SELECT status || ' ' || total::text FROM documents WHERE id = sr);
  END IF;
  -- g: its paid states cannot be set by hand either.
  UPDATE documents SET status = 'paid' WHERE id = sr;
  IF (SELECT status FROM documents WHERE id = sr) <> 'posted' THEN
    RAISE EXCEPTION 'FAIL T198g: the application role set a cash sale paid';
  END IF;
END $$;

-- A cash sale left 'paid' before 155 (the table's one deferred check is run first: a table with checks waiting cannot
-- have a trigger switched off).
SET CONSTRAINTS documents_out_of_scope_lines IMMEDIATE;
RESET ROLE;
ALTER TABLE documents DISABLE TRIGGER documents_state_machine;
UPDATE documents SET status = 'paid' WHERE id = '00000000-0000-0000-0000-000000198d01';
ALTER TABLE documents ENABLE TRIGGER documents_state_machine;
SET ROLE ledgerly_web;

DO $$
DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  bank constant uuid := '00000000-0000-0000-0000-000000000a10';
  sal  constant uuid := '00000000-0000-0000-0000-000000000a40';
  sr   constant uuid := '00000000-0000-0000-0000-000000198d01';
  e4   constant uuid := '00000000-0000-0000-0000-000000198e04';   -- the paid cash sale after its edit
BEGIN
  IF (SELECT status FROM documents WHERE id = sr) <> 'paid' THEN
    RAISE EXCEPTION 'FAIL T198h: the cash sale was not left paid for the test';
  END IF;
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (e4, a, 91984, '2027-07-02', 'ETB', 'sales_receipt');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES (a, e4, 1, bank, 400, 0), (a, e4, 2, sal, 0, 400);

  -- h: a paid cash sale with no version saved for the entry it has is refused; turned into another type, refused.
  BEGIN
    UPDATE documents SET total = 400, journal_entry_id = e4 WHERE id = sr;
    RAISE EXCEPTION 'FAIL T198h: a paid cash sale was edited before its version was saved';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  INSERT INTO document_versions (company_id, document_id, version, journal_entry_id, snapshot, reason, edited_by)
  SELECT a, d.id, 3, d.journal_entry_id, to_jsonb(d), 'T198 third edit', app_user_id() FROM documents d WHERE d.id = sr;
  BEGIN
    UPDATE documents SET type = 'invoice', paid_from_account_id = NULL, payment_method = NULL, journal_entry_id = e4 WHERE id = sr;
    RAISE EXCEPTION 'FAIL T198h: a paid cash sale was turned into an invoice';
  EXCEPTION WHEN insufficient_privilege OR check_violation THEN NULL; END;

  -- i: with its version saved and a new entry it is edited, and is 'posted' again.
  UPDATE documents SET total = 400, journal_entry_id = e4 WHERE id = sr;
  IF (SELECT status || ' ' || total::text FROM documents WHERE id = sr) <> 'posted 400.00' THEN
    RAISE EXCEPTION 'FAIL T198i: the edited cash sale is %', (SELECT status || ' ' || total::text FROM documents WHERE id = sr);
  END IF;
  IF (SELECT count(*) FROM document_versions WHERE document_id = sr) <> 3 THEN
    RAISE EXCEPTION 'FAIL T198i: three versions expected for three edits';
  END IF;

  -- j: and the edited cash sale is voided as any posted document is.
  UPDATE documents SET status = 'void' WHERE id = sr;
  IF (SELECT status FROM documents WHERE id = sr) <> 'void' THEN
    RAISE EXCEPTION 'FAIL T198j: an edited cash sale was not voided';
  END IF;
END $$;
ROLLBACK;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM documents WHERE number IN ('SR-T198', 'SR-T198-D')) THEN
    RAISE EXCEPTION 'FAIL T198k: the test left its documents behind';
  END IF;
  RAISE NOTICE 'PASS T198 a posted cash sale stays posted and is edited again and again, its goods taken back marked; one left paid is edited too';
END $$;

-- T205: mileage and daily allowance (163). A line of either kind belongs to an expense claim, carries no tax, and is more
-- than nothing at a rate more than nothing; a receipt's line, and every other document's, has no kind. One transaction,
-- rolled back. Company A as f1 (the claimant), supplier c7, the company's first expense account.
BEGIN;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a     constant uuid := '00000000-0000-0000-0000-00000000000a';
  f1    constant uuid := '00000000-0000-0000-0000-0000000000f1';
  c7    constant uuid := '00000000-0000-0000-0000-0000000000c7';
  claim constant uuid := '00000000-0000-0000-0000-000000205c01';
  bill  constant uuid := '00000000-0000-0000-0000-000000205c02';
  l1    constant uuid := '00000000-0000-0000-0000-000000205c03';
  acc   uuid;
  vat   uuid;
  payee uuid;
BEGIN
  -- The claim is payable to f1's own payee record (083), made here if an earlier test made none.
  SELECT id INTO payee FROM contacts WHERE company_id = a AND employee_user_id = f1;
  IF payee IS NULL THEN
    payee := '00000000-0000-0000-0000-000000205c0e';
    INSERT INTO contacts (id, company_id, name, is_vendor, employee_user_id) VALUES (payee, a, 'F1 (staff)', true, f1);
  END IF;
  SELECT id INTO acc FROM accounts WHERE company_id = a AND type = 'expense' ORDER BY code LIMIT 1;
  SELECT id INTO vat FROM tax_rates WHERE kind = 'vat' AND (company_id IS NULL OR company_id = a) ORDER BY code LIMIT 1;
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, claimed_by) VALUES (claim, a, 'bill', payee, '2027-08-01', 'ETB', f1);
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency) VALUES (bill, a, 'bill', c7, '2027-08-01', 'ETB');

  -- a: only on an expense claim.
  BEGIN
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, claim_kind)
      VALUES (a, bill, 1, 'Mileage', 120, 12.50, acc, 1500, 'mileage');
    RAISE EXCEPTION 'FAIL T205a: mileage on a supplier''s bill';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, claim_kind)
      VALUES (a, claim, 1, 'Taxi', 1, 300, acc, 300, 'receipt');
    RAISE EXCEPTION 'FAIL T205a: a kind of line that does not exist';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- b: no tax.
  BEGIN
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, tax_rate_id, line_tax, claim_kind)
      VALUES (a, claim, 1, 'Allowance', 2, 1500, acc, 3000, vat, 450, 'per_diem');
    RAISE EXCEPTION 'FAIL T205b: a daily allowance with VAT';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- c: more than nothing, at a rate more than nothing.
  BEGIN
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, claim_kind)
      VALUES (a, claim, 1, 'Mileage back', -10, 12.50, acc, -125, 'mileage');
    RAISE EXCEPTION 'FAIL T205c: negative kilometres';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, claim_kind)
      VALUES (a, claim, 1, 'Mileage', 120, 0, acc, 0, 'mileage');
    RAISE EXCEPTION 'FAIL T205c: mileage at no rate';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- d: kept on a claim; a receipt's line beside it has no kind; marking it later is checked the same way.
  INSERT INTO document_lines (id, company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, claim_kind)
    VALUES (l1, a, claim, 1, 'Adama and back', 200, 12.50, acc, 2500, 'mileage');
  INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal)
    VALUES (a, claim, 2, 'Fuel receipt', 1, 800, acc, 800);
  BEGIN
    UPDATE document_lines SET tax_rate_id = vat, line_tax = 120 WHERE id = l1;
    RAISE EXCEPTION 'FAIL T205d: VAT added to a mileage line';
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF (SELECT count(*) FROM document_lines WHERE document_id = claim AND claim_kind = 'mileage') <> 1 THEN
    RAISE EXCEPTION 'FAIL T205d: the mileage line was not kept';
  END IF;
  RAISE NOTICE 'PASS T205 mileage and daily allowance are lines of an expense claim, without tax, more than nothing';
END $$;
ROLLBACK;

-- T201: an expense's edit takes back the goods it bought, marked, as a bill's does (158). The whole move, on its day, once,
-- and only while the expense is posted: a draft expense's goods are not taken back as an edit. One transaction, rolled
-- back. Company A as f1, supplier c8, warehouse a1.
BEGIN;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  c8   constant uuid := '00000000-0000-0000-0000-0000000000c8';   -- a supplier (T40)
  a1   constant uuid := '00000000-0000-0000-0000-0000000000a1';   -- a warehouse
  bank constant uuid := '00000000-0000-0000-0000-000000000a10';
  sal  constant uuid := '00000000-0000-0000-0000-000000000a40';
  ex   constant uuid := '00000000-0000-0000-0000-000000201d01';   -- a posted expense
  dx   constant uuid := '00000000-0000-0000-0000-000000201d02';   -- an expense still a draft
  it   constant uuid := '00000000-0000-0000-0000-000000201b01';
  e1   constant uuid := '00000000-0000-0000-0000-000000201e01';
  p1   constant uuid := '00000000-0000-0000-0000-000000201f01';   -- bought on the expense
  p2   constant uuid := '00000000-0000-0000-0000-000000201f02';   -- bought on the draft (made up: a draft moves nothing)
  u1   constant uuid := '00000000-0000-0000-0000-000000201f03';   -- the edit takes the purchase back
  x    constant uuid := '00000000-0000-0000-0000-000000201f0f';   -- every move that must be refused
BEGIN
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (e1, a, 92011, '2027-07-02', 'ETB', 'expense');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES (a, e1, 1, sal, 240, 0), (a, e1, 2, bank, 0, 240);
  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due, paid_from_account_id, payment_method) VALUES
    (ex, a, 'expense', 'EXP-T201', c8, '2027-07-02', 'ETB', 240, 240, bank, 'cash'),
    (dx, a, 'expense', 'EXP-T201-D', c8, '2027-07-02', 'ETB', 60, 60, bank, 'cash');
  UPDATE documents SET status = 'posted', amount_due = 0, journal_entry_id = e1 WHERE id = ex;
  INSERT INTO items (id, company_id, name, type) VALUES (it, a, 'T201 bags', 'inventory');
  INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id) VALUES
    (p1, a, it, a1, '2027-07-02', 'purchase', 4, 60, ex), (p2, a, it, a1, '2027-07-02', 'purchase', 1, 60, dx);

  -- a: a draft expense's goods are not taken back as an edit; nor a part of a posted one's.
  BEGIN
    INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, undoes_id) VALUES
      (x, a, it, a1, '2027-07-02', 'purchase_return', -1, 0, dx, p2);
    RAISE EXCEPTION 'FAIL T201a: a draft expense''s goods were taken back as an edit';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, undoes_id) VALUES
      (x, a, it, a1, '2027-07-02', 'purchase_return', -2, 0, ex, p1);
    RAISE EXCEPTION 'FAIL T201a: an edit took back a part of an expense''s goods';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- b: the posted expense's goods are taken back by its edit, marked: the whole move, once.
  INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, undoes_id) VALUES
    (u1, a, it, a1, '2027-07-02', 'purchase_return', -4, 0, ex, p1);
  IF (SELECT undoes_id FROM stock_moves WHERE id = u1) IS DISTINCT FROM p1 THEN
    RAISE EXCEPTION 'FAIL T201b: the expense''s goods were not taken back marked';
  END IF;
  BEGIN
    INSERT INTO stock_moves (id, company_id, item_id, warehouse_id, moved_on, kind, quantity, unit_cost, document_id, undoes_id) VALUES
      (x, a, it, a1, '2027-07-02', 'purchase_return', -4, 0, ex, p1);
    RAISE EXCEPTION 'FAIL T201b: an expense''s goods were taken back twice';
  EXCEPTION WHEN unique_violation OR check_violation THEN NULL; END;
END $$;
ROLLBACK;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM documents WHERE number IN ('EXP-T201', 'EXP-T201-D')) THEN
    RAISE EXCEPTION 'FAIL T201c: the test left its documents behind';
  END IF;
  RAISE NOTICE 'PASS T201 an expense''s edit takes back the goods it bought, marked, as a bill''s does';
END $$;

-- T199: a delivery note keeps its address, packages, weight, driver and vehicle (156). Each is optional and within its
-- limit; once recorded none of them changes (void the note and record another); the void still goes through; another
-- company sees none of it. One transaction, rolled back. Company A as f1, customer c1, item b1 in warehouse a1.
BEGIN;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  c1   constant uuid := '00000000-0000-0000-0000-0000000000c1';
  f1   constant uuid := '00000000-0000-0000-0000-0000000000f1';
  item constant uuid := '00000000-0000-0000-0000-0000000000b1';
  wh   constant uuid := '00000000-0000-0000-0000-0000000000a1';
  acc  constant uuid := '00000000-0000-0000-0000-000000000a40';
  so   constant uuid := '00000000-0000-0000-0000-000000199d01';
  sl   constant uuid := '00000000-0000-0000-0000-000000199d02';
  d1   constant uuid := '00000000-0000-0000-0000-000000199d03';
  d0   constant uuid := '00000000-0000-0000-0000-000000199d04';   -- the note with nothing filled in
  x    constant uuid := '00000000-0000-0000-0000-000000199d0f';   -- every note that must be refused
BEGIN
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, total) VALUES (so, a, 'sales_order', c1, '2027-08-01', 'ETB', 1000);
  INSERT INTO document_lines (id, company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, item_id) VALUES
    (sl, a, so, 1, 'Coffee', 10, 100, acc, 1000, item);
  UPDATE documents SET status = 'accepted', number = 'SO-T199-1' WHERE id = so;

  -- a: each detail within its limit.
  BEGIN
    INSERT INTO delivery_notes (id, company_id, sales_order_id, number, delivered_on, warehouse_id, created_by, packages) VALUES (x, a, so, 'DN-T199-X', '2027-08-02', wh, f1, 0);
    RAISE EXCEPTION 'FAIL T199a: a note was recorded with no packages counted as 0';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO delivery_notes (id, company_id, sales_order_id, number, delivered_on, warehouse_id, created_by, weight_kg) VALUES (x, a, so, 'DN-T199-X', '2027-08-02', wh, f1, 0);
    RAISE EXCEPTION 'FAIL T199a: a note was recorded weighing nothing';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO delivery_notes (id, company_id, sales_order_id, number, delivered_on, warehouse_id, created_by, vehicle) VALUES (x, a, so, 'DN-T199-X', '2027-08-02', wh, f1, repeat('A', 41));
    RAISE EXCEPTION 'FAIL T199a: a note was recorded with a plate number longer than 40';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO delivery_notes (id, company_id, sales_order_id, number, delivered_on, warehouse_id, created_by, delivery_address) VALUES (x, a, so, 'DN-T199-X', '2027-08-02', wh, f1, repeat('A', 501));
    RAISE EXCEPTION 'FAIL T199a: a note was recorded with an address longer than 500';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- b: recorded with them, and with none of them.
  INSERT INTO delivery_notes (id, company_id, sales_order_id, number, delivered_on, warehouse_id, created_by, delivery_address, packages, weight_kg, driver, vehicle)
    VALUES (d1, a, so, 'DN-T199-1', '2027-08-02', wh, f1, 'Bole, Addis Ababa', 3, 120.5, 'Abebe Kebede', '3-A12345');
  INSERT INTO delivery_note_lines (company_id, delivery_note_id, order_line_id, item_id, quantity) VALUES (a, d1, sl, item, 4);
  INSERT INTO delivery_notes (id, company_id, sales_order_id, number, delivered_on, warehouse_id, created_by) VALUES (d0, a, so, 'DN-T199-0', '2027-08-02', wh, f1);
  IF NOT EXISTS (SELECT 1 FROM delivery_notes WHERE id = d1 AND packages = 3 AND weight_kg = 120.5 AND driver = 'Abebe Kebede' AND vehicle = '3-A12345'
                                                    AND delivery_address = 'Bole, Addis Ababa') THEN
    RAISE EXCEPTION 'FAIL T199b: a note did not keep its details';
  END IF;

  -- c: none of them changes once recorded, filled or not.
  BEGIN
    UPDATE delivery_notes SET driver = 'Someone else' WHERE id = d1;
    RAISE EXCEPTION 'FAIL T199c: a recorded note''s driver was changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE delivery_notes SET delivery_address = 'Elsewhere' WHERE id = d1;
    RAISE EXCEPTION 'FAIL T199c: a recorded note''s address was changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE delivery_notes SET packages = 4, weight_kg = 130 WHERE id = d1;
    RAISE EXCEPTION 'FAIL T199c: a recorded note''s packages and weight were changed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE delivery_notes SET vehicle = '3-B00001' WHERE id = d0;
    RAISE EXCEPTION 'FAIL T199c: a vehicle was added to a recorded note';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- d: the void still goes through, and leaves them as they were.
  UPDATE delivery_notes SET status = 'void', voided_at = now(), voided_by = f1, void_reason = 'T199' WHERE id = d1;
  IF NOT EXISTS (SELECT 1 FROM delivery_notes WHERE id = d1 AND status = 'void' AND vehicle = '3-A12345' AND packages = 3) THEN
    RAISE EXCEPTION 'FAIL T199d: the void changed the note''s details';
  END IF;

  -- e: another company sees none of it.
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM delivery_notes WHERE id IN (d0, d1)) THEN
    RAISE EXCEPTION 'FAIL T199e: company B saw company A''s delivery notes';
  END IF;
  BEGIN
    UPDATE delivery_notes SET driver = 'B' WHERE id = d0;
    IF FOUND THEN RAISE EXCEPTION 'FAIL T199e: company B changed company A''s delivery note'; END IF;
  END;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T199 a delivery note keeps its address, packages, weight, driver and vehicle, each within its limit, and none of them changes';
END $$;
ROLLBACK;

-- T204: proof of delivery (162). Who received the goods and when are given together, by whoever records them; they are
-- recorded and corrected while the note stands, never on a void note or with its void; the note's other details still
-- never change. A signed copy belongs to the company's own delivery note and to it alone; another company sees and
-- changes none of it. One transaction, rolled back. Company A as f1, customer c1, item b1 in warehouse a1.
BEGIN;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  c1   constant uuid := '00000000-0000-0000-0000-0000000000c1';
  f1   constant uuid := '00000000-0000-0000-0000-0000000000f1';
  wh   constant uuid := '00000000-0000-0000-0000-0000000000a1';
  so   constant uuid := '00000000-0000-0000-0000-000000204d01';
  d1   constant uuid := '00000000-0000-0000-0000-000000204d02';
  d2   constant uuid := '00000000-0000-0000-0000-000000204d03';
  doc  constant uuid := '00000000-0000-0000-0000-000000204d04';
BEGIN
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, total) VALUES (so, a, 'sales_order', c1, '2027-08-01', 'ETB', 1000);
  UPDATE documents SET status = 'accepted', number = 'SO-T204-1' WHERE id = so;
  INSERT INTO delivery_notes (id, company_id, sales_order_id, number, delivered_on, warehouse_id, created_by) VALUES
    (d1, a, so, 'DN-T204-1', '2027-08-02', wh, f1), (d2, a, so, 'DN-T204-2', '2027-08-02', wh, f1);

  -- a: a name with a time and who recorded it, or none of them.
  BEGIN
    UPDATE delivery_notes SET received_by = 'Almaz Tesfaye' WHERE id = d1;
    RAISE EXCEPTION 'FAIL T204a: a receiver was kept without the time';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE delivery_notes SET received_by = 'Almaz Tesfaye', received_at = '2027-08-02 15:30+03' WHERE id = d1;
    RAISE EXCEPTION 'FAIL T204a: proof was kept without who recorded it';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE delivery_notes SET received_note = 'Two bags short' WHERE id = d1;
    RAISE EXCEPTION 'FAIL T204a: a receipt note was kept with nobody receiving';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- b: recorded while the note stands, and corrected; the note's own details still never change.
  UPDATE delivery_notes SET received_by = 'Almaz Tesfaye', received_at = '2027-08-02 15:30+03', received_note = 'Signed by the store keeper', received_recorded_by = f1 WHERE id = d1;
  UPDATE delivery_notes SET received_by = 'Almaz T.' WHERE id = d1;
  IF NOT EXISTS (SELECT 1 FROM delivery_notes WHERE id = d1 AND received_by = 'Almaz T.' AND received_recorded_by = f1) THEN
    RAISE EXCEPTION 'FAIL T204b: proof of delivery was not kept';
  END IF;
  BEGIN
    UPDATE delivery_notes SET received_by = 'Almaz', delivered_on = '2027-08-03' WHERE id = d1;
    RAISE EXCEPTION 'FAIL T204b: the delivery date changed with the proof';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- c: never with the void, nor on a void note; the void keeps what was recorded.
  BEGIN
    UPDATE delivery_notes SET status = 'void', voided_at = now(), voided_by = f1, received_by = NULL, received_at = NULL, received_note = NULL, received_recorded_by = NULL WHERE id = d1;
    RAISE EXCEPTION 'FAIL T204c: the proof was cleared with the void';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE delivery_notes SET status = 'void', voided_at = now(), voided_by = f1, void_reason = 'T204' WHERE id = d2;
  BEGIN
    UPDATE delivery_notes SET received_by = 'Late', received_at = now(), received_recorded_by = f1 WHERE id = d2;
    RAISE EXCEPTION 'FAIL T204c: proof was recorded on a void note';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- d: the signed copy belongs to the company's own note, and to one thing only.
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency) VALUES (doc, a, 'invoice', c1, '2027-08-02', 'ETB');
  BEGIN
    INSERT INTO attachments (company_id, document_id, delivery_note_id, file_name, content_type, size_bytes, sha256, storage_key, created_by)
      VALUES (a, doc, d1, 'signed.jpg', 'image/jpeg', 10, repeat('a', 64), md5('T204-b') || '00000000', f1);
    RAISE EXCEPTION 'FAIL T204d: an attachment belonged to a document and a delivery note';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO attachments (company_id, delivery_note_id, file_name, content_type, size_bytes, sha256, storage_key, created_by)
      VALUES (a, '00000000-0000-0000-0000-000000204dff', 'signed.jpg', 'image/jpeg', 10, repeat('a', 64), md5('T204-b') || '00000000', f1);
    RAISE EXCEPTION 'FAIL T204d: an attachment named a delivery note the company does not have';
  EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL; END;
  INSERT INTO attachments (company_id, delivery_note_id, file_name, content_type, size_bytes, sha256, storage_key, created_by)
    VALUES (a, d1, 'signed.jpg', 'image/jpeg', 10, repeat('a', 64), md5('T204-c') || '00000000', f1);

  -- e: another company sees none of it and changes none of it.
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  IF EXISTS (SELECT 1 FROM attachments WHERE delivery_note_id = d1) OR EXISTS (SELECT 1 FROM delivery_notes WHERE id = d1) THEN
    RAISE EXCEPTION 'FAIL T204e: company B saw company A''s proof of delivery';
  END IF;
  UPDATE delivery_notes SET received_by = 'B' WHERE id = d1;
  IF FOUND THEN RAISE EXCEPTION 'FAIL T204e: company B changed company A''s proof of delivery'; END IF;
  BEGIN
    INSERT INTO attachments (company_id, delivery_note_id, file_name, content_type, size_bytes, sha256, storage_key, created_by)
      VALUES ('00000000-0000-0000-0000-00000000000b', d1, 'signed.jpg', 'image/jpeg', 10, repeat('a', 64), md5('T204-d') || '00000000', '00000000-0000-0000-0000-0000000000f2');
    RAISE EXCEPTION 'FAIL T204e: company B attached a file to company A''s delivery note';
  EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL; END;
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true);
  RAISE NOTICE 'PASS T204 proof of delivery is whole, kept while the note stands, and the signed copy belongs to the company''s own note';
END $$;
ROLLBACK;

-- T200: a journal line's tax code (159). A line names a rate of its own company or one of the country's, never another
-- company's and never a withholding rate; the line that is the tax names its rate; the rate is never changed after.
-- One transaction, rolled back. Company A as f1.
BEGIN;
RESET ROLE;
INSERT INTO tax_rates (id, company_id, country_code, code, name, kind, rate, effective_from) VALUES
  ('00000000-0000-0000-0000-000000200a01', '00000000-0000-0000-0000-00000000000a', 'ET', 'T200VAT', 'VAT 15%', 'vat', 0.15, '2020-01-01'),
  ('00000000-0000-0000-0000-000000200a02', NULL, 'ET', 'T200CTY', 'Country VAT 15%', 'vat', 0.15, '2020-01-01'),
  ('00000000-0000-0000-0000-000000200a03', '00000000-0000-0000-0000-00000000000b', 'KE', 'T200B', 'B VAT 16%', 'vat', 0.16, '2020-01-01'),
  ('00000000-0000-0000-0000-000000200a04', '00000000-0000-0000-0000-00000000000a', 'ET', 'T200WHT', 'Withholding 2%', 'withholding', 0.02, '2020-01-01');
SET ROLE ledgerly_web;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  bank constant uuid := '00000000-0000-0000-0000-000000000a10';
  sal  constant uuid := '00000000-0000-0000-0000-000000000a40';
  vat  constant uuid := '00000000-0000-0000-0000-000000000a22';
  own  constant uuid := '00000000-0000-0000-0000-000000200a01';
  cty  constant uuid := '00000000-0000-0000-0000-000000200a02';
  oth  constant uuid := '00000000-0000-0000-0000-000000200a03';
  wht  constant uuid := '00000000-0000-0000-0000-000000200a04';
  e1   constant uuid := '00000000-0000-0000-0000-000000200e01';
  e2   constant uuid := '00000000-0000-0000-0000-000000200e02';
  x    constant uuid := '00000000-0000-0000-0000-000000200e0f';
BEGIN
  -- a: another company's rate, and a withholding rate, are refused.
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (x, a, 92009, '2027-08-10', 'ETB', 'manual');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, tax_rate_id) VALUES
      (a, x, 1, bank, 116, 0, 116, NULL), (a, x, 2, sal, 0, 116, -116, oth);
    RAISE EXCEPTION 'FAIL T200a: a line named another company''s tax rate';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (x, a, 92009, '2027-08-10', 'ETB', 'manual');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, tax_rate_id) VALUES
      (a, x, 1, bank, 100, 0, 100, NULL), (a, x, 2, sal, 0, 100, -100, wht);
    RAISE EXCEPTION 'FAIL T200a: a journal line named a withholding rate';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;

  -- b: a tax line names its rate.
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (x, a, 92009, '2027-08-10', 'ETB', 'manual');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, tax_line) VALUES
      (a, x, 1, bank, 15, 0, 15, false), (a, x, 2, vat, 0, 15, -15, true);
    RAISE EXCEPTION 'FAIL T200b: a tax line was written without its rate';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- c: the company's own rate and the country's are taken, with the tax line.
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES
    (e1, a, 92001, '2027-08-10', 'ETB', 'manual'), (e2, a, 92002, '2027-08-11', 'ETB', 'manual');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, tax_rate_id, tax_line) VALUES
    (a, e1, 1, bank, 115, 0, 115, NULL, false), (a, e1, 2, sal, 0, 100, -100, own, false), (a, e1, 3, vat, 0, 15, -15, own, true);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, tax_rate_id, tax_line) VALUES
    (a, e2, 1, bank, 230, 0, 230, NULL, false), (a, e2, 2, sal, 0, 200, -200, cty, false), (a, e2, 3, vat, 0, 30, -30, cty, true);
  IF (SELECT count(*) FROM journal_lines WHERE company_id = a AND journal_entry_id IN (e1, e2) AND tax_rate_id IS NOT NULL) <> 4
     OR (SELECT count(*) FROM journal_lines WHERE company_id = a AND journal_entry_id IN (e1, e2) AND tax_line) <> 2 THEN
    RAISE EXCEPTION 'FAIL T200c: the journal lines did not keep their rates';
  END IF;

  -- d: a line's rate is never changed afterwards.
  BEGIN
    UPDATE journal_lines SET tax_rate_id = cty WHERE company_id = a AND journal_entry_id = e1 AND line_no = 2;
    RAISE EXCEPTION 'FAIL T200d: a line''s tax rate was changed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
-- e: another company sees none of the lines.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true) \gset ignore_
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM journal_lines WHERE tax_rate_id IS NOT NULL) THEN
    RAISE EXCEPTION 'FAIL T200e: another company saw a journal line''s tax rate';
  END IF;
  RAISE NOTICE 'PASS T200 a journal line names its own company''s or the country''s tax rate, its tax line names it too, and neither changes';
END $$;
ROLLBACK;

-- T202: who sees balances (160). Only an owner or admin ticks it for someone; nobody ticks it for themselves, not even
-- while accepting their own invitation; another company cannot touch it. One transaction, rolled back. Company C.
BEGIN;
RESET ROLE;
INSERT INTO users (id, name, email, password) VALUES ('00000000-0000-0000-0000-000000202c01', 'T202 Invited', 't202@access.test', 'hash-t202');
INSERT INTO memberships (company_id, user_id, role, status) VALUES
  ('00000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-000000202c01', 'bookkeeper', 'invited');
SET ROLE ledgerly_web;
-- a: accepting an invitation and ticking it at the same time is refused; accepting alone goes through.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-000000202c01', true),
       set_config('app.company_id', '', true) \gset ignore_
DO $$ BEGIN
  BEGIN
    UPDATE memberships SET status = 'active', sees_balances = true WHERE user_id = app_user_id();
    RAISE EXCEPTION 'FAIL T202a: someone accepting their invitation ticked balances for themselves';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE memberships SET status = 'active' WHERE user_id = app_user_id();
  IF (SELECT status FROM memberships WHERE user_id = app_user_id()) <> 'active' THEN
    RAISE EXCEPTION 'FAIL T202a: the invitation could not be accepted';
  END IF;
END $$;
-- b: a member cannot tick it for themselves.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c3', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000c', true) \gset ignore_
DO $$ BEGIN
  BEGIN
    UPDATE memberships SET sees_balances = true WHERE user_id = app_user_id() AND company_id = app_company_id();
    RAISE EXCEPTION 'FAIL T202b: a member ticked balances for themselves';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
-- c: an admin ticks it for them.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c2', true) \gset ignore_
DO $$ BEGIN
  UPDATE memberships SET sees_balances = true WHERE user_id = '00000000-0000-0000-0000-0000000000c3' AND company_id = app_company_id();
  IF NOT (SELECT sees_balances FROM memberships WHERE user_id = '00000000-0000-0000-0000-0000000000c3' AND company_id = app_company_id()) THEN
    RAISE EXCEPTION 'FAIL T202c: an admin could not tick balances for a member';
  END IF;
END $$;
-- d: another company's owner cannot see or untick it.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$ BEGIN
  UPDATE memberships SET sees_balances = false WHERE user_id = '00000000-0000-0000-0000-0000000000c3';
END $$;
RESET ROLE;
DO $$ BEGIN
  IF NOT (SELECT sees_balances FROM memberships WHERE user_id = '00000000-0000-0000-0000-0000000000c3' AND company_id = '00000000-0000-0000-0000-00000000000c') THEN
    RAISE EXCEPTION 'FAIL T202d: another company changed who sees balances';
  END IF;
  RAISE NOTICE 'PASS T202 only an owner or admin ticks who sees balances, and only in their own company';
END $$;
ROLLBACK;

-- T218: withholding on an expense or a cash sale (172). Only those two documents carry it or its certificate; it is never
-- below zero and always less than the total; the certificate number is within its limit. One transaction, rolled back.
-- Company A as f1, supplier c8, customer c1.
BEGIN;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  c1   constant uuid := '00000000-0000-0000-0000-0000000000c1';   -- a customer
  c8   constant uuid := '00000000-0000-0000-0000-0000000000c8';   -- a supplier (T40)
  bank constant uuid := '00000000-0000-0000-0000-000000000a10';
  ex   constant uuid := '00000000-0000-0000-0000-000000218d01';
  sr   constant uuid := '00000000-0000-0000-0000-000000218d02';
BEGIN
  -- a: an invoice, a bill or a quote keeps no withholding and no certificate.
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, total, withholding)
      VALUES (a, 'invoice', c1, '2027-07-03', 'ETB', 1150, 30);
    RAISE EXCEPTION 'FAIL T218a: an invoice kept withholding of its own';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, total, withholding_certificate)
      VALUES (a, 'bill', c8, '2027-07-03', 'ETB', 1150, 'WHT-218');
    RAISE EXCEPTION 'FAIL T218a: a bill kept a withholding certificate (it is taken when the bill is paid)';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, total, withholding)
      VALUES (a, 'quote', c1, '2027-07-03', 'ETB', 1150, 30);
    RAISE EXCEPTION 'FAIL T218a: a quote kept withholding';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- b: never below zero, never the whole total or more.
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, total, paid_from_account_id, payment_method, withholding)
      VALUES (a, 'expense', c8, '2027-07-03', 'ETB', 1150, bank, 'cash', -30);
    RAISE EXCEPTION 'FAIL T218b: an expense kept withholding below zero';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, total, paid_from_account_id, payment_method, withholding)
      VALUES (a, 'expense', c8, '2027-07-03', 'ETB', 1150, bank, 'cash', 1150);
    RAISE EXCEPTION 'FAIL T218b: an expense withheld its whole total';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, total, paid_from_account_id, payment_method, withholding)
      VALUES (a, 'sales_receipt', c1, '2027-07-03', 'ETB', 100, bank, 'cash', 120);
    RAISE EXCEPTION 'FAIL T218b: a cash sale had more withheld than its total';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- c: the certificate number is one to sixty characters.
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, total, paid_from_account_id, payment_method, withholding, withholding_certificate)
      VALUES (a, 'expense', c8, '2027-07-03', 'ETB', 1150, bank, 'cash', 30, repeat('9', 61));
    RAISE EXCEPTION 'FAIL T218c: a certificate number of 61 characters was kept';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, total, paid_from_account_id, payment_method, withholding, withholding_certificate)
      VALUES (a, 'expense', c8, '2027-07-03', 'ETB', 1150, bank, 'cash', 30, '');
    RAISE EXCEPTION 'FAIL T218c: an empty certificate number was kept';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- d: an expense and a cash sale keep it.
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, total, paid_from_account_id, payment_method, withholding, withholding_certificate)
    VALUES (ex, a, 'expense', c8, '2027-07-03', 'ETB', 1150, bank, 'cash', 30, 'WHT-218'),
           (sr, a, 'sales_receipt', c1, '2027-07-03', 'ETB', 1150, bank, 'cash', 30, 'C-218');
  IF (SELECT withholding FROM documents WHERE id = ex) <> 30 OR (SELECT withholding_certificate FROM documents WHERE id = sr) <> 'C-218' THEN
    RAISE EXCEPTION 'FAIL T218d: an expense or a cash sale lost its withholding';
  END IF;
  -- e: lowering the total under the amount withheld is refused.
  BEGIN
    UPDATE documents SET total = 25 WHERE id = ex;
    RAISE EXCEPTION 'FAIL T218e: an expense''s total went below the tax withheld';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS T218 only an expense or a cash sale keeps withholding, never below zero and always less than its total';
END $$;
ROLLBACK;

-- T219: no tax is withheld on an expense from a supplier holding a withholding exemption certificate (172), as 020 rules
-- for payments: not when it is stored, not when it is raised, not by moving the expense to that supplier. A cash sale is
-- not refused for its customer's certificate: the customer withholds from the company. One transaction, rolled back.
-- Company A as f1, exempt supplier c7 (T46), supplier c8, customer c1.
BEGIN;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  c1   constant uuid := '00000000-0000-0000-0000-0000000000c1';
  c7   constant uuid := '00000000-0000-0000-0000-0000000000c7';
  c8   constant uuid := '00000000-0000-0000-0000-0000000000c8';
  bank constant uuid := '00000000-0000-0000-0000-000000000a10';
  e7   constant uuid := '00000000-0000-0000-0000-000000219d01';   -- an expense from the exempt supplier
  e8   constant uuid := '00000000-0000-0000-0000-000000219d02';   -- an expense from an ordinary supplier
  sr   constant uuid := '00000000-0000-0000-0000-000000219d03';
BEGIN
  IF NOT (SELECT withholding_exempt FROM contacts WHERE id = c7) THEN
    RAISE EXCEPTION 'FAIL T219: the fixture supplier c7 is not exempt';
  END IF;
  -- a: stored with withholding from the exempt supplier.
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, total, paid_from_account_id, payment_method, withholding)
      VALUES (a, 'expense', c7, '2027-07-03', 'ETB', 1150, bank, 'cash', 30);
    RAISE EXCEPTION 'FAIL T219a: tax was withheld on an expense from an exempt supplier';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- b: stored without, then raised.
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, total, paid_from_account_id, payment_method)
    VALUES (e7, a, 'expense', c7, '2027-07-03', 'ETB', 1150, bank, 'cash');
  BEGIN
    UPDATE documents SET withholding = 30 WHERE id = e7;
    RAISE EXCEPTION 'FAIL T219b: withholding was raised on an expense from an exempt supplier';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- c: an ordinary supplier's expense keeps it, but cannot be moved to the exempt supplier with it.
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, total, paid_from_account_id, payment_method, withholding)
    VALUES (e8, a, 'expense', c8, '2027-07-03', 'ETB', 1150, bank, 'cash', 30);
  BEGIN
    UPDATE documents SET contact_id = c7 WHERE id = e8;
    RAISE EXCEPTION 'FAIL T219c: an expense with tax withheld was moved to an exempt supplier';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- the exempt supplier's expense still changes in every other way.
  UPDATE documents SET notes = 'T219', total = 1200 WHERE id = e7;
  -- d: a customer's own exemption certificate does not refuse what it withheld from a cash sale.
  UPDATE contacts SET withholding_exempt = true, withholding_exempt_reason = 'T219' WHERE id = c1;
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, total, paid_from_account_id, payment_method, withholding)
    VALUES (sr, a, 'sales_receipt', c1, '2027-07-03', 'ETB', 1150, bank, 'cash', 30);
  RAISE NOTICE 'PASS T219 no tax is withheld on an expense from an exempt supplier; a cash sale''s customer is not refused';
END $$;
ROLLBACK;

-- T220: a posted expense or cash sale keeps its withholding (172 with 155): it changes only with an edit that saves the
-- current version and posts a new entry; the version keeps what was withheld; another company sees none of it. One
-- transaction, rolled back. Company A as f1, supplier c8, customer c1; company B as f2.
BEGIN;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  c1   constant uuid := '00000000-0000-0000-0000-0000000000c1';
  c8   constant uuid := '00000000-0000-0000-0000-0000000000c8';
  bank constant uuid := '00000000-0000-0000-0000-000000000a10';
  sal  constant uuid := '00000000-0000-0000-0000-000000000a40';
  vat  constant uuid := '00000000-0000-0000-0000-000000000a22';
  ex   constant uuid := '00000000-0000-0000-0000-000000220d01';
  sr   constant uuid := '00000000-0000-0000-0000-000000220d02';
  e1   constant uuid := '00000000-0000-0000-0000-000000220e01';
  e2   constant uuid := '00000000-0000-0000-0000-000000220e02';
  e3   constant uuid := '00000000-0000-0000-0000-000000220e03';
BEGIN
  -- An expense of 1,150.00 with 30.00 withheld: 1,120.00 paid from the bank (the VAT account stands in for the payable).
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES
    (e1, a, 92201, '2027-07-03', 'ETB', 'expense'), (e3, a, 92203, '2027-07-03', 'ETB', 'sales_receipt');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (a, e1, 1, sal, 1150, 0), (a, e1, 2, bank, 0, 1120), (a, e1, 3, vat, 0, 30),
    (a, e3, 1, bank, 1120, 0), (a, e3, 2, vat, 30, 0), (a, e3, 3, sal, 0, 1150);
  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due, paid_from_account_id, payment_method, withholding, withholding_certificate) VALUES
    (ex, a, 'expense', 'EXP-T220', c8, '2027-07-03', 'ETB', 1150, 1150, bank, 'cash', 30, 'WHT-220'),
    (sr, a, 'sales_receipt', 'SR-T220', c1, '2027-07-03', 'ETB', 1150, 1150, bank, 'cash', 30, 'C-220');
  UPDATE documents SET status = 'posted', amount_due = 0, journal_entry_id = e1 WHERE id = ex;
  UPDATE documents SET status = 'posted', amount_due = 0, journal_entry_id = e3 WHERE id = sr;

  -- a: not changed in place.
  BEGIN
    UPDATE documents SET withholding = 0 WHERE id = ex;
    RAISE EXCEPTION 'FAIL T220a: a posted expense''s withholding changed in place';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE documents SET withholding_certificate = 'WHT-OTHER' WHERE id = sr;
    RAISE EXCEPTION 'FAIL T220a: a posted cash sale''s certificate number changed in place';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- b: the edit path takes it: current version saved, a new entry posted.
  INSERT INTO document_versions (company_id, document_id, version, journal_entry_id, snapshot, reason, edited_by)
  SELECT a, d.id, 1, d.journal_entry_id, to_jsonb(d), 'T220', app_user_id() FROM documents d WHERE d.id = ex;
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (e2, a, 92202, '2027-07-03', 'ETB', 'expense');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (a, e2, 1, sal, 1150, 0), (a, e2, 2, bank, 0, 1150);
  UPDATE documents SET withholding = 0, withholding_certificate = NULL, journal_entry_id = e2 WHERE id = ex;
  IF (SELECT withholding FROM documents WHERE id = ex) <> 0 THEN
    RAISE EXCEPTION 'FAIL T220b: the edit did not take the withholding off';
  END IF;
  IF (SELECT (snapshot->>'withholding')::numeric FROM document_versions WHERE document_id = ex) <> 30
     OR (SELECT snapshot->>'withholding_certificate' FROM document_versions WHERE document_id = ex) <> 'WHT-220' THEN
    RAISE EXCEPTION 'FAIL T220b: the saved version lost what was withheld';
  END IF;
  -- the void still goes through (only the status moves).
  UPDATE documents SET status = 'void' WHERE id = sr;
END $$;
-- c: another company sees none of it and changes none of it.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true) \gset ignore_
DO $$
DECLARE n int;
BEGIN
  IF EXISTS (SELECT 1 FROM documents WHERE id IN ('00000000-0000-0000-0000-000000220d01', '00000000-0000-0000-0000-000000220d02')) THEN
    RAISE EXCEPTION 'FAIL T220c: another company saw an expense or a cash sale with tax withheld';
  END IF;
  UPDATE documents SET withholding = 5 WHERE id = '00000000-0000-0000-0000-000000220d01';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL T220c: another company changed what was withheld';
  END IF;
  RAISE NOTICE 'PASS T220 a posted expense or cash sale keeps its withholding but for an edit that saves its version';
END $$;
ROLLBACK;

-- T221: payment methods of the company's own (173). Six built in, each named as its kind and one of each; any of the
-- company's own, named once whatever its capitals, of one to forty letters with no spaces at the ends, working like one
-- of the six kinds. What a method works like never changes, nor whether it is built in, nor a built-in's name, nor its
-- company; any method is switched off and on, and one of the company's own renamed; none is ever deleted, by the
-- application or the owner. Another company sees none of them and changes none. One transaction, rolled back. Company A
-- as f1, company B as f2.
BEGIN;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  b    constant uuid := '00000000-0000-0000-0000-00000000000b';
  cash constant uuid := '00000000-0000-0000-0000-000000221a01';
  tb   constant uuid := '00000000-0000-0000-0000-000000221a02';   -- Telebirr business, like mobile money
BEGIN
  -- a: a built-in method is named as its kind is, and there is one of each kind.
  BEGIN
    INSERT INTO payment_methods (company_id, name, works_like, built_in) VALUES (a, 'Cash box', 'cash', true);
    RAISE EXCEPTION 'FAIL T221a: a built-in method was named otherwise than its kind';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO payment_methods (id, company_id, name, works_like, built_in) VALUES (cash, a, 'Cash', 'cash', true);
  INSERT INTO payment_methods (company_id, name, works_like, built_in) VALUES
    (a, 'Bank transfer', 'bank_transfer', true), (a, 'Cheque', 'cheque', true), (a, 'Card', 'card', true),
    (a, 'Mobile money', 'mobile_money', true), (a, 'Other', 'other', true);
  UPDATE payment_methods SET active = false WHERE id = cash;   -- a built-in is switched off like any other, and stays the one
  BEGIN
    INSERT INTO payment_methods (company_id, name, works_like, built_in) VALUES (a, 'Cash', 'cash', true);
    RAISE EXCEPTION 'FAIL T221a: a second built-in cash method was kept';
  EXCEPTION WHEN unique_violation THEN NULL; END;

  -- b: one of the company's own: named once in any capitals, a whole name of at most forty letters, one of the six kinds.
  INSERT INTO payment_methods (id, company_id, name, works_like) VALUES (tb, a, 'Telebirr business', 'mobile_money');
  IF NOT (SELECT active AND NOT built_in FROM payment_methods WHERE id = tb) THEN
    RAISE EXCEPTION 'FAIL T221b: a method of the company''s own did not start switched on and not built in';
  END IF;
  BEGIN
    INSERT INTO payment_methods (company_id, name, works_like) VALUES (a, 'TELEBIRR Business', 'cash');
    RAISE EXCEPTION 'FAIL T221b: two methods had one name in other capitals';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    INSERT INTO payment_methods (company_id, name, works_like) VALUES (a, 'cash', 'cash');
    RAISE EXCEPTION 'FAIL T221b: a method of the company''s own took a built-in''s name';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    INSERT INTO payment_methods (company_id, name, works_like) VALUES (a, ' CBE Birr', 'mobile_money');
    RAISE EXCEPTION 'FAIL T221b: a name with a space at its start was kept';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO payment_methods (company_id, name, works_like) VALUES (a, '', 'mobile_money');
    RAISE EXCEPTION 'FAIL T221b: a method without a name was kept';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO payment_methods (company_id, name, works_like) VALUES (a, repeat('M', 41), 'mobile_money');
    RAISE EXCEPTION 'FAIL T221b: a name of 41 letters was kept';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO payment_methods (company_id, name, works_like) VALUES (a, 'Crypto wallet', 'crypto');
    RAISE EXCEPTION 'FAIL T221b: a method worked like none of the six kinds';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- c: what it works like, whether it is built in, a built-in's name and the company stay as they were.
  BEGIN
    UPDATE payment_methods SET works_like = 'cash' WHERE id = tb;
    RAISE EXCEPTION 'FAIL T221c: what a method works like changed';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%works like mobile_money for good%' THEN RAISE; END IF;
  END;
  BEGIN
    UPDATE payment_methods SET built_in = true WHERE id = tb;
    RAISE EXCEPTION 'FAIL T221c: a method of the company''s own became built in';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE payment_methods SET name = 'Cash box' WHERE id = cash;
    RAISE EXCEPTION 'FAIL T221c: a built-in method was renamed';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%keeps its name (Cash)%' THEN RAISE; END IF;
  END;
  BEGIN
    UPDATE payment_methods SET company_id = b WHERE id = tb;
    RAISE EXCEPTION 'FAIL T221c: a method moved to another company';
  EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;

  -- d: one of the company's own is renamed and switched off, and on again; the application never deletes one.
  UPDATE payment_methods SET name = 'Telebirr merchant', active = false WHERE id = tb;
  UPDATE payment_methods SET active = true WHERE id = tb;
  IF (SELECT name FROM payment_methods WHERE id = tb) <> 'Telebirr merchant' THEN
    RAISE EXCEPTION 'FAIL T221d: a method of the company''s own was not renamed';
  END IF;
  BEGIN
    DELETE FROM payment_methods WHERE id = tb;
    RAISE EXCEPTION 'FAIL T221d: the application deleted a payment method';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF has_table_privilege('ledgerly_app', 'payment_methods', 'DELETE') OR has_table_privilege('ledgerly_app', 'payment_methods', 'TRUNCATE')
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'payment_methods'::regclass) THEN
    RAISE EXCEPTION 'FAIL T221d: payment methods may be deleted by the application, or have no row-level security';
  END IF;
END $$;
-- e: not by the owner either.
RESET ROLE;
DO $$ BEGIN
  BEGIN
    DELETE FROM payment_methods WHERE id = '00000000-0000-0000-0000-000000221a02';
    RAISE EXCEPTION 'FAIL T221e: the owner deleted a payment method';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM NOT LIKE '%switched off, never deleted%' THEN RAISE; END IF;
  END;
END $$;
SET ROLE ledgerly_web;
-- f: another company sees none of them, adds none to company A and changes none.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true) \gset ignore_
DO $$
DECLARE n int;
BEGIN
  IF EXISTS (SELECT 1 FROM payment_methods WHERE company_id = '00000000-0000-0000-0000-00000000000a') THEN
    RAISE EXCEPTION 'FAIL T221f: another company saw company A''s payment methods';
  END IF;
  UPDATE payment_methods SET active = false WHERE id = '00000000-0000-0000-0000-000000221a02';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL T221f: another company switched off company A''s method';
  END IF;
  BEGIN
    INSERT INTO payment_methods (company_id, name, works_like) VALUES ('00000000-0000-0000-0000-00000000000a', 'Planted', 'cash');
    RAISE EXCEPTION 'FAIL T221f: another company added a method to company A';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- Its own, of the same name, is its own.
  INSERT INTO payment_methods (company_id, name, works_like) VALUES (app_company_id(), 'Telebirr merchant', 'mobile_money');
  RAISE NOTICE 'PASS T221 payment methods: six built in by their kinds'' names, the company''s own named once, each working like one kind for good, switched off and never deleted, each company''s own';
END $$;
ROLLBACK;

-- T222: which of the company's methods a row names (173): a payment, a document, a scheduled payment and a deposit's
-- line name one of their own company's, working like the row's kind; none names another company's. A method of the
-- company's own that works like a cheque is a cheque to every rule (029): written without its number, it is refused. An
-- expense or a cash sale names one with its kind, an invoice none. A deposit's payment line takes its payment's method,
-- whatever was sent; another line's method fits the line's kind. One transaction, rolled back. Company A as f1,
-- customer c1, supplier c8; company B as f2.
BEGIN;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  b    constant uuid := '00000000-0000-0000-0000-00000000000b';
  f1   constant uuid := '00000000-0000-0000-0000-0000000000f1';
  f2   constant uuid := '00000000-0000-0000-0000-0000000000f2';
  c1   constant uuid := '00000000-0000-0000-0000-0000000000c1';
  c8   constant uuid := '00000000-0000-0000-0000-0000000000c8';
  bank constant uuid := '00000000-0000-0000-0000-000000000a10';
  uf   constant uuid := '00000000-0000-0000-0000-000000222a01';   -- undeposited funds
  inc  constant uuid := '00000000-0000-0000-0000-000000222a02';   -- other income
  tb   constant uuid := '00000000-0000-0000-0000-000000222a03';   -- Telebirr business, like mobile money
  cq   constant uuid := '00000000-0000-0000-0000-000000222a04';   -- Dashen cheque, like a cheque
  bm   constant uuid := '00000000-0000-0000-0000-000000222a05';   -- company B's M-Pesa
  p1   constant uuid := '00000000-0000-0000-0000-000000222b01';
  p2   constant uuid := '00000000-0000-0000-0000-000000222b02';
  sp   constant uuid := '00000000-0000-0000-0000-000000222c01';
  d1   constant uuid := '00000000-0000-0000-0000-000000222d01';
  e1   constant uuid := '00000000-0000-0000-0000-000000222e01';
BEGIN
  PERFORM set_config('app.company_id', b::text, true), set_config('app.user_id', f2::text, true);
  INSERT INTO payment_methods (id, company_id, name, works_like) VALUES (bm, b, 'M-Pesa T222', 'mobile_money');
  PERFORM set_config('app.company_id', a::text, true), set_config('app.user_id', f1::text, true);
  INSERT INTO payment_methods (id, company_id, name, works_like) VALUES (tb, a, 'Telebirr business T222', 'mobile_money'), (cq, a, 'Dashen cheque T222', 'cheque');
  INSERT INTO accounts (id, company_id, code, name, type, subtype, system_key) VALUES
    (uf, a, 'T222-U', 'Undeposited funds T222', 'asset', NULL, 'undeposited_funds'), (inc, a, 'T222-I', 'Other income T222', 'income', NULL, NULL);

  -- a: a payment names one of its company's methods that works like its kind.
  INSERT INTO payments (id, company_id, direction, contact_id, account_id, payment_date, method, payment_method_id, currency, amount) VALUES
    (p1, a, 'in', c1, uf, '2027-08-01', 'mobile_money', tb, 'ETB', 250);
  BEGIN
    INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, payment_method_id, currency, amount) VALUES
      (a, 'in', c1, bank, '2027-08-01', 'cash', tb, 'ETB', 250);
    RAISE EXCEPTION 'FAIL T222a: a payment in cash named a method that works like mobile money';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%works like mobile_money, not cash%' THEN RAISE; END IF;
  END;
  BEGIN
    INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, payment_method_id, currency, amount) VALUES
      (a, 'in', c1, bank, '2027-08-01', 'mobile_money', bm, 'ETB', 250);
    RAISE EXCEPTION 'FAIL T222a: a payment named another company''s method';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    UPDATE payments SET payment_method_id = bm WHERE id = p1;
    RAISE EXCEPTION 'FAIL T222a: a payment took another company''s method';
  EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL; END;

  -- b: a method of the company's own that works like a cheque is a cheque: written, it carries its number.
  BEGIN
    INSERT INTO payments (company_id, direction, contact_id, account_id, payment_date, method, payment_method_id, currency, amount) VALUES
      (a, 'out', c8, bank, '2027-08-01', 'cheque', cq, 'ETB', 50);
    RAISE EXCEPTION 'FAIL T222b: a cheque of the company''s own method was written without its number';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%payments_cheques_written_are_numbered%' THEN RAISE; END IF;
  END;
  INSERT INTO payments (id, company_id, direction, contact_id, account_id, payment_date, method, payment_method_id, cheque_number, currency, amount) VALUES
    (p2, a, 'out', c8, bank, '2027-08-01', 'cheque', cq, '000222', 'ETB', 50);

  -- c: an expense names one with its kind; an invoice names none.
  INSERT INTO documents (company_id, type, contact_id, issue_date, currency, total, paid_from_account_id, payment_method, payment_method_id)
    VALUES (a, 'expense', c8, '2027-08-01', 'ETB', 100, bank, 'mobile_money', tb);
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, total, paid_from_account_id, payment_method, payment_method_id)
      VALUES (a, 'sales_receipt', c1, '2027-08-01', 'ETB', 100, bank, 'cash', tb);
    RAISE EXCEPTION 'FAIL T222c: a cash sale in cash named a method that works like mobile money';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%works like mobile_money, not cash%' THEN RAISE; END IF;
  END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, total, payment_method_id)
      VALUES (a, 'invoice', c1, '2027-08-01', 'ETB', 100, tb);
    RAISE EXCEPTION 'FAIL T222c: an invoice named a payment method';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%not no method%' THEN RAISE; END IF;
  END;
  BEGIN
    INSERT INTO documents (company_id, type, contact_id, issue_date, currency, total, paid_from_account_id, payment_method, payment_method_id)
      VALUES (a, 'expense', c8, '2027-08-01', 'ETB', 100, bank, 'mobile_money', bm);
    RAISE EXCEPTION 'FAIL T222c: an expense named another company''s method';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;

  -- d: a scheduled payment names one with its kind, and keeps it fitting as its kind changes.
  INSERT INTO scheduled_payments (id, company_id, contact_id, account_id, pay_on, method, payment_method_id, currency, created_by)
    VALUES (sp, a, c8, bank, '2027-12-31', 'mobile_money', tb, 'ETB', f1);
  BEGIN
    UPDATE scheduled_payments SET method = 'cash' WHERE id = sp;
    RAISE EXCEPTION 'FAIL T222d: a scheduled payment''s kind left its method behind';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%works like mobile_money, not cash%' THEN RAISE; END IF;
  END;
  UPDATE scheduled_payments SET method = 'cash', payment_method_id = NULL WHERE id = sp;   -- its kind's built-in, as before 173
  BEGIN
    UPDATE scheduled_payments SET method = 'mobile_money', payment_method_id = bm WHERE id = sp;
    RAISE EXCEPTION 'FAIL T222d: a scheduled payment named another company''s method';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;

  -- e: a deposit's payment line takes its payment's method, whatever was sent; another line's method fits its kind.
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES (e1, a, 92221, '2027-08-02', 'ETB', 'deposit', d1);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn) VALUES
    (a, e1, 1, bank, 255, 0, 255), (a, e1, 2, uf, 0, 250, -250), (a, e1, 3, inc, 0, 5, -5);
  INSERT INTO bank_deposits (id, company_id, number, deposit_date, bank_account_id, currency, fx_rate, total, journal_entry_id, created_by) VALUES
    (d1, a, 2221, '2027-08-02', bank, 'ETB', 1, 255, e1, f1);
  INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, payment_id, amount, method, payment_method_id) VALUES (a, d1, 1, 'payment', p1, 250, 'cash', NULL);
  IF (SELECT method FROM bank_deposit_lines WHERE deposit_id = d1 AND line_no = 1) IS DISTINCT FROM 'mobile_money'
     OR (SELECT payment_method_id FROM bank_deposit_lines WHERE deposit_id = d1 AND line_no = 1) IS DISTINCT FROM tb THEN
    RAISE EXCEPTION 'FAIL T222e: a deposit''s payment line did not take its payment''s method';
  END IF;
  BEGIN
    INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, account_id, amount, method, payment_method_id) VALUES (a, d1, 2, 'other', inc, 5, 'cash', tb);
    RAISE EXCEPTION 'FAIL T222e: other money in cash named a method that works like mobile money';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%works like mobile_money, not cash%' THEN RAISE; END IF;
  END;
  BEGIN
    INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, account_id, amount, method, payment_method_id) VALUES (a, d1, 2, 'other', inc, 5, 'mobile_money', bm);
    RAISE EXCEPTION 'FAIL T222e: other money named another company''s method';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  INSERT INTO bank_deposit_lines (company_id, deposit_id, line_no, kind, account_id, amount, method, payment_method_id) VALUES (a, d1, 2, 'other', inc, 5, 'mobile_money', tb);
  SET CONSTRAINTS bank_deposits_add_up IMMEDIATE;
  RAISE NOTICE 'PASS T222 a payment, a document, a scheduled payment and a deposit''s line name one of their company''s methods, working like their kind';
END $$;
ROLLBACK;

-- T223: a payment's method once it is recorded (173 with 147). It changes only with the edit, as its kind does: the
-- version before saved and the entry replaced; on its own it stays. A method switched off stays on the payments made with
-- it (the application offers it on nothing new). Another company sees and changes none of it. One transaction, rolled
-- back. Company A as f1, customer c1; company B as f2.
BEGIN;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  f1   constant uuid := '00000000-0000-0000-0000-0000000000f1';
  c1   constant uuid := '00000000-0000-0000-0000-0000000000c1';
  bank constant uuid := '00000000-0000-0000-0000-000000000a10';
  ar   constant uuid := '00000000-0000-0000-0000-000000000a11';
  tb   constant uuid := '00000000-0000-0000-0000-000000223a01';   -- Telebirr business
  cbe  constant uuid := '00000000-0000-0000-0000-000000223a02';   -- CBE Birr business, both like mobile money
  p1   constant uuid := '00000000-0000-0000-0000-000000223b01';
  e1   constant uuid := '00000000-0000-0000-0000-000000223e01';   -- p1's entry, its mirror, its successor
  m1   constant uuid := '00000000-0000-0000-0000-000000223e02';
  s1   constant uuid := '00000000-0000-0000-0000-000000223e03';
BEGIN
  INSERT INTO payment_methods (id, company_id, name, works_like) VALUES (tb, a, 'Telebirr business T223', 'mobile_money'), (cbe, a, 'CBE Birr business T223', 'mobile_money');
  INSERT INTO payments (id, company_id, direction, contact_id, account_id, payment_date, method, payment_method_id, currency, amount) VALUES
    (p1, a, 'in', c1, bank, '2027-07-05', 'mobile_money', tb, 'ETB', 600);
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id) VALUES (e1, a, 92231, '2027-07-05', 'ETB', 'payment', p1);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES (a, e1, 1, bank, 600, 0), (a, e1, 2, ar, 0, 600);
  UPDATE payments SET journal_entry_id = e1 WHERE id = p1;

  -- a: on its own, the method of a recorded payment stays.
  BEGIN
    UPDATE payments SET payment_method_id = cbe WHERE id = p1;
    RAISE EXCEPTION 'FAIL T223a: the method of a recorded payment was rewritten';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE payments SET payment_method_id = NULL WHERE id = p1;
    RAISE EXCEPTION 'FAIL T223a: a recorded payment lost its method';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- b: with the edit (the version before saved, the entry replaced as 142 does), it changes.
  UPDATE journal_entries SET status = 'replaced' WHERE company_id = a AND id = e1;
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, status) VALUES (m1, a, 92231, '2027-07-05', 'ETB', 'reversal', e1, 'replaced');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES (a, m1, 1, bank, 0, 600), (a, m1, 2, ar, 600, 0);
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type, source_id, replaces_id) VALUES (s1, a, 92231, '2027-07-05', 'ETB', 'payment', p1, e1);
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES (a, s1, 1, bank, 600, 0), (a, s1, 2, ar, 0, 600);
  INSERT INTO payment_versions (company_id, payment_id, version, journal_entry_id, snapshot, reason, edited_by)
    VALUES (a, p1, 1, e1, jsonb_build_object('method', 'mobile_money', 'method_name', 'Telebirr business T223'), 'It came by CBE Birr', f1);
  UPDATE payments SET journal_entry_id = s1, payment_method_id = cbe WHERE id = p1;
  IF (SELECT payment_method_id FROM payments WHERE id = p1) IS DISTINCT FROM cbe
     OR (SELECT snapshot->>'method_name' FROM payment_versions WHERE payment_id = p1) <> 'Telebirr business T223' THEN
    RAISE EXCEPTION 'FAIL T223b: the edit did not change the method, or the version lost the one it had';
  END IF;

  -- c: switched off, the method stays on the payment made with it.
  UPDATE payment_methods SET active = false WHERE id = cbe;
  IF (SELECT payment_method_id FROM payments WHERE id = p1) IS DISTINCT FROM cbe THEN
    RAISE EXCEPTION 'FAIL T223c: a payment lost its method as the method was switched off';
  END IF;
END $$;
-- d: another company sees none of it and changes none of it.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true) \gset ignore_
DO $$
DECLARE n int;
BEGIN
  IF EXISTS (SELECT 1 FROM payments WHERE id = '00000000-0000-0000-0000-000000223b01')
     OR EXISTS (SELECT 1 FROM payment_methods WHERE id IN ('00000000-0000-0000-0000-000000223a01', '00000000-0000-0000-0000-000000223a02')) THEN
    RAISE EXCEPTION 'FAIL T223d: another company saw a payment or its method';
  END IF;
  UPDATE payment_methods SET active = true WHERE id = '00000000-0000-0000-0000-000000223a02';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL T223d: another company switched on company A''s method';
  END IF;
  RAISE NOTICE 'PASS T223 a recorded payment''s method changes only with the edit, stays when switched off, and is its company''s alone';
END $$;
ROLLBACK;

-- T45: demo accounts are written only by the owner role, each is an active member of its demo company with its
-- role, and never joins another company (018). Uses c3 of company C (a bookkeeper since T26).
DO $$ BEGIN
  PERFORM count(*) FROM demo_accounts;   -- sign-in reads it before anyone is in the context
  BEGIN
    INSERT INTO demo_accounts (user_id, company_id, role) VALUES ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-00000000000c', 'bookkeeper');
    RAISE EXCEPTION 'FAIL T45a: the application role made an account a demo account';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
  BEGIN
    INSERT INTO demo_accounts (user_id, company_id, role) VALUES ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-00000000000c', 'owner');
    RAISE EXCEPTION 'FAIL T45b: a demo account was stored with a role it does not have';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO demo_accounts (user_id, company_id, role) VALUES ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-00000000000a', 'bookkeeper');
    RAISE EXCEPTION 'FAIL T45c: a demo account was stored for a company it is not a member of';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO demo_accounts (user_id, company_id, role) VALUES ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-00000000000c', 'bookkeeper');
  BEGIN
    INSERT INTO memberships (company_id, user_id, role) VALUES ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000c3', 'viewer');
    RAISE EXCEPTION 'FAIL T45d: a demo account joined another company';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
SET ROLE ledgerly_web;
DO $$ DECLARE n int; BEGIN
  IF NOT EXISTS (SELECT 1 FROM demo_accounts WHERE user_id = '00000000-0000-0000-0000-0000000000c3') THEN
    RAISE EXCEPTION 'FAIL T45e: the application role cannot read the demo accounts';
  END IF;
  BEGIN
    UPDATE demo_accounts SET role = 'owner';
    RAISE EXCEPTION 'FAIL T45f: the application role changed a demo account';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM demo_accounts;
    RAISE EXCEPTION 'FAIL T45g: the application role removed a demo account';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T45 demo accounts are set only by the owner role, match their membership and stay in the demo company';
END $$;
RESET ROLE;
DELETE FROM demo_accounts;
SET ROLE ledgerly_web;

-- T233: a line's tax rate is its company's own or one of its company's country (176). A document's line, which had no
-- rule of its own, takes neither another company's rate nor another country's, when written or changed; a journal's
-- line takes no other country's (159 took a rate of no company from any country); a requisition's and a deposit's lines
-- carry the same rule. One transaction, rolled back. Company A is in Ethiopia, company B in Kenya.
BEGIN;
RESET ROLE;
INSERT INTO tax_rates (id, company_id, country_code, code, name, kind, rate, effective_from) VALUES
  ('00000000-0000-0000-0000-000000233a01', '00000000-0000-0000-0000-00000000000a', 'ET', 'T233VAT', 'VAT 15%', 'vat', 0.15, '2020-01-01'),
  ('00000000-0000-0000-0000-000000233a02', NULL, 'ET', 'T233ET', 'Country VAT 15%', 'vat', 0.15, '2020-01-01'),
  ('00000000-0000-0000-0000-000000233a03', NULL, 'KE', 'T233KE', 'Kenya VAT 16%', 'vat', 0.16, '2020-01-01'),
  ('00000000-0000-0000-0000-000000233a04', '00000000-0000-0000-0000-00000000000b', 'KE', 'T233B', 'B VAT 16%', 'vat', 0.16, '2020-01-01');
SET ROLE ledgerly_web;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  c1   constant uuid := '00000000-0000-0000-0000-0000000000c1';
  bank constant uuid := '00000000-0000-0000-0000-000000000a10';
  sal  constant uuid := '00000000-0000-0000-0000-000000000a40';
  own  constant uuid := '00000000-0000-0000-0000-000000233a01';
  cty  constant uuid := '00000000-0000-0000-0000-000000233a02';
  ken  constant uuid := '00000000-0000-0000-0000-000000233a03';
  oth  constant uuid := '00000000-0000-0000-0000-000000233a04';
  inv  constant uuid := '00000000-0000-0000-0000-000000233d01';
  l1   constant uuid := '00000000-0000-0000-0000-000000233d02';
  l2   constant uuid := '00000000-0000-0000-0000-000000233d03';
  x    constant uuid := '00000000-0000-0000-0000-000000233e0f';
  tbl  text;
BEGIN
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency) VALUES (inv, a, 'invoice', c1, '2027-08-01', 'ETB');

  -- a: a document's line takes neither another company's rate nor another country's.
  BEGIN
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, tax_rate_id)
      VALUES (a, inv, 1, 'Consulting', 1, 1000, sal, 1000, oth);
    RAISE EXCEPTION 'FAIL T233a: a document''s line named another company''s tax rate';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO document_lines (company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, tax_rate_id)
      VALUES (a, inv, 1, 'Consulting', 1, 1000, sal, 1000, ken);
    RAISE EXCEPTION 'FAIL T233a: a document''s line named another country''s tax rate';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;

  -- b: its company's own rate and its country's are taken; a line changed to another country's rate is refused.
  INSERT INTO document_lines (id, company_id, document_id, line_no, description, quantity, unit_price, account_id, line_subtotal, tax_rate_id) VALUES
    (l1, a, inv, 1, 'Consulting', 1, 1000, sal, 1000, own),
    (l2, a, inv, 2, 'Training', 1, 500, sal, 500, cty);
  BEGIN
    UPDATE document_lines SET tax_rate_id = ken WHERE id = l1;
    RAISE EXCEPTION 'FAIL T233b: a document''s line was changed to another country''s tax rate';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  IF (SELECT tax_rate_id FROM document_lines WHERE id = l1) IS DISTINCT FROM own
     OR (SELECT tax_rate_id FROM document_lines WHERE id = l2) IS DISTINCT FROM cty THEN
    RAISE EXCEPTION 'FAIL T233b: the document''s lines did not keep their rates';
  END IF;

  -- c: a journal's line takes no other country's rate.
  BEGIN
    INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (x, a, 92331, '2027-08-10', 'ETB', 'manual');
    INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit, amount_txn, tax_rate_id) VALUES
      (a, x, 1, bank, 116, 0, 116, NULL), (a, x, 2, sal, 0, 116, -116, ken);
    RAISE EXCEPTION 'FAIL T233c: a journal line named another country''s tax rate';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;

  -- d: the requisition's and the deposit's lines carry the same rule (their own rules took any country's rate).
  FOREACH tbl IN ARRAY ARRAY['document_lines', 'purchase_requisition_lines', 'journal_lines', 'bank_deposit_lines'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger t
                    WHERE t.tgrelid = tbl::regclass AND t.tgfoid = 'line_tax_rate_of_company'::regproc AND NOT t.tgisinternal) THEN
      RAISE EXCEPTION 'FAIL T233d: % has no rule for its tax rate', tbl;
    END IF;
  END LOOP;
END $$;
-- e: another company sees neither the lines nor company A's rate.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true) \gset ignore_
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM document_lines WHERE document_id = '00000000-0000-0000-0000-000000233d01')
     OR EXISTS (SELECT 1 FROM tax_rates WHERE id = '00000000-0000-0000-0000-000000233a01') THEN
    RAISE EXCEPTION 'FAIL T233e: another company saw company A''s lines or its rate';
  END IF;
  RAISE NOTICE 'PASS T233 a line names its company''s own tax rate or one of its country''s, never another company''s or another country''s';
END $$;
ROLLBACK;

-- T234: a posted expense takes another number on the terms of 117 (177): only after the expense as it stood is saved
-- to history in the same transaction, and with nothing but the number changing in that statement.
-- T235: a posted cash sale, the same.
-- T236: a quote that was sent and a sales order that was confirmed, the same (the states they are revised in); an
-- accepted quote and a void expense keep their numbers even with a version saved, as 013 has it; and another company
-- renumbers nothing. Company A as its owner f1. One transaction, rolled back.
BEGIN;
SET LOCAL ROLE ledgerly_web;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  c1   constant uuid := '00000000-0000-0000-0000-0000000000c1';   -- a customer
  c8   constant uuid := '00000000-0000-0000-0000-0000000000c8';   -- a supplier (T40)
  bank constant uuid := '00000000-0000-0000-0000-000000000a10';
  sal  constant uuid := '00000000-0000-0000-0000-000000000a40';
  ex   constant uuid := '00000000-0000-0000-0000-000000234d01';   -- a posted expense
  sr   constant uuid := '00000000-0000-0000-0000-000000234d02';   -- a posted cash sale
  qt   constant uuid := '00000000-0000-0000-0000-000000234d03';   -- a quote, sent
  so   constant uuid := '00000000-0000-0000-0000-000000234d04';   -- a sales order, confirmed
  qa   constant uuid := '00000000-0000-0000-0000-000000234d05';   -- a quote, accepted: past revising
  e1   constant uuid := '00000000-0000-0000-0000-000000234e01';
  e2   constant uuid := '00000000-0000-0000-0000-000000234e02';
  doc  uuid;
  kind text;
  tno  text;
  want text;
  n    int;
BEGIN
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES
    (e1, a, 92341, '2027-07-02', 'ETB', 'expense'), (e2, a, 92342, '2027-07-02', 'ETB', 'sales_receipt');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (a, e1, 1, sal, 250, 0), (a, e1, 2, bank, 0, 250), (a, e2, 1, bank, 250, 0), (a, e2, 2, sal, 0, 250);
  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due, paid_from_account_id, payment_method) VALUES
    (ex, a, 'expense', 'EXP-T234', c8, '2027-07-02', 'ETB', 250, 250, bank, 'cash'),
    (sr, a, 'sales_receipt', 'SR-T235', c1, '2027-07-02', 'ETB', 250, 250, bank, 'cash');
  UPDATE documents SET status = 'posted', amount_due = 0, journal_entry_id = e1 WHERE id = ex;
  UPDATE documents SET status = 'posted', amount_due = 0, journal_entry_id = e2 WHERE id = sr;
  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, due_date, currency, total) VALUES
    (qt, a, 'quote', 'QT-T236', c1, '2027-07-02', '2027-07-20', 'ETB', 1000),
    (so, a, 'sales_order', 'SO-T236', c1, '2027-07-02', '2027-07-20', 'ETB', 1000),
    (qa, a, 'quote', 'QT-T236-A', c1, '2027-07-02', '2027-07-20', 'ETB', 1000);
  UPDATE documents SET status = 'sent' WHERE id = qt;
  UPDATE documents SET status = 'accepted' WHERE id IN (so, qa);

  FOREACH doc IN ARRAY ARRAY[ex, sr, qt, so] LOOP
    SELECT type INTO kind FROM documents WHERE id = doc;
    tno := CASE kind WHEN 'expense' THEN 'T234' WHEN 'sales_receipt' THEN 'T235' ELSE 'T236' END;
    want := 'OWN-' || tno || '-' || kind;
    -- a: no version saved in this transaction: refused.
    BEGIN
      UPDATE documents SET number = want WHERE id = doc;
      RAISE EXCEPTION 'FAIL %a: a % past draft changed its number with no version saved', tno, kind;
    EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;
    -- b: the version as it stands, then the new number: allowed, and nothing else moved.
    INSERT INTO document_versions (company_id, document_id, version, journal_entry_id, snapshot, reason, edited_by)
    SELECT a, d.id, 1, d.journal_entry_id, to_jsonb(d), tno || ' renumber', app_user_id() FROM documents d WHERE d.id = doc;
    UPDATE documents SET number = want WHERE id = doc;
    IF (SELECT number FROM documents WHERE id = doc) IS DISTINCT FROM want THEN
      RAISE EXCEPTION 'FAIL %b: a % did not take another number with its version saved', tno, kind;
    END IF;
    IF kind IN ('expense', 'sales_receipt') AND (SELECT status || ' ' || total::text || ' ' || journal_entry_id::text FROM documents WHERE id = doc)
       <> 'posted 250.00 ' || (CASE kind WHEN 'expense' THEN e1 ELSE e2 END)::text THEN
      RAISE EXCEPTION 'FAIL %b: the renumber moved more than the number of the %', tno, kind;
    END IF;
    -- c: a renumber that changes something else too is not a renumber: refused, even with the version saved.
    INSERT INTO document_versions (company_id, document_id, version, journal_entry_id, snapshot, reason, edited_by)
    SELECT a, d.id, 2, d.journal_entry_id, to_jsonb(d), tno || ' with its notes', app_user_id() FROM documents d WHERE d.id = doc;
    BEGIN
      UPDATE documents SET number = want || '-2', notes = 'changed with the number' WHERE id = doc;
      RAISE EXCEPTION 'FAIL %c: a % changed its number and its notes in one statement', tno, kind;
    EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;
    -- d: a version holding another number does not cover this one.
    UPDATE documents SET number = want || '-3' WHERE id = doc;   -- covered by version 2 (which holds the number it has)
    INSERT INTO document_versions (company_id, document_id, version, journal_entry_id, snapshot, reason, edited_by)
    SELECT a, d.id, 3, d.journal_entry_id, to_jsonb(d) || '{"number": "NOT-THIS"}', tno || ' wrong snapshot', app_user_id() FROM documents d WHERE d.id = doc;
    BEGIN
      UPDATE documents SET number = want || '-4' WHERE id = doc;
      RAISE EXCEPTION 'FAIL %d: a % was renumbered on a snapshot of another number', tno, kind;
    EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;
  END LOOP;
  RAISE NOTICE 'PASS T234 a posted expense takes another number only with its version saved, and nothing else with it';
  RAISE NOTICE 'PASS T235 a posted cash sale takes another number only with its version saved, and nothing else with it';

  -- An accepted quote is past revising: it keeps its number even with a version saved.
  INSERT INTO document_versions (company_id, document_id, version, journal_entry_id, snapshot, reason, edited_by)
  SELECT a, d.id, 1, d.journal_entry_id, to_jsonb(d), 'T236 accepted', app_user_id() FROM documents d WHERE d.id = qa;
  BEGIN
    UPDATE documents SET number = 'OWN-T236-A' WHERE id = qa;
    RAISE EXCEPTION 'FAIL T236e: an accepted quote took another number';
  EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;
  -- A void expense keeps its number.
  UPDATE documents SET status = 'void' WHERE id = ex;
  INSERT INTO document_versions (company_id, document_id, version, journal_entry_id, snapshot, reason, edited_by)
  SELECT a, d.id, 4, d.journal_entry_id, to_jsonb(d), 'T236 void', app_user_id() FROM documents d WHERE d.id = ex;
  BEGIN
    UPDATE documents SET number = 'OWN-T236-V' WHERE id = ex;
    RAISE EXCEPTION 'FAIL T236f: a void expense took another number';
  EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;
  -- Another company renumbers none of them: it does not see the rows.
  PERFORM set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true);
  UPDATE documents SET number = 'THEIRS' WHERE id IN (ex, sr, qt, so, qa);
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL T236g: company B renumbered % of company A''s documents', n; END IF;
  RAISE NOTICE 'PASS T236 a sent quote and a confirmed order take another number on the same terms; an accepted quote and a void expense keep theirs';
END $$;
ROLLBACK;

-- T238: a withholding line is its own company's (179): row-level security hides it from another company, which changes
-- and removes none, and refuses a line written onto another company's document.
-- T239: a line belongs to a document of its own company and stays on it; only an expense or a cash sale has any.
-- T240: the tax a line names is a withholding tax of its company or of its company's country: never VAT, another
-- company's tax, or another country's.
-- T241: a line's own figures: an amount above zero and less than its base, a rate with a tax and none without, a name,
-- and one line of each number on a document.
-- T242: a document's lines add up to its withholding when the transaction commits; a document with no lines keeps the
-- amount it has (one saved before lines were kept).
-- T243: the lines of a posted document are frozen with it: written, changed and removed only after its current version
-- is saved to history, and frozen again once the corrected entry is in its place.
-- T244: a draft deleted takes its lines with it.
-- T245: the application role has no more than it needs on the table, and switches off none of its rules.
-- One transaction, rolled back. Company A (Ethiopia) as its owner f1, supplier c8, customer c1; company B (Kenya) as f2.
BEGIN;
RESET ROLE;
INSERT INTO tax_rates (id, company_id, country_code, code, name, kind, rate, effective_from) VALUES
  ('00000000-0000-0000-0000-000000238a01', '00000000-0000-0000-0000-00000000000a', 'ET', 'T238WHT', 'Withholding 3%', 'withholding', 0.03, '2020-01-01'),
  ('00000000-0000-0000-0000-000000238a02', NULL, 'ET', 'T238WHTET', 'Country withholding 2%', 'withholding', 0.02, '2020-01-01'),
  ('00000000-0000-0000-0000-000000238a03', '00000000-0000-0000-0000-00000000000a', 'ET', 'T238VAT', 'VAT 15%', 'vat', 0.15, '2020-01-01'),
  ('00000000-0000-0000-0000-000000238a04', NULL, 'KE', 'T238WHTKE', 'Kenya withholding 5%', 'withholding', 0.05, '2020-01-01'),
  ('00000000-0000-0000-0000-000000238a05', '00000000-0000-0000-0000-00000000000b', 'KE', 'T238WHTB', 'B withholding 5%', 'withholding', 0.05, '2020-01-01');
SET LOCAL ROLE ledgerly_web;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$
DECLARE
  a    constant uuid := '00000000-0000-0000-0000-00000000000a';
  b    constant uuid := '00000000-0000-0000-0000-00000000000b';
  c1   constant uuid := '00000000-0000-0000-0000-0000000000c1';   -- a customer
  c8   constant uuid := '00000000-0000-0000-0000-0000000000c8';   -- a supplier (T40)
  bank constant uuid := '00000000-0000-0000-0000-000000000a10';
  sal  constant uuid := '00000000-0000-0000-0000-000000000a40';
  vacc constant uuid := '00000000-0000-0000-0000-000000000a22';
  own  constant uuid := '00000000-0000-0000-0000-000000238a01';   -- company A's withholding tax
  cty  constant uuid := '00000000-0000-0000-0000-000000238a02';   -- Ethiopia's
  vat  constant uuid := '00000000-0000-0000-0000-000000238a03';   -- company A's VAT
  ken  constant uuid := '00000000-0000-0000-0000-000000238a04';   -- Kenya's withholding tax
  oth  constant uuid := '00000000-0000-0000-0000-000000238a05';   -- company B's
  ex   constant uuid := '00000000-0000-0000-0000-000000238d01';   -- an expense, a draft
  sr   constant uuid := '00000000-0000-0000-0000-000000238d02';   -- a cash sale, a draft
  inv  constant uuid := '00000000-0000-0000-0000-000000238d03';   -- an invoice
  px   constant uuid := '00000000-0000-0000-0000-000000238d04';   -- an expense, posted
  old  constant uuid := '00000000-0000-0000-0000-000000238d05';   -- an expense saved before lines were kept
  e1   constant uuid := '00000000-0000-0000-0000-000000238e01';
  e2   constant uuid := '00000000-0000-0000-0000-000000238e02';
  w1   constant uuid := '00000000-0000-0000-0000-000000238f01';
  w2   constant uuid := '00000000-0000-0000-0000-000000238f02';
  w3   constant uuid := '00000000-0000-0000-0000-000000238f03';
  n    int;
BEGIN
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, total, paid_from_account_id, payment_method) VALUES
    (ex, a, 'expense', c8, '2027-07-04', 'ETB', 2300, bank, 'cash'),
    (sr, a, 'sales_receipt', c1, '2027-07-04', 'ETB', 2300, bank, 'cash');
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, total) VALUES (inv, a, 'invoice', c1, '2027-07-04', 'ETB', 2300);
  INSERT INTO documents (id, company_id, type, contact_id, issue_date, currency, total, paid_from_account_id, payment_method, withholding)
    VALUES (old, a, 'expense', c8, '2027-07-04', 'ETB', 1150, bank, 'cash', 30);

  -- T239a: an invoice has none.
  BEGIN
    INSERT INTO document_withholdings (company_id, document_id, line_no, tax_rate_id, name, rate, base, amount) VALUES (a, inv, 1, own, 'Withholding 3%', 0.03, 2000, 60);
    RAISE EXCEPTION 'FAIL T239a: an invoice took a withholding line';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- T239b: nor does a line stand for another company than its document's.
  BEGIN
    INSERT INTO document_withholdings (company_id, document_id, line_no, tax_rate_id, name, rate, base, amount) VALUES (b, ex, 1, NULL, 'Tax withheld', NULL, NULL, 60);
    RAISE EXCEPTION 'FAIL T239b: a withholding line was written for another company than its document''s';
  EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL; END;

  -- T240a: VAT, another company's tax and another country's are refused.
  BEGIN
    INSERT INTO document_withholdings (company_id, document_id, line_no, tax_rate_id, name, rate, base, amount) VALUES (a, ex, 1, vat, 'VAT 15%', 0.15, 2000, 60);
    RAISE EXCEPTION 'FAIL T240a: a withholding line named VAT';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO document_withholdings (company_id, document_id, line_no, tax_rate_id, name, rate, base, amount) VALUES (a, ex, 1, oth, 'B withholding 5%', 0.05, 2000, 60);
    RAISE EXCEPTION 'FAIL T240a: a withholding line named another company''s tax';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO document_withholdings (company_id, document_id, line_no, tax_rate_id, name, rate, base, amount) VALUES (a, ex, 1, ken, 'Kenya withholding 5%', 0.05, 2000, 60);
    RAISE EXCEPTION 'FAIL T240a: a withholding line named another country''s tax';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  -- T240b: the company's own and its country's are taken, and so is a line with no tax named; a line is not changed
  -- to another country's tax.
  INSERT INTO document_withholdings (id, company_id, document_id, line_no, tax_rate_id, name, rate, base, amount) VALUES
    (w1, a, sr, 1, own, 'Withholding 3%', 0.03, 2000, 60),
    (w2, a, sr, 2, cty, 'Country withholding 2%', 0.02, 2000, 40),
    (w3, a, sr, 3, NULL, 'Tax withheld', NULL, NULL, 15);
  BEGIN
    UPDATE document_withholdings SET tax_rate_id = ken WHERE id = w1;
    RAISE EXCEPTION 'FAIL T240b: a withholding line was changed to another country''s tax';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  -- T239c: a line stays on its document.
  BEGIN
    UPDATE document_withholdings SET document_id = ex WHERE id = w3;
    RAISE EXCEPTION 'FAIL T239c: a withholding line moved to another document';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS T239 a withholding line belongs to an expense or a cash sale of its own company and stays on it';
  RAISE NOTICE 'PASS T240 a withholding line names a withholding tax of its company or its country, or none';

  -- T241: the figures of a line.
  BEGIN
    INSERT INTO document_withholdings (company_id, document_id, line_no, name, amount) VALUES (a, ex, 1, 'Tax withheld', 0);
    RAISE EXCEPTION 'FAIL T241a: a withholding line of nothing was kept';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO document_withholdings (company_id, document_id, line_no, name, amount) VALUES (a, ex, 1, 'Tax withheld', -5);
    RAISE EXCEPTION 'FAIL T241a: a withholding line below zero was kept';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO document_withholdings (company_id, document_id, line_no, name, base, amount) VALUES (a, ex, 1, 'Tax withheld', 60, 60);
    RAISE EXCEPTION 'FAIL T241b: a line withheld the whole of what it was worked out on';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO document_withholdings (company_id, document_id, line_no, name, base, amount) VALUES (a, ex, 1, 'Tax withheld', 0, 60);
    RAISE EXCEPTION 'FAIL T241b: a line was worked out on nothing';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO document_withholdings (company_id, document_id, line_no, tax_rate_id, name, amount) VALUES (a, ex, 1, own, 'Withholding 3%', 60);
    RAISE EXCEPTION 'FAIL T241c: a line named a tax and kept no rate';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO document_withholdings (company_id, document_id, line_no, name, rate, amount) VALUES (a, ex, 1, 'Tax withheld', 0.03, 60);
    RAISE EXCEPTION 'FAIL T241c: a line kept a rate and named no tax';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO document_withholdings (company_id, document_id, line_no, tax_rate_id, name, rate, amount) VALUES (a, ex, 1, own, 'Withholding 3%', 1.5, 60);
    RAISE EXCEPTION 'FAIL T241c: a line kept a rate of 150%%';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO document_withholdings (company_id, document_id, line_no, name, amount) VALUES (a, ex, 1, '', 60);
    RAISE EXCEPTION 'FAIL T241d: a line with no name was kept';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO document_withholdings (company_id, document_id, line_no, name, amount) VALUES (a, sr, 1, 'Tax withheld', 5);
    RAISE EXCEPTION 'FAIL T241e: two lines of one document took the same number';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  RAISE NOTICE 'PASS T241 a withholding line is above zero and less than its base, keeps a rate only with its tax, has a name and a number of its own';

  -- T244: a draft deleted takes its lines with it (the cash sale of T240, with three).
  DELETE FROM documents WHERE id = sr;
  IF EXISTS (SELECT 1 FROM document_withholdings WHERE document_id = sr) THEN
    RAISE EXCEPTION 'FAIL T244: a deleted draft left its withholding lines behind';
  END IF;
  RAISE NOTICE 'PASS T244 a draft deleted takes its withholding lines with it';

  -- T242a: a line on a document that says nothing was withheld: refused when the transaction would commit.
  BEGIN
    INSERT INTO document_withholdings (company_id, document_id, line_no, tax_rate_id, name, rate, base, amount) VALUES (a, ex, 1, own, 'Withholding 3%', 0.03, 2000, 60);
    SET CONSTRAINTS document_withholdings_add_up, documents_withholding_adds_up IMMEDIATE;
    RAISE EXCEPTION 'FAIL T242a: lines adding up to 60.00 stood on a document with nothing withheld';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- T242b: as a save writes them: the document, then its lines; they add up, and the deleted draft is no matter.
  UPDATE documents SET withholding = 100 WHERE id = ex;
  INSERT INTO document_withholdings (id, company_id, document_id, line_no, tax_rate_id, name, rate, base, amount) VALUES
    (w1, a, ex, 1, own, 'Withholding 3%', 0.03, 2000, 60),
    (w2, a, ex, 2, NULL, 'Tax withheld', NULL, NULL, 40);
  SET CONSTRAINTS document_withholdings_add_up, documents_withholding_adds_up IMMEDIATE;
  -- T242c: from here each statement is checked at once: neither side moves away from the other.
  BEGIN
    UPDATE documents SET withholding = 90 WHERE id = ex;
    RAISE EXCEPTION 'FAIL T242c: the document''s withholding moved away from its lines';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE document_withholdings SET amount = 50 WHERE id = w1;
    RAISE EXCEPTION 'FAIL T242c: a line changed and the lines no longer added up';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    DELETE FROM document_withholdings WHERE id = w2;
    RAISE EXCEPTION 'FAIL T242c: a line was removed and the rest no longer added up';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO document_withholdings (company_id, document_id, line_no, name, amount) VALUES (a, ex, 3, 'Tax withheld', 5);
    RAISE EXCEPTION 'FAIL T242c: a line was added and the lines no longer added up';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- T242d: written again in one transaction (a draft saved a second time): checked at the end, and they add up.
  SET CONSTRAINTS document_withholdings_add_up, documents_withholding_adds_up DEFERRED;
  DELETE FROM document_withholdings WHERE document_id = ex;
  UPDATE documents SET withholding = 30 WHERE id = ex;
  INSERT INTO document_withholdings (id, company_id, document_id, line_no, tax_rate_id, name, rate, base, amount) VALUES (w1, a, ex, 1, cty, 'Country withholding 2%', 0.02, 1500, 30);
  SET CONSTRAINTS document_withholdings_add_up, documents_withholding_adds_up IMMEDIATE;
  -- T242e: a document with no lines keeps the amount it has, and changes it.
  UPDATE documents SET withholding = 45 WHERE id = old;
  IF (SELECT withholding FROM documents WHERE id = old) <> 45 OR (SELECT withholding FROM documents WHERE id = ex) <> 30
     OR (SELECT sum(amount) FROM document_withholdings WHERE document_id = ex) <> 30 THEN
    RAISE EXCEPTION 'FAIL T242e: the documents did not keep what was withheld';
  END IF;
  RAISE NOTICE 'PASS T242 a document''s withholding lines add up to its withholding when the transaction commits; a document with none keeps its amount';

  -- T243: a posted expense of 1,150.00 with 30.00 withheld, on one line (the VAT account stands in for the payable).
  SET CONSTRAINTS document_withholdings_add_up, documents_withholding_adds_up DEFERRED;
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (e1, a, 92381, '2027-07-04', 'ETB', 'expense');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (a, e1, 1, sal, 1150, 0), (a, e1, 2, bank, 0, 1120), (a, e1, 3, vacc, 0, 30);
  INSERT INTO documents (id, company_id, type, number, contact_id, issue_date, currency, total, amount_due, paid_from_account_id, payment_method, withholding)
    VALUES (px, a, 'expense', 'EXP-T243', c8, '2027-07-04', 'ETB', 1150, 1150, bank, 'cash', 30);
  INSERT INTO document_withholdings (id, company_id, document_id, line_no, tax_rate_id, name, rate, base, amount) VALUES (w2, a, px, 1, own, 'Withholding 3%', 0.03, 1000, 30);
  UPDATE documents SET status = 'posted', amount_due = 0, journal_entry_id = e1 WHERE id = px;
  -- a: frozen: not written, changed or removed in place.
  BEGIN
    INSERT INTO document_withholdings (company_id, document_id, line_no, name, amount) VALUES (a, px, 2, 'Tax withheld', 5);
    RAISE EXCEPTION 'FAIL T243a: a withholding line was added to a posted expense in place';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE document_withholdings SET amount = 25 WHERE id = w2;
    RAISE EXCEPTION 'FAIL T243a: a posted expense''s withholding line changed in place';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM document_withholdings WHERE id = w2;
    RAISE EXCEPTION 'FAIL T243a: a posted expense''s withholding line was removed in place';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- b: the edit path takes them: the current version saved, the lines written again, a new entry in its place.
  INSERT INTO document_versions (company_id, document_id, version, journal_entry_id, snapshot, reason, edited_by)
  SELECT a, d.id, 1, d.journal_entry_id, to_jsonb(d), 'T243', app_user_id() FROM documents d WHERE d.id = px;
  DELETE FROM document_withholdings WHERE document_id = px;
  INSERT INTO document_withholdings (company_id, document_id, line_no, tax_rate_id, name, rate, base, amount) VALUES
    (a, px, 1, own, 'Withholding 3%', 0.03, 1000, 30), (a, px, 2, NULL, 'Tax withheld', NULL, NULL, 15);
  INSERT INTO journal_entries (id, company_id, number, entry_date, currency, source_type) VALUES (e2, a, 92382, '2027-07-04', 'ETB', 'expense');
  INSERT INTO journal_lines (company_id, journal_entry_id, line_no, account_id, debit, credit) VALUES
    (a, e2, 1, sal, 1150, 0), (a, e2, 2, bank, 0, 1105), (a, e2, 3, vacc, 0, 45);
  UPDATE documents SET withholding = 45, journal_entry_id = e2 WHERE id = px;
  SET CONSTRAINTS document_withholdings_add_up, documents_withholding_adds_up IMMEDIATE;
  IF (SELECT count(*) FROM document_withholdings WHERE document_id = px) <> 2 OR (SELECT withholding FROM documents WHERE id = px) <> 45 THEN
    RAISE EXCEPTION 'FAIL T243b: the edit did not take the new withholding lines';
  END IF;
  -- c: and frozen again, the corrected entry in its place.
  BEGIN
    DELETE FROM document_withholdings WHERE document_id = px;
    RAISE EXCEPTION 'FAIL T243c: the lines of an edited expense were removed with no version saved for its new entry';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T243 the withholding lines of a posted document change only with an edit that saves its version';

  -- T245: no more than it needs, and none of the rules switched off.
  IF has_table_privilege('ledgerly_web', 'document_withholdings', 'TRUNCATE') OR has_table_privilege('ledgerly_web', 'document_withholdings', 'TRIGGER')
     OR has_table_privilege('ledgerly_web', 'document_withholdings', 'REFERENCES') THEN
    RAISE EXCEPTION 'FAIL T245a: the application role holds more than it needs on the withholding lines';
  END IF;
  IF has_function_privilege('ledgerly_web', 'document_withholdings_checked(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL T245a: the application role may call the check that reads every company''s lines';
  END IF;
  BEGIN
    ALTER TABLE document_withholdings DISABLE TRIGGER document_withholdings_valid;
    RAISE EXCEPTION 'FAIL T245b: the application role switched off a rule of the withholding lines';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    ALTER TABLE document_withholdings DISABLE ROW LEVEL SECURITY;
    RAISE EXCEPTION 'FAIL T245b: the application role switched off row-level security on the withholding lines';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'document_withholdings'::regclass) THEN
    RAISE EXCEPTION 'FAIL T245c: the withholding lines have no row-level security';
  END IF;
  RAISE NOTICE 'PASS T245 the application role has no more than it needs on the withholding lines and switches off none of their rules';
END $$;
-- T238: another company sees none of them, changes and removes none, and writes none onto company A's expense.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f2', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000b', true) \gset ignore_
DO $$
DECLARE
  a  constant uuid := '00000000-0000-0000-0000-00000000000a';
  b  constant uuid := '00000000-0000-0000-0000-00000000000b';
  ex constant uuid := '00000000-0000-0000-0000-000000238d01';
  n  int;
BEGIN
  IF EXISTS (SELECT 1 FROM document_withholdings) THEN
    RAISE EXCEPTION 'FAIL T238a: another company saw a withholding line of company A';
  END IF;
  UPDATE document_withholdings SET amount = 1;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL T238b: another company changed % withholding lines of company A', n; END IF;
  DELETE FROM document_withholdings;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL T238b: another company removed % withholding lines of company A', n; END IF;
  BEGIN
    INSERT INTO document_withholdings (company_id, document_id, line_no, name, amount) VALUES (a, ex, 9, 'Tax withheld', 1);
    RAISE EXCEPTION 'FAIL T238c: another company wrote a withholding line onto company A''s expense as company A';
  EXCEPTION WHEN insufficient_privilege OR check_violation THEN NULL; END;
  BEGIN
    INSERT INTO document_withholdings (company_id, document_id, line_no, name, amount) VALUES (b, ex, 9, 'Tax withheld', 1);
    RAISE EXCEPTION 'FAIL T238c: another company wrote a withholding line of its own onto company A''s expense';
  EXCEPTION WHEN insufficient_privilege OR check_violation THEN NULL; END;
END $$;
-- Company A again: its lines are as they were.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000f1', true),
       set_config('app.company_id', '00000000-0000-0000-0000-00000000000a', true) \gset ignore_
DO $$ BEGIN
  IF (SELECT count(*) FROM document_withholdings) <> 3 OR (SELECT sum(amount) FROM document_withholdings) <> 75 THEN
    RAISE EXCEPTION 'FAIL T238d: company A''s withholding lines are not as they were: % lines adding up to %',
      (SELECT count(*) FROM document_withholdings), (SELECT sum(amount) FROM document_withholdings);
  END IF;
  RAISE NOTICE 'PASS T238 a withholding line is its own company''s: another company sees, changes, removes and writes none';
END $$;
ROLLBACK;

-- T34: the application role cannot create objects, read partitions, or become another role
DO $$ BEGIN
  BEGIN
    CREATE TABLE sneaky (id int);
    RAISE EXCEPTION 'FAIL T34a: the application role created a table';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    ALTER TABLE users DISABLE ROW LEVEL SECURITY;
    RAISE EXCEPTION 'FAIL T34b: the application role switched off row-level security';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE state_transitions SET to_state = 'draft';
    RAISE EXCEPTION 'FAIL T34c: the application role rewrote the state machines';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS T34 the application role cannot change the schema or the rules';
END $$;

RESET ROLE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ledgerly_web' AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb)) THEN
    RAISE EXCEPTION 'FAIL T35: the application login role has elevated rights';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition AND NOT c.relrowsecurity
                AND c.relname NOT IN ('state_transitions')) THEN
    RAISE EXCEPTION 'FAIL T35: a table has no row-level security: %',
      (SELECT string_agg(c.relname, ', ') FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition AND NOT c.relrowsecurity
          AND c.relname NOT IN ('state_transitions'));
  END IF;
  RAISE NOTICE 'PASS T35 every table has row-level security and the application role has no elevated rights';
END $$;

-- T224: the reports' Filter bar has its indexes (174): a payment and a document by their entry, a payment's reference
-- in any case, and a document's payments. Indexes only: the tables keep their row-level security (T35 above).
DO $$ DECLARE
  want text[][] := ARRAY[
    ['payments_entry_idx', 'payments', '(company_id, journal_entry_id)'],
    ['documents_entry_idx', 'documents', '(company_id, journal_entry_id)'],
    ['payments_reference_ci_idx', 'payments', '(company_id, lower(reference))'],
    ['payment_allocations_document_idx', 'payment_allocations', '(company_id, document_id)']];
  i int;
  def text;
BEGIN
  FOR i IN 1 .. array_length(want, 1) LOOP
    SELECT indexdef INTO def FROM pg_indexes WHERE schemaname = 'public' AND indexname = want[i][1] AND tablename = want[i][2];
    IF def IS NULL THEN
      RAISE EXCEPTION 'FAIL T224: no index % on %', want[i][1], want[i][2];
    END IF;
    IF position(want[i][3] IN replace(def, 'USING btree ', '')) = 0 THEN
      RAISE EXCEPTION 'FAIL T224: % is not on %: %', want[i][1], want[i][3], def;
    END IF;
  END LOOP;
  IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'payments'::regclass) OR NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'documents'::regclass) THEN
    RAISE EXCEPTION 'FAIL T224: an indexed table lost its row-level security';
  END IF;
  RAISE NOTICE 'PASS T224 the report filter indexes exist';
END $$;

\echo 'All ledger guard tests passed.'
