// How names are compared while someone types. Nothing else is needed here, so the build (vite.js) cuts the list of places in the same way.
const LETTERS = { ς: 'σ', œ: 'oe', æ: 'ae', ß: 'ss', ø: 'o', ł: 'l', đ: 'd', ı: 'i' }

/** Letters without accents and capitals: 'Καφές' → 'καφεσ', 'Cœur' → 'coeur' */
export const plain = (text = '') => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[ςœæßøłđı]/g, (c) => LETTERS[c]).trim()

/** The words of a name with a blank between them, in every way people write it: 'Rue Saint-Antoine' → ['rue saint antoine'], "St. Paul's" → ['st paul s', 'st pauls'] */
export const written = (text) => {
  const letters = plain(text), words = (gap) => letters.replace(/['’‘´`]/g, gap).split(/[\s\-–(),/.&:!]+/).filter(Boolean).join(' ')
  return /['’‘´`]/.test(letters) ? [words(' '), words('')] : [words('')]
}
