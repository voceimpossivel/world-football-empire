-- Seleção: uma equipe sem clube, que pertence a um país. Finanças, mercado e contratos entram pelo clube e por isso não a enxergam.
ALTER TABLE clubs.team ALTER COLUMN club_id DROP NOT NULL,
  ADD COLUMN country_id bigint,
  ADD FOREIGN KEY (universe_id, country_id) REFERENCES world.country (universe_id, id),
  ADD CONSTRAINT club_or_country CHECK (num_nonnulls(club_id, country_id) = 1),
  ADD UNIQUE (country_id, category);

-- Convocação: do dia em que o atleta se apresenta ao dia seguinte ao último jogo. Enquanto dura, ele não joga pelo clube.
CREATE TABLE academy.call_up (
  universe_id bigint NOT NULL, team_id bigint NOT NULL, player_id bigint NOT NULL,
  period daterange NOT NULL CHECK (NOT isempty(period) AND NOT lower_inf(period) AND NOT upper_inf(period)),
  PRIMARY KEY (team_id, player_id, period),
  FOREIGN KEY (universe_id, team_id) REFERENCES clubs.team (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id),
  EXCLUDE USING gist (player_id WITH =, period WITH &&)
);
CREATE FUNCTION academy.check_call_up() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM clubs.team t JOIN players.player p ON p.id = NEW.player_id AND p.country_id = t.country_id WHERE t.id = NEW.team_id) THEN
    RAISE EXCEPTION 'player % cannot play for national team %', NEW.player_id, NEW.team_id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER same_country BEFORE INSERT OR UPDATE ON academy.call_up FOR EACH ROW EXECUTE FUNCTION academy.check_call_up();
