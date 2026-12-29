# Testes

`./scripts/check.sh` roda tudo com um PostgreSQL temporário. `./scripts/determinism.sh` compila o núcleo de várias formas: as seguras devem reproduzir a referência, as inseguras devem ser recusadas. Com `servidor` ou `interface`, roda só essa parte; o GitHub roda as duas em paralelo.

## Resultado em 29/12/2026 

| Conjunto | Resultado |
|---|---|
| Núcleo C++, g++ 13 e clang 18 | 3.106 de 3.106 verificações em cada |
| Variantes sem otimização, com `-O3` e AVX2, e com AddressSanitizer e UBSan | reproduzem a referência |
| Variantes com `-ffast-math` ou soma fundida | recusadas |
| Verificação de tipos | sem erros |
| Núcleo no Windows x64, MSVC (GitHub Actions) | mesma referência |
| Núcleo em Linux ARM64, g++ e clang++ (GitHub Actions) | reproduz a referência; variantes inseguras recusadas |
| Backend com PostgreSQL 16 | 114 de 114 testes |
| Interface, unidade | 19 de 19 testes |
| Interface no Chromium, com API e PostgreSQL reais | 19 de 19 testes |

## O que é coberto

- Bola contra soluções analíticas: alcance no vácuo, altura do quique, distância de rolamento, simetria do efeito.
- Determinismo, ordem de chegada irrelevante, comando ao vivo igual a comando em lote.
- Quatro partidas de referência: 90 minutos com 300 ordens, 90 minutos com atributos variados, sub-13 em campo molhado e curta em sintético.
- **Lances montados:** gol, bola sobre a linha, gol contra, traves, lateral, escanteio, tiro de meta, impedimento (e quando não é), falta, pênalti, último homem, segundo amarelo, goleiro expulso, defesa, recuo, toque duplo, distância da barreira e troca só com bola parada.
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
- **Equilíbrio:** mundo pequeno com números conhecidos; o equilibrado não dispara alarme e cada desequilíbrio dispara o seu.
- Dois processos disputando a mesma partida, rollback, ausência com relógio controlado e supervisor em tempo acelerado.
- **Cópia e restauração:** com gravações em andamento, cópia corrompida, destino ocupado, divergência e falha no meio.
- **Universo:** exportar, importar em outro banco e no mesmo, e conferir linha a linha; pasta adulterada, outro esquema e versão desconhecida são recusados sem deixar nada. Passo automático, passo com aprovação e falha no meio.
- **Migrações:** arquivo alterado ou sumido depois de aplicado e banco mais novo que o código são recusados.
- **Integridade:** cada adulteração feita com os gatilhos desligados é achada pela sua verificação, e só por ela.
- **Operação e segurança:** métricas, prontidão, alertas no limiar, token reescrito, cargo perdido, inundação de pedidos e cliente lento.
- Elegibilidade por idade, gênero, categoria e universo; travas da partida encerrada.
- Interface, em navegador real: entrada, conta, aparelhos, presença, queda do servidor e uso só com teclado, conferindo o que ficou no banco. O provedor de login é local, com assinatura verdadeira.
- Interface com um universo gerado que anda dia a dia: assumir e deixar clube, elenco, escalação, treino, jogos, súmula, classificação e caixa, comparados com o banco. O placar nesses testes vem do motor falso do backend.
- Mercado e cargos na interface, com duas pessoas em navegadores separados: proposta, contraproposta, aceite, recusa do atleta, salário escondido do vendedor, convite, retirada de cargo e troca de proprietário. Contrato, caixa e cargos são conferidos no banco.
- Uma temporada inteira passada, com aposentados, campeão e mercado fechado: todas as telas do clube nos três idiomas, sem violação do axe-core, chave crua ou código sem tradução.
- `scripts/play.sh local`, do banco vazio a um dia que passa, com fechamento e reabertura. O modo com o Supabase só foi aberto até a tela de entrada, e o passo a passo do Windows não foi executado em um Windows.
- Acessibilidade automática (axe-core) em todas as telas, nos dois temas, com e sem alto contraste, nos três idiomas, a 320 px e com texto a 200%. Ferramenta automática não substitui teste com pessoas.
- Regras de módulos e banco. Foi introduzida uma importação proibida de propósito e o teste falhou, como devia.

## O que não é coberto

Unreal, backend no Windows, provedor de login real, rede real, perda de disco ou de energia, segurança por terceiros e realismo do futebol além das faixas largas de `MATCH_ENGINE.md`.

## Hash de referência

`sim-core/tests/reference.txt` só muda junto com `kRulesVersion` ou `kStateFormat` e é regerado por `wfe_tests --print-reference`. Mudança inesperada é defeito: nunca regere para fazer o teste passar.
