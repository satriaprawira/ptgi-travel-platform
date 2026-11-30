-- Up Migration

-- Client feedback 3: an airport transfer now holds its car for 2 hours from pickup instead of 3, plus the
-- buffer between bookings (HOLD_HOURS in apps/api/src/bookings/hold.ts). New and edited bookings get this
-- from the code; this brings the upcoming airport transfers already booked into line.
-- Not changed: car rentals (their flat hours), cancelled bookings, trips already past (kept as a record),
-- and any hold that isn't the standard 3 hours plus its buffer.
-- A shorter hold can't create an overlap, so the vehicle and driver no-overlap rules are still met.
UPDATE bookings
SET hold_until = pickup_at + interval '2 hours' + buffer_minutes * interval '1 minute'
WHERE trip_type = 'airport'
  AND status <> 'cancelled'
  AND pickup_at > now()
  AND hold_until = pickup_at + interval '3 hours' + buffer_minutes * interval '1 minute';

-- Down Migration

-- Back to 3 hours for upcoming airport transfers held for 2. If a car or driver was booked into the freed
-- hour since, the no-overlap rules stop this and nothing changes.
UPDATE bookings
SET hold_until = pickup_at + interval '3 hours' + buffer_minutes * interval '1 minute'
WHERE trip_type = 'airport'
  AND status <> 'cancelled'
  AND pickup_at > now()
  AND hold_until = pickup_at + interval '2 hours' + buffer_minutes * interval '1 minute';
