-- Both numbers found everywhere (step 4 of the 1 Jan 2027 plan): the indexes behind "their number" looked up as a whole.
-- Indexes only: no rule, policy, grant or table changes.
--
--   documents (company_id, lower(reference))      Number on a report (App\Domain\Reports\ReportFilter): a document by the
--                                                 supplier's, the customer's or the receipt's own number, in any case.
--   payments (company_id, lower(cheque_number))   Number: a payment by its cheque number, in any case.
--
-- A document's own number (108), a payment's reference (174) and a journal's number (130) are indexed already.

CREATE INDEX IF NOT EXISTS documents_reference_ci_idx ON documents (company_id, lower(reference)) WHERE reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS payments_cheque_ci_idx ON payments (company_id, lower(cheque_number)) WHERE cheque_number IS NOT NULL;
