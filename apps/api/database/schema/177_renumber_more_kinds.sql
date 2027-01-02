-- Evenbooks core schema, part 177: another number after saving, for the kinds 117 left out (1 Jan 2027).
--
-- 117 let a posted invoice, credit note, bill or supplier credit take another number, on strict terms: the document
-- as it stood is saved to document_versions in the same transaction with the old number in that snapshot, and in the
-- statement that changes the number only `number` and `reference` (and the row's version stamp) differ. Every other
-- kind kept the rule of 013: once past draft its number never changes.
--
-- The person's own number is now kept on every kind (the number typed is the number saved), so a number typed wrong
-- has to be correctable on every kind too. This part widens who may be renumbered and nothing else:
--
--   - a posted expense or cash sale, as the four kinds of 117;
--   - a quote that has been sent, and a sales order or purchase order that has been confirmed or issued: the states
--     in which they are revised (the application's SaveQuote::EDITABLE), where the revision already saves the version
--     the customer or supplier saw.
--
-- The terms are those of 117, unchanged: the version saved in this transaction holding the number being replaced, and
-- nothing but the number and reference moving in that statement. A void document keeps its number, as do a declined,
-- expired, closed or converted quote or order. The ledger is not touched: no entry is written, changed or replaced.
-- Uniqueness stays with the case-insensitive index of 108. Row-level security and grants are unchanged; no new table.
-- The two triggers that ask this question (documents_keep_posted_number, documents_guard_posted) are not redefined.

CREATE OR REPLACE FUNCTION document_is_renumber(o documents, n documents) RETURNS boolean LANGUAGE plpgsql STABLE AS $$
DECLARE
    stamp constant text[] := ARRAY['number', 'reference', 'lock_version', 'updated_at'];
BEGIN
    RETURN (
               (o.type IN ('invoice', 'credit_note', 'bill', 'vendor_credit', 'expense', 'sales_receipt')
                AND o.status IN ('posted', 'part_paid', 'paid'))
            OR (o.type = 'quote' AND o.status = 'sent')
            OR (o.type IN ('sales_order', 'purchase_order') AND o.status = 'accepted')
           )
       AND n.number IS NOT NULL
       AND (to_jsonb(n) - stamp) = (to_jsonb(o) - stamp)
       AND document_renumber_saved(o.company_id, o.id, o.number, o.reference);
END $$;
