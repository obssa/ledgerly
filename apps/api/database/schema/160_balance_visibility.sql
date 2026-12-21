-- Evenbooks core schema, part 160: who sees an account's balance when choosing it (balance visibility).
--
-- Forms show the balance of the account being chosen ("Balance ETB 790,490.00" under Paid from). Owners and admins
-- always see it; anyone else only when an owner or admin ticks their name here, or ticks their role in the company's
-- settings (companies.settings.balance_roles, written like every other setting). The application decides from both
-- (App\Domain\Ledger\BalanceAccess); this column is the per-person tick.
--
--   sees_balances  ticked by an owner or admin for this person. Off for everyone already here, and for anyone invited.
--
-- memberships_guard (008) is made again with one more condition: someone accepting their own invitation changes its
-- status and nothing else, so they cannot tick this for themselves either. Who may change a membership is unchanged:
-- owners anyone's, admins anyone's but an owner's (row-level security and the guard, 008). The grants on memberships
-- cover the new column.

ALTER TABLE memberships ADD COLUMN sees_balances boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION memberships_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    me text;
BEGIN
    IF NOT row_security_active('memberships') THEN  -- owner role: migrations, staff console
        RETURN coalesce(NEW, OLD);
    END IF;
    me := coalesce(app_member_role(OLD.company_id), '');

    IF TG_OP = 'UPDATE' AND (NEW.company_id <> OLD.company_id OR NEW.user_id <> OLD.user_id) THEN
        RAISE EXCEPTION 'A membership cannot be moved to another company or user' USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF me = 'owner' THEN
        RETURN coalesce(NEW, OLD);
    END IF;

    IF me = 'admin' THEN
        IF OLD.role = 'owner' OR (TG_OP = 'UPDATE' AND NEW.role = 'owner') THEN
            RAISE EXCEPTION 'Only an owner can grant, change or remove the owner role' USING ERRCODE = 'insufficient_privilege';
        END IF;
        RETURN coalesce(NEW, OLD);
    END IF;

    -- Not an owner or admin: the only thing a user can do is accept their own invitation.
    IF TG_OP = 'UPDATE' AND OLD.user_id = app_user_id()
       AND OLD.status = 'invited' AND NEW.status = 'active'
       AND NEW.role = OLD.role AND NEW.permissions = OLD.permissions
       AND NEW.sees_balances = OLD.sees_balances THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Only an owner or admin can change users and roles' USING ERRCODE = 'insufficient_privilege';
END $$;
