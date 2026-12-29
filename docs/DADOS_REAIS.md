# Clubes e atletas reais

O universo padrão usa os 40 clubes das Séries A e B do Brasil de 2027 e os elencos profissionais de fim de 2026: 1.210 atletas. O arquivo é `backend/src/app/universe/real-2027.json`; quem monta o mundo é `real.ts`, ao lado. `create.ts --fictional` ainda cria o mundo inventado, que os testes usam.

Não há escudo, foto, uniforme nem logotipo oficial, e nenhum clube, atleta ou liga autorizou ou patrocina o projeto. Nomes de pessoas e de clubes têm direitos próprios. **Antes de publicar ou vender o jogo, isto precisa de licença ou de parecer jurídico.**

## De onde vem cada coisa

| Dado | Fonte | Confiança |
|---|---|---|
| Clubes de cada divisão, cidade, capacidade | Wikipédia em inglês: [Série A](https://en.wikipedia.org/wiki/2027_Campeonato_Brasileiro_S%C3%A9rie_A) e [Série B](https://en.wikipedia.org/wiki/2027_Campeonato_Brasileiro_S%C3%A9rie_B) de 2027, lidas em 29/12/2026 | alta |
| Elenco, setor (defesa, meio, ataque) e nacionalidade | página de cada clube na Wikipédia em inglês (texto CC BY-SA 4.0; daqui saem só os fatos). `squadAsOf` diz a data do elenco na página | boa; alguns têm meses e não trazem as últimas contratações |
| Elenco do São Bernardo | página do clube na [CBF](https://www.cbf.com.br/futebol-brasileiro/times/campeonato-brasileiro/serie-b/2026/31790), mais uma contratação noticiada | nomes sim; posição de quase todos é desconhecida (`?`) |
| Nascimento (213 atletas) e altura | [openfootball/players](https://github.com/openfootball/players), domínio público (CC0), e a lista da Copa de 2026 na Wikipédia | boa; ligação feita pelo nome, com os ambíguos descartados |
| Nascimento de outros 393 atletas, e a correção de dois | [Wikidata](https://www.wikidata.org), domínio público (CC0), lida em 29/12/2026. `wikidata` guarda o item de cada um | ver abaixo |
| Posição exata, ano aproximado (`yearGuess`, 48 atletas), destaque (`star`), cores, fundação e nome tradicional de alguns estádios | conhecimento do assistente que montou o arquivo | **sem fonte conferida** |
| Estado (UF), fundação e história curta | texto próprio, escrito a partir da página de cada clube na Wikipédia (o endereço vai em `source`), em `real-history.json` | boa; as cópias lidas são de 2025 e 2026, e o texto evita números que mudam, como total de títulos |
| Ídolos (207, sendo 58 falecidos) | escolha do assistente; ligação com o clube, anos e morte conferidos na [Wikidata](https://www.wikidata.org) (CC0) em 29/12/2026, com o item em `wikidata`. Jaconi, Gildo, Dimas Filgueiras e Léo Briglia estão ligados ao clube só pela Wikipédia | boa; homônimos foram separados pelo ano de nascimento. Falta de data de morte **não prova** que a pessoa esteja viva. Quem não se confirmou ficou de fora |
| Reputação e perfil do clube (endividado, comprador...) | decisão de equilíbrio do jogo | não é afirmação sobre o clube |

**Quanto confiar no nascimento vindo da Wikidata.** Aceitamos a ligação quando o nome bate e há mais uma prova: a mesma data já conhecida, o clube atual ou o ano aproximado. Sem isso, só um nome completo e único entre os atletas daquela nacionalidade, com posição compatível; esses levam `byName`, assim como os que tinham homônimos e foram separados pelo ano, e são 218. Para medir o critério, escondemos as datas já conhecidas e o aplicamos: 122 de 127 vieram iguais (entre os ligados só pelo nome, 65 de 69). Das cinco diferentes, uma era outra pessoa, uma ficou sem conclusão e três diferiam em poucos dias ou um mês. A amostra é de atletas mais famosos que os 218, então o erro neles pode ser maior.

**Menores.** Nenhum atleta com nascimento conhecido tinha menos de 18 anos em 29/12/2026, e um teste confere isso. Quatro atletas dos elencos profissionais saíram do arquivo porque são ou podem ser menores. Entre os 604 sem data confirmada ainda pode haver algum.

O resto é sorteado pela semente e **não é informação sobre a pessoa**: atributos, salário, contrato, pé, e a idade e a altura de quem não as tem no arquivo. São 556 atletas com idade inteiramente sorteada. O caixa e as dívidas dos clubes também são do jogo.

Continuam inventados: os treinadores, os atletas das bases (de propósito, para não usar nomes de menores) e dois atletas que completam o elenco do Ceará, cuja página lista só 18 aproveitáveis. O banco distingue: `content_origin` é `public` para quem é real e `procedural` para quem é inventado.

## Limites conhecidos

- Oito clubes estão sem ídolos, porque nenhum nome se confirmou: Mirassol, Novorizontino, Athletic, CRB, Cuiabá, Maringá, Operário Ferroviário e São Bernardo.
- Ídolos são pessoas reais, muitas vivas. O jogo guarda só fatos de carreira. Qualquer cargo que tenham no jogo é ficção, e nenhuma autorizou o uso do nome.
- Só o Brasil tem clubes. Os outros 27 países existem apenas como nacionalidade.
- Atleta que aparecia em dois clubes ficou no de página mais recente. Homônimos podem ter sido confundidos.
- O equilíbrio com o motor real só foi conferido nas primeiras rodadas. Uma temporada inteira andou com o motor de mentira dos testes, o que prova que o mundo não trava, não que os resultados sejam plausíveis.

## Corrigir ou atualizar

Edite o JSON: uma linha por atleta. `pos` aceita a posição do jogo (`GK RB CB LB DM CM AM RW LW ST`), o setor (`DF MF FW`) ou `?`. Sem `country`, é brasileiro. `backend/test/real.test.ts` confere o arquivo. Mudar o arquivo só afeta universos novos.
