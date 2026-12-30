-- ===== mentor: um veterano do elenco cuida de um garoto (squad) =====
-- Vale a escolha mais nova de cada garoto na equipe; mentor nulo: ficou sem. Acaba sozinha quando um dos dois deixa a equipe ou o garoto passa da idade.
CREATE TABLE squad.mentor (
  universe_id bigint NOT NULL, team_id bigint NOT NULL, player_id bigint NOT NULL,  -- o garoto
  mentor_id bigint, chosen_on date NOT NULL,
  CHECK (mentor_id <> player_id),
  PRIMARY KEY (team_id, player_id, chosen_on),
  FOREIGN KEY (universe_id, team_id) REFERENCES clubs.team (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id),
  FOREIGN KEY (universe_id, mentor_id) REFERENCES players.player (universe_id, id)
);
CREATE INDEX mentor_day ON squad.mentor (universe_id, chosen_on);
