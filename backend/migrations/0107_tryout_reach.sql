-- Até onde os observadores procuram em uma peneira: muda quantos garotos aparecem, o erro da observação e o preço.
ALTER TABLE academy.tryout ADD COLUMN reach text NOT NULL DEFAULT 'regional' CHECK (reach IN ('local', 'regional', 'national'));
