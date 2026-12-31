-- A reunião com o elenco inteiro: o que a pessoa disse, como o grupo reagiu e quanto mexeu na moral naquele dia. O efeito passa com o tempo.
CREATE TABLE squad.meeting (
  universe_id bigint NOT NULL, team_id bigint NOT NULL,
  held_on date NOT NULL,
  tone text NOT NULL CHECK (tone IN ('support', 'demand')),
  reaction text NOT NULL CHECK (reaction IN ('good', 'neutral', 'bad')),
  effect smallint NOT NULL CHECK (effect BETWEEN -20 AND 25),  -- centésimos de moral de cada atleta
  CHECK (sign(effect) = CASE reaction WHEN 'good' THEN 1 WHEN 'bad' THEN -1 ELSE 0 END),
  PRIMARY KEY (team_id, held_on),
  FOREIGN KEY (universe_id, team_id) REFERENCES clubs.team (universe_id, id)
);
CREATE INDEX meeting_universe ON squad.meeting (universe_id);
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON squad.meeting FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON squad.meeting FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();
