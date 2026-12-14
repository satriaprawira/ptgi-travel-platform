-- Up Migration

-- UAT feedback 4 (Dec 2026): Alphard 4.0 costs more at Narita (+¥5,000) than at Haneda (+¥3,000), so each
-- airport has its own option. A car type tied to an airport can only be booked for trips from or to that
-- airport; the form disables it for the other one. NULL = any airport (Standard car, Medium Car, …).
ALTER TABLE vehicle_types ADD COLUMN airport_id uuid REFERENCES airports (id);

UPDATE vehicle_types
SET airport_id = (SELECT id FROM airports WHERE code = 'HND')
WHERE code IN ('alphard-4-haneda', 'alphard-2-haneda', 'alphard-3-haneda');

UPDATE vehicle_types
SET airport_id = (SELECT id FROM airports WHERE code = 'NRT')
WHERE code IN ('alphard-4-narita', 'alphard-2-narita', 'alphard-3-narita');

-- Down Migration

ALTER TABLE vehicle_types DROP COLUMN airport_id;
