-- Comissão técnica dos clubes da IA: um nível por ano, decidido pelo dinheiro do clube no primeiro fechamento do ano. Zero: sem comissão.
CREATE TABLE staff.ai_crew (
  universe_id bigint NOT NULL, club_id bigint NOT NULL,
  year smallint NOT NULL,
  level smallint NOT NULL CHECK (level BETWEEN 0 AND 3),
  PRIMARY KEY (club_id, year),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id)
);
CREATE INDEX ai_crew_universe ON staff.ai_crew (universe_id);
