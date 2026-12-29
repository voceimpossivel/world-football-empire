# Progresso

Atualizado em 29/12/2026. Uma etapa só é concluída pelos nove critérios da seção 46.

**Concluídas: 0 de 60. Em andamento: 01 a 10, 15 a 22, 25, 26, 31, 32, 36, 38, 39, 41, 43 e 47.** O que falta em cada uma está abaixo.

| Primeira missão (seção 50) | Estado |
|---|---|
| 1 a 4. Ambiente, ferramentas, Unreal, limitações | feito; falta o modelo da placa, RAM e disco do PC Windows |
| 5 a 7. Arquitetura, comunicação, autoridade | definidas; autoridade e ordem de comandos testadas por HTTP local, não em rede real |
| 8. Dados essenciais | modelo criado e testado no PostgreSQL 16 |
| 9. Plano da fatia | em ROADMAP |
| 10. Etapa 01 | iniciada |

## Etapa 01

- [x] Módulos, dependências e eventos em contrato verificado por teste
- [x] Limites entre módulos no código e no banco
- [x] Núcleo de simulação com tempo fixo e replay
- [x] Primeira medição de custo por tick e tamanho de snapshot
- [x] Contrato de API versionado (`docs/api/v1.json`) e política de erros
- [x] Integração contínua no GitHub, em Linux e Windows
- [x] Hash de referência conferido no Windows (MSVC), idêntico ao do Linux
- [ ] Revisão do dono do projeto

## Etapa 02

- [x] Entrada por provedor OpenID Connect, com assinatura, emissor, público, validade e uso único conferidos
- [x] Sessões com expiração, lista de aparelhos e revogação imediata
- [x] Perfil com apelido único
- [x] Presença visível entre administradores do mesmo clube
- [x] Exportar e apagar a conta
- [x] Limite de tentativas, em memória, para um processo
- [x] Provedor escolhido: Supabase Auth, projeto criado em São Paulo no plano gratuito
- [ ] Login de ponta a ponta com o provedor real; as chaves públicas dele ainda não foram conferidas
- [x] Tela de entrada, criação de conta e recuperação de senha (testadas com provedor local, não com o Supabase real)
- [ ] Ambiente publicado com HTTPS

## Mundo e gestão no servidor

Cada linha tem código e testes em `backend/`. **Nenhuma cumpre os nove critérios:** em todas faltam pelo menos a tela integrada e o uso por pessoas com login real.

| Etapa | Existe | Falta |
|---|---|---|
| 03 Banco de dados | modelo do mundo, chaves por universo, regras no banco, migrações conferidas | tabelas de funcionários, infraestrutura, torcida, imprensa e outras, que nascem com suas etapas |
| 04 Persistência | eventos com efeito único, cópia e restauração conferidas, queda do banco e do servidor, retomada da partida ao vivo, universo vivido exportado e importado | cópia automática e recuperação para um instante, no ambiente publicado |
| 05 Universo geográfico | gerador por semente: confederações, países, ligas e divisões; acesso e descenso | copas e torneios entre países no gerador; federações como instituição |
| 06 Clubes | identidade, reputação, perfil, estádio, três equipes, finanças e cargos | departamentos, estrutura do clube e outras categorias |
| 07 Jogadores | 10.752 no padrão: atributos, contratos e histórico | personalidade; rota para renovar contrato, promover e dispensar |
| 08 Competições | ligas, copas, desempates, calendário com no máximo um jogo por equipe por dia | copas criadas pelo gerador; elegibilidade além de idade e gênero; suspensão por cartão |
| 09 Mundo persistente | relógio de um dia por vez que resiste a quedas em qualquer fase; um ano jogado com o motor real em universo pequeno | o servidor avançar o mundo sozinho; ritmo do mundo; anos do universo padrão com o motor real |
| 10 Interface principal | telas em React em `web/` (ver Etapa 10) | login real, uso por pessoas, painéis configuráveis |
| 31 Gestão profissional | escalação, ordens, treino e elenco por papel | decisões de contrato e elenco pela pessoa |
| 32 Estrutura de base | sub-20 e sub-17 com ligas, promoção na virada, nova geração, proteção de menores | categorias mais novas, captação, decisões da pessoa |
| 36 Desenvolvimento | evolução semanal, perfil oculto, treino, condição, estimativas por clube | efeito de treinadores, estrutura e motivação; anos com o motor real |
| 38 Medicina | lesões por carga, previsão, reincidência, falta de atletas | departamento médico, prevenção e tratamento; taxas com base em estudo |
| 39 Finanças | razão, receitas, despesas, dívida, fechamento mensal e extrato | **defeito conhecido:** clubes grandes acumulam atraso sem fim; orçamento e planejamento |
| 41 IA dos clubes | escalação, renovações, promoções, mercado por perfil | treino, estrutura e planos de longo prazo; efeito medido por anos |
| 43 Mercado global | compra e venda definitivas, janelas, contrapropostas, sigilo | empréstimo, cláusulas, agentes e parcelas (parte é etapa 44) |
| 47 Clubes cooperativos | cinco papéis, convite com aceite, transferência do clube, auditoria | tarefas e avisos entre administradores; teste com pessoas |

