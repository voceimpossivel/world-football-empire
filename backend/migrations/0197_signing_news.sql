-- ===== imprensa: atleta sem clube contratado e contrato renovado =====
-- As duas saem da proposta aceita (contracts.offer), sem negociação entre clubes: só o atleta e o clube. Sem salário: só o clube o conhece.
DO $$
DECLARE rule text;
BEGIN
  SELECT pg_get_expr(conbin, conrelid) INTO rule FROM pg_constraint WHERE conname = 'source_by_code' AND conrelid = 'press.news'::regclass;
  ALTER TABLE press.news DROP CONSTRAINT source_by_code;
  EXECUTE format('ALTER TABLE press.news ADD CONSTRAINT source_by_code CHECK (CASE WHEN code IN (%L, %L) THEN player_id IS NOT NULL AND num_nonnulls(match_id, edition_id, negotiation_id, decision_season, other_club_id, show_id, loan_id) = 0 ELSE %s END)', 'signing', 'renewal', rule);
END $$;
DROP TRIGGER check_source ON press.news;
CREATE CONSTRAINT TRIGGER check_source AFTER INSERT ON press.news DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.code NOT IN ('stadium_show', 'moved_by_show', 'moved_match', 'runner_up', 'loan', 'courted', 'pre_contract', 'statement', 'season_over', 'season_over_autumn', 'signing', 'renewal')) EXECUTE FUNCTION press.check_source();
