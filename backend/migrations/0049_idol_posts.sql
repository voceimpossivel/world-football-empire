-- ===== ídolos em cargos do clube =====
-- Ficção do jogo: a pessoa real não ocupa o cargo nem autorizou o uso do nome.
-- O cargo vale por meses inteiros: começa no dia seguinte à escolha, termina no último dia de um mês e custa o mês todo em que valeu algum dia.
CREATE TABLE staff.post_term (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  universe_id bigint NOT NULL, club_id bigint NOT NULL, idol_id bigint NOT NULL,
  -- Cópias conferidas pela chave estrangeira: a mesma pessoa pode ser ídolo de dois clubes, e falecido nunca é chamado.
  idol_name text NOT NULL, deceased boolean NOT NULL DEFAULT false CHECK (NOT deceased),
  post text NOT NULL CHECK (post IN ('youth_coordinator', 'ambassador')),
  period daterange NOT NULL CHECK (NOT isempty(period) AND lower(period) IS NOT NULL),
  wage_cents_month bigint NOT NULL CHECK (wage_cents_month > 0),
  content_origin text NOT NULL CHECK (content_origin IN ('licensed', 'public', 'procedural', 'custom', 'community')),
  CONSTRAINT term_ends_with_month CHECK (upper(period) IS NULL OR extract(day FROM upper(period)) = 1),
  CONSTRAINT one_holder_per_post EXCLUDE USING gist (club_id WITH =, post WITH =, period WITH &&),
  CONSTRAINT one_post_per_person EXCLUDE USING gist (universe_id WITH =, idol_name WITH =, period WITH &&),
  FOREIGN KEY (universe_id, club_id, idol_id, idol_name, deceased) REFERENCES staff.idol (universe_id, club_id, id, name, deceased)
);
CREATE INDEX post_term_idol ON staff.post_term (idol_id);
