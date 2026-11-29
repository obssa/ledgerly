-- Evenbooks core schema, part 115: what a person has typed while setting up their first company.
--
-- Setting up the books is one form (business profile, money settings), and the company is made only once the
-- person's email address is confirmed (SECURITY.md S3). Until then, what they typed is kept on their own user row,
-- so confirming the address from the email link, or coming back on another device, opens the form as they left it.
-- It is cleared when the company is made. Only the person themselves can read or change it: users keeps its
-- row-level security (008, user_read and user_change_self) and the application role its grants. No new table.

ALTER TABLE users ADD COLUMN onboarding_draft jsonb;
ALTER TABLE users ADD CONSTRAINT users_onboarding_draft_small CHECK (
    onboarding_draft IS NULL OR (jsonb_typeof(onboarding_draft) = 'object' AND pg_column_size(onboarding_draft) <= 8192));
