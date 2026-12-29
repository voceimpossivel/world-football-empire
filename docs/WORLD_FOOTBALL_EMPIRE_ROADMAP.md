# Roadmap

## Escala, sem enfeite

As 60 etapas descrevem um produto de grande estúdio. O caminho é provar cedo o que pode inviabilizar o jogo e só depois ampliar. Prazos não são prometidos aqui: não há base medida para eles ainda.

## Primeira fatia vertical

A fatia (seção 49) atravessa as etapas 01 a 40 com uma versão fina de cada uma. A ordem oficial é mantida; cada etapa ganha um "corte da fatia" e é completada depois. Uma etapa só é marcada concluída com o escopo inteiro.

| Marco | Entrega demonstrável | Etapas (corte fino) | Precisa de Unreal |
|---|---|---|---|
| **F0 Fundação** | contratos, dados, núcleo com replay | 01, parte de 03 e 04 | não |
| **F1 Clube vivo** | entrar, clube humano e clube de IA, três elencos, avançar o dia, dados que sobrevivem a reinício | 02 a 09 | não |
| **F2 Futebol sem gráficos** | 11 contra 11 com passe, drible, chute, goleiro, regras básicas e IA; placar emerge da física; depurador 2D só para a equipe | 15 a 22, 25, 26 | não |
| **F3 Cliente 3D** | estádio, 22 jogadores animados, câmera de TV e tática, assistindo a uma partida do F2 | 11 a 14 | **sim** |
| **F4 Treinador** | interface de gestão, editor de formação, trocas e ajustes ao vivo que mudam o jogo | 10, 23, 31 | sim |
| **F5 Base** | sub-20 e sub-17 assistíveis em 3D, treino básico, evolução | 32 a 36 | sim |
| **F6 Dois humanos** | partida online entre dois usuários, reconexão, replay oficial | 28 a 30 | sim |

F2 vem antes do 3D porque é o maior risco: se o futebol não convencer em números e no depurador, gráficos não salvam. O depurador é ferramenta interna e **não substitui** o cliente 3D.

### Aceite da fatia

Uma pessoa nova cria a conta, escala, treina, joga uma partida profissional e assiste a uma sub-17 em 3D, muda a tática e percebe a diferença, fecha tudo, volta e encontra resultado, histórico e evolução. Dois usuários reais jogam entre si. O replay de cada partida confere.

## Riscos principais

| Risco | Como reduzir |
|---|---|
| Animação de futebol: Motion Matching depende de captura de movimento, e chute, cabeceio e goleiro são específicos | orçar biblioteca ou captura antes do F3; começar com locomoção genérica licenciada |
| Simulação pouco crível | faixas estatísticas reais e lotes de milhares de partidas desde o F2 |
| Escopo | nada entra na fatia sem servir ao aceite acima |
| Hardware do cliente 3D ainda não confirmado | verificar antes do F3 |
| Direitos sobre nomes e escudos reais | conteúdo fictício e origem gravada por clube |

## Próximo passo

No futebol (F2): dar efeito medido a cada atributo, aproximar faltas, escanteios e impedimentos do real, e o depurador 2D interno.

Revisão deste desenho pelo dono do projeto e escolha do provedor de login. Em paralelo, etapas 03 e 04: completar as validações do banco, cópias de segurança e testes de queda.
