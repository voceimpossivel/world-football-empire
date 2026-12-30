# Testes

`./scripts/check.sh` roda tudo com um PostgreSQL temporário. `./scripts/determinism.sh` compila o núcleo de várias formas: as seguras devem reproduzir a referência, as inseguras devem ser recusadas. `./scripts/dev-test.sh test/<arquivo>.test.ts [padrão]` roda só um arquivo do backend, com o núcleo já compilado em `build-clang++`. `check.sh servidor` ou `check.sh interface` roda só essa parte; o GitHub roda as duas em paralelo.

## Resultado em 30/12/2026

| Conjunto | Resultado |
|---|---|
| Núcleo C++, g++ 13 e clang 18 | 3.956 de 3.956 verificações em cada |
| Variantes sem otimização, com `-O3` e AVX2, e com AddressSanitizer e UBSan | reproduzem a referência; em ARM os sanitizers jogam só as partidas de referência curtas e os lances montados (`--brief`), porque o conjunto inteiro passa de 13 minutos |
| Variantes com `-ffast-math` ou soma fundida | recusadas |
| Verificação de tipos | sem erros |
| Núcleo no Windows x64, MSVC (GitHub Actions, no commit `59c56e3`, antes da quinta calibração) | mesma referência |
| Núcleo em Linux ARM64, g++ e clang++ (GitHub Actions, no commit `59c56e3`, antes da quinta calibração) | reproduz a referência; variantes inseguras recusadas |
| Backend com PostgreSQL 16 | 381 testes: 380 passam e 1 se pula sozinho, porque só vale para um motor sem gols |
| Interface, unidade | 63 de 63 testes |
| Interface no Chromium, com API e PostgreSQL reais | 47 testes, todos rodados no GitHub Actions |

### Motor de mentira

`backend/test/fake-engine.mjs` responde o protocolo do motor com um placar tirado da semente. **É só para testes e não é futebol:** serve para um ano de mundo caber em segundos. Testes de temporada, mercado e exportação o usam por `backend/test/world-support.ts`, que também compara a história de dois universos por nomes, sem ids. Nenhum número de futebol pode sair dele. Os testes de partida usam o motor real.

### Percurso da primeira fatia

`backend/test/vertical-slice.test.ts` joga a fatia da seção 49 só pela API e pelos processos reais, com o motor C++: três pessoas, dois clubes, treino, escalação, partida ao vivo com ordens dos dois lados, base em replay, e tudo igual depois de matar o servidor. Limites: a partida profissional tem dois tempos de 60 s, o ritmo é de um dia a cada 5 s, os dias sem jogo andam pelo comando de operador e o universo tem 4 clubes.

## O que é coberto

