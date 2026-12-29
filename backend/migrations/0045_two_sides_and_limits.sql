-- ===== defeitos da revisão do mundo e do mercado: os dois lados da negociação, tetos e limites do motor =====

-- Quem largou um clube, e em que dia do mundo. Assumir outro no mesmo universo espera; voltar ao mesmo, não. Quem nunca largou não tem linha.
CREATE TABLE permissions.departure (
  user_id bigint NOT NULL REFERENCES identity.app_user, universe_id bigint NOT NULL, club_id bigint NOT NULL, left_on date NOT NULL,
  PRIMARY KEY (user_id, club_id), FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id)
);
-- O prazo é o de uma negociação: quando a pessoa chega ao outro clube, nada do que ela deixou no primeiro ainda está em aberto.
CREATE FUNCTION permissions.free_on(who bigint, club bigint) RETURNS date LANGUAGE sql STABLE AS $$
  SELECT max(d.left_on) + 7 FROM permissions.departure d JOIN clubs.club c ON c.id = club AND c.universe_id = d.universe_id WHERE d.user_id = who AND d.club_id <> club
$$;
CREATE FUNCTION permissions.check_cooldown() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF permissions.free_on(NEW.user_id, NEW.club_id) > (SELECT u.current_day FROM world.universe u JOIN clubs.club c ON c.universe_id = u.id WHERE c.id = NEW.club_id) THEN
    RAISE EXCEPTION 'user % left another club of this universe a few days ago', NEW.user_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_cooldown BEFORE INSERT ON permissions.club_role FOR EACH ROW EXECUTE FUNCTION permissions.check_cooldown();

-- Quem falou pelo clube em cada passo. Só o número, sem chave, como na auditoria: apagar a conta não reescreve o histórico. Nulo nos passos antigos e nos da IA.
ALTER TABLE transfers.move ADD COLUMN actor_user_id bigint, ADD CONSTRAINT human_actor CHECK (actor_user_id IS NULL OR control = 'human');
CREATE FUNCTION transfers.check_actor() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM transfers.move WHERE negotiation_id = NEW.negotiation_id AND actor_user_id = NEW.actor_user_id AND side <> NEW.side) THEN
    RAISE EXCEPTION 'user % already spoke for the other side of negotiation %', NEW.actor_user_id, NEW.negotiation_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_actor BEFORE INSERT ON transfers.move FOR EACH ROW WHEN (NEW.actor_user_id IS NOT NULL) EXECUTE FUNCTION transfers.check_actor();

-- Dois clubes de pessoas fecham no máximo três negócios entre si em cada janela, em qualquer sentido.
CREATE FUNCTION transfers.check_pair() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF transfers.importing(NEW.to_club_id) OR (SELECT count(*) FROM clubs.club WHERE id IN (NEW.from_club_id, NEW.to_club_id) AND control = 'human') < 2 THEN RETURN NEW; END IF;
  IF (SELECT count(*) FROM transfers.transfer WHERE universe_id = NEW.universe_id AND season = NEW.season AND window_code = NEW.window_code
      AND (from_club_id, to_club_id) IN ((NEW.from_club_id, NEW.to_club_id), (NEW.to_club_id, NEW.from_club_id))) >= 3 THEN
    RAISE EXCEPTION 'clubs % and % already closed three deals in this window', NEW.from_club_id, NEW.to_club_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_pair BEFORE INSERT ON transfers.transfer FOR EACH ROW EXECUTE FUNCTION transfers.check_pair();

-- Cem milhões de reais por mês: dezenas de vezes o maior salário que o mundo cria. A regra que a pessoa vê é bem menor e acompanha o universo;
-- esta só garante que nenhuma soma de décadas chegue perto do limite do bigint. O que uma versão antiga deixou passar disso é trazido ao teto.
UPDATE contracts.contract SET wage_cents_month = 10000000000 WHERE wage_cents_month > 10000000000;
SET CONSTRAINTS ALL IMMEDIATE;
ALTER TABLE contracts.contract ADD CONSTRAINT wage_ceiling CHECK (wage_cents_month <= 10000000000);

-- O relógio da academia nascia na primeira escrita, e treino e fechamento do dia esperavam um pelo outro. Agora nasce com o universo; aqui, os que já existem.
INSERT INTO academy.clock (universe_id) SELECT id FROM world.universe ORDER BY id ON CONFLICT DO NOTHING;

-- O motor recusa campo menor que 45 x 42 m: nele não cabem duas áreas. NOT VALID: regulamento antigo não se altera nem se apaga, e continua legível.
ALTER TABLE competitions.rule_set ADD CONSTRAINT pitch_fits_engine CHECK (pitch_length_m >= 45 AND pitch_width_m >= 42) NOT VALID;
-- Em matches.match é gatilho, e só ao criar: uma partida antiga fora da regra ainda precisa poder ser encerrada, e um universo antigo, importado.
CREATE FUNCTION matches.check_rules() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.half_seconds BETWEEN 1 AND 3600 AND NEW.pitch_length_m BETWEEN 45 AND 120 AND NEW.pitch_width_m BETWEEN 42 AND 90) IS TRUE THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM calendar.fixture f JOIN clubs.team t ON t.id = f.home_team_id JOIN clubs.club c ON c.id = t.club_id WHERE f.id = NEW.fixture_id AND c.xmin = pg_current_xact_id()::xid) THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'the engine does not play halves of % s on a % x % m pitch', NEW.half_seconds, NEW.pitch_length_m, NEW.pitch_width_m USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER check_rules BEFORE INSERT ON matches.match FOR EACH ROW EXECUTE FUNCTION matches.check_rules();
