-- Evenbooks core schema, part 157: classes and locations are tracked on each line (step 8).
--
-- A company that tracks classes or locations (Settings, Forms) chose one of three ways: off, one to each transaction,
-- or one to each line. One to each line is the usual way: a single invoice often sells for two departments or ships
-- from two branches, and the reports by class and location then split it right. New companies that track them start
-- on each line (SetUpCompany), and the setting still offers all three.
--
-- This part moves every company now on "one to each transaction" to "one to each line", once, for classes and for
-- locations separately. Nothing recorded changes: a document saved with a class on the whole of it keeps it, its
-- posted entries keep theirs, and the forms give its lines that class when it is next opened (lines without their own
-- take the document's). The setting lives in companies.settings.form_content (FormContent): no table, column,
-- policy or grant is added or changed. Run again, it changes nothing.

UPDATE companies
   SET settings = jsonb_set(settings, '{form_content,track_classes}', '"line"')
 WHERE settings #>> '{form_content,track_classes}' = 'transaction';

UPDATE companies
   SET settings = jsonb_set(settings, '{form_content,track_locations}', '"line"')
 WHERE settings #>> '{form_content,track_locations}' = 'transaction';
