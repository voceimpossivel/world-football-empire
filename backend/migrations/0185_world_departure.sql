-- Quem saiu do mundo, para quem ficou saber: o nome só sumia da lista, e quem virava anfitrião não era avisado.
CREATE TABLE permissions.world_departure (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL REFERENCES permissions.private_world,
  user_id bigint NOT NULL,      -- sem referência: a conta pode ser apagada depois
  removed boolean NOT NULL,     -- o anfitrião tirou a pessoa
  new_host_id bigint,           -- quem virou anfitrião por causa da saída
  left_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX world_departure_universe ON permissions.world_departure (universe_id, left_at);
