-- ===== permissões da gestão =====
-- *_youth: só equipes de base (categoria com limite de idade). Nome próprio para o cliente não confundir com a permissão plena.
INSERT INTO permissions.role_permission VALUES
  ('owner','lineup.edit'),('coach','lineup.edit'),('youth_coordinator','lineup.edit_youth'),
  ('owner','training.edit'),('coach','training.edit'),('youth_coordinator','training.edit_youth');

-- ===== dono do clube: um por clube, e um clube por usuário em cada universo =====
ALTER TABLE permissions.club_role ADD COLUMN universe_id bigint;
UPDATE permissions.club_role r SET universe_id = c.universe_id FROM clubs.club c WHERE c.id = r.club_id;
ALTER TABLE permissions.club_role ALTER COLUMN universe_id SET NOT NULL,
  ADD FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id);
CREATE FUNCTION permissions.fill_universe() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT universe_id INTO NEW.universe_id FROM clubs.club WHERE id = NEW.club_id;
  RETURN NEW;
END $$;
CREATE TRIGGER fill_universe BEFORE INSERT OR UPDATE ON permissions.club_role FOR EACH ROW EXECUTE FUNCTION permissions.fill_universe();
CREATE UNIQUE INDEX one_owner_per_club ON permissions.club_role (club_id) WHERE role = 'owner';
CREATE UNIQUE INDEX one_owned_club_per_universe ON permissions.club_role (user_id, universe_id) WHERE role = 'owner';

-- ===== escalação preferida (matches): intenção de quem administra; a escalação da partida continua em matches.lineup =====
CREATE TABLE matches.preferred_lineup (
  team_id bigint PRIMARY KEY, universe_id bigint NOT NULL,
  version int NOT NULL CHECK (version > 0),
  -- Ordens iniciais, com os códigos do motor. Nulo: o padrão do motor.
  formation smallint CHECK (formation BETWEEN 0 AND 2), line smallint CHECK (line BETWEEN 0 AND 100),
  width smallint CHECK (width BETWEEN 0 AND 100), intensity smallint CHECK (intensity BETWEEN 0 AND 100),
  updated_by bigint NOT NULL REFERENCES identity.app_user, updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (universe_id, team_id), FOREIGN KEY (universe_id, team_id) REFERENCES clubs.team (universe_id, id)
);
-- 0 a 10: titulares na ordem GK, RB, CB, CB, LB, RW, CM, CM, LW, ST, ST. 11 a 17: reservas.
CREATE TABLE matches.preferred_player (
  team_id bigint NOT NULL, universe_id bigint NOT NULL,
  slot smallint NOT NULL CHECK (slot BETWEEN 0 AND 17), player_id bigint NOT NULL,
  PRIMARY KEY (team_id, slot), UNIQUE (team_id, player_id),
  FOREIGN KEY (universe_id, team_id) REFERENCES matches.preferred_lineup (universe_id, team_id) ON DELETE CASCADE,
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id)
);

CREATE FUNCTION matches.next_lineup_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.team_id <> OLD.team_id OR NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'preferred lineup of team % must advance one version', OLD.team_id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER next_version BEFORE UPDATE ON matches.preferred_lineup FOR EACH ROW EXECUTE FUNCTION matches.next_lineup_version();

-- No fim da transação: onze titulares, vagas sem buraco, goleiro no gol e só no gol.
CREATE FUNCTION matches.check_preferred() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t bigint := CASE TG_OP WHEN 'DELETE' THEN OLD.team_id ELSE NEW.team_id END; ok boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM matches.preferred_lineup WHERE team_id = t) THEN RETURN NULL; END IF;
  SELECT count(*) >= 11 AND max(s.slot) = count(*) - 1 AND bool_and(s.slot > 10 OR (s.slot = 0) = (p.position = 'GK')) INTO ok
    FROM matches.preferred_player s JOIN players.player p ON p.id = s.player_id WHERE s.team_id = t;
  IF ok IS NOT TRUE THEN RAISE EXCEPTION 'preferred lineup of team % is incomplete', t USING ERRCODE = 'check_violation'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER complete AFTER INSERT OR UPDATE ON matches.preferred_lineup DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION matches.check_preferred();
CREATE CONSTRAINT TRIGGER complete AFTER INSERT OR UPDATE OR DELETE ON matches.preferred_player DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION matches.check_preferred();
