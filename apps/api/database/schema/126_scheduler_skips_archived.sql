-- Evenbooks core schema, part 126: the scheduler passes over archived companies.
--
-- An archived company is read-only: the API refuses every change (423) and the ledger every posting (002). Reminders,
-- tax reminders, quote expiry and scheduled-payment reminders already left archived companies out (048, 054, 056, 103),
-- but recurring journals (036), recurring invoices (077) and scheduled reports (045) did not: every hour the scheduler
-- picked up their templates again, and each attempt was refused. Now these three lists leave archived companies out as
-- well. Nothing else changes: the same columns, the same answer outside any company only (none inside one), ids only,
-- SECURITY DEFINER with the same search path, and execute for the application role alone. A template of an archived
-- company stays as it is; it is simply never due.

CREATE OR REPLACE FUNCTION recurring_journals_due(p_on date)
RETURNS TABLE (company_id uuid, template_id uuid, posts_as uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
    SELECT r.company_id, r.id, r.posts_as FROM recurring_journals r
      JOIN companies c ON c.id = r.company_id
     WHERE r.is_active AND r.next_on <= p_on AND app_company_id() IS NULL AND app_user_id() IS NULL
       AND c.status <> 'archived'
     ORDER BY r.next_on, r.id LIMIT 1000
$$;
REVOKE ALL ON FUNCTION recurring_journals_due(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION recurring_journals_due(date) TO {{app_role}};

CREATE OR REPLACE FUNCTION recurring_invoices_due(p_on date)
RETURNS TABLE (company_id uuid, template_id uuid, posts_as uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
    SELECT r.company_id, r.id, r.posts_as FROM recurring_invoices r
      JOIN companies c ON c.id = r.company_id
     WHERE r.is_active AND r.next_on <= p_on AND app_company_id() IS NULL AND app_user_id() IS NULL
       AND c.status <> 'archived'
     ORDER BY r.next_on, r.id LIMIT 1000
$$;
REVOKE ALL ON FUNCTION recurring_invoices_due(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION recurring_invoices_due(date) TO {{app_role}};

CREATE OR REPLACE FUNCTION saved_reports_due(p_on date)
RETURNS TABLE (company_id uuid, saved_report_id uuid, user_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
    SELECT s.company_id, s.id, s.user_id FROM saved_reports s
      JOIN companies c ON c.id = s.company_id
     WHERE s.schedule <> 'none' AND s.next_send_on <= p_on AND app_company_id() IS NULL AND app_user_id() IS NULL
       AND c.status <> 'archived'
       AND EXISTS (SELECT 1 FROM memberships m WHERE m.company_id = s.company_id AND m.user_id = s.user_id AND m.status = 'active')
     ORDER BY s.next_send_on, s.id LIMIT 1000
$$;
REVOKE ALL ON FUNCTION saved_reports_due(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION saved_reports_due(date) TO {{app_role}};
