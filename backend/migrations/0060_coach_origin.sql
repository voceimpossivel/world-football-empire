-- Treinadores de verdade nos clubes reais: só o nome é informação sobre a pessoa. Estilo e reputação são do jogo.
ALTER TABLE staff.coach ADD COLUMN content_origin text NOT NULL DEFAULT 'procedural' CHECK (content_origin IN ('licensed', 'public', 'procedural', 'custom', 'community'));
