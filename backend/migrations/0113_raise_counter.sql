-- Resposta ao pedido de aumento: 'full' é aceitar ou recusar o que foi pedido; as outras são a contraproposta que o empresário ouviu.
ALTER TABLE squad.raise_answer ADD COLUMN offer text NOT NULL DEFAULT 'full' CHECK (offer IN ('full', 'middle', 'longer', 'bonus'));
