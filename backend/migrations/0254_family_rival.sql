-- Proposta que perde para um rival da IA na mesma disputa: a família escolheu outro pacote.
ALTER TABLE academy.family_offer DROP CONSTRAINT family_offer_reason_check;
ALTER TABLE academy.family_offer ADD CONSTRAINT family_offer_reason_check CHECK (reason IN ('home', 'smaller_club', 'little_playing', 'current_club_care', 'rival'));
