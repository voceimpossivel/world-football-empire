-- Lugares que as obras acrescentaram à casa: enchem conforme a procura, não como os de sempre.
ALTER TABLE infrastructure.stadium ADD COLUMN added_seats int NOT NULL DEFAULT 0 CHECK (added_seats >= 0);
UPDATE infrastructure.stadium s SET added_seats = w.n FROM (SELECT stadium_id, sum(seats)::int n FROM infrastructure.work WHERE kind = 'expand' AND finished_on IS NOT NULL GROUP BY 1) w WHERE w.stadium_id = s.id;