- Bola contra soluções analíticas: alcance no vácuo, altura do quique, distância de rolamento, simetria do efeito.
- Determinismo, ordem de chegada irrelevante, comando ao vivo igual a comando em lote.
- Quatro partidas de referência: 90 minutos com 300 ordens, 90 minutos com atributos variados, sub-13 em campo molhado e curta em sintético.
- **Lances montados:** gol, bola sobre a linha, gol contra (inclusive o goleiro que não empurra para dentro a bola que ia para fora), traves, lateral, escanteio, tiro de meta, impedimento (e quando não é), falta, pênalti, último homem, segundo amarelo, goleiro expulso, defesa, recuo, toque duplo, distância da barreira e troca só com bola parada.
- **Partidas inteiras:** em todo gol a bola estava cruzando a meta; súmula, placar e estatísticas batem; ninguém sai do lugar possível.
- **Estatística:** 48 partidas dentro de faixas largas, sem vantagem de lado; elenco melhor vence mais; linha, largura e intensidade mudam posição e cansaço.
- Um motor desviado de propósito em 1 ulp é localizado no tick e no campo exatos.
- Adulteração de comando, escalação ou súmula; partida de motor antigo não é acusada.
- Comandos simultâneos, repetidos, atrasados, inválidos e sem permissão.
- Contrato duplo em corrida, contabilidade desbalanceada, conclusão dupla de partida, falha de consumidor.
- API v1: contrato publicado, cada código de erro, repetição, tamanho máximo, nenhum detalhe interno na resposta.
- Contas: tokens forjados, vencidos, de outro emissor ou repetidos; primeiro acesso simultâneo; revogação; expiração; reinício do processo real; exclusão conferida em todas as tabelas.
- Toda rota não pública recusa quem não entrou.
- **Queda real:** o teste mata com `SIGKILL` ora o PostgreSQL, ora o servidor, cinco vezes, durante lançamentos e conclusão de partidas. Tudo que foi confirmado continua lá, o que ficou em dúvida é repetido sem duplicar, e cada partida está inteira ou intocada.
- **Partida ao vivo:** o servidor é morto com `SIGKILL` três vezes durante o jogo, com ordens chegando. Cada quadro mostrado é conferido depois contra a partida refeita do zero, e toda ordem confirmada está no registro.
- **Transmissão:** cada quadro recebido por HTTP é igual ao da partida refeita; ninguém vê a prancheta do rival; quem cai retoma sem perder nem repetir lance, com troca de servidor e com rollback; limites, cargo perdido e cliente que não lê.
- **Checkpoint:** retomar de sete pontos em cada partida de referência dá o mesmo hash; cada byte alterado e cada corte é recusado.
- **Replay:** qualquer trecho pelo quadro-chave é igual, byte a byte, ao da partida refeita do começo; cache estragado, registro adulterado, motor antigo, vagas e quem pode ver o quê.
- **Universo gerado:** mesma semente, mesmo mundo; elencos, contratos e finanças coerentes; nomes longe dos reais.
- **Competições:** tabela, descanso, desempates um a um, copa decidida nos pênaltis da partida, ou com jogo extra e sorteio, dois jogos no mesmo dia recusados também em corrida.
- **Relógio do mundo:** um ano com mais de 200 quedas provocadas, em todas as fases, conta a mesma história de um ano sem quedas; dois processos no mesmo dia avançam um só.
- **Ritmo do mundo:** um dia por vez, sem recuperar atraso; dois servidores disputando; universo com defeito não para os outros; história igual com ritmo e por comando; processo do mundo morto e substituído.
- **Partida do calendário ao vivo:** duas pessoas simuladas jogam, o servidor cai no meio e o placar chega ao mundo; partida abandonada é concluída no prazo.
- **Torneios em fases:** os nove regulamentos fecham e têm o número real de clubes e jogos; doze sementes por torneio até o campeão; país, estado, grupo e confederação respeitados em 40 sorteios; ida e volta, melhor campanha e pênaltis; vaga que passa de um torneio a outro no banco; torneio exportado pela metade termina igual em outro banco.
- **Copa:** todo país possível cabe no ano; 96 clubes com todos os confrontos no sorteio; copa inacabada não segura a virada; soma dos prêmios.
- **Imprensa:** um ano de notícias conferido contra os fatos: nenhuma falsa, nenhuma faltando, nada secreto; os três idiomas usam os mesmos parâmetros.
- **Viradas:** dez anos sem jogos mantêm população, idades, contratos e nível saudáveis.
- **Gerações:** vinte viradas de temporada mantêm craques e diferença entre clubes; a calibração antiga não passa.
- **Evolução:** a semana repetida não muda nada; gerações com promessas que falham e estrelas tardias; perfil oculto não sai do módulo.
- **Lesões:** prazos, histórico intocável, substituto na escalação e um clube inteiro lesionado que ainda joga.
- **Cartões e suspensões:** meia temporada com cartões de sobra, conferida jogo a jogo por uma conta feita só com a súmula; série de amarelos que zera na fase do regulamento, dois amarelos que viram vermelho, terceiro amarelo com vermelho no mesmo jogo, e o banco que recusa escalar suspenso. Os cartões do teste vêm do motor de mentira.
- **Moral, vídeo e campo neutro** (`test/morale.test.ts`): a conta da moral sozinha; cinco meses de mundo com a moral congelada em toda escalação, sem inflar; árbitro de vídeo e campo neutro fase a fase em cada regulamento.
- **Comissão técnica** (`test/crew.test.ts`): contratação e saída, candidatos estáveis no mês, e dois mundos iguais, um com comissão.
- **Estatísticas do atleta** (`test/player-stats.test.ts`): conta da nota, soma dos gols igual ao placar com o motor real, a migração refazendo o mesmo pela súmula, e temporada, tabela da equipe e minutos concordando.
- **Dia a dia do elenco** (`test/squad-life.test.ts`): as regras puras de papel, conversa, carga, risco e adaptação; permissões, prazos e limite semanal sob concorrência; a soma das partes igual à moral; a conta do banco igual à do modelo; exportação e importação. `bench/squad-lab.ts` mede condição, rodízio, lesões e moral com o motor real.
- **Inscrição** (`test/registration.test.ts`): meio ano de mundo com um atleta trocado de clube entre clubes da mesma copa; ele joga a liga pelo clube novo e não joga a copa. O prazo é conferido na véspera e no dia.
- **Economia:** repetição sem efeito, folha conferida contrato a contrato, caixa que acaba, atraso e recuperação; acordo aberto, rompido, refeito sem desconto e quitado; cinquenta anos de reputação sem inflar nem achatar.
- **Mercado:** soma zero, sigilo, clube de pessoa que não responde sozinho, transferência pela metade recusada pelo banco, e duas pessoas combinadas que não conseguem passar dinheiro nem atletas.
- **Contratos da pessoa:** renovar, dispensar, mover, disputar um livre, e a prévia igual ao que a virada faz.
- **Cargos e gestão:** matriz de permissões, convites, corridas, versão da escalação e cargo perdido durante a gravação.
- **Equilíbrio:** mundo pequeno com números conhecidos; o equilibrado não dispara alarme e cada desequilíbrio dispara o seu.
- Dois processos disputando a mesma partida, rollback, ausência com relógio controlado e supervisor em tempo acelerado.
- **Cópia e restauração:** com gravações em andamento, cópia corrompida, destino ocupado, divergência e falha no meio.
- **Exportação:** um universo que viveu um ano é importado com outros ids e segue com a mesma história. Exportar, importar em outro banco e no mesmo, e conferir linha a linha; pasta adulterada, outro esquema e versão desconhecida são recusados sem deixar nada.
- **Versão do universo:** passo automático, passo com aprovação e falha no meio.
- **Migrações:** arquivo alterado ou sumido depois de aplicado e banco mais novo que o código são recusados.
- **Integridade:** cada adulteração feita com os gatilhos desligados é achada pela sua verificação, e só por ela.
- **Operação e segurança:** métricas, prontidão, alertas no limiar, token reescrito, cargo perdido, inundação de pedidos e cliente lento.
- Elegibilidade por idade, gênero, categoria e universo; travas da partida encerrada.
- Interface, em navegador real: entrada, conta, aparelhos, presença, queda do servidor e uso só com teclado, conferindo o que ficou no banco. O provedor de login é local, com assinatura verdadeira.
- Interface com um universo gerado que anda dia a dia: assumir e deixar clube, elenco, escalação, treino, jogos, súmula, classificação e caixa, comparados com o banco. O placar nesses testes vem do motor falso do backend.
- Base na interface: filtro por degrau, subida de equipe conferida no banco, ficha de desenvolvimento e o que o coordenador da base não pode fazer.
- Mercado e cargos na interface, com duas pessoas em navegadores separados: proposta, contraproposta, aceite, recusa do atleta, salário escondido do vendedor, convite, retirada de cargo e troca de proprietário. Contrato, caixa e cargos são conferidos no banco.
- Uma temporada inteira passada, com aposentados, campeão e mercado fechado: todas as telas do clube nos três idiomas, sem violação do axe-core, chave crua ou código sem tradução.
- Situação financeira do clube com meses fechados pelas regras de verdade: contas em dia, atraso com data do acordo e acordo que impede comprar. Notícias do clube e do mundo nos três idiomas.
- A verificação de acessibilidade passa também por notícias e operação, e falha se uma tabela partir palavras ao meio ou se só rolar com o mouse.
- Dia de jogo com o motor C++: a escalação, a formação e as ordens salvas na tela são as que entraram em campo; placar, lances e tabela conferidos.
- Contratos e atletas sem clube na interface: recusa com motivo, renovação, multa, mudança de equipe e contratação, conferidos no banco.
- Mundo com ritmo: prazo da escalação, hora marcada, partida do calendário ao vivo pelo motor C++ e resultado oficial, sem recarregar a tela. Os tempos do jogo são encurtados no teste.
- Uma temporada inteira com copa: fase alcançada, chave, campeão, edição anterior e títulos do clube.
- Defeitos da revisão independente: resposta de um intermediário no meio da transmissão, rede muda ao sair, duas contas no mesmo navegador, mudança durante o salvamento, plano alterado por outra pessoa e texto ampliado no celular.
- `scripts/play.sh local`, do banco vazio a um dia que passa, com o ritmo ligado e parado, fechamento e reabertura. O modo com o Supabase só foi aberto até a tela de entrada, e o passo a passo do Windows não foi executado em um Windows.
- Acessibilidade automática (axe-core) em todas as telas, nos dois temas, com e sem alto contraste, nos três idiomas, a 320 px e com texto a 200%. Ferramenta automática não substitui teste com pessoas.
- Partida em 3D: leitura e interpolação dos quadros, relógio ao vivo, pedidos da repetição, uniformes que não se confundem e o arquivo do jogador (unidade); ao vivo e repetição com o motor de verdade em navegador, pela imagem que aparece, e o aviso em aparelho sem WebGL. A nuvem não tem placa de vídeo: **fluidez em PC e celular reais não foi medida**.
- Regras de módulos e banco. Foi introduzida uma importação proibida de propósito e o teste falhou, como devia.

## O que não é coberto

Unreal, telas, backend no Windows, provedor de login real, rede real, muitos anos do universo padrão com o motor real, perda de disco ou de energia, segurança por terceiros e realismo do futebol além das faixas largas de `MATCH_ENGINE.md`.

## Hash de referência

`sim-core/tests/reference.txt` só muda junto com `kRulesVersion` ou `kStateFormat` e é regerado por `wfe_tests --print-reference`. Mudança inesperada é defeito: nunca regere para fazer o teste passar.
