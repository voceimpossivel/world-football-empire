# Clubes e atletas reais

O universo padrão usa os 40 clubes das Séries A e B do Brasil de 2027 e os elencos profissionais de fim de 2026: 1.214 atletas. O arquivo é `backend/src/app/universe/real-2027.json`; quem monta o mundo é `real.ts`, ao lado. `create.ts --fictional` ainda cria o mundo inventado, que os testes usam.

Não há escudo, foto, uniforme nem logotipo oficial, e nenhum clube, atleta ou liga autorizou ou patrocina o projeto. Nomes de pessoas e de clubes têm direitos próprios. **Antes de publicar ou vender o jogo, isto precisa de licença ou de parecer jurídico.**

## De onde vem cada coisa

| Dado | Fonte | Confiança |
|---|---|---|
| Clubes de cada divisão, cidade, capacidade | Wikipédia em inglês: [Série A](https://en.wikipedia.org/wiki/2027_Campeonato_Brasileiro_S%C3%A9rie_A) e [Série B](https://en.wikipedia.org/wiki/2027_Campeonato_Brasileiro_S%C3%A9rie_B) de 2027, lidas em 29/12/2026 | alta |
| Elenco, setor (defesa, meio, ataque) e nacionalidade | página de cada clube na Wikipédia em inglês (texto CC BY-SA 4.0; daqui saem só os fatos). `squadAsOf` diz a data do elenco na página | boa; alguns têm meses e não trazem as últimas contratações |
| Elenco do São Bernardo | página do clube na [CBF](https://www.cbf.com.br/futebol-brasileiro/times/campeonato-brasileiro/serie-b/2026/31790), mais uma contratação noticiada | nomes sim; posição de quase todos é desconhecida (`?`) |
| Nascimento (213 atletas) e altura | [openfootball/players](https://github.com/openfootball/players), domínio público (CC0), e a lista da Copa de 2026 na Wikipédia | boa; ligação feita pelo nome, com os ambíguos descartados |
| Posição exata, ano aproximado (`yearGuess`, 240 atletas), destaque (`star`), cores, fundação e nome tradicional de alguns estádios | conhecimento do assistente que montou o arquivo | **sem fonte conferida** |
| Reputação e perfil do clube (endividado, comprador...) | decisão de equilíbrio do jogo | não é afirmação sobre o clube |

O resto é sorteado pela semente e **não é informação sobre a pessoa**: atributos, salário, contrato, pé, e a idade e a altura de quem não as tem no arquivo. São 761 atletas com idade inteiramente sorteada. O caixa e as dívidas dos clubes também são do jogo.

Continuam inventados: os treinadores, os atletas das bases (de propósito, para não usar nomes de menores) e dois atletas que completam o elenco do Ceará, cuja página lista só 18 aproveitáveis. O banco distingue: `content_origin` é `public` para quem é real e `procedural` para quem é inventado.

## Limites conhecidos

- Só o Brasil tem clubes. Os outros 27 países existem apenas como nacionalidade.
- Atleta que aparecia em dois clubes ficou no de página mais recente. Homônimos podem ter sido confundidos.
- O equilíbrio com o motor real só foi conferido nas primeiras rodadas. Uma temporada inteira andou com o motor de mentira dos testes, o que prova que o mundo não trava, não que os resultados sejam plausíveis.

## Corrigir ou atualizar

Edite o JSON: uma linha por atleta. `pos` aceita a posição do jogo (`GK RB CB LB DM CM AM RW LW ST`), o setor (`DF MF FW`) ou `?`. Sem `country`, é brasileiro. `backend/test/real.test.ts` confere o arquivo. Mudar o arquivo só afeta universos novos.
