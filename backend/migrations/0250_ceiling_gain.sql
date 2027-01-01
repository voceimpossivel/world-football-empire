-- ===== teto ganho na base =====
-- Quanto o investimento do clube empurrou o teto de quem treinou nas categorias de base. Soma semana a semana e vai com o atleta; o teto sorteado não muda.
CREATE TABLE academy.ceiling_gain (
  player_id bigint PRIMARY KEY, universe_id bigint NOT NULL,
  points numeric(7, 4) NOT NULL CHECK (points BETWEEN 0 AND 20),
  FOREIGN KEY (universe_id, player_id) REFERENCES academy.growth_profile (universe_id, player_id)
);
COMMENT ON TABLE academy.ceiling_gain IS 'OCULTO como o teto: nunca sai pela API.';
