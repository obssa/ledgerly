-- Evenbooks core schema, part 166: questions the assistant could not answer (the assistant, step 14).
--
-- When a how-to question typed into the assistant finds no good answer in the guide, the question is kept for a while
-- so Evenbooks' own support staff can add the missing answer, or the missing way of asking, to the guide. Nothing else
-- of what is typed to the assistant is ever kept. A company can switch this off in Settings; its kept questions are
-- then removed at once. Rules here:
--   1. A question is its company's (row-level security) and is kept in the name of the person signed in. The
--      application role only adds questions: it cannot read, change or remove them, so nobody in a company reads what
--      a colleague asked.
--   2. A question is 3 to 200 characters of text; the page it was asked on is a path inside the app (one "/" first),
--      never another site's address.
--   3. A question is dated when it is kept, by the database: it cannot be back- or forward-dated.
--   4. A question is kept 90 days. assist_questions_forget() removes older ones (run daily); staff never see them,
--      even if it has not run. assist_questions_forget_company() removes the signed-in company's questions, when it
--      switches the keeping off.
--   5. Staff read them only through staff_assist_questions, for a valid staff token (066): the wording, how often and in
--      how many companies it was asked, the pages and when last. Never the company, nor the person.
-- Nothing in the ledger reads this table.

CREATE TABLE assist_questions (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id  uuid        NOT NULL REFERENCES companies (id),
    user_id     uuid        NOT NULL REFERENCES users (id),
    -- Rule 2.
    question    text        NOT NULL CHECK (char_length(btrim(question)) BETWEEN 3 AND 200 AND question !~ '[[:cntrl:]]'),
    page_path   text        CHECK (length(page_path) BETWEEN 1 AND 300 AND page_path ~ '^/' AND left(page_path, 2) <> '//'
                                   AND page_path !~ '[[:cntrl:][:space:]\\]'),
    created_at  timestamptz NOT NULL DEFAULT now()
);
-- Rule 4: the oldest first, for the daily removal and the 90 days staff see.
CREATE INDEX assist_questions_created_idx ON assist_questions (created_at);
CREATE INDEX assist_questions_company_idx ON assist_questions (company_id);

-- Rules 1 and 3: in the name of the person signed in, dated now.
CREATE FUNCTION assist_questions_valid() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF app_user_id() IS NOT NULL AND NEW.user_id IS DISTINCT FROM app_user_id() THEN
        RAISE EXCEPTION 'A question is kept in the name of the person signed in' USING ERRCODE = 'check_violation';
    END IF;
    NEW.question := btrim(NEW.question);
    NEW.created_at := now();
    RETURN NEW;
END $$;
CREATE TRIGGER assist_questions_valid BEFORE INSERT ON assist_questions FOR EACH ROW EXECUTE FUNCTION assist_questions_valid();

-- Rule 1, the company. The policy is for adding: the application role is granted nothing else.
ALTER TABLE assist_questions ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON assist_questions
    USING (company_id = (SELECT app_company_id())) WITH CHECK (company_id = (SELECT app_company_id()));
REVOKE ALL ON assist_questions FROM {{app_role}};
GRANT INSERT ON assist_questions TO {{app_role}};

-- Rule 4: questions older than 90 days are removed. Returns how many.
CREATE FUNCTION assist_questions_forget() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    n integer;
BEGIN
    DELETE FROM assist_questions WHERE created_at < now() - interval '90 days';
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN n;
END $$;

-- Rule 4: the signed-in company's questions, all of them, when it switches the keeping off. Returns how many.
CREATE FUNCTION assist_questions_forget_company() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
DECLARE
    n integer;
BEGIN
    IF app_company_id() IS NULL THEN
        RAISE EXCEPTION 'No company is signed in' USING ERRCODE = 'insufficient_privilege';
    END IF;
    DELETE FROM assist_questions WHERE company_id = app_company_id();
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN n;
END $$;

-- Rule 5: the same question (in any case, any spacing) counted together, the most asked first.
CREATE FUNCTION staff_assist_questions(p_token_hash text, p_search text, p_limit integer, p_offset integer)
RETURNS TABLE (question text, asked bigint, companies bigint, pages text[], last_asked timestamptz, total bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
    WITH kept AS (
        SELECT q.*, lower(regexp_replace(q.question, '\s+', ' ', 'g')) AS said
          FROM assist_questions q
         WHERE q.created_at >= now() - interval '90 days'
           AND EXISTS (SELECT 1 FROM staff_token_check(p_token_hash))
           AND (coalesce(p_search, '') = ''
                OR q.question ILIKE '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%')
    )
    SELECT (array_agg(k.question ORDER BY k.created_at DESC))[1], count(*), count(DISTINCT k.company_id),
           (array_agg(DISTINCT k.page_path) FILTER (WHERE k.page_path IS NOT NULL))[1:5], max(k.created_at), count(*) OVER ()
      FROM kept k
     GROUP BY k.said
     ORDER BY count(*) DESC, max(k.created_at) DESC, k.said
     LIMIT least(greatest(coalesce(p_limit, 50), 1), 100) OFFSET greatest(coalesce(p_offset, 0), 0)
$$;

REVOKE ALL ON FUNCTION assist_questions_forget(), assist_questions_forget_company(), staff_assist_questions(text, text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION assist_questions_forget(), assist_questions_forget_company(), staff_assist_questions(text, text, integer, integer) TO {{app_role}};
