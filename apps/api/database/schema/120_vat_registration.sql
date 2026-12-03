-- Evenbooks core schema, part 120: the day a company's VAT registration takes effect.
--
-- A company registered for VAT charges VAT on its sales, reclaims the VAT on its purchases, files VAT returns and
-- prints "Tax invoice". Registration has a date: a sale made before it cannot carry VAT, and a bill dated before it
-- keeps its VAT in the cost. Empty means registered from the start of the company's books (as every company that was
-- registered before this column existed). Row-level security and grants are those of companies; no new table.

ALTER TABLE companies ADD COLUMN vat_registered_on date;
