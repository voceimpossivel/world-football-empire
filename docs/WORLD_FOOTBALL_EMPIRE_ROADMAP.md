# Roadmap

## Escala, sem enfeite

As 60 etapas descrevem um produto de grande estúdio. O caminho é provar cedo o que pode inviabilizar o jogo e só depois ampliar. Prazos não são prometidos aqui: não há base medida para eles ainda.

## Primeira fatia vertical

A fatia (seção 49) atravessa as etapas 01 a 40 com uma versão fina de cada uma. A ordem oficial é mantida; cada etapa ganha um "corte da fatia" e é completada depois. Uma etapa só é marcada concluída com o escopo inteiro.

| Marco | Entrega demonstrável | Etapas (corte fino) | Precisa de Unreal | Situação |
|---|---|---|---|---|
| **F0 Fundação** | contratos, dados, núcleo com replay | 01, parte de 03 e 04 | não | em andamento; falta a revisão do dono do projeto |
| **F1 Clube vivo** | entrar, clube humano e clube de IA, três elencos, avançar o dia, dados que sobrevivem a reinício | 02 a 09 | não | em andamento; o servidor faz tudo e avança o dia sozinho; faltam o login real e a tela |
| **F2 Futebol sem gráficos** | 11 contra 11 com passe, drible, chute, goleiro, regras básicas e IA; placar emerge da física; depurador 2D só para a equipe | 15 a 22, 25, 26 | não | em andamento; joga com placar, falta calibrar |
| **F3 Cliente 3D** | estádio, 22 jogadores animados, câmera de TV e tática, assistindo a uma partida do F2 | 11 a 14 | não: primeiro no navegador; a Unreal é evolução futura | em andamento; versão no navegador com estádio, 22 jogadores animados e quatro câmeras |
| **F4 Treinador** | interface de gestão, editor de formação, trocas e ajustes ao vivo que mudam o jogo | 10, 23, 31 | sim | em andamento; há rotas de escalação, ordens, elenco e contratos; interface em outra branch |
| **F5 Base** | sub-20 e sub-17 assistíveis em 3D, treino básico, evolução | 32 a 36 | sim | em andamento; evolução, treino e ligas de base no servidor, sem 3D |
| **F6 Dois humanos** | partida online entre dois usuários, reconexão, replay oficial | 28 a 30 | sim | código antecipado no servidor, inclusive partida do calendário ao vivo; testado sem rede real e sem pessoas |

F2 vem antes do 3D porque é o maior risco: se o futebol não convencer em números e no depurador, gráficos não salvam. O depurador é ferramenta interna e **não substitui** o cliente 3D.

### Aceite da fatia

Uma pessoa nova cria a conta, escala, treina, joga uma partida profissional e assiste a uma sub-17 em 3D, muda a tática e percebe a diferença, fecha tudo, volta e encontra resultado, histórico e evolução. Dois usuários reais jogam entre si. O replay de cada partida confere.

Situação em 29/12/2026, item a item da seção 49:

- **Provado por teste, com o motor real:** clubes de pessoas e da IA, elenco profissional, sub-20, sub-17, partida juvenil em replay, passes, finalizações, física da bola, goleiros, táticas, substituições, elenco, treino, evolução de jovens, resultado que sobrevive à queda do servidor, backend e base para multiplayer.
- **Parcial:** partida profissional ao vivo (testada com 2 minutos de jogo), dribles (há condução, não há finta), histórico, partida online (falta gente, rede e login reais).
- **Existe só no navegador:** estádio e partida em 3D. Nada na Unreal.

## Riscos principais

| Risco | Como reduzir |
|---|---|
| Animação de futebol: Motion Matching depende de captura de movimento, e chute, cabeceio e goleiro são específicos | orçar biblioteca ou captura antes do F3; começar com locomoção genérica licenciada |
| Simulação pouco crível | faixas estatísticas reais e lotes de milhares de partidas desde o F2 |
| Escopo | nada entra na fatia sem servir ao aceite acima |
| Hardware do cliente 3D ainda não confirmado | verificar antes do F3 |
| Direitos sobre nomes reais de clubes e atletas, usados sem licença desde 29/12/2026 por decisão da pessoa | licença ou parecer jurídico antes de publicar; escudos só em domínio público, que ainda são marca registrada e devem sair ou ser licenciados; fotos só de licença livre, com crédito e fora do repositório, mas sem autorização de imagem dos atletas: devem sair ou ser autorizadas; sem uniformes; origem gravada por clube e atleta; o mundo inventado segue pronto como alternativa |

## Próximos passos

1. **Ritmo oficial:** escolher minutos por dia, horários e velocidade, com pessoas jogando.
2. **Mundo com o motor real:** jogar anos do universo padrão e medir futebol, lesões, mercado, dívidas e copa juntos.
3. **Futebol (F2):** aproximar escanteios, impedimentos e passes do real, dar vantagem de mandante e peso aos atributos que ainda não decidem.
4. **Entrada real:** juntar a interface, com telas de contratos, copa, notícias e prazos, testar o login com o Supabase Auth e publicar com HTTPS.

Continua pendente a revisão deste desenho pelo dono do projeto.
