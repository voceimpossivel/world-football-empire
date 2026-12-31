-- ===== amistoso marcado pelo próprio clube =====
-- A partida é uma linha comum de calendar.fixture sem torneio; aqui fica quem pediu, para poder desmarcar e para o jogo oficial passar na frente.
CREATE TABLE calendar.friendly (
  fixture_id bigint PRIMARY KEY REFERENCES calendar.fixture ON DELETE CASCADE, club_id bigint NOT NULL REFERENCES clubs.club
);
CREATE INDEX friendly_club ON calendar.friendly (club_id);
