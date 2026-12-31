-- O resultado do treino compara semanas e meses: o retrato diário passa a guardar o risco de lesão e o valor de cada atributo com a fração
-- já ganha rumo ao próximo ponto (na ordem de ATTRIBUTES). Nulos: retrato anterior a estas colunas; risco também nulo para quem já está fora.
ALTER TABLE squad.day_note ADD COLUMN risk text CHECK (risk IN ('low', 'normal', 'high', 'very_high')), ADD COLUMN exact real[];
