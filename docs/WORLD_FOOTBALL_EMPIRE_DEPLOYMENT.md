# Implantação

**Estado: nada está implantado.** O projeto roda localmente por `scripts/check.sh`. O caminho para publicar o protótipo existe e ainda não foi usado com um túnel de verdade.

## Ambientes planejados

Desenvolvimento → homologação → produção. Mesmo artefato nos três; só a configuração muda.

- **Backend:** um processo Node atrás de proxy HTTPS. Ele inicia sozinho um processo filho para o mundo (`src/app/world/worker.ts`) e o reinicia se cair.
- **Servidor de partida:** executável Linux sem Unreal, um processo por partida.
- **Banco:** PostgreSQL gerenciado, com recuperação para um instante. Precisa da extensão `btree_gist`.
- **Cliente:** compilado no Windows com Unreal; distribuição a definir.

## Publicar o protótipo em uma máquina só

`./scripts/play.sh site` sobe tudo em uma máquina Linux ou no WSL (banco, servidor, mundo e interface) e abre um túnel do Cloudflare. Nenhuma porta da máquina fica aberta: o jogo escuta só em `127.0.0.1` e o túnel cuida do HTTPS. Precisa do que está no README e do `cloudflared`.

| Túnel | Endereço | Partida ao vivo |
|---|---|---|
| sem configurar | sorteado a cada vez | não passa: [o túnel sorteado não aceita SSE](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) |
| com a chave em `tunnel-token`, na pasta dos dados | fixo, configurado no Cloudflare | deve passar; ainda não testado |

**Em um servidor Ubuntu 24.04** (o alvo é a máquina grátis da Oracle, ARM com 2 núcleos e 12 GB), sem túnel: ao criar a máquina, cole em *cloud-init script*:

```bash
#!/bin/bash
curl -fsSL https://raw.githubusercontent.com/voceimpossivel/world-football-empire/main/scripts/server/setup.sh | bash
```

Libere antes as portas 80 e 443 na rede da Oracle. `setup.sh` instala tudo, põe o Caddy na frente com certificado automático e publica em `https://<IP com hífens>.sslip.io`, ou em `WFE_SITE_HOST`. O jogo volta sozinho quando a máquina reinicia. Toda madrugada, às 4h de São Paulo, `update.sh` traz a versão mais nova do main que passou em todos os testes: para o jogo, copia o banco, troca a versão e volta para a anterior se ele não abrir. A cópia fica na mesma máquina e só guarda a última: não substitui as cópias externas descritas abaixo.

- `tunnel-token` é segredo: fica fora do repositório, legível só pelo dono.
- `web/scripts/site.ts` serve a interface com os cabeçalhos abaixo e repassa `/v1/`. Ele confia em `CF-Connecting-IP`, por isso só pode ser alcançado pelo túnel ou por um proxy que reescreva esse cabeçalho, como o Caddy de `setup.sh`.
- O mundo não anda por relógio sozinho. `scripts/play.sh meu-mundo APELIDO` põe o mundo criado pela instalação em "Mundos", com essa pessoa de anfitriã: o dia passa a andar pelo botão das pessoas, com convite e configurações. `scripts/play.sh ritmo N` continua existindo para quem quer relógio num mundo oficial. Com a máquina desligada, nenhum dia é jogado em seguida.
- Peso medido em 30/12/2026: o universo de 871 clubes tem 9.491 jogos na temporada de 2027; o de 1.349 clubes chega a 408 jogos em um dia, perto de 4 minutos de processador só de motor. Cabe no dia de 30 minutos com 2 núcleos, por conta, sem medir na máquina ARM. O banco cresce perto de 4 MB por dia do mundo em janeiro.
- No Supabase gratuito sem servidor de e-mail próprio, a confirmação só chega a endereços da equipe do projeto. Para outras pessoas, falta configurar um.

## Configuração do backend

`npm start` em `backend/` exige `WFE_DATABASE_URL`, `WFE_OIDC_ISSUER`, `WFE_OIDC_AUDIENCE` e `WFE_OIDC_JWKS_URL`; sem elas o processo não sobe. Opcionais: `PORT`, `HOST`, `WFE_TRUST_PROXY`, `WFE_MATCH_RUNNER`, `WFE_METRICS_PORT` (liga `/metrics`, `/healthz` e `/readyz`), `WFE_METRICS_HOST` (padrão `127.0.0.1`; não exponha), `WFE_SERVER_NAME`, `WFE_ENGINE_ARCHIVE` e `WFE_ALERT_WEBHOOK` (para onde enviar os alertas; ver SECURITY).

