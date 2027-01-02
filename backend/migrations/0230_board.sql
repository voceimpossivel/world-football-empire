-- A diretoria: meta da temporada, confiança, cobrança, demissão, convites e o currículo de quem dirige.
-- Fala de pessoas: nada daqui viaja na exportação do universo. A demissão vale em todos os mundos, por decisão dela em 01/01/2027.
CREATE SCHEMA board;

-- Uma passagem de uma pessoa por um clube. Aberta enquanto to_day for nulo.
CREATE TABLE board.spell (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, user_id bigint NOT NULL REFERENCES identity.app_user (id), club_id bigint NOT NULL,
  from_day date NOT NULL, to_day date, ended text CHECK (ended IN ('left', 'moved', 'dismissed')),
  CHECK ((to_day IS NULL) = (ended IS NULL)),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id)
);
CREATE UNIQUE INDEX one_open_spell_per_club ON board.spell (club_id) WHERE to_day IS NULL;
CREATE INDEX spell_of_user ON board.spell (user_id);

-- A reunião do fim do mês.
CREATE TABLE board.review (
  spell_id bigint NOT NULL REFERENCES board.spell (id) ON DELETE CASCADE, day date NOT NULL,
  goal text NOT NULL CHECK (goal IN ('title', 'top', 'promotion', 'upper_half', 'survive')),
  target smallint NOT NULL, teams smallint NOT NULL, position smallint,
  confidence smallint NOT NULL CHECK (confidence BETWEEN 0 AND 100),
  verdict text NOT NULL CHECK (verdict IN ('ok', 'warning', 'ultimatum', 'dismissed')),
  PRIMARY KEY (spell_id, day)
);

-- Convite de outro clube.
CREATE TABLE board.offer (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, user_id bigint NOT NULL REFERENCES identity.app_user (id), club_id bigint NOT NULL,
  reason text NOT NULL CHECK (reason IN ('dismissed', 'performance')),
  made_on date NOT NULL, expires_on date NOT NULL CHECK (expires_on >= made_on),
  state text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'accepted', 'declined')),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id)
);
CREATE INDEX offer_of_user ON board.offer (user_id) WHERE state = 'open';

-- A demissão vira notícia. Sai da reunião da diretoria: só o clube, e nada de quem era a pessoa.
DO $$
DECLARE rule text;
BEGIN
  SELECT pg_get_expr(conbin, conrelid) INTO rule FROM pg_constraint WHERE conname = 'source_by_code' AND conrelid = 'press.news'::regclass;
  ALTER TABLE press.news DROP CONSTRAINT source_by_code;
  EXECUTE format('ALTER TABLE press.news ADD CONSTRAINT source_by_code CHECK (CASE WHEN code = %L THEN num_nonnulls(match_id, edition_id, negotiation_id, decision_season, other_club_id, player_id, show_id, loan_id) = 0 ELSE %s END)', 'manager_dismissed', rule);
END $$;
DROP TRIGGER check_source ON press.news;
CREATE CONSTRAINT TRIGGER check_source AFTER INSERT ON press.news DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.code NOT IN ('stadium_show', 'moved_by_show', 'moved_match', 'runner_up', 'loan', 'courted', 'pre_contract', 'statement', 'season_over', 'season_over_autumn', 'signing', 'renewal', 'manager_dismissed')) EXECUTE FUNCTION press.check_source();
