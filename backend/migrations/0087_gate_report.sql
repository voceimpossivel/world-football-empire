-- O borderô de cada jogo em casa: o que entrou, quem veio por setor e o que teria vindo ao preço de costume.
-- Valores em centavos. Os setores ficam nulos no jogo levado a outro estádio.
CREATE TABLE matches.gate_report (
  match_id bigint PRIMARY KEY REFERENCES matches.match,
  capacity int NOT NULL CHECK (capacity > 0),
  price_percent int NOT NULL CHECK (price_percent > 0),
  price_cents bigint NOT NULL CHECK (price_cents > 0),
  revenue_cents bigint NOT NULL CHECK (revenue_cents >= 0),
  rent_cents bigint NOT NULL CHECK (rent_cents >= 0),
  usual_spectators int NOT NULL CHECK (usual_spectators >= 0),
  usual_revenue_cents bigint NOT NULL CHECK (usual_revenue_cents >= 0),
  popular int CHECK (popular >= 0), standard int CHECK (standard >= 0), premium int CHECK (premium >= 0), box int CHECK (box >= 0),
  popular_seats int, standard_seats int, premium_seats int, box_seats int
);
