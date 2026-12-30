# Origem do jogador em 3D

`player.bin`, `faces.bin`, `player.webp`, `face.webp`, `lines.webp`, `fields.webp` e `cloth.webp` são montados por `web/scripts/build-player-3d.py` e, para a cabeça, `web/scripts/build-heads-3d.py` (forma) e `web/scripts/build-skin-3d.py` (`face.webp` e `lines.webp`). O boneco e as medidas de corpo e rosto não representam ninguém. `looks.json` aproxima a aparência de alguns atletas reais: a lista, com o crédito de cada foto, está em [APARENCIAS.md](APARENCIAS.md).

| O quê | De onde | Licença |
|---|---|---|
| Corpo, medidas de corpo e rosto, olhos, sobrancelhas, roupa, calçado e texturas | [MakeHuman](http://www.makehumancommunity.org/) 1.1.1, pacote `makehuman-data` do Ubuntu | CC0 1.0 para os dados e os modelos exportados |
| Pele do rosto (cor, poros e relevo) | [HSRD-100](https://huggingface.co/datasets/digitalrealitylab/HSRD-100), de Digital Reality Lab: três pessoas escaneadas, com as peles misturadas, sem cabelo nem sobrancelha, e adaptadas ao boneco | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Forma da cabeça, diferenças entre pessoas e expressões | [ICT FaceKit](https://github.com/ICT-VGL/ICT-FaceKit), USC Institute for Creative Technologies, de rostos escaneados | MIT, texto em [LICENSE-ICT-FaceKit.txt](LICENSE-ICT-FaceKit.txt) |
| Movimentos (andar, correr, chutar, saltar, defender, cair e levantar) | [CMU Graphics Lab Motion Capture Database](http://mocap.cs.cmu.edu/), na conversão do projeto [dm_control](https://github.com/google-deepmind/dm_control) (Apache 2.0) | uso, cópia, modificação e redistribuição livres |

Os dados de movimento usados neste projeto foram obtidos de mocap.cs.cmu.edu. O banco foi criado com financiamento da NSF EIA-0196217.

A cena usa [Three.js](https://threejs.org/) (MIT). Gramado, estádio, bola, placas e uniformes são desenhados pelo próprio jogo. A torcida é o mesmo boneco, com outras roupas.
