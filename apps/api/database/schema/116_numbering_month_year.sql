-- Evenbooks core schema, part 116: the month and year of the document in its number.
--
-- A number is prefix, date, counter. The date was the fiscal year or nothing (include_year, 013). Now it is chosen per
-- document type: the month and year of the document's date (the new default, INV-12-2026-0001, in E.C. for an
-- Ethiopian-calendar company), the fiscal year (INV-2027-0001) or none (INV-0001). With a date in it, the counter still
-- restarts each fiscal year (DocumentNumbers), so a month and year never repeat a number.
--
-- A company that already saved its numbering keeps what it chose: a row with the year becomes 'fiscal_year', one
-- without becomes 'none'. Types never changed have no row and take the new default. include_year stays, mirrored
-- from date_part, for anything that still reads it. No new table: document_numbering keeps its row-level security
-- and grants (013).

ALTER TABLE document_numbering ADD COLUMN date_part text NOT NULL DEFAULT 'month_year'
    CHECK (date_part IN ('month_year', 'fiscal_year', 'none'));

UPDATE document_numbering SET date_part = CASE WHEN include_year THEN 'fiscal_year' ELSE 'none' END;
