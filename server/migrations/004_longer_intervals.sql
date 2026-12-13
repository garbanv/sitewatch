-- Allow check intervals up to 30 days ("monthly"), not just 24 hours
ALTER TABLE sites DROP CONSTRAINT sites_check_interval_seconds_check;
ALTER TABLE sites ADD CONSTRAINT sites_check_interval_seconds_check
  CHECK (check_interval_seconds BETWEEN 15 AND 2592000);
