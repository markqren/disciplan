-- Donation and Home26 are ongoing tags, same role as pets, not trips.
-- tag_type='trip' includes any ended tag in trip_year_in_review.
UPDATE disciplan.tags
SET tag_type = 'recurring'
WHERE name IN ('donation', 'home26')
  AND tag_type = 'trip';
