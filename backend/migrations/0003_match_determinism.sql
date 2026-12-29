-- Com que motor a partida foi concluída, e o hash em intervalos para localizar divergências.
ALTER TABLE matches.match ADD COLUMN state_format int CHECK (state_format > 0),
  ADD COLUMN engine_version text, ADD COLUMN engine_build text;
-- Partidas concluídas antes desta migração usaram o motor 0.1.0, cujo hash cobria só o movimento.
UPDATE matches.match SET state_format = 1, engine_version = '0.1.0', engine_build = 'unknown' WHERE status = 'completed';
ALTER TABLE matches.match ADD CONSTRAINT completed_has_engine
  CHECK ((status = 'completed') = (state_format IS NOT NULL AND engine_version IS NOT NULL AND engine_build IS NOT NULL));
-- 8 bytes por ponto, nos ticks 0, period, 2*period... Partida de 90 minutos: 541 pontos, 4,3 kB.
CREATE TABLE matches.state_track (
  match_id bigint PRIMARY KEY REFERENCES matches.match,
  period int NOT NULL CHECK (period > 0),
  hashes bytea NOT NULL CHECK (length(hashes) >= 8 AND length(hashes) % 8 = 0)
);
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON matches.state_track FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
