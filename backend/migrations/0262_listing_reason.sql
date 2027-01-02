-- Por que está à venda: ambição e pouco jogo (regra da IA), ou a própria pessoa pôs à venda (sale). Nulo nas linhas antigas.
ALTER TABLE transfers.listing ADD COLUMN reason text CHECK (reason IN ('ambition', 'minutes', 'sale'));
