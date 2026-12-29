// How a map spells its names: in which language, in capitals or not, and Greek ones in Latin letters.

/** Every `from` in a text becomes `to`. */
const replace = (text, from, to) => ['join', ['split', text, from], to]
const replaceAll = (text, pairs) => pairs.reduce((done, [from, to]) => replace(done, from, to), text)
const pairs = (text) => text.split(' ').map((pair) => pair.split('|'))

/** Greek capitals lose their accents, as they do in print. Those of ΐ and ΰ come as signs of their own. */
const PLAIN_CAPITALS = pairs('Ά|Α Έ|Ε Ή|Η Ί|Ι Ό|Ο Ύ|Υ Ώ|Ω Ι\u0308\u0301|Ϊ Υ\u0308\u0301|Ϋ')

// Greek in Latin letters, after the Greek standard ELOT 743. Every pair costs a map some time when it starts, so sounds
// that next to no name has are left out. Before a hard sound αυ and ευ end in an f: Eleftheriou.
const LETTERS =
  'ΟΥ|OU ΑΥ|AV ΕΥ|EV ΓΓ|NG Α|A Β|V Γ|G Δ|D Ε|E Ζ|Z Η|I Ι|I Κ|K Λ|L Μ|M Ν|N Ξ|X Ο|O Π|P Ρ|R Σ|S Τ|T Υ|Y Φ|F Ω|O Ϊ|I Ϋ|Y'
const CAPITALS = pairs(`${LETTERS} Θ|TH Χ|CH Ψ|PS AVT|AFT EVT|EFT AVS|AFS EVS|EFS AVK|AFK EVK|EFK`)
const SMALL = pairs(
  'ου|ou ού|ou αυ|av αύ|av ευ|ev εύ|ev γγ|ng γχ|nch θ|th χ|ch ψ|ps α|a ά|a β|v γ|g δ|d ε|e έ|e ζ|z η|i ή|i ι|i ί|i ' +
    'ϊ|i ΐ|i κ|k λ|l μ|m ν|n ξ|x ο|o ό|o π|p ρ|r σ|s ς|s τ|t υ|y ύ|y ϋ|y ΰ|y φ|f ω|o ώ|o ' +
    `Ου|Ou Ού|Ou Αυ|Av Αύ|Av Ευ|Ev Εύ|Ev Ά|A Έ|E Ή|I Ί|I Ό|O Ύ|Y Ώ|O ${LETTERS} AVT|AFT EVT|EFT`,
)
const HARD = ['av', 'ev', 'Av', 'Ev'].flatMap((from) =>
  ['t', 's', 'k', 'f'].map((next) => [from + next, `${from[0]}f${next}`]),
)

/** `pairs` in a Greek text. At the beginning of a word μπ is a b: the space in front shows where the first one begins. */
const spelled = (text, first, pairs) => ['slice', replaceAll(['concat', ' ', text], [...first, ...pairs]), 1]
const B = [' ΜΠ', ' B']

const inCapitals = (text) => spelled(['upcase', text], [B, ...PLAIN_CAPITALS], CAPITALS)

/** Some signs and shops write themselves in capitals: there θ is TH, not Th. */
function inSmallLetters(text) {
  const two = (letters) => [
    letters[0],
    ['case', ['var', 'capitals'], letters.slice(1), letters[1] + letters[2].toLowerCase()],
  ]
  const first = [B, [' Μπ', ' B'], [' μπ', ' b'], ...['ΘTH', 'ΧCH', 'ΨPS'].map(two)]
  return ['let', 'capitals', ['==', text, ['upcase', text]], spelled(text, first, [...SMALL, ...HARD])]
}

/** Languages with letters of their own: the first of those letters, and the first sign after them. */
const SCRIPTS = Object.fromEntries(
  [
    ['el', '\u0370', '\u0400'],
    ['ru uk be bg mk sr kk', '\u0400', '\u0530'],
    ['hy', '\u0530', '\u0590'],
    ['he', '\u0590', '\u0600'],
    ['ar fa ur pnb', '\u0600', '\u0700'],
    ['hi', '\u0900', '\u0980'],
    ['pa', '\u0a00', '\u0a80'],
    ['ta', '\u0b80', '\u0c00'],
    ['te', '\u0c00', '\u0c80'],
    ['kn', '\u0c80', '\u0d00'],
    ['ml', '\u0d00', '\u0d80'],
    ['th', '\u0e00', '\u0e80'],
    ['ka', '\u10a0', '\u1100'],
    ['am', '\u1200', '\u1380'],
    ['ja', '\u3040', '\ua000'],
    ['zh zh-Hans zh-Hant', '\u4e00', '\ua000'],
    ['ko', '\uac00', '\ud7b0'],
  ].flatMap(([languages, first, after]) => languages.split(' ').map((each) => [each, [first, after]])),
)

/** The name in one language. Many places say theirs only in the letters used there, some add it in Latin letters. */
function nameIn(lang) {
  const [name, latin] = [
    ['get', 'name'],
    ['get', 'name:latin'],
  ]
  // some streets have a number and no name: the last '' keeps the map from warning about them
  if (lang === 'local') return ['coalesce', name, '']
  if (!Object.hasOwn(SCRIPTS, lang)) return ['coalesce', ['get', `name:${lang}`], latin, name, '']
  const [first, after] = SCRIPTS[lang]
  const text = ['to-string', name]
  const readable = ['all', ['>=', text, first], ['<', text, after]]
  return ['coalesce', ['get', `name:${lang}`], ['case', readable, text, ['coalesce', latin, name, '']]]
}

/**
 * The expressions a style uses for its names.
 * `portable` leaves out what only newer versions of MapLibre can do.
 */
export function spelling({ colors, lang, portable }) {
  const plain = nameIn(lang)
  const local = ['coalesce', ['get', 'name:nonlatin'], '']
  const small = colors.capitals === false
  const capitals = (text) => (portable ? ['upcase', text] : replaceAll(['upcase', text], PLAIN_CAPITALS))

  // in Greece towns have a name in Latin letters, but many streets, quarters and shops have none
  const inLatin = !portable && lang !== 'local' && lang !== 'el'
  const known = ['any', ['has', `name:${lang}`], ['has', 'name:latin']]
  const everyday = {
    plain: inLatin ? ['case', known, plain, inSmallLetters(plain)] : plain,
    capitals: inLatin ? ['case', known, ['upcase', plain], inCapitals(plain)] : capitals(plain),
  }
  everyday.title = small ? everyday.plain : everyday.capitals

  /** The name, and in smaller letters below it the one people use there. */
  const withLocal = (text, below) => {
    if (!colors.twoNames || portable || lang === 'local') return text
    const [said, line] = [
      ['var', 'said'],
      ['concat', '\n', below],
    ]
    const second = ['case', ['any', ['==', local, ''], ['==', below, said]], '', line]
    return ['let', 'said', text, ['format', said, {}, second, { 'font-scale': 0.82 }]]
  }

  return { plain, title: small ? plain : capitals(plain), everyday, local, capitals, withLocal }
}
