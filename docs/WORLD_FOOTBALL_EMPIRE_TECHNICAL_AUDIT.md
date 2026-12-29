# Auditoria técnica e plano de consolidação

Feita em 29/12/2026 sobre o commit `0806de4`, lendo todo o código e executando toda a suíte (64 verificações do núcleo e 29 testes do backend, todos passando).

**Limite que condiciona o resto:** ainda não existe futebol no motor (passe, chute, gol, IA, colisão), nem cliente 3D, nem servidor de partida ao vivo, nem interface administrativa. Replay de gols, auditoria de IA, economia de 100 temporadas e capacidade real dependem disso.

## Matriz

Estados: **pronto** (implementado e testado), **parcial**, **ausente**.

| Recurso | Estado atual | Lacuna | Risco | Próxima ação |
|---|---|---|---|---|
| **A. Determinismo por tick e sorteio** | pronto: 50 Hz, só `+ - * /` e raiz, SplitMix64, semente no banco | toda regra nova pode quebrar | alto | manter as travas e as referências em cada mudança |
| **A. Hash do estado** | era parcial: só movimento; táticas, trocas, configuração e recusas ficavam fora | **resolvido nesta entrega** | alto | ampliar a lista de estado junto com o futebol |
| **A. Estado canônico** | era ausente | **resolvido**: uma só lista gera hash, bytes e inspeção | médio | leitura de volta, na fase B |
| **A. Primeira divergência** | era ausente: só o hash final | **resolvido**: tick e campo exatos | alto | usar no servidor ao vivo |
| **A. Ambiente numérico** | era parcial: opções no CMake, que a Unreal não usa | **resolvido**: recusa ao compilar e ao executar | alto | módulo Unreal com `FPSemantics` preciso, etapa 11 |
| **A. Outras máquinas** | era parcial: Linux e Windows x64 | **resolvido**: também Linux ARM64 | médio | macOS e consoles só se virarem alvo |
| **A. Versão do motor e das regras** | era parcial: replay não conferia a versão e acusaria partida legítima após atualização | **resolvido** | alto | guardar o executável de cada versão, fase E |
| **B. Checkpoint** | ausente | não há leitura do estado canônico | alto | gravar, restaurar e continuar com o mesmo hash |
| **B. Registro de comandos** | pronto: sequencial, imutável, sem duplicatas | sem hash encadeado do próprio registro | médio | conferir integridade ao recuperar |
| **B. Rollback e recovery** | parcial: refazer do início funciona | recomeça do zero; nenhum teste derruba o processo | alto | recuperar de checkpoint, com teste de queda real |
| **B. Reconexão e ausência** | ausente (regra "não pausa" documentada) | sem servidor ao vivo, WebSocket ou política de ausência | alto | política competitiva e amistosa, depois etapas 28 a 30 |
| **C. Replay reconstruído** | parcial: refaz a partida inteira e confere | sem navegação temporal nem permissões | médio | buscar tick a partir de checkpoint |
| **C. Lances e câmeras** | ausente | não há lances para mostrar nem cliente 3D | médio | esperar etapas 11 a 25 |
| **D. Laboratório de carga** | ausente; só um medidor de uma partida | sem concorrência, rede ou persistência | alto | 1 a 100 partidas agora como linha de base; capacidade só com motor completo |
| **D. Gravação da partida** | parcial | eventos inseridos um a um e a transação do banco fica aberta durante a simulação | alto em escala | medir no laboratório e então gravar em lote |
| **E. Migrações do banco** | parcial: incrementais e repetíveis | conteúdo de migração aplicada não é conferido | médio | soma de verificação por arquivo |
| **E. Backups e exportação de universo** | ausente | nenhuma restauração testada | **crítico** antes de usuários reais | etapa 04, em andamento em outra frente |
| **E. Versão de dados e saves** | parcial: regulamento e motor versionados | universo não tem versão própria | alto | versão por universo e política de atualização |
| **F. Auditoria de IA** | ausente; não existe IA | nada a auditar ainda | médio | registro de decisão nasce junto da primeira IA, etapa 21 |
| **F. Balanceamento** | ausente; só livro contábil | sem mercado, evolução ou calendário | médio | depois das etapas 39 a 45 |
| **G. Autenticação e autorização** | parcial: sessão, cargos e limite testados | provedor real, HTTPS, limite para mais de um processo | alto | escolha do provedor pelo dono do projeto |
| **G. Integridade do resultado** | parcial: comandos, escalação e súmula imutáveis | a linha da partida ainda aceita alteração; o hash não é assinatura | alto | travar partida concluída no banco |
| **G. Auditoria administrativa** | parcial: ações de conta | sem painel nem mudanças de cargo | médio | junto da interface administrativa |
| **G. Observabilidade** | ausente: só saída de erro com `requestId` | sem métricas, alertas ou painel | alto antes de publicar | métricas junto do servidor ao vivo |

## Dependências e incompatibilidades

- Produção: `jose`, `pg` e `zod`. Nada a acrescentar; esta entrega não adicionou nenhuma.
- **Unreal compila com matemática rápida por padrão** em Development, segundo [relato no fórum da Epic](https://forums.unrealengine.com/t/debug-game-development/2668723); a partir da 5.4 o módulo pode pedir precisão. Não verificado por nós. As travas novas recusam essa compilação.
- **ARM funde multiplicação e soma** com mais facilidade que x64. A trava detecta em execução.
- **Hash novo não é comparável com o antigo.** Por isso existe `state_format`: partida antiga responde `wrong_engine`, sem acusação de fraude.

## Plano incremental

| Fase | Pode ser feito já | Espera o quê |
|---|---|---|
| A | entregue; ver TESTING | |
| B | checkpoint, restauração, recuperação após matar o processo, política escrita de ausência | reconexão real: servidor ao vivo (28) |
| C | ir a qualquer tick por checkpoint, permissões de replay | lances: futebol (15 a 25); câmeras: Unreal (11 a 14) |
| D | laboratório de 1 a 100 partidas, como linha de base | números de capacidade: motor completo |
| E | soma das migrações, versão por universo, backup e restauração | volumes de 100 temporadas: mundo simulado (09, 45) |
| F | formato do registro de decisão | IA (21) e economia (39 a 45) |
| G | travar partida concluída, métricas do backend | painel: interface administrativa (10) |

Ordem recomendada: **B (checkpoint e recuperação)**, depois a linha de base de **D**, pois ambas orientam o servidor ao vivo.
