-- Up Migration

-- UAT feedback 4, item 3 as revised on 14 Dec 2026: the limit is on late-night pickups, not on paying
-- cash for a Standard car. During the 'late-night' hours in time_surcharges, neither a Standard car nor
-- Cash on arrival can be chosen; at other times both can, also together. So the category's flag now says
-- whether it runs late at night. The categories it's off for stay the same: Standard car.
ALTER TABLE vehicle_classes RENAME COLUMN allows_cash TO allows_late_night;

-- Down Migration

ALTER TABLE vehicle_classes RENAME COLUMN allows_late_night TO allows_cash;
