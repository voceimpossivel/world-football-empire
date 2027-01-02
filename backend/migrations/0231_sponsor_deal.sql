-- Patrocinador à escolha, uma vez por temporada. Quem não escolhe (e todo clube da IA) fica com o fixo, que é a receita de sempre.
CREATE TABLE finance.sponsor_deal (
  club_id bigint NOT NULL REFERENCES clubs.club,
  year int NOT NULL,
  plan text NOT NULL CHECK (plan IN ('safe', 'goal', 'title')),
  need int NOT NULL CHECK (need >= 1),          -- pior posição na liga que ainda paga o bônus
  bonus_cents bigint NOT NULL CHECK (bonus_cents >= 0),
  chosen_on date NOT NULL,
  won boolean,                                  -- nulo até a liga acabar
  PRIMARY KEY (club_id, year)
);
