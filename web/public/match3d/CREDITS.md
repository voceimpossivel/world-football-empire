# Origem do jogador em 3D

`player.bin`, `faces.bin`, `player.webp`, `face.webp`, `lines.webp`, `fields.webp` e `cloth.webp` são montados por `web/scripts/build-player-3d.py`. O boneco e as medidas de corpo e rosto não representam ninguém. `looks.json` aproxima a aparência de alguns atletas reais: a lista, com o crédito de cada foto, está em [APARENCIAS.md](APARENCIAS.md).

| O quê | De onde | Licença |
|---|---|---|
| Corpo, medidas de corpo e rosto, olhos, sobrancelhas, roupa, calçado e texturas | [MakeHuman](http://www.makehumancommunity.org/) 1.1.1, pacote `makehuman-data` do Ubuntu | CC0 1.0 para os dados e os modelos exportados |
| Movimentos (andar, correr, chutar, saltar, defender, cair e levantar) | [CMU Graphics Lab Motion Capture Database](http://mocap.cs.cmu.edu/), na conversão do projeto [dm_control](https://github.com/google-deepmind/dm_control) (Apache 2.0) | uso, cópia, modificação e redistribuição livres |
| Céu (`sky.webp`) | imagem do céu do pacote [@pmndrs/assets](https://www.npmjs.com/package/@pmndrs/assets) 1.7.0 | CC0 1.0 |
| Grama (`turf.webp`), tirada do gramado da foto [stadium_01](https://polyhaven.com/a/stadium_01); concreto (`concrete.webp`, [concrete_wall_008](https://polyhaven.com/a/concrete_wall_008)); asfalto (`asphalt.webp`, [asphalt_02](https://polyhaven.com/a/asphalt_02)); paredes dos prédios (`walls.webp`), fotografadas dos modelos [modular_urban_apartments_facade](https://polyhaven.com/a/modular_urban_apartments_facade) e [modular_factory_facade](https://polyhaven.com/a/modular_factory_facade) | [Poly Haven](https://polyhaven.com/license) | CC0 1.0 |
| Árvores (`trees.webp`) | geradas com [EZ-Tree](https://www.npmjs.com/package/@dgreenheck/ez-tree) 1.1.0, de Daniel Greenheck | MIT |
| Carros (`cars.bin`) | modelos `simple_car` e `muscle_car` do [SMARTS](https://pypi.org/project/smarts/) 2.0.1, Copyright (C) 2023. Huawei Technologies Co., Ltd. | MIT |

Os dados de movimento usados neste projeto foram obtidos de mocap.cs.cmu.edu. O banco foi criado com financiamento da NSF EIA-0196217.

A cena usa [Three.js](https://threejs.org/) (MIT). Estádio, bola, placas e uniformes são desenhados pelo próprio jogo. A torcida é o mesmo boneco, com outras roupas.

Licença MIT, que vale para as árvores (Copyright (c) 2024 Daniel Greenheck) e para os carros (Copyright (C) 2023. Huawei Technologies Co., Ltd. All rights reserved.):

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Paletó de dirigente (`suit.bin`)
- Malha do terno `male_elegantsuit01` (MakeHuman, pacote de roupas do programa), ajustada ao corpo pelo mesmo `fitted()` da camiseta, só a parte de cima. Só a malha; nenhuma textura do terno.
- Origem: o LICENSE.md do repositório oficial (github.com/makehumancommunity/makehuman, branch master, lido em 1 de janeiro de 2027), seção C, "The license for the bundled assets", lista "Clothes (any MHCLO-based asset)" e diz: "These assets have been released under CC0 1.0 Universal", para os assets incluídos na distribuição.
- Ressalvas: os arquivos de roupa não estão no repositório oficial (as buscas deram 404), então a cópia usada é a do pacote de distribuição do Ubuntu (makehuman-data). O cabeçalho .mhclo diz AGPLv3, o que conflita com a declaração CC0 do programa; o cabeçalho do casualsuit06 também. Decisão de origem pendente da pessoa.

