# Credits

Thank you to everyone whose free work is in here.

## In the package

| What                                            | From                                                                           | Licence         |
| ----------------------------------------------- | ------------------------------------------------------------------------------ | --------------- |
| Shapes of the place icons                       | [Maki](https://github.com/mapbox/maki) by Mapbox                               | CC0 1.0         |
| Turning shapes into triangles                   | [earcut](https://github.com/mapbox/earcut) by Mapbox                           | ISC, text below |
| Some of the dark colours of the `material` look | [openstreetmap-style](https://github.com/Beirun/openstreetmap-style) by Beirun | MIT, text below |

Everything else in the code is our own and under the [MIT licence](LICENSE).

## In the folder `landmarks/`

| What                                        | From                                                                                                                  | Licence             |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Ground plans of the landmarks               | [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors                                                 | ODbL 1.0            |
| 36 models of landmarks around the world     | [3dmr-landmarks](https://github.com/ysimonx/3dmr-landmarks) by Yannick Simon, published on [3dmr.eu](https://3dmr.eu) | CC0 1.0             |
| Stone, brick, plaster and wood on the walls | [Poly Haven](https://polyhaven.com) by Rob Tuytel, Dimitrios Savva and Amal Kumar                                     | CC0 1.0             |
| Building heights in Paris and Toulouse      | [IGN, LiDAR HD](https://www.data.gouv.fr/datasets/mnh-lidar-hd), read on 28 December 2026                             | Licence Ouverte 2.0 |
| 3D parts of the Tower of London             | [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors                                                 | ODbL 1.0            |

The other models, all badges and all drawings are our own. 183 of them were made with the script in
[`tools/landmark-maker/`](tools/landmark-maker), and `landmarks/sources.json` lists those one by one. More in [landmarks/README.md](landmarks/README.md).

## In the folder `ui/`, the map UI kit, and its page in `docs/ui/`

| What                                   | From                                                                                 | Licence                                              |
| -------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| Icons of the Apple style               | [Phosphor](https://phosphoricons.com)                                                | MIT, [text](ui/licences/phosphor.txt)                |
| Icons of the Google style              | [Material Symbols](https://fonts.google.com/icons) by Google                         | Apache 2.0, [text](ui/licences/material-symbols.txt) |
| Streets, routes and places of the page | [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors                | ODbL 1.0                                             |
| Photos of the page                     | [These makers](docs/ui/photos/CREDITS.md) on Wikimedia Commons, Flickr and WordPress | CC0, CC BY and CC BY-SA, one by one in the list      |

The kit itself is our own and under the [MIT licence](LICENSE).

## In the folder `sites/`, the two map websites

| What                                      | From                                                                                                                             | Licence                                                         |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Texts about the landmarks (`guides.json`) | The first sentences of articles in [Wikipedia](https://en.wikipedia.org), some shortened. Each names its article                 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| Well-known places (`places.tsv.gz`)       | [Wikidata](https://www.wikidata.org) and [Natural Earth](https://www.naturalearthdata.com)                                       | CC0 1.0 and public domain                                       |
| Letters of the Google style               | [Google Sans Flex](https://github.com/googlefonts/googlesans-flex) and [Roboto](https://github.com/googlefonts/roboto-3-classic) | SIL Open Font License 1.1                                       |
| QR codes                                  | [uqr](https://github.com/unjs/uqr)                                                                                               | MIT                                                             |
| Answers for the tests (`answers.json.gz`) | OpenStreetMap, Wikipedia, Wikimedia Commons, [Panoramax](https://panoramax.fr) and [Open-Meteo](https://open-meteo.com)          | ODbL 1.0, CC BY-SA 4.0 and CC BY 4.0                            |

Their own code is ours and under the [MIT licence](LICENSE). The texts of the licences are in
[`sites/shared/papers/licences/`](sites/shared/papers/licences), and every built site brings them along.

## Loaded while a map is open, not part of the package

| What                                | From                                                                            | What it asks for                   |
| ----------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------- |
| Map data                            | [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL 1.0 | "© OpenStreetMap" on the map       |
| How the map tiles are arranged      | [OpenMapTiles](https://www.openmaptiles.org)                                    | "© OpenMapTiles" on the map        |
| Map tiles and the Noto Sans letters | [OpenFreeMap](https://openfreemap.org)                                          | Nothing, and it lives on donations |
| Heights for the hills               | [Mapterhorn](https://mapterhorn.com/attribution)                                | "© Mapterhorn" on the map          |

The map shows these names by itself.

## Licence of earcut

```
ISC License

Copyright (c) 2026, Mapbox

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
```

## Licence of openstreetmap-style

```
MIT License

Copyright (c) 2026 Beirun

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
