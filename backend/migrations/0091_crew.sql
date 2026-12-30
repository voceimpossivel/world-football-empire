-- ===== comissão técnica do clube =====
-- Gente inventada. Como nos cargos dos ídolos: começa no dia seguinte, termina no fim de um mês e custa meses inteiros.
CREATE TABLE staff.crew_term (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, club_id bigint NOT NULL,
  job text NOT NULL CHECK (job IN ('fitness_coach', 'physio', 'assistant_coach')),
  name text NOT NULL CHECK (name <> ''),
  level smallint NOT NULL CHECK (level BETWEEN 1 AND 5),
  period daterange NOT NULL CHECK (NOT isempty(period) AND lower(period) IS NOT NULL),
  wage_cents_month bigint NOT NULL CHECK (wage_cents_month > 0),
  CONSTRAINT crew_ends_with_month CHECK (upper(period) IS NULL OR extract(day FROM upper(period)) = 1),
  CONSTRAINT one_per_job EXCLUDE USING gist (club_id WITH =, job WITH =, period WITH &&),
  CONSTRAINT one_job_per_name EXCLUDE USING gist (universe_id WITH =, name WITH =, period WITH &&),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id)
);
