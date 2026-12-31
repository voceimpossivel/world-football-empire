-- Como cada atleta de clube de pessoa estava ao fim de um dia, antes de o dia fechar. Serve ao boletim: comparar hoje com ontem. Só os últimos dias ficam.
CREATE TABLE squad.day_note (
  universe_id bigint NOT NULL, team_id bigint NOT NULL, player_id bigint NOT NULL,
  day date NOT NULL,
  condition real CHECK (condition BETWEEN 0 AND 1),
  morale real CHECK (morale BETWEEN -1 AND 1),
  reasons jsonb NOT NULL,
  injured boolean NOT NULL,
  PRIMARY KEY (team_id, player_id, day),
  FOREIGN KEY (universe_id, team_id) REFERENCES clubs.team (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
CREATE INDEX day_note_universe ON squad.day_note (universe_id, day);
