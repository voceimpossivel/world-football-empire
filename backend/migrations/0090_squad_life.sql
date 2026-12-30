-- ===== plano individual de treino (academy) =====
-- Vale do dia indicado até o próximo plano do mesmo atleta na mesma equipe. Quem muda de equipe volta ao plano dela.
CREATE TABLE academy.athlete_plan (
  team_id bigint NOT NULL, universe_id bigint NOT NULL, player_id bigint NOT NULL,
  starts_on date NOT NULL,
  load text NOT NULL CHECK (load IN ('auto', 'rest', 'light', 'normal', 'extra')),  -- auto: a comissão alivia quem está cansado
  focus text CHECK (focus IN ('balanced', 'physical', 'technical', 'tactical', 'goalkeeping')),  -- nulo: o da equipe
  PRIMARY KEY (team_id, player_id, starts_on),
  FOREIGN KEY (universe_id, team_id) REFERENCES clubs.team (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
CREATE INDEX athlete_plan_day ON academy.athlete_plan (universe_id, starts_on);

-- ===== vida do elenco (squad): o que a pessoa combina com os atletas. A moral continua calculada, nunca gravada. =====
CREATE SCHEMA squad;

-- O papel que o clube prometeu ao atleta. Vale até o fim do ano em que foi combinado.
CREATE TABLE squad.role_promise (
  universe_id bigint NOT NULL, club_id bigint NOT NULL, player_id bigint NOT NULL,
  made_on date NOT NULL,
  role text NOT NULL CHECK (role IN ('key', 'regular', 'rotation', 'backup', 'prospect')),
  own_role text NOT NULL CHECK (own_role IN ('regular', 'rotation', 'backup', 'prospect')),  -- como o atleta se via naquele dia
  PRIMARY KEY (club_id, player_id, made_on),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);

CREATE TABLE squad.captain (
  universe_id bigint NOT NULL, team_id bigint NOT NULL, player_id bigint NOT NULL,
  named_on date NOT NULL,
  PRIMARY KEY (team_id, named_on),
  FOREIGN KEY (universe_id, team_id) REFERENCES clubs.team (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);

-- Uma conversa e a reação do atleta, no mesmo ato. O efeito na moral some aos poucos.
CREATE TABLE squad.talk (
  universe_id bigint NOT NULL, team_id bigint NOT NULL, player_id bigint NOT NULL,
  talked_on date NOT NULL,
  topic text NOT NULL CHECK (topic IN ('praise', 'demand', 'encourage', 'explain')),
  reaction text NOT NULL CHECK (reaction IN ('good', 'neutral', 'bad')),
  reason text NOT NULL CHECK (reason IN ('fits', 'not_now', 'too_low', 'going_well', 'bad_day')),
  effect smallint NOT NULL CHECK (effect BETWEEN -20 AND 20),  -- centésimos de moral no dia da conversa
  CHECK (sign(effect) = CASE reaction WHEN 'good' THEN 1 WHEN 'bad' THEN -1 ELSE 0 END),
  PRIMARY KEY (team_id, player_id, talked_on),
  FOREIGN KEY (universe_id, team_id) REFERENCES clubs.team (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);
CREATE INDEX talk_day ON squad.talk (team_id, talked_on);
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON squad.talk FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON squad.talk FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();
