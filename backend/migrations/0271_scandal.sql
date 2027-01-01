-- Escândalo do clube: um caso por clube. O desvio de caixa feito pelo diretor aparece como despesa normal;
-- o caso guarda o total desviado, o sinal para a pessoa, a decisão dela e o desfecho.
CREATE TABLE executives.scandal (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL,
  club_id bigint NOT NULL,
  executive_id bigint NOT NULL REFERENCES executives.executive (id),
  state text NOT NULL CHECK (state IN ('hidden', 'clue', 'rumor', 'signal', 'audit', 'revealed')),
  opened_on date NOT NULL,
  diverted_cents bigint NOT NULL DEFAULT 0 CHECK (diverted_cents >= 0),
  signal_on date,
  audit_on date,
  revealed_on date,
  recovered_cents bigint CHECK (recovered_cents >= 0),
  fine_cents bigint CHECK (fine_cents >= 0),
  fans_effect smallint CHECK (fans_effect BETWEEN -50 AND 0),  -- pontos de torcida; a bilheteria lê daqui
  FOREIGN KEY (universe_id, club_id) REFERENCES clubs.club (universe_id, id)
);
-- Um caso aberto por clube; depois de revelado, o próximo desvio abre outro.
CREATE UNIQUE INDEX scandal_open_per_club ON executives.scandal (club_id) WHERE state IN ('hidden', 'clue', 'rumor', 'signal', 'audit');
CREATE INDEX scandal_universe ON executives.scandal (universe_id);
