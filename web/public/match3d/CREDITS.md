# Origem do jogador em 3D

`player.bin`, `faces.bin`, `player.webp`, `face.webp`, `lines.webp`, `fields.webp` e `cloth.webp` são montados por `web/scripts/build-player-3d.py` e, para a cabeça, `web/scripts/build-heads-3d.py`. O boneco e as medidas de corpo e rosto não representam ninguém. `looks.json` aproxima a aparência de alguns atletas reais: a lista, com o crédito de cada foto, está em [APARENCIAS.md](APARENCIAS.md).

| O quê | De onde | Licença |
|---|---|---|
| Corpo, medidas de corpo e rosto, olhos, sobrancelhas, roupa, calçado e texturas | [MakeHuman](http://www.makehumancommunity.org/) 1.1.1, pacote `makehuman-data` do Ubuntu | CC0 1.0 para os dados e os modelos exportados |
| Pele escura e relevo dos poros | `skin_male_african_middleage`, de Mindfront, no pacote [skins02](https://static.makehumancommunity.org/assets/assetpacks/skins02.html) do MPFB e MakeHuman | CC0 1.0 |
| Forma da cabeça, diferenças entre pessoas e expressões | [ICT FaceKit](https://github.com/ICT-VGL/ICT-FaceKit), USC Institute for Creative Technologies, de rostos escaneados | MIT, texto em [LICENSE-ICT-FaceKit.txt](LICENSE-ICT-FaceKit.txt) |
| Movimentos (andar, correr, chutar, saltar, defender, cair e levantar) | [CMU Graphics Lab Motion Capture Database](http://mocap.cs.cmu.edu/), na conversão do projeto [dm_control](https://github.com/google-deepmind/dm_control) (Apache 2.0) | uso, cópia, modificação e redistribuição livres |

Os dados de movimento usados neste projeto foram obtidos de mocap.cs.cmu.edu. O banco foi criado com financiamento da NSF EIA-0196217.

A cena usa [Three.js](https://threejs.org/) (MIT). Gramado, estádio, bola, placas e uniformes são desenhados pelo próprio jogo. A torcida é o mesmo boneco, com outras roupas.
