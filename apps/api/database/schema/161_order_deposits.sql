-- Evenbooks core schema, part 161: a deposit taken against a sales order (Release 1).
--
-- A customer often pays part of an order before it is delivered or invoiced. That money is an ordinary payment received
-- (posted by the PostingService like any other), held as the customer's credit until an invoice made from the order is
-- approved, which then uses it (App\Domain\Sales\OrderDeposits). The payment names the order in deposit_document_id,
-- the column 113 made for the deposit taken with an invoice, so the rules already there hold for it too: the deposit is
-- not edited in place (147), only reversed.
--
-- payments_deposit_document is made again: a deposit names an invoice, as before, or a sales order the customer has
-- accepted, in the order's currency (so the invoices made from it can use it); in both cases of the payment's own company
-- and customer, and only on money coming in.

CREATE OR REPLACE FUNCTION payments_deposit_document() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.deposit_document_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM documents d WHERE d.id = NEW.deposit_document_id AND d.company_id = NEW.company_id
           AND d.contact_id = NEW.contact_id AND NEW.direction = 'in'
           AND (d.type = 'invoice' OR (d.type = 'sales_order' AND d.status = 'accepted' AND d.currency = NEW.currency))) THEN
        RAISE EXCEPTION 'A deposit is received from its own customer, for an invoice or an accepted sales order' USING ERRCODE = 'foreign_key_violation';
    END IF;
    RETURN NEW;
END $$;

CREATE INDEX IF NOT EXISTS payments_deposit_document_idx ON payments (company_id, deposit_document_id) WHERE deposit_document_id IS NOT NULL;
