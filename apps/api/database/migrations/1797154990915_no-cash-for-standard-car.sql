-- Up Migration

-- UAT feedback 4 (Dec 2026): Cash on arrival isn't offered for a Standard car, on airport trips or car
-- rentals. The rule belongs to the car category, so every car type of the category follows it.
ALTER TABLE vehicle_classes ADD COLUMN allows_cash boolean NOT NULL DEFAULT true;

UPDATE vehicle_classes SET allows_cash = false WHERE code = 'standard';

-- Down Migration

ALTER TABLE vehicle_classes DROP COLUMN allows_cash;
