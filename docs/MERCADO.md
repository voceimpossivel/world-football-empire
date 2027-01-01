# O que faz um atleta aceitar um clube

Regra em `answerPlayer` e `descent`, em `backend/src/app/world/market-rules.ts`. Vale para a proposta de uma pessoa, para a dos clubes da IA e para o interesse mostrado na busca do mercado.

- **Descida.** É a diferença de reputação entre o clube atual e o novo. Deixar o país em que joga soma 10 pontos no mesmo continente e 20 em outro. Voltar para o próprio país não soma nada.
- **Limite.** Até 30 pontos, conta só o salário. Reserva e quem tem 32 anos ou mais aceitam descer até 40. Passou disso, só vai por uma vez e meia o salário que pediria.
- **Clubes da IA.** Quem procura reforço usa a mesma conta para não gastar proposta com quem não viria.

## Medidas de 30/12/2026

Mundo real padrão, semente 7. Parte dos atletas profissionais que aceitariam o clube pelo salário que pedem:

| Clube (reputação) | Brasileiros | Estrangeiros que já jogam no Brasil | Mesmo continente | Outro continente |
|---|---|---|---|---|
| Goiatuba (24), antes | 90% | 51% | 83% | 42% |
| Goiatuba, agora | 87% | 19% | 43% | 2% |
| Vila Nova (56), antes | 99% | 94% | 100% | 99% |
| Vila Nova, agora | 99% | 94% | 100% | 81% |

Transferências da IA, da abertura do mundo a 25 de janeiro de 2027, uma execução com o motor de testes: 260 antes e 286 agora. As que mudam de país caindo mais de 20 pontos passaram de 27 para 4.

## O que ainda difere do real

- Vila Nova, Flamengo e Ajax continuam atraindo quase todos: o jogo não olha adaptação, idioma, família nem limite de estrangeiros nessa decisão.
- Os pesos são escolha nossa, sem fonte de fora.

## Negociação entre clubes

Regra em `reply` (`backend/src/app/world/market.ts`) e `answerOffer` (`market-rules.ts`). Os números são escolha nossa.

- **Resposta na hora.** O clube do computador responde a uma proposta ou contraproposta de pessoa no mesmo ato. Entre pessoas, cada uma responde quando quiser.
- **Contrapropostas.** O vendedor faz até três. A primeira pede o preço dele; a segunda cede até 6%; a terceira, a última palavra, até mais 4%. A paciência acaba antes se a pessoa não sobe a oferta ou fica longe do pedido (menos de 70% dele na primeira insistência, 80% na segunda).
- **Preço pedido.** Titular e destaque custam mais, reserva menos; contrato longo encarece e último ano barateia; quem não quer renovar sai mais 10% barato; clube em acordo de dívida vende por menos.
- **Porta fechada.** Oferta abaixo da metade do valor de referência, e da metade do que o vendedor pede, é recusada e o clube não ouve o comprador por 30 dias, por nenhum atleta.
- **Quando vem a resposta.** O clube do computador responde a uma pessoa em 1 a 5 minutos de relógio (`WFE_REPLY_SECONDS`, padrão 300; `0` responde na hora). Se o dia do mundo virar antes, responde no fechamento do dia.
- **Entre pessoas.** Proposta e pedido de empréstimo ficam pendentes até o outro responder ou a janela fechar: ninguém responde no lugar de ninguém. A porta fechada dura ao menos 24 horas de relógio (`PERSON_HOLD`).
- **A porta vale para qualquer pedido.** Proposta, empréstimo (pedir, pegar, pedido pendente) e pré-contrato do clube barrado.
- **Antes de acabar, a tela avisa.** Na conversa com o clube do computador, o cartão e a contraproposta dizem o valor abaixo do qual ele pode encerrar.
- **Compra na hora pede confirmação.** Toda proposta e contraproposta de compra passa por "Confirmar compra por X", com o salário.
- **Oferta do computador.** Se ele oferece menos da metade do valor de referência por atleta de uma pessoa e ela recusa, a porta se fecha do mesmo jeito.
- **Entre pessoas.** Quem recusa escolhe se também deixa de receber propostas daquele clube por 30 dias.
- Uma conversa encerrada por um atleta só pode ser reaberta no dia seguinte.