Rotas em `docs/api/v1.json`; regras em DATABASE, ECONOMY, YOUTH_ACADEMY e SECURITY.

## Etapa 10

Começou antes das etapas 05 a 09 porque só depende da 02. Usa apenas dados que a API já entrega.

- [x] Design system: tema claro e escuro, alto contraste, texto de 90% a 200%, componentes de formulário, tabela, aviso e diálogo
- [x] Navegação por endereço, menu, busca de telas e atalhos; tudo utilizável só com o teclado
- [x] Português, inglês e espanhol, com o idioma gravado na conta
- [x] Conta ligada à API: apelido, aparelhos, exportação e exclusão
- [x] Clube: cargos e presença de quem administra
- [x] Resumo das equipes na visão geral: atletas, condição média, contratos acabando e situação da escalação
- [x] Escolher, assumir e deixar um clube do universo oficial
- [x] Elenco com busca, filtro e ordenação; ficha do atleta com atributos e potencial em faixa
- [x] Escalação, reservas e ordens iniciais, com conflito de versão e motivo da recusa em cada vaga
- [x] Plano de treino da próxima semana e condição física
- [x] Jogos por mês, súmula com lances e números, competições e classificação; partida sem placar aparece como sem placar
- [x] Partida ao vivo: placar, minuto e lances pela transmissão do servidor, com retomada depois de queda
- [x] Ordens durante a partida: formação, defesa, largura, intensidade e substituição, para quem tem o cargo
- [x] Finanças pelo razão do clube, com o caixa ao longo do tempo
- [x] Gráfico de evolução de cada atributo do atleta
- [x] Cargos e convites, mercado de transferências e lesões na interface
- [x] Notícias do clube e do mundo; situação financeira, aviso de atraso e plano de recuperação
- [x] Aviso de partida em qualquer tela, no título da aba e, a pedido, pelo navegador
- [x] `scripts/play.sh`: abre banco, servidor, um mundo pequeno e a interface com um comando
- [x] Partida do calendário ao vivo, com hora marcada, quando o universo tem ritmo; sem ritmo, o dia passa de uma vez
- [x] Renovação, dispensa, mudança de equipe, atletas sem clube e prévia da próxima temporada
- [x] Copas em chave, campeões, edições anteriores e títulos do clube
- [x] Comparação de dois atletas do elenco lado a lado
- [ ] Comparação com atletas de outros clubes, painéis configuráveis e visões por cargo
- [ ] Controle de jogo, paletas para daltonismo, controles remapeáveis e legendas (seção 34)
- [ ] Teste com leitor de tela por uma pessoa e revisão dos textos em inglês e espanhol por nativos

## Futebol sem gráficos (marco F2, etapas 15 a 22, 25 e 26)

