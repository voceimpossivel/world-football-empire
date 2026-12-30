# Interface de gestão

React e TypeScript. Mostra e altera dados do jogo pela API v1; não simula partidas. Em `src/match3d` está a partida em 3D, que desenha os quadros do servidor.

| Comando | Para quê |
|---|---|
| `npm ci && npm run dev` | desenvolvimento em `localhost:5173`, encaminhando `/v1` para `WFE_API_URL` (padrão `127.0.0.1:8080`) |
| `npm run build` | gera `dist/` |
| `npm run photos` | baixa para `public/photos/`, fora do Git, as fotos de `src/app/photos.json`. Rode antes de abrir ou compilar o jogo; o Wikimedia limita os pedidos, então pode demorar. Parou no meio, continua de onde estava |
| `npm run typecheck`, `npm test`, `npm run test:e2e` | tipos, unidade e navegador. O último precisa de `WFE_TEST_DATABASE_URL` e de `npm ci` em `backend/`; `scripts/check.sh` cuida disso |

## Regras

1. **Sem dado inventado.** Rota que não existe vira estado vazio que diz isso. Partida sem placar é "sem placar", nunca 0 a 0.
2. **Tipos vêm do contrato.** `scripts/generate-api.ts` lê `docs/api/v1.json` antes de cada comando. Não há tipo de resposta escrito à mão.
3. **Nenhum texto na tela fora de `src/i18n/`.** Chave que falte em um idioma é erro de tipo. Código de erro novo no backend precisa de `error.<código>` nos três idiomas; um teste cobra.
4. **Cor só por variável** de `src/ui/style.css`, para tema e alto contraste valerem em tudo. Cor nunca é o único sinal. Exceção: as cores do próprio clube, que saem de `src/app/identity.ts` e só aparecem em `src/ui/club.tsx`, nunca atrás de texto. A cena em 3D também tem cores próprias; o que se escreve por cima dela segue a regra.
   Tamanho de peça larga se decide por `@container` em `rem`, não por `@media`: vale também para texto ampliado.
5. **Leituras por `useQuery` + `Loaded`**, que tratam carga, erro e dado desatualizado do mesmo jeito. Alterações por `useAction`.
6. **Nada de regra do jogo aqui.** `src/app/game.ts` só formata, conta e organiza o que o servidor manda.
7. **Tela nova entra no teste de acessibilidade** (`test/e2e/accessibility.test.ts`).

## Partida em 3D

`src/match3d/panel.tsx` é a porta de entrada; o resto só é baixado quando alguém assiste. `viewer.ts` não conhece React. `touch.ts` decide de quem é a bola (o último que tocou nela) e quanto o corpo e o pé se ajeitam para alcançá-la: o motor aceita toque a até 0,95 m do centro do corpo, e a bola nunca sai de onde ele a pôs. A luz e a sombra da cobertura estão em `light.ts`, o gramado em `turf.ts`, a torcida e os bancos em `crowd.ts`, a cidade em volta em `town.ts`, a arbitragem em `officials.ts` (o motor não manda a posição dela: é imagem, calculada da bola e da linha de defesa), a sequência de cada gol em `goalshow.ts`; dia e noite saem de `MOODS` em `light.ts`; aparelho lento perde resolução, sombra e público, nessa ordem de `LEVELS` em `viewer.ts` (`POCKET` no celular, `BARE` sem placa de vídeo). A tela abre com campo e jogadores; torcida, bancos e cidade entram depois, em `#fill`, e a cidade só é desenhada quando aparece por cima da arquibancada. `public/match3d/player.bin`, `player.webp` e `cloth.webp` saem de `scripts/build-player-3d.py`, que diz no topo do que precisa; origem e licenças em `public/match3d/CREDITS.md`. Nada de escudo, uniforme ou rosto oficial.

Impedimento com `pass`, `line` e `x` no detalhe para a imagem no instante do passe e desenha as duas linhas (`review.ts`); sem essas medidas, só o aviso. `var_check` fica na tela até o `var_decision`. Enquanto o VAR revê, a tela repete o lance em câmera lenta. Conferido com partidas do motor do PR 9, que é quem manda esses dados.

## Configuração

`dist/config.json` diz qual provedor de login usar e pode ser trocado sem recompilar. A chave é a publicável do Supabase, feita para ir ao navegador; não é segredo.
