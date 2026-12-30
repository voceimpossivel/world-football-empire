-- ===== teto de evolução =====
-- Até onde cada atleta pode chegar, em nível geral. Sorteado uma vez, na primeira semana de evolução depois desta migração, a partir do que ele já é,
-- da idade e dos fatores ocultos; por isso vale também para mundos que já estavam andando.
CREATE TABLE academy.growth_ceiling (
  player_id bigint PRIMARY KEY, universe_id bigint NOT NULL,
  ceiling numeric(5, 2) NOT NULL CHECK (ceiling BETWEEN 1 AND 100),
  FOREIGN KEY (universe_id, player_id) REFERENCES academy.growth_profile (universe_id, player_id)
);
COMMENT ON TABLE academy.growth_ceiling IS 'OCULTO: nunca sai pela API. O que o clube vê é a estimativa, que não lê esta tabela.';
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON academy.growth_ceiling FOR EACH ROW EXECUTE FUNCTION platform.forbid_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON academy.growth_ceiling FOR EACH STATEMENT EXECUTE FUNCTION platform.forbid_change();
COMMENT ON TABLE academy.growth_profile IS 'OCULTO: nunca sai pela API. São ritmos individuais; o limite fica em academy.growth_ceiling.';
