-- Campeonato de uma região do país, como os estaduais: não é divisão nacional nem copa nacional.
ALTER TABLE competitions.competition ADD COLUMN region text CHECK (region <> ''),
  ADD CONSTRAINT regional_is_not_a_division CHECK (region IS NULL OR (country_id IS NOT NULL AND tier IS NULL));
