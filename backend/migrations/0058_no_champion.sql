-- Eliminatória só distribui vagas: acaba sem campeão. Só torneio em fases pode acabar assim.
ALTER TABLE competitions.edition DROP CONSTRAINT champion_iff_finished,
  ADD CONSTRAINT champion_iff_finished CHECK (CASE WHEN state = 'finished' THEN champion_team_id IS NOT NULL OR regulation_id IS NOT NULL ELSE champion_team_id IS NULL END);
