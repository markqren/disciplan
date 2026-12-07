-- Ski seasons are ongoing seasonal tags, not trips.
-- bub-engagement is an event, not a trip.
UPDATE disciplan.tags
SET tag_type = 'recurring'
WHERE name IN ('ski 25-26', 'ski 23-24')
  AND tag_type = 'trip';

UPDATE disciplan.tags
SET tag_type = 'event'
WHERE name = 'bub-engagement'
  AND tag_type = 'trip';
