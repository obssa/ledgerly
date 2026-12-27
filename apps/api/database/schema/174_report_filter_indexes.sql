-- Report filters, part 1 (step 11): the indexes the Filter bar's look-ups use (App\Domain\Reports\ReportFilter).
-- Indexes only: no rule, policy, grant or table changes.
--
--   payments (company_id, journal_entry_id)      a payment by its entry: the Name, Type, Number and method of an entry
--                                                that a payment posted, and the transaction list's join.
--   documents (company_id, journal_entry_id)     a document by the entry it holds (an opening invoice, a deposit's
--                                                order) and the lists filtered by kind of entry.
--   payments (company_id, lower(reference))      Number: a payment's reference, in any case.
--   payment_allocations (company_id, document_id) Their reference on a payment, and what a payment was applied to.
--
-- A journal's own reference (130) and a document's number by type (108) are indexed already.

CREATE INDEX IF NOT EXISTS payments_entry_idx ON payments (company_id, journal_entry_id) WHERE journal_entry_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS documents_entry_idx ON documents (company_id, journal_entry_id) WHERE journal_entry_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS payments_reference_ci_idx ON payments (company_id, lower(reference)) WHERE reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS payment_allocations_document_idx ON payment_allocations (company_id, document_id);
