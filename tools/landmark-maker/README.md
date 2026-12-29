# Landmark maker

One command makes the landmarks of a city for this package: it finds the most famous buildings, makes a small 3D model of
each, a badge, a flat drawing, and the list the map reads.

```sh
pip install -r requirements.txt
python3 city.py Lisbon --free
```

That costs nothing. It uses models and 3D parts that people gave away, laser scans and plain outlines, so it works well
only where volunteers have drawn a lot: Berlin, Paris, Prague, Barcelona. Everywhere else let Claude shape the buildings:

```sh
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
python3 city.py Lisbon --half
```

Thirty landmarks cost 13 to 46 cents and take 2 to 5 minutes. Everything fetched and every answer is kept in `cache/`, so
a second run costs nothing.

The result is a folder `landmarks/`. Serve it and tell the map where it lies:

```js
addLandmarks(map, { url: '/landmarks/' })
```

Several cities can go into the same folder, one after the other. This adds a finished folder to another one, and leaves out
what stands on the ground of a landmark that is there already:

```sh
python3 pack.py landmarks other/landmarks
```

## Options

| Option               | What it does                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------- |
| `--free`             | Without Claude                                                                                    |
| `--half`             | Claude at half the price. The answers come within minutes instead of seconds                      |
| `--all`              | Claude for every building, also where a free model is good enough                                 |
| `--most 30`          | How many                                                                                          |
| `--km 12`            | How far from the middle of the city. Without it as far as the city reaches, 8 to 20 km            |
| `--pack landmarks`   | The folder for the result                                                                         |
| `--blind`            | Without laser scans, for when a scan service is closed                                            |
| `--pictures`         | Also a picture of every model, in `out/<city>/`                                                   |
| `--model` `--effort` | Which Claude. `claude-sonnet-5-6` with `low` was as good as the larger model here, for less money |

The free servers want to know which program asks. Put the name of your project into `MAKER_AGENT`.

## How it works

1. **Which buildings.** The ones with the most Wikipedia languages in Wikidata, with their exact outline from OpenStreetMap.
   In a small town it goes on to castles, old bridges, museums, town halls and the larger churches of the map itself.
2. **A model somebody made by hand,** if [3dmr.eu](https://3dmr.eu) has one free of all rights and it fits the outline.
3. **Claude** sees the outline in metres and one free photo, and answers with 10 to 45 short lines such as `dome x y 8 20 24 31`.
   Rules turn them into clean bodies. It never draws a mesh, so nothing can melt. Where an open laser scan exists, Claude
   gets its heights as well, and afterwards all heights are straightened together until they agree with the scan.
   A photo does not say which side it shows, so Claude is also told what the map and [Wikimedia Commons](https://commons.wikimedia.org)
   know: where the main entrance is, which streets run along which side, from where the photo was taken and where most people
   stand to photograph the building.
4. **3D parts by volunteers** of OpenStreetMap, if they are good. Claude looks at both beside the photo, and the free one stays
   unless it loses twice.
5. **The laser scan alone, or the plain outline,** if nothing else worked.

Then come colours, windows, the rock under a castle, the side from which it is seen best, and the houses of the map that have
to step back. Nothing is copied from Google Maps, Apple Maps or 3D Warehouse: their terms forbid it.

## How good is it?

Two neutral judges compared the 390 models of 13 cities with a photo of each building. Where a photo existed they recognised
7 of 10 at once. Most of the others are right but plain, and 2 or 3 of 100 were wrong.

- **A photo decides.** Without one the outline is exact and the form is only what is usual in the region. Around a small
  Greek harbour town only 4 of 30 places had a photo, and only 2 were recognised.
- **Heights are near, not exact.** With a laser scan a typical spot is off by about a metre. Without one expect 3 metres. France, the Netherlands, North Rhine-Westphalia and England are connected. Others need about ten lines in `scans.py`.
- **Small things are missing:** figures, cables, signs. A wide field of ruins shows only a few of its walls.
- **What nobody has drawn on OpenStreetMap cannot be made.**
- Look at the pictures before you publish. The list can hold an odd one. Its Wikidata number in `NO` in `pick.py` takes it out.

## Whose data

`landmarks/sources.json` says for each landmark who made it and its licence.

| Source                                                                                                                                                          | Licence                 | What to write under the map                    |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ---------------------------------------------- |
| [OpenStreetMap](https://www.openstreetmap.org/copyright): outlines and parts                                                                                    | ODbL 1.0                | "© OpenStreetMap", which the map already shows |
| [3dmr.eu](https://3dmr.eu): ready models                                                                                                                        | CC0 1.0                 | Nothing                                        |
| Laser scans of France, [IGN](https://www.data.gouv.fr/datasets/mnh-lidar-hd)                                                                                    | Licence Ouverte 2.0     | "IGN" and the date                             |
| Laser scans of England, [Environment Agency](https://www.data.gov.uk/dataset/cf3f1137-c12b-44a1-a835-e80fe4a60b92/lidar-composite-digital-surface-model-dsm-1m) | Open Government Licence | "© Environment Agency"                         |
| Laser scans of the Netherlands, [AHN](https://data.overheid.nl/dataset/36461-actueel-hoogtebestand-nederland-dsm--ahn4-)                                        | CC0 1.0                 | Nothing                                        |
| Laser scans of [North Rhine-Westphalia](https://www.bezreg-koeln.nrw.de/system/files/media/document/file/lizenzbedingungen_geobasis_nrw.pdf)                    | Zero 2.0                | Nothing                                        |
| Heights of the ground, [Mapterhorn](https://mapterhorn.com/attribution/)                                                                                        | depends on the country  | "© Mapterhorn", castles on a rock and England  |
| [Wikidata](https://www.wikidata.org): names and fame                                                                                                            | CC0 1.0                 | Nothing                                        |
| Photos from [Wikimedia Commons](https://commons.wikimedia.org)                                                                                                  | each its own            | Nothing: Claude looks at them, none is shown   |

In some countries, such as France, Italy and Greece, the look of a modern building belongs to its architect. Think of that before
you publish a model of one.
