-- A cláusula combinada na venda pode ser sobre o valor todo ou só sobre o lucro (a mais-valia): o que a revenda passar do preço pago agora.
ALTER TABLE transfers.negotiation ADD COLUMN sell_on_profit boolean NOT NULL DEFAULT false;
ALTER TABLE transfers.move ADD COLUMN sell_on_profit boolean NOT NULL DEFAULT false;

-- Fatia dos direitos econômicos negociada entre clubes sem o atleta sair: o dono do contrato vende uma parte da próxima venda, ou a recompra.
-- holder é o outro clube. Uma por atleta e temporada.
CREATE TABLE transfers.stake (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, player_id bigint NOT NULL, owner_club_id bigint NOT NULL, holder_club_id bigint NOT NULL,
  kind text NOT NULL CHECK (kind IN ('sold', 'returned')), pct smallint NOT NULL CHECK (pct BETWEEN 1 AND 50),
  price_cents bigint NOT NULL CHECK (price_cents > 0), season int NOT NULL, made_on date NOT NULL,
  owner_transaction_id bigint NOT NULL, holder_transaction_id bigint NOT NULL,
  CHECK (owner_club_id <> holder_club_id), CONSTRAINT stake_once_a_season UNIQUE (player_id, season), UNIQUE (universe_id, id),
  FOREIGN KEY (universe_id, player_id) REFERENCES players.player (universe_id, id),
  FOREIGN KEY (universe_id, owner_club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (universe_id, holder_club_id) REFERENCES clubs.club (universe_id, id),
  FOREIGN KEY (owner_club_id, owner_transaction_id) REFERENCES finance.transaction (club_id, id),
  FOREIGN KEY (holder_club_id, holder_transaction_id) REFERENCES finance.transaction (club_id, id)
);

-- A cláusula passa a nascer de uma transferência ou de uma fatia.
ALTER TABLE transfers.sell_on ALTER COLUMN negotiation_id DROP NOT NULL,
  ADD COLUMN stake_id bigint, ADD COLUMN base_cents bigint CHECK (base_cents > 0),
  ADD CONSTRAINT sell_on_origin CHECK ((negotiation_id IS NULL) <> (stake_id IS NULL)),
  ADD CONSTRAINT sell_on_stake FOREIGN KEY (universe_id, stake_id) REFERENCES transfers.stake (universe_id, id);

-- Cláusula desfeita porque o dono recomprou a fatia. A cláusula em si não muda.
CREATE TABLE transfers.sell_on_closed (
  sell_on_id bigint PRIMARY KEY, universe_id bigint NOT NULL, stake_id bigint NOT NULL,
  FOREIGN KEY (universe_id, sell_on_id) REFERENCES transfers.sell_on (universe_id, id),
  FOREIGN KEY (universe_id, stake_id) REFERENCES transfers.stake (universe_id, id)
);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['stake', 'sell_on_closed'] LOOP
    EXECUTE format('CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON transfers.%I FOR EACH ROW EXECUTE FUNCTION platform.forbid_change()', t);
    EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON transfers.%I FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change()', t);
  END LOOP;
END $$;
