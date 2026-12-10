-- Evenbooks core schema, part 146: exchange rates as their sources publish them.
--
-- A company's own rates stay in exchange_rates (012), one company each. This part adds what the National Bank of
-- Ethiopia and the international reference source publish each day, kept once for everyone: when a company has typed
-- no rate of its own for a day, a form offers the published one, named with its source and date, and the person may
-- overwrite it. Nothing here is copied into a company's own rates and no posted document changes.
--
-- An exception to "every table has company_id" (CLAUDE.md, security rule 3), on purpose and like state_transitions
-- (006): published_rates holds public reference data, the same for every company, and no row belongs to anyone. It has
-- no company_id and nothing of a company, a person or a document is ever written to it.
--
--   1. The application role reads the table and never writes it: no INSERT, UPDATE or DELETE grant. Row-level security
--      is on with one policy that lets every row be read, so "every table has row-level security" (T35) stays true and
--      a grant given by mistake would still write nothing.
--   2. Rows come only through publish_rate(), a SECURITY DEFINER function the scheduled import calls outside any
--      company (the owner password stays off the server, as for subscriptions_tick in 053). It takes one rate and
--      checks it: a known source, ISO currency codes that differ, a known figure, a positive rate with at most 6
--      decimal places, a date from 2024 on and not in the future. The same source, day, pair and figure again
--      corrects the rate. Nothing is ever deleted.
--
-- A rate reads "1 unit of base_currency = rate units of currency" for the international sources (US dollar based,
-- crossed when read) and "1 unit of currency = rate units of base_currency" for the National Bank of Ethiopia, which
-- publishes birr per unit: source says which. The API (App\Domain\Rates\PublishedRates) is the only reader.

CREATE TABLE published_rates (
    source        text          NOT NULL CHECK (source ~ '^(nbe|frankfurter|frankfurter_[a-z]{2,12})$'),
    rate_date     date          NOT NULL CHECK (rate_date >= DATE '2024-01-01'),
    base_currency char(3)       NOT NULL CHECK (base_currency ~ '^[A-Z]{3}$'),
    currency      char(3)       NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    figure        text          NOT NULL CHECK (figure IN ('buying', 'selling', 'weighted_average', 'reference')),
    rate          numeric(18,6) NOT NULL CHECK (rate > 0),
    fetched_at    timestamptz   NOT NULL DEFAULT now(),
    PRIMARY KEY (source, rate_date, base_currency, currency, figure),
    CHECK (base_currency <> currency)
);
-- "The newest rate of this source on or before a day", per currency.
CREATE INDEX published_rates_lookup ON published_rates (source, currency, rate_date DESC);

ALTER TABLE published_rates ENABLE ROW LEVEL SECURITY;
CREATE POLICY public_reference ON published_rates FOR SELECT USING (true);
REVOKE ALL ON published_rates FROM {{app_role}};
GRANT SELECT ON published_rates TO {{app_role}};

CREATE FUNCTION publish_rate(p_source text, p_date date, p_base text, p_currency text, p_figure text, p_rate numeric) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = {{schema}}, pg_temp AS $$
BEGIN
    IF app_company_id() IS NOT NULL OR app_user_id() IS NOT NULL THEN
        RAISE EXCEPTION 'Published rates are written only outside any company' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF p_source IS NULL OR p_source !~ '^(nbe|frankfurter|frankfurter_[a-z]{2,12})$' THEN
        RAISE EXCEPTION 'Not a source of published rates' USING ERRCODE = 'check_violation';
    END IF;
    IF p_date IS NULL OR p_date < DATE '2024-01-01' OR p_date > (now() AT TIME ZONE 'UTC')::date + 1 THEN
        RAISE EXCEPTION 'A published rate is dated from 2024 on and not in the future' USING ERRCODE = 'check_violation';
    END IF;
    IF p_base IS NULL OR p_currency IS NULL OR p_base !~ '^[A-Z]{3}$' OR p_currency !~ '^[A-Z]{3}$' OR p_base = p_currency THEN
        RAISE EXCEPTION 'A published rate is between two different currencies, each by its ISO code' USING ERRCODE = 'check_violation';
    END IF;
    IF p_figure IS NULL OR p_figure NOT IN ('buying', 'selling', 'weighted_average', 'reference') THEN
        RAISE EXCEPTION 'Not a figure a source publishes' USING ERRCODE = 'check_violation';
    END IF;
    -- The National Bank of Ethiopia publishes birr per unit, in three figures; the international sources one reference
    -- rate per US dollar.
    IF (p_source = 'nbe') <> (p_figure <> 'reference') OR (p_source = 'nbe' AND p_base <> 'ETB') OR (p_source <> 'nbe' AND p_base <> 'USD') THEN
        RAISE EXCEPTION 'This source does not publish that figure or base currency' USING ERRCODE = 'check_violation';
    END IF;
    IF p_rate IS NULL OR p_rate <= 0 OR p_rate <> round(p_rate, 6) OR p_rate >= 1000000000000 THEN
        RAISE EXCEPTION 'A published rate is above zero, with at most 6 decimal places' USING ERRCODE = 'check_violation';
    END IF;

    INSERT INTO published_rates (source, rate_date, base_currency, currency, figure, rate)
        VALUES (p_source, p_date, p_base, p_currency, p_figure, p_rate)
    ON CONFLICT (source, rate_date, base_currency, currency, figure)
        DO UPDATE SET rate = EXCLUDED.rate, fetched_at = now();
END $$;
REVOKE ALL ON FUNCTION publish_rate(text, date, text, text, text, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION publish_rate(text, date, text, text, text, numeric) TO {{app_role}};
