-- ===== centro de treinamento da base: campos de cada clube e obras para ampliar =====
CREATE TABLE academy.training_ground (
  club_id bigint PRIMARY KEY, universe_id bigint NOT NULL,
  -- Nulos: clube inventado ou a fonte não diz.
  name text CHECK (name <> ''), city text CHECK (city <> ''), opened_year int CHECK (opened_year BETWEEN 1850 AND 2100), source text CHECK (source <> ''),
  pitches smallint NOT NULL CHECK (pitches BETWEEN 1 AND 40),  -- no começo do universo; as obras somam
  -- Verdadeiro: o número de campos é suposição do jogo pelo tamanho do clube, não um dado.
  estimated boolean NOT NULL CHECK (estimated OR source IS NOT NULL),
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id)
);
CREATE INDEX training_ground_universe ON academy.training_ground (universe_id);

-- Cada obra entrega um campo em ready_on. Uma de cada vez.
CREATE TABLE academy.pitch_work (
  club_id bigint NOT NULL REFERENCES academy.training_ground, ordered_on date NOT NULL, ready_on date NOT NULL CHECK (ready_on > ordered_on),
  cost_cents bigint NOT NULL CHECK (cost_cents > 0),
  PRIMARY KEY (club_id, ordered_on),
  EXCLUDE USING gist (club_id WITH =, daterange(ordered_on, ready_on) WITH &&)
);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['training_ground', 'pitch_work'] LOOP
    EXECUTE format('CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON academy.%s FOR EACH ROW EXECUTE FUNCTION platform.forbid_change()', t);
    EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON academy.%s FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change()', t);
  END LOOP;
END $$;
