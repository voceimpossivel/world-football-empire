-- Preço de cada setor sobre o do ingresso do jogo, em por cento. Sem linha: igual.
CREATE TABLE infrastructure.sector_price (
  universe_id bigint NOT NULL, club_id bigint NOT NULL,
  sector text NOT NULL CHECK (sector IN ('popular', 'standard', 'premium', 'box')),
  percent int NOT NULL CHECK (percent BETWEEN 50 AND 200),
  PRIMARY KEY (club_id, sector), FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id)
);