**Ao mudar `kRulesVersion` ou `kStateFormat`:** o `scripts/play.sh` guarda em `WFE_ENGINE_ARCHIVE` (padrão `motores`, na pasta do jogo) o executável de antes e o de depois de recompilar, como `wfe_match_runner-r<regras>-s<estado>`. Partida aberta ou marcada termina no motor das regras dela. Em servidor que não usa o `play.sh`, copie o anterior antes de publicar: sem ele, essas partidas não fecham e o mundo para, e os replays antigos ficam indisponíveis.

## Criar e avançar um universo

Em `backend/`, com `WFE_DATABASE_URL`:

| Comando | O que faz |
|---|---|
| `node src/app/universe/create.ts --name X --seed N` | aplica as migrações e cria um universo com calendário, com clubes e atletas reais; `--fictional`, `--countries`, `--confederations`, `--divisions` ou `--clubs` criam um mundo inventado; aceita `--kind` (`official`, `custom`, `competitive`); `--ligas todas` ou `--ligas JPN,BEL` põe no mundo real mais ligas que o padrão (`docs/dados-reais/ligas-a-mais.md`) |
| `node src/app/world/pace.ts --universe ID` | mostra o ritmo; `--day-minutes`, `--kickoffs`, `--lineups`, `--speed` e `--starts-at` definem; `--pause` e `--resume` param e retomam |
| `node src/app/world/run.ts --universe ID --days N` | avança o mundo; exige `WFE_MATCH_RUNNER`; `WFE_VERBOSE=1` mostra o tempo de cada dia |
| `node src/app/universe-transfer.ts export\|import` | leva um universo inteiro para outro banco (ver DATABASE) |

**O servidor só anda com universos que têm ritmo.** Exemplo de um dia por hora, com partidas aos 20 e aos 40 minutos, a 8x:

```
node src/app/world/pace.ts --universe 1 --day-minutes 60 --kickoffs 20,40 --speed 8
```

- **O valor do ritmo oficial ainda não foi decidido**, e nenhum universo publicado existe.
- O comando recusa horário em que a partida acabaria depois do dia. Ele não sabe quanto a máquina demora: no universo padrão, uma rodada levou 79 s só para jogar, com 4 núcleos divididos.
- Cada servidor inicia o seu processo do mundo; uma trava no banco deixa um só por universo. O filho abre conexões próprias: duas por núcleo e mais algumas.
- Ele morre junto com o servidor, mesmo no meio de um dia. O próximo continua de onde parou.

Repetir um comando interrompido é seguro: o dia incompleto é refeito com o mesmo resultado. Só o universo `official` permite assumir clubes.

**Vigiar o mundo:**

| Sinal | Quando |
|---|---|
| alerta `world_failing`, crítico | três falhas seguidas no mesmo universo; traz o último erro |
| alerta `world_late`, crítico | cinco minutos além da hora de andar; esperar uma partida ao vivo dentro do prazo não conta |
| métrica `wfe_world_late_seconds` | maior atraso entre os universos com ritmo |

Limiares provisórios. Sem `WFE_ALERT_WEBHOOK`, os alertas só vão para o log, o banco e o painel: ninguém é avisado.

## Cópias de segurança

**No computador que roda o jogo** (`scripts/play.sh`): a cada abertura, antes de o servidor aplicar mudanças no banco, e a cada 24 horas aberto, é feita uma cópia em `copias/`, na pasta dos dados; ficam as 7 mais novas (`WFE_BACKUP_DIR` troca a pasta, e `copias.log` registra as diárias). Para voltar a uma delas, feche o jogo e rode `scripts/play.sh restaurar PASTA`: a restauração é conferida tabela por tabela, o banco de antes fica guardado em `pg/data.antes-…`, e, se algo falhar, nada muda. As cópias ficam **no mesmo disco**: protegem de erro, atualização ruim ou banco corrompido, não de disco perdido. Elas têm os e-mails das contas: não guarde em pasta compartilhada.

**Em um servidor** (`scripts/server/`), nada disso é agendado sozinho. Antes de abrir para muita gente:

- agendar cópias, guardar fora do servidor do banco, com criptografia, e definir por quanto tempo;
- ligar a recuperação para um instante no banco gerenciado; só com cópias periódicas, perde-se o que veio depois da última;
- ensaiar a restauração periodicamente;
- **LGPD:** restaurar uma cópia antiga traz de volta contas apagadas depois dela. As exclusões precisam ser reaplicadas antes de reabrir o jogo; esse passo ainda não está automatizado.

## Interface de gestão

