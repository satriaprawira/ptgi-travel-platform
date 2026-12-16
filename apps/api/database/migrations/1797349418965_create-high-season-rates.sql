-- Up Migration

-- High-season rates (UAT feedback 4, item 9). A period adds a percentage of the base fare of an airport
-- trip whose pickup date (Tokyo) falls inside it, start and end dates included. Route fares stay as they
-- are: the season is its own line under the base fare, and the 10% tax covers it. Car rentals are quoted
-- by staff and aren't affected.
CREATE TABLE high_season_rates (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  starts_on   date NOT NULL,
  ends_on     date NOT NULL,
  percent     integer NOT NULL CHECK (percent BETWEEN 1 AND 100),
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT high_season_rates_ends_after_start CHECK (ends_on >= starts_on),
  -- At most one period that is On covers any day, so a trip is never charged twice.
  CONSTRAINT high_season_rates_no_overlap
    EXCLUDE USING gist (daterange(starts_on, ends_on, '[]') WITH &&) WHERE (is_active)
);

CREATE TRIGGER high_season_rates_set_updated_at
  BEFORE UPDATE ON high_season_rates FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The period announced on the Fares page since 15 Dec 2026: 20% from 18 Dec 2026 to 8 Jan 2027.
INSERT INTO high_season_rates (name, starts_on, ends_on, percent)
VALUES ('New Year high season', '2026-12-18', '2027-01-08', 20);

-- Down Migration

DROP TABLE high_season_rates;
