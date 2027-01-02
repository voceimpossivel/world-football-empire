# Cabelo de mulher nos dirigentes (ramo claude/dirigentes-cortes-f)

Estado: parado. Não juntar ao main. Capturas em rosto-mulheres-2027-01-02/ (passo1 a passo7).

## O que está no ramo
- `executiveOf(id, sex)` e `executive(id, wanted, size, sex)`: sexo `'f'` escolhe `CUTS_F` (solto, preso, médio). Homens não mudam.
- Casca do Figure no alto; para mulher, a opção `sleek` (só no `Cut` de `CUTS_F`) zera o ruído de forma no alto em `sculpt.ts`.
- Peça própria atrás (`studio.ts`, `womanHair`): cortina lisa para o solto, esfera como coque para o preso.

## O que descobri
1. Escala: a malha do MakeHuman (metros de base ×0,1) não cabe na cabeça esculpida do Figure. A caixa da cabeça do Figure no retrato é y 1,60 a 1,80 e x ±0,089; o cabelo do MakeHuman estava em y 0,64 a 0,92. Alinhar por topo e centro resolve o "sumiu"; escala 1,06 não mudou nada.
2. O lean dos fios (`players.ts`, `uLong = min(0.022, cut.top)`) sai do comprimento do alto: com `top` pequeno, os fios ficam de pé e o alto sai espetado. Zerar o ruído (`sleek`) não resolve.
3. A textura do MakeHuman é castanha escura; para grisalho, usar o alfa como `alphaMap` e a cor do material.
4. Malha do MakeHuman (long01, bob02, ponytail01): não cobre o alto da cabeça, então aparece pele no topo.

## O que falta medir
- Altura do alto sem espetar, com lean menor mas comprimento igual (medir em pixels na captura de seis).
- Curva da cortina sobre a nuca e o ombro.
- Prova de que homens saem iguais: comparar pixel a pixel um id masculino antes e depois.
- Três ids que dão cortes diferentes (o teste em fw.ts escolhe por tipo de malha).
