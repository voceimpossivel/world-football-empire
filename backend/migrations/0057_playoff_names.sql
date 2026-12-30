-- Repescagens que nasceram sem contexto no nome. O mundo salvo reencontra a competição pelo nome, então ele muda aqui e no regulamento ao mesmo tempo.
-- O regulamento gravado fica como era: a edição seguinte grava o seu, já com o nome novo.
UPDATE competitions.competition c SET name = r.new_name
FROM (VALUES ('GER', 'Relegation', 'Repescagem da Bundesliga'), ('FRA', 'Barrages', 'Repescagem da Ligue 1'), ('POR', 'Play-off de manutenção', 'Repescagem da Primeira Liga'),
  ('BOL', 'Torneo por grupos da Bolívia', 'Torneio por grupos da Bolívia')) r(code, old_name, new_name), world.country w
WHERE w.id = c.country_id AND w.code = r.code AND c.name = r.old_name;
