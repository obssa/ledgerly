-- Evenbooks core schema, part 153: delivery notes that move stock become optional (Module 2).
--
-- A delivery note (071) takes goods out of stock before the invoice, for orders delivered in parts. Most small
-- businesses mean something simpler by a delivery note: a printed copy of the invoice or cash sale without prices, to go
-- with the goods and come back signed. Any posted invoice or cash sale now prints one, moving and posting nothing; the
-- invoice or cash sale takes its own goods out of stock, as it always did when no note came first.
--
-- So recording stock-moving delivery notes is a company setting (companies.settings.delivery_notes), off for a new
-- company and switched on in Settings, Sales (DeliveryNoteSetting). Off, the API refuses a new note and the screens
-- hide the Delivery notes page from the menu and the "Goods leaving?" panel from a sales order; the notes already
-- there stay readable, printable and voidable. No rule of 071 changes: a note is still recorded and voided only as it
-- says, whatever the setting.
--
-- Nothing disappears for anyone: every company that has already recorded a delivery note, void or not (the demo
-- company among them), has the setting switched on here, once. A company that has already chosen keeps its choice.
-- The setting lives in companies.settings like the others (048, 054, 079): no new table, column, policy or grant.

UPDATE companies c
   SET settings = c.settings || '{"delivery_notes": true}'::jsonb
 WHERE NOT (c.settings ? 'delivery_notes')
   AND EXISTS (SELECT 1 FROM delivery_notes d WHERE d.company_id = c.id);