## Contrato com o atleta e o empresário

Como é fora do jogo: o negócio entre clubes só vale com o contrato do atleta, em que entram salário, duração, luvas e a comissão do agente. A FIFA limita contratos de profissional a cinco anos (RSTP, art. 18.2). O teto de comissão de 5% do regulamento de agentes da FIFA de 2023 está contestado e suspenso em parte dos países; usar 5% é escolha do jogo.

No jogo, só para clube de pessoa como comprador (entre clubes do computador nada muda):

- O salário pedido começa 10% acima do que convence o atleta, mais (reputação do comprador − 65) / 200, entre −5 e +15 pontos, mais 5 pontos por outro clube que fez proposta por ele nos últimos 60 dias, até 15. A tela mostra quanto ele ganha hoje e o que cabe na folha.
- Acertado o valor entre os clubes, o empresário pede salário, temporadas e luvas. Nada é pago nem muda de clube até o contrato.
- O comprador oferece os três. O empresário aceita, contrapropõe ou encerra; são três conversas.
- A contraproposta anda metade do caminho até o oferecido e nunca pede menos salário do que já foi oferecido. Abaixo de 70% do salário que convence o atleta, ele encerra na hora.
- Luvas acima de metade do pedido compensam salário; contrato mais curto que o pedido encarece 10% por temporada.
- Comissão: 5% do salário do contrato inteiro, paga com as luvas, à vista, fora da base do percentual de venda futura e da solidariedade.

Os números (margem do primeiro pedido, meses de luvas, 70%, 90%, três conversas) são escolha de Claude, sem revisão da dona do projeto.

## Parcelas e bônus

Fora do jogo é comum pagar a compra em parcelas e prometer um valor a mais se o atleta cumprir metas. No jogo, só o comprador de um clube de pessoa propõe isso, na primeira proposta:

- À vista, em 2 ou em 3 parcelas anuais. A primeira sai na assinatura (nunca menos que o vendedor repassa no mesmo dia); as outras vencem no mesmo dia dos anos seguintes.
- Bônus pago quando o atleta completar 10, 20 ou 30 jogos pelo comprador.
- O clube do computador desconta as parcelas em 8% ao ano e conta o bônus pela metade. A contraproposta muda só o valor.
- Sem caixa no vencimento, a parcela fica devida, e o clube não compra até pagar.

Números: escolha de Claude, sem revisão da dona do projeto.

## Multa rescisória

Atleta de clube do computador tem multa: quatro anos de salário, e nunca menos que três vezes a régua do próprio clube. Quem paga à vista, sem parte de revenda, leva sem negociação de preço. A porta fechada continua valendo: quem ofendeu o clube não é ouvido nem para pagar a multa. O limite de elenco do vendedor continua valendo, e o atleta ainda acerta salário, luvas e comissão. Atleta de clube de pessoa não tem multa: ninguém o leva sem o sim dela.

Números: escolha de Claude, sem revisão da dona do projeto.

## Disputa pelo atleta e compras do computador

Cada outro clube que procurou o atleta nos últimos 60 dias sobe o salário pedido em 5% (até 15%) e as luvas em um mês de salário (até 3). O clube grande também paga mais, e a conversa diz quando há disputa.

Quando o computador compra de um clube de pessoa, oferece em três parcelas se o preço passa de 40% do caixa dele, e promete 10% de bônus aos 20 jogos por atleta com menos de 22 anos. Parcelado, o valor nominal sobe para valer o mesmo que à vista.

## Atleta livre fora da janela