- [x] Domínio, condução, passe, finalização, desarme, cabeceio e goleiro
- [x] Gols, traves, saída de bola, lateral, escanteio, tiro de meta, impedimento, faltas, pênalti e cartões
- [x] Decisão individual por valor estimado, com erro que depende de atributos, pressão e cansaço
- [x] Partida de 90 minutos com placar, súmula e estatísticas por atleta
- [x] Elenco melhor vence mais; tática muda posição e cansaço
- [x] Faltas, cartões, distância e tempo de bola em jogo perto do observado no futebol real
- [ ] Saída de bola que renda contra o jogo direto, impedimentos na frequência real, passes mais certos, mais cabeceio
- [ ] Encerrar a partida quando um time fica com menos de 7 jogadores
- [x] Efeito medido de cada atributo isolado
- [ ] Peso para os atributos que ainda decidem pouco (ver MATCH_ENGINE)
- [ ] Vantagem de mandante visível
- [ ] Acréscimos, lei da vantagem, lesão como lance, treinador de IA, posições por atleta
- [x] Depurador 2D interno (`wfe_view`)
- [ ] Lote de milhares de partidas

## Código antecipado de etapas futuras

Existe para testar a arquitetura e **não conta como etapa feita**: servidor de partida, ordens e reconexão (28 a 30, ver fase B), regras econômicas (45), sem inflação.

## Consolidação técnica (fases A a G)

Matriz e plano em [auditoria técnica](WORLD_FOOTBALL_EMPIRE_TECHNICAL_AUDIT.md).

- [x] Fase A: hash do estado inteiro, trilha, primeira divergência, travas numéricas, versões
- [x] Fase B: checkpoint, retomada, dono único, rollback, política de ausência, transmissão ao vivo com reconexão
- [x] Fase E: soma das migrações, versão por universo, exportação e importação conferidas
- [ ] Fase G: feitos métricas, alertas em log, verificador de integridade e reforços de segurança; papel de operador, rotas e tela de operação (`/operations`, no menu de quem é operador)
- [ ] Fase C: feitos navegação, permissões, trechos de lance e arquivo de motores; faltam câmeras (cliente 3D) e tela
- [ ] Fase D: laboratório e linha de base prontos; capacidade só com o motor completo e rede real
- [ ] Fase F: pronto o medidor de equilíbrio; pronta a auditoria das decisões com a bola (ver MATCH_ENGINE); dez temporadas medidas em universo pequeno com placar do motor de teste; faltam temporadas longas com o motor real e as decisões de treinador e dirigentes

## Registro

- 29/12/2026: contratos, copas, histórico e partidas do mundo ao vivo na interface; corrigidos os 15 defeitos da revisão independente.
- 29/12/2026: notícias e situação financeira na interface.
- 29/12/2026: tabelas no celular deixaram de partir nomes ao meio, avisam que há colunas ao lado e rolam pelo teclado.
- 29/12/2026: `scripts/play.sh` abre o jogo na máquina da pessoa.
- 29/12/2026: mercado, cargos e lesões na interface (etapa 10).
- 29/12/2026: telas de gestão do clube (etapa 10) sobre as rotas do mundo.
- 29/12/2026: interface de gestão iniciada (etapa 10), ligada a contas, sessões e presença.
- 29/12/2026: tela de operação na interface: alertas, servidor, investigação de partida e registro de ações.
- 29/12/2026: mundo no servidor (migrações 0006 a 0018): universo gerado, competições, relógio, evolução, lesões, economia, virada, mercado, cargos por convite e exportação de universo vivido.
- 29/12/2026: futebol no motor (regras 2): partidas inteiras com placar que nasce da bola cruzando a linha.
- 29/12/2026: transmissão da partida ao vivo e medida com espectadores.
- 29/12/2026: revisão independente das fases B a G e correção dos defeitos achados (ver SECURITY).
- 29/12/2026: fase F, medidor de equilíbrio.
- 29/12/2026: fase D, linha de base do laboratório de carga.
- 29/12/2026: fase C (replay com navegação e permissões, sem câmeras).
- 29/12/2026: fases E (longevidade) e G (operação e segurança, sem painel).
- 29/12/2026: fase B (continuidade das partidas) e servidor de partida com relógio real.
- 29/12/2026: etapas 03 e 04: integridade do banco, cópia, restauração e testes de queda.
- 29/12/2026: auditoria técnica e fase A (determinismo).
- 29/12/2026: integração contínua ativa; contas, sessões e presença implementadas no backend.
- 29/12/2026: contrato de API v1, catálogo de erros e servidor HTTP.
- 29/12/2026: ambiente analisado, arquitetura definida, núcleo, backend e banco iniciados, 12 documentos criados.
