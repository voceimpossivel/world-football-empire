-- ===== estádios: de quem são, quem manda jogos neles e para que são alugados =====
CREATE SCHEMA infrastructure;

CREATE TABLE infrastructure.stadium (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL REFERENCES world.universe, country_id bigint NOT NULL,
  key text NOT NULL CHECK (key <> ''),  -- identificador estável do cadastro; decide a ordem dos sorteios
  name text NOT NULL CHECK (name <> ''), city text CHECK (city <> ''), region text CHECK (region <> ''),
  capacity int NOT NULL CHECK (capacity BETWEEN 100 AND 200000),
  opened_year int CHECK (opened_year BETWEEN 1850 AND 2100),
  -- Nulos: a fonte não diz.
  owner_kind text CHECK (owner_kind IN ('club', 'public', 'private')), owner_name text CHECK (owner_name <> ''),
  -- Habitantes da cidade, que dão o tamanho do mercado de shows. Nulo: não recebe shows.
  city_people int CHECK (city_people > 0),
  plan jsonb,  -- formato para o desenho em 3D; só fatos e medidas
  source text CHECK (source <> ''),
  content_origin text NOT NULL CHECK (content_origin IN ('licensed', 'public', 'procedural', 'custom', 'community')),
  UNIQUE (universe_id, id), UNIQUE (universe_id, key),
  FOREIGN KEY (universe_id, country_id) REFERENCES world.country (universe_id, id)
);

-- A casa de cada clube. owner: é dele; concession: ele administra o de outro; tenant: joga lá e paga aluguel por partida.
CREATE TABLE infrastructure.home (
  club_id bigint PRIMARY KEY, universe_id bigint NOT NULL, stadium_id bigint NOT NULL,
  tenure text NOT NULL CHECK (tenure IN ('owner', 'concession', 'tenant')),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, stadium_id) REFERENCES infrastructure.stadium (universe_id, id)
);
CREATE INDEX home_stadium ON infrastructure.home (stadium_id);

-- Show: proposta de aluguel do estádio por alguns dias. Sem clube que o administre, quem decide é o dono, e ninguém no jogo recebe.
CREATE TABLE infrastructure.show (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, stadium_id bigint NOT NULL,
  kind text NOT NULL CHECK (kind IN ('national', 'international', 'festival')),
  starts_on date NOT NULL, nights int NOT NULL CHECK (nights BETWEEN 1 AND 3),
  offered_on date NOT NULL, answer_by date NOT NULL CHECK (answer_by >= offered_on AND answer_by < starts_on),
  fee_cents bigint NOT NULL CHECK (fee_cents > 0),
  -- Quem responde e recebe, no dia da proposta. Nulo: estádio sem clube no comando.
  club_id bigint,
  answer text CHECK (answer IN ('accepted', 'declined')), answered_on date CHECK (answered_on BETWEEN offered_on AND answer_by),
  CHECK ((answer IS NULL) = (answered_on IS NULL)),
  UNIQUE (stadium_id, starts_on),
  FOREIGN KEY (universe_id, stadium_id) REFERENCES infrastructure.stadium (universe_id, id),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id)
);
CREATE INDEX show_club ON infrastructure.show (club_id, starts_on);
CREATE INDEX show_day ON infrastructure.show (universe_id, starts_on);

-- Pedido de um clube de pessoa para mandar um jogo no estádio de outro.
CREATE TABLE infrastructure.venue_request (
  fixture_id bigint PRIMARY KEY REFERENCES calendar.fixture, stadium_id bigint NOT NULL REFERENCES infrastructure.stadium,
  requested_on date NOT NULL
);
CREATE INDEX venue_request_stadium ON infrastructure.venue_request (stadium_id);

-- Onde a partida foi jogada, decidido na abertura do dia. rent_permille: parte da bilheteria que fica com quem cede o estádio.
CREATE TABLE infrastructure.venue (
  fixture_id bigint PRIMARY KEY REFERENCES calendar.fixture, stadium_id bigint NOT NULL REFERENCES infrastructure.stadium,
  reason text NOT NULL CHECK (reason IN ('home', 'show', 'shared', 'chosen', 'demand', 'neutral')),
  rent_permille int NOT NULL CHECK (rent_permille BETWEEN 0 AND 1000)
);
CREATE INDEX venue_stadium ON infrastructure.venue (stadium_id);

CREATE FUNCTION infrastructure.answer_once() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'show is a record' USING ERRCODE = 'integrity_constraint_violation'; END IF;
  IF OLD.answer IS NOT NULL OR to_jsonb(NEW) - '{answer,answered_on}'::text[] IS DISTINCT FROM to_jsonb(OLD) - '{answer,answered_on}'::text[]
    THEN RAISE EXCEPTION 'show % was already answered', OLD.id USING ERRCODE = 'integrity_constraint_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER answer_once BEFORE UPDATE OR DELETE ON infrastructure.show FOR EACH ROW EXECUTE FUNCTION infrastructure.answer_once();
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON infrastructure.venue FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['show', 'venue'] LOOP
    EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON infrastructure.%s FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change()', t);
  END LOOP;
END $$;

-- Responder a propostas de show e escolher onde jogar.
INSERT INTO permissions.role_permission (role, permission) VALUES ('owner', 'stadium.manage'), ('finance_director', 'stadium.manage');