Quem já estava sem contrato quando a última janela do país fechou pode assinar depois dela. A regra real é o art. 6.3.b do regulamento de transferências da Fifa (contrato encerrado antes do fim do período de inscrição), e a CBF aplica o mesmo: [ESPN, 2024](https://www.espn.com.br/futebol/mercado-da-bola/artigo/_/id/14123197/clubes-podem-contratar-mesmo-apos-fim-da-janela-entenda-regra-cbf-negocios-de-ultima-hora), [FIFA RSTP, julho de 2025](https://jusmundi.com/en/document/rule/en-fifa-federation-internationale-de-football-association-regulations-on-the-status-and-transfer-of-players-2025-fifa-rstp-2025-tuesday-1st-july-2025).

- Vale para quem joga e para a IA. A IA só usa a exceção quando o profissional está abaixo de 20 atletas.
- Quem perde o contrato depois do fechamento espera a janela seguinte. Dispensado na temporada continua esperando a virada, como antes.
- O prazo de inscrição de cada campeonato continua valendo: quem chega tarde treina e joga o que ainda aceita inscrição.
- Empréstimo e compra continuam só com a janela aberta. Pré-contrato e subida da base não mudaram.
- Não tratado: rescisão por justa causa e reposição por licença de atleta (arts. 6.3.a, c e d).

# Parte do passe, revenda e clube formador

## Como é na vida real

- **Percentual da próxima venda.** Quem vende pode ficar com uma parte (em geral de 10% a 25%) do valor que o comprador receber quando revender. É contrato entre os dois clubes, sem número fixado por regra. Há também a versão sobre o lucro da revenda (abaixo).
- **Terceiros não podem.** A FIFA proíbe vender parte dos direitos econômicos a empresários ou fundos (art. 18ter do regulamento de transferências): só clubes dividem o passe.
- **Solidariedade entre países (FIFA).** Até 5% do valor, aos clubes que registraram o atleta dos 12 aos 23 anos: 0,25% por ano até os 15 e 0,5% por ano depois.
- **Solidariedade no Brasil (Lei Geral do Esporte, 14.597/2023, art. 102).** Até 6% de uma transferência nacional: 0,5% por ano aos 12 e 13, 1% dos 14 aos 17 e 0,5% aos 18 e 19.
- **Fora do jogo.** Desde 1º/01/2027 a FIFA manda dar 5% ao próprio atleta em certas transferências internacionais; não está aqui.

Fontes: textos de apoio sobre o [mecanismo de solidariedade](https://marcellobenevides.com/mecanismo-de-solidariedade-fifa), a [Lei Geral do Esporte](https://tjdpr.org.br/wp-content/uploads/2023/06/Lei-14.597-de-14-de-junho-de-2023-Lei-Geral-do-Esporte.pdf), a [cláusula de revenda](https://www.sportingchanceblog.com/2026/03/17/what-is-a-sell-on-clause-in-football/) e as [regras de 2027](https://www.guzeloglu.legal/en/news-insights/fifa-transfer-rules-2027-the-5-player-share-the-new-cost-of-breach-and-what-they-mean-for-turkiye-4626.html). Não foi possível abrir o regulamento da FIFA nem o site do Planalto.

## No jogo

- Comprador ou vendedor põe de 0% a 50% na proposta ou na contraproposta. A parte fica registrada e é paga sozinha na primeira venda que o comprador fizer. Sair de graça ou acabar o contrato a extingue. Empréstimo não conta.
- O clube do computador compara a proposta como se fosse toda à vista: preço × (1 + chance de revenda pela idade × percentual). A chance: 0,4 até 21 anos, 0,25 até 24, 0,15 até 27, 0,06 até 30 e 0,02 depois.
- Por atleta de até 23 anos, o clube do computador oferece 10% ou 20% em metade das propostas; os perfis formador, vendedor, endividado e em reconstrução pedem 20% na contraproposta.
- A solidariedade sai do valor que o vendedor recebe e conta o clube em que o atleta estava em 1º de julho de cada idade, só do início do mundo em diante. Vendedor e comprador não pagam a si mesmos.
- A chance de revenda e os percentuais do computador são escolha nossa, sem fonte de fora.
- **Ajuste pela medida de três temporadas** (mundo padrão, semente 7, partidas resumidas, 2027 a 2029). Saíram de 2.005 a 2.201 vendas por ano, cerca de 8% delas com percentual (média de 15%), e de 80 a 116 fatias avulsas. Dos acordos de 2027, depois de dois anos e meio, só 6% a 15% tinham virado revenda; entre os já decididos (revenda ou atleta que saiu livre), cerca de um quarto a metade virou revenda. Quem comprava fatia pagava pela chance antiga (0,55 aos 21 a 24 anos) e tinha recebido um quarto do que pagou. Por isso a chance caiu para mais ou menos a metade. Muitos contratos ainda corriam no fim da medida, então a taxa final continua incerta. Nenhum clube terminou no vermelho em nenhum perfil. A medida não incluía a formação de antes do jogo: nela a solidariedade somou cerca de 0,03% das vendas, e com a formação real ela cresce.

## Fatias do passe sem o atleta sair

### Como é na vida real
No Brasil o clube vende uma fatia dos direitos econômicos sem mexer no contrato do atleta (pode ficar com 60% e outro com 40%), e a parte guardada numa venda pode incidir sobre o valor todo ou só sobre a mais-valia. A FIFA proíbe que empresário ou fundo tenha parte (RSTP, art. 18ter): só clube. Fontes: [Bahia e venda futura](https://www.ecbahia.com/mercado/bahia-estrategia-olho-venda-futura/), [percentagem do passe](https://maisfutebol.iol.pt/a-lei-da-bola/opiniao/percentagem-do-passe-um-conceito-que-nao-existe), [Fluminense e Riquelme](https://jornalopiniao.net/veja-quanto-o-fluminense-recebera-pela-venda-de-riquelme-ao-bragantino).

### No jogo
Os números abaixo são escolha de Claude e mudam em `backend/src/app/world/stakes.ts` e `market-rules.ts`.
- Na venda, a cláusula pode ser sobre o valor todo ou só sobre o lucro (o que passar do preço pago agora). A de lucro vale metade no preço.
- Até três clubes do computador fazem oferta pela fatia, cada um com o seu preço (cerca de 86% a 97% do que ela vale), e a tela diz o perfil do clube e se é do mesmo país.
- Com a janela aberta, o dono vende 10%, 20% ou 30% a um clube do computador, recompra, e um clube compra fatia ou devolve a que tem. Até 30 anos de idade, no máximo 90% fora (na vida real não há teto para a parte econômica; os 90% deixam o dono com algo), um negócio por atleta por temporada.
- Comprar custa mais do que vender rende, então ir e voltar não dá lucro.
- Clube do computador apertado ou formador vende fatia sozinho de vez em quando.
- Entre dois clubes de pessoas a fatia é uma proposta: um oferece ou pede por um preço entre metade e o dobro do que ela vale, o outro aceita ou recusa, e o dinheiro só anda no aceite. A proposta fica pendente até ele responder ou a janela fechar.

### Medida (mundo real, semente 7, até 01/08/2027)
| | antes | com fatias |
|---|---|---|
| Vendas entre clubes | 1.787 | 1.797 |
| Mediana (milhões) | 1,74 | 1,76 |
| Total gasto (bilhões) | 6,76 | 6,78 |
| Cláusulas de revenda | 163 | 246 (85 de fatia avulsa) |

O clube do computador vende fatia, mas no primeiro ano não recomprou nenhuma.

## Quem escala e quem se formou

- Quem escala é o clube do contrato (direitos federativos, que não se dividem). A fatia (direitos econômicos) só reparte dinheiro, qualquer que seja o tamanho. Fonte: [IBDD](https://ibdd.com.br/direitos-federativos-e-direitos-economicos-a-realidade-pos-extincao-do-passe/).
- A formação de antes do começo do mundo vem da carreira já gravada dos atletas reais (`real-careers.json`, Wikipédia e Wikidata): só anos conhecidos e clubes que estão no jogo. A ficha do atleta diz de onde veio. Dos 1.111 adultos dos 40 clubes, 517 têm algum clube dos 12 aos 19 anos; quase nenhum tem os anos antes dos 16.
