-- Intervalo parado a pedido (mundo solo): até paused_until o relógio da partida não anda.
-- O prazo marcado não muda (matches.kickoff é só de inclusão): paused_seconds é o que se soma a ele.
ALTER TABLE matches.live ADD COLUMN paused_until timestamptz, ADD COLUMN paused_seconds int NOT NULL DEFAULT 0 CHECK (paused_seconds >= 0);
