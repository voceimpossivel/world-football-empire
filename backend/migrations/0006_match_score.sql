-- Placar oficial. Nulo enquanto o motor não souber produzir gols; nunca é preenchido por outra via.
ALTER TABLE matches.match ADD COLUMN home_score smallint CHECK (home_score >= 0), ADD COLUMN away_score smallint CHECK (away_score >= 0),
  ADD CONSTRAINT score_complete CHECK ((home_score IS NULL) = (away_score IS NULL)),
  ADD CONSTRAINT score_after_end CHECK (home_score IS NULL OR status = 'completed');