`npm run build` em `web/` gera `dist/`, só arquivos estáticos. O proxy HTTPS deve:

- servir `dist/`, devolvendo `index.html` para endereço sem arquivo, e encaminhar `/v1/` ao backend;
- enviar `Content-Security-Policy: frame-ancestors 'none'` e `Referrer-Policy: no-referrer` (o restante da política já está no HTML);
- não guardar `index.html` nem `config.json` em cache; os arquivos de `assets/` têm nome único.

No Supabase, o endereço público da interface precisa estar em *Site URL* e *Redirect URLs*, ou os links de e-mail não voltam para o jogo. **Ainda não configurado.**

## Atualizar universos antigos

1. Fazer cópia de segurança.
2. Iniciar a versão nova: ela confere e aplica as migrações do banco, ou se recusa a subir.
3. Os passos automáticos já rodam nesse início; `node src/app/universe-version.ts upgrade` os repete sem efeito e lista os que esperam aprovação.
4. `node src/app/universe-version.ts approve <universo> <versão> <usuário> <justificativa>` aplica um passo assistido.

O comando de aprovação confere se o usuário existe, não se ele pode aprovar: ainda não há cargo de administrador de universo. Quem tem acesso ao banco responde por isso. Os passos automáticos rodam sozinhos a cada início do servidor; hoje não há nenhum passo a aplicar.

## Regras

- **Nunca editar nem apagar uma migração publicada:** crie outra. Vale também para comentários; o backend não inicia. Passo de universo publicado também não muda.
- Voltar a uma versão anterior do código depois de migrar é recusado se ela não conhecer as migrações. Um processo antigo que já estava no ar continua.
- Migrações só avançam e são compatíveis com a versão anterior do código durante a troca.
- Partida em andamento termina na versão do motor em que começou. Versão do motor, das regras e do formato de estado ficam gravadas. A conferência com motor de outra versão responde `wrong_engine`, sem julgar a partida.
- **Consequência:** é preciso guardar o executável de cada versão do motor enquanto quisermos reproduzir partidas antigas.
- Integração contínua: executar `scripts/check.sh` a cada mudança, no GitHub Actions.

## Dez pessoas com todas as ligas ligadas

**Medida mais nova** (30/12/2026, motor 0.11.0, 2.239 clubes e 56.312 atletas, dia de 590 jogos, dez ao vivo, 2 núcleos): jogos da IA em cerca de 6 min; telas com o mundo andando, mediana 52 ms, 95% em até 275 ms, pior 597 ms, nenhuma falha; cerca de 1 GB de memória entre servidor, mundo e banco; banco de 540 MB após três meses de mundo. Não medido no computador que roda o jogo nem na virada de temporada. A tabela abaixo é a medida anterior.

Medido em 30/12/2026 com o motor 0.10.0, em mundo de 1.870 clubes e 47.455 atletas, no dia mais cheio do ano (492 jogos, dez deles ao vivo). Banco, servidor e mundo dividiram 2 núcleos x86 de 2,3 GHz; quem gerava a carga ficou em outros 2.

| Medida | Resultado |
|---|---|
| Abrir uma tela, com o mundo andando (2.159 aberturas) | mediana 141 ms, 95% em até 640 ms, pior 1.430 ms, nenhuma falha |
| Quadros dos dez jogos ao vivo | atraso mediano de 8 ms, 95% em até 39 ms, pior 472 ms |
| Dados por pessoa em um jogo ao vivo | cerca de 44 MB |
| Jogos da IA do dia (482) | 5 min 49 s |
| Fechar o dia | cerca de 17 s |
| Memória de servidor, mundo e banco | cerca de 1,2 GB |

O peso vem do tamanho do mundo, não das pessoas: quase todo o tempo é o motor jogando as partidas da IA. O dia cabe com folga nos 30 minutos previstos.

A consulta mais lenta era a prévia de fim de temporada, que lia o mundo inteiro para mostrar um clube. Passou a ler só os atletas dele: em 60 clubes, a leitura caiu de 370 para 71 ms na mediana, com resultado idêntico. A tabela acima é de antes dessa mudança.

Limites da medida: os usuários eram simulados, o processador não era ARM como o do servidor grátis da Oracle, não havia internet nem Caddy no caminho, e os dias anteriores foram avançados com o motor de testes, então o banco é mais leve que o de um mundo jogado de verdade. Repetir no servidor real com `backend/bench/ten-people.ts`.

## Custos conhecidos

Unreal: sem royalties até US$ 1 milhão de receita bruta do produto, 5% acima disso ([licença](https://www.unrealengine.com/en-US/license)). Hospedagem não foi orçada.
