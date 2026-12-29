// Guides: our landmarks put together by city and by theme. Texts and photos come from guides.json (Wikipedia, Commons).
import texts from './guides.json'
import { landmarks } from './landmarks.js'
import { fromLandmark } from './live.js'

const of = (...areas) => landmarks.filter((l) => areas.includes(l.area)).sort((a, b) => a.rank - b.rank).map((l) => l.id)
const LIST = [
  ['athens', 'The Monuments of Athens', 'Athens', 'Greece', 'parthenon', of('Athens')],
  ['thessaloniki', 'Thessaloniki, Between Walls and Sea', 'Thessaloniki', 'Greece', 'whitetower', of('Thessaloniki')],
  ['crete', 'Palaces and Harbours of Crete', 'Crete', 'Greece', 'chanialight', of('Crete')],
  ['corfu', 'Corfu, Venetian and Greek', 'Corfu', 'Greece', 'corsaintspyridonchurch', of('Corfu')],
  ['ancient', 'Ancient Greece, Still Standing', 'Greece', 'Greece', 'sounion', ['parthenon', 'sounion', 'olympieion', 'hephaisteion', 'erechtheion', 'propylaea', 'herodes', 'dionysus', 'attalos', 'hadrian', 'winds', 'archaeological', 'stadium', 'knossos', 'phaistos', 'gortyna']],
  ['byzantine', 'Churches of the Byzantine Years', 'Greece', 'Greece', 'agiasofia', ['agiasofia', 'agiosdimitrios', 'rotunda', 'chalkeon', 'cathedral', 'arkadi', 'agiosminas', 'hagiasophia']],
  ['paris', 'Paris, Building by Building', 'Paris', 'Cities', 'eiffel', of('Paris')],
  ['london', 'London Along the River', 'London', 'Cities', 'towerbridge', of('London')],
  ['rome', 'Rome in a Day', 'Rome', 'Cities', 'colosseum', of('Rome')],
  ['newyork', 'New York, High and Low', 'New York', 'Cities', 'brooklynbridge', of('New York')],
  ['sanfrancisco', 'San Francisco Up and Down the Hills', 'San Francisco', 'Cities', 'goldengate', of('San Francisco')],
  ['washington', 'Washington, the Great Buildings', 'Washington', 'Cities', 'capitol', of('Washington')],
  ['berlin', 'Berlin From Palace to Tower', 'Berlin', 'Cities', 'berberlincathedral', of('Berlin')],
  ['istanbul', 'Istanbul Between Two Seas', 'Istanbul', 'Cities', 'istsultanahmedmosque', of('Istanbul')],
  ['delhi', 'Delhi, Old and New', 'Delhi', 'Cities', 'delhumayunstomb', of('Delhi')],
  ['toulouse', 'Toulouse, the Pink City', 'Toulouse', 'Cities', 'toucapitoledetoulouse', of('Toulouse')],
  ['nicosia', 'Nicosia Inside the Walls', 'Nicosia', 'Cities', 'nicfamagustagate', of('Nicosia')],
  ['paphos', 'Paphos by the Harbour', 'Paphos', 'Cities', 'pappaphoscastle', of('Paphos')],
  ['limassol', 'Limassol, Castle and Coast', 'Limassol', 'Cities', 'limkolossicastle', of('Limassol')],
  ['wonders', 'Wonders Around the World', 'Worldwide', 'Themes', 'tajmahal', ['parthenon', 'eiffel', 'colosseum', 'tajmahal', 'giza', 'liberty', 'sagradafamilia', 'hagiasophia', 'stonehenge', 'montsaintmichel', 'stbasil', 'sydneyopera', 'brandenburg', 'pisa', 'goldengate', 'bigben']],
  ['towers', 'Towers to Look Up To', 'Worldwide', 'Themes', 'burjkhalifa', ['burjkhalifa', 'eiffel', 'empirestate', 'cntower', 'skytree', 'orientalpearl', 'taipei101', 'shard', 'willistower', 'spaceneedle', 'onewtc', 'transamerica', 'whitetower', 'pisa', 'bigben', 'otetower', 'berfernsehturmberlin', 'istgalatatower', 'delqutbminar']],
  ['bridges', 'Bridges Worth Crossing', 'Worldwide', 'Themes', 'goldengate', ['goldengate', 'brooklynbridge', 'towerbridge', 'londonbridge', 'baybridge', 'manhattanbridge', 'pontdugard', 'istgalatabridge', 'parpontalexandreiii', 'parpontneuf', 'toupontneuf']],
  ['museums', 'Great Museums', 'Worldwide', 'Themes', 'acropolismuseum', ['acropolismuseum', 'archaeological', 'heraklionmuseum', 'archmuseum', 'louvre', 'britishmuseum', 'met', 'guggenheim', 'naturalhistory', 'tatemodern', 'nationalgallery', 'sfmoma', 'deyoung', 'calacademy', 'parlouvre', 'parmuseedorsay', 'berpergamonmuseum', 'berneuesmuseum', 'lonvictoriaandalbertmuseum', 'lonnaturalhistorymuseum', 'romgalleriaborghese']],
  ['forts', 'Castles and Fortresses', 'Worldwide', 'Themes', 'spinalonga', ['spinalonga', 'koules', 'fortezza', 'frangokastello', 'firkas', 'heptapyrgion', 'whitetower', 'trigonion', 'santangelo', 'chambord', 'versailles', 'fortpoint', 'castleclinton', 'lontoweroflondon', 'istrumelihisar', 'limkolossicastle', 'pappaphoscastle']],
  ['churches', 'Churches, Mosques and Temples', 'Worldwide', 'Themes', 'notredame', ['notredame', 'sagradafamilia', 'stpeters', 'hagiasophia', 'stpauls', 'abbey', 'sacrecoeur', 'saintechapelle', 'agiasofia', 'agiosdimitrios', 'rotunda', 'arkadi', 'tajmahal', 'stbasil', 'stpatricks', 'gracecathedral', 'cathedral', 'notredamegarde', 'istsultanahmedmosque', 'istsuleymaniyemosque', 'berberlincathedral', 'deljamamasjiddelhi', 'dellotustemple', 'toubasilicaofsaintsernin']],
]
const known = new Set(landmarks.map((l) => l.id))
const photoOf = (id) => texts[id]?.photo?.src

export const guides = LIST.map(([id, title, where, section, cover, ids]) => {
  const all = ids.filter((x) => known.has(x)), front = [cover, ...all].find(photoOf)
  return { id, title, where, section, ids: all, photo: photoOf(front) }
})
export const guideNamed = (id) => {
  const guide = guides.find((g) => g.id === id)
  return guide && { ...guide, places: guide.ids.map((x) => fromLandmark(landmarks.find((l) => l.id === x))) }
}
/** The guides that hold a landmark, for its card */
export const guidesWith = (landmark) => guides.filter((g) => g.ids.includes(landmark))
