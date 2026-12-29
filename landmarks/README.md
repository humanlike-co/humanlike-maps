# Landmarks

370 famous places in 38 cities and regions, each as a small 3D model, a round badge and a flat drawing.

| File                | What it is                                                                      |
| ------------------- | ------------------------------------------------------------------------------- |
| `index.json`        | The list: names, places and sizes                                               |
| `houses.json`       | Which houses of the map each landmark stands in for. Only a tilted map loads it |
| `models/<id>.json`  | The 3D model, in metres, with its pictures inside                               |
| `badges/<id>.webp`  | The round badge, 128 by 128 pixels. `<id>-dark.webp` is the one for dark maps   |
| `drawings/<id>.png` | The flat grey drawing, with its `-dark` twin                                    |
| `sources.json`      | Who made it and under which licence, for the landmarks of the script below      |

A map only loads the landmarks in sight, about 40 KB each.

## One entry of the list

| Field                    | Meaning                                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `id`                     | Name of its files                                                                                                   |
| `name`, `names`, `local` | English name, names in other languages by code, and the language spoken there                                       |
| `area`                   | City or region                                                                                                      |
| `at`                     | Longitude and latitude                                                                                              |
| `middle`                 | The middle of the building, where its badge lies on a flat map, if that is not `at`                                 |
| `rank`                   | 1 for the most famous ones of its area                                                                              |
| `size`, `height`         | Metres across, and to the top                                                                                       |
| `view`                   | Bearing and pitch from which it is seen best                                                                        |
| `aliases`                | Other names under which the map may already show the same place                                                     |
| `over`, `line`           | Only bridges: the outline in which the model replaces the map's road, and where that road runs, in metres from `at` |
| `from`                   | Zoom level from which it shows, if not the one that goes with its size                                              |
| `drawing`                | Width and height of the drawing                                                                                     |

## The houses it stands in for

| Field    | Meaning                                                                                                                                                           |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `points` | A point in each of those houses, in metres east and north of `at`                                                                                                 |
| `ids`    | Their ids in the map data, for map libraries in which no single house can be taken out. Only of small groups: a tile joins all houses of one height to one object |

## One model

| Field             | Meaning                                                                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `box`             | West, south, east and north edge, in metres from `at`                                                                                       |
| `top`             | Above this spot the badge stands on a tilted map: east and north in metres from `at`, and the height                                        |
| `parts`           | A list of bodies: `[bottom, top, outline, hole, hole, …]`. The unit is 5 cm. `bottom` and `top` are one height each, or one for each corner |
| `colors`, `paint` | Colours, and which one the walls and the roof of each part have. `water` and `lawn` take the colours of the map                             |
| `faces`, `wear`   | Walls with a picture, and which one each part wears                                                                                         |
| `inner`           | Walls that nobody sees, as two parts touch there: for some parts, the numbers of the corners where they begin                               |
| `roof`            | Picture of the model from above                                                                                                             |
| `walls`           | Pictures of the walls. Clear spots are windows that glow at night                                                                           |

[`src/landmarks/solid.js`](../src/landmarks/solid.js) turns this into triangles.

## Licence

These landmarks are built on ground plans of [OpenStreetMap](https://www.openstreetmap.org/copyright). They are made
available under the [Open Database License 1.0](LICENSE.txt). Any rights in individual contents are licensed under the
[Database Contents License 1.0](https://opendatacommons.org/licenses/dbcl/1-0/).

In short: use them for anything, also in paid products. Show "© OpenStreetMap", which the map already does. If you change the models and publish them, keep them under the same licence.

36 of the models come from [3dmr-landmarks](https://github.com/ysimonx/3dmr-landmarks) by Yannick Simon, who gave them
to everyone under CC0: [Arc de Triomphe](https://3dmr.eu/model/80), [Brandenburg Gate](https://3dmr.eu/model/123), [Burj Khalifa](https://3dmr.eu/model/119), [Château de Chambord](https://3dmr.eu/model/101), [CN Tower](https://3dmr.eu/model/120), [Colosseum](https://3dmr.eu/model/125), [Gare Saint-Lazare](https://3dmr.eu/model/84), [Gateway Arch](https://3dmr.eu/model/115), [Grand Palais](https://3dmr.eu/model/83), [Great Pyramid of Giza](https://3dmr.eu/model/107), [Hagia Sophia](https://3dmr.eu/model/135), [July Column](https://3dmr.eu/model/88), [Leaning Tower of Pisa](https://3dmr.eu/model/112), [Lincoln Memorial](https://3dmr.eu/model/127), [Luxor Obelisk](https://3dmr.eu/model/82), [Marina Bay Sands](https://3dmr.eu/model/129), [Mont-Saint-Michel Abbey](https://3dmr.eu/model/89), [Notre-Dame de la Garde](https://3dmr.eu/model/98), [Oriental Pearl Tower](https://3dmr.eu/model/134), [Palace of Versailles](https://3dmr.eu/model/91), [Panthéon](https://3dmr.eu/model/97), [Petit Palais](https://3dmr.eu/model/81), [Pont du Gard](https://3dmr.eu/model/87), [Sagrada Família](https://3dmr.eu/model/131), [Sainte-Chapelle](https://3dmr.eu/model/96), [Space Needle](https://3dmr.eu/model/114), [St. Basil's Cathedral](https://3dmr.eu/model/132), [St. Peter's Basilica](https://3dmr.eu/model/137), [Stonehenge](https://3dmr.eu/model/130), [Taipei 101](https://3dmr.eu/model/121), [Taj Mahal](https://3dmr.eu/model/111), [The Pentagon](https://3dmr.eu/model/110), [Tokyo Skytree](https://3dmr.eu/model/138), [United States Capitol](https://3dmr.eu/model/128), [Washington Monument](https://3dmr.eu/model/113), [Willis Tower](https://3dmr.eu/model/108).

183 of them, those with a line in `sources.json`, were made with [a script](../tools/landmark-maker) that can do the same
for your city: Claude wrote simple shapes for the outline of each building in OpenStreetMap. The Tower of London is made of
the 3D parts that volunteers of OpenStreetMap drew. Heights in Paris and Toulouse were fitted to the open laser scan of
France: [IGN, LiDAR HD](https://www.data.gouv.fr/datasets/mnh-lidar-hd), read on 28 December 2026, under the
[Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/).

The badge of the Parthenon shows [another model from there](https://3dmr.eu/model/126), and the shells of our Sydney Opera
House follow the shape of [this one](https://3dmr.eu/model/124). The surfaces of the walls are from
[Poly Haven](https://polyhaven.com), also CC0.
