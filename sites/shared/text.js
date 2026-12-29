// The first sentence of an article says in brackets how a name is spoken and how other alphabets write it. A card on a
// map does without that: 'Coit Tower ( KOYT; also known as Coit Memorial Tower)' → 'Coit Tower (also known as …)'.
const SPOKEN = /[ɐ-ʯʰ-˿]|^[\s,]*$|^\s+[A-Z]{2,}|^\s*[A-Za-z][\w ]*:|^\s*(lit\.|literally|pronounced|romani[sz]ed|listen)/
const FOREIGN = /[Ѐ-ӿ֐-ۿऀ-ॿ฀-๿぀-ヿ一-鿿가-힯]/ // Cyrillic, Hebrew, Arabic, Hindi, Thai, Japanese, Chinese, Korean
const GREEK = /[Ͱ-Ͽἀ-῿]/

export function clean(text = '') {
  const greek = /[Ͱ-Ͽἀ-῿]{3}/.test(text.slice(0, 60).replace(/\(.*/, '')) // in a Greek text Greek letters are nothing special
  const extra = (part) => SPOKEN.test(part) || FOREIGN.test(part) || (!greek && GREEK.test(part))
  let out = '', inside = '', depth = 0
  for (const c of text) {
    if (c === ')' && depth === 1) {
      const kept = inside.split(';').filter((part) => !extra(part)).map((part) => part.replace(/^[\s,]+/, '').trimEnd())
      out = kept.length ? `${out}(${kept.join('; ')})` : out.trimEnd()
    } else if (depth) inside += c
    else if (c === '(') inside = ''
    else out += c
    if (c === '(') depth++
    if (c === ')' && depth) depth--
  }
  if (depth) out += `(${inside}`
  return out.replace(/\s+/g, ' ').replace(/ ([,.;])/g, '$1').trim()
}
