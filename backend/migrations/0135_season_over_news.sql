-- ===== imprensa: o calendário do clube acabou =====
-- Sem isto, um clube eliminado ficava meses sem jogo e sem aviso. A notícia não tem fato de origem além do próprio calendário:
-- nem partida, nem competição, nem atleta.
DO $$
DECLARE rule text;
BEGIN
  SELECT pg_get_expr(conbin, conrelid) INTO rule FROM pg_constraint WHERE conname = 'source_by_code' AND conrelid = 'press.news'::regclass;
  ALTER TABLE press.news DROP CONSTRAINT source_by_code;
  EXECUTE format('ALTER TABLE press.news ADD CONSTRAINT source_by_code CHECK (CASE WHEN code IN (%L, %L) THEN num_nonnulls(match_id, edition_id, negotiation_id, decision_season, player_id, other_club_id, show_id, loan_id) = 0 ELSE %s END)', 'season_over', 'season_over_autumn', rule);
END $$;
DROP TRIGGER check_source ON press.news;
CREATE CONSTRAINT TRIGGER check_source AFTER INSERT ON press.news DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.code NOT IN ('stadium_show', 'moved_by_show', 'moved_match', 'runner_up', 'loan', 'courted', 'pre_contract', 'statement', 'season_over', 'season_over_autumn')) EXECUTE FUNCTION press.check_source();
