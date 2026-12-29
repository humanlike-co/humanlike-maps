// Opening hours as OpenStreetMap writes them, read for a given day: node tests/hours.mjs
import MapUI from '../map-ui.mjs'

const CASES = [ // the hours, a day, and what the week from that day on looks like, Monday first
  ['Mo-Fr 09:00-17:00; Sa 10:00-14:00', '2026-12-28', '9-17 9-17 9-17 9-17 9-17 10-14 -'],
  ['Mo-Fr 08:00-12:00, We 14:00-18:00', '2026-12-28', '8-12 8-12 8-12,14-18 8-12 8-12 - -'],
  ['Mo-Su 18:00-02:00', '2026-12-28', '18-26 18-26 18-26 18-26 18-26 18-26 18-26'],
  ['24/7; Dec 31 off', '2026-12-28', '0-24 0-24 0-24 - 0-24 0-24 0-24'],
  ['Mar 29-Sep 30 08:30-19:15; Oct 01-Oct 24 08:30-18:30; Oct 25-Feb 28 08:30-16:30; Jan 01 off; Dec 25 off', '2026-12-28', '8.5-16.5 8.5-16.5 8.5-16.5 8.5-16.5 - 8.5-16.5 8.5-16.5'],
  ['09:30-23:45; Jun 21-Sep 02: 09:00-00:45; Jul 14,Jul 15 off', '2026-07-13', '9-24.75 - - 9-24.75 9-24.75 9-24.75 9-24.75'],
  ['Apr-Oct: Mo-Su 08:00-20:00; Nov-Mar: 08:30-15:30', '2026-10-29', '8.5-15.5 8.5-15.5 8.5-15.5 8-20 8-20 8-20 8.5-15.5'],
  ['Fr-Sa 10:00-18:00; Aug off; Dec 25-26 off; PH off', '2026-08-28', '- - - - - - -'],
  ['Mo-Su 10:00-18:00; Dec 25-Jan 10 off', '2027-01-07', '10-18 10-18 10-18 - - - -'],
  ['2026 Dec 01-2027 Jan 01 10:00-14:00', '2026-12-28', '10-14 10-14 10-14 10-14 10-14 - -'],
  ['Mo-Sa 12:00-22:00; easter -41 days off', '2026-12-28', '12-22 12-22 12-22 12-22 12-22 12-22 -'],
  ['Mo-Fr 09:00-17:00 "by appointment"', '2026-12-28', '9-17 9-17 9-17 9-17 9-17 - -'],
  // what nobody can know from the text stays unknown
  ['Dec 25-26 off', '2026-12-28', null], ['09:00+', '2026-12-28', null], ['sunrise-sunset', '2026-12-28', null], ['"by appointment"', '2026-12-28', null], ['Apr-Oct', '2026-12-28', null], ['', '2026-12-28', null],
]
const TEXTS = [['Dec 25-26,Dec 31-Jan 03 off', 'Dec 25-26, Dec 31-Jan 03 closed'], ['"by appointment"', 'By appointment'], ['Mo-Sa 09:00+; PH off', 'Mon-Sat from 09:00, public holidays closed']]
const short = (week) => week && week.map((spans) => spans.map(([a, b]) => `${a / 60}-${b / 60}`).join() || '-').join(' ')
let wrong = 0
const same = (what, is, wanted) => { if (is !== wanted) { wrong++; console.log(`✗ ${what}\n    is     ${is}\n    wanted ${wanted}`) } }
for (const zone of ['Europe/Athens', 'America/New_York', 'Pacific/Auckland']) for (const [hours, day, wanted] of CASES) same(`${hours} on ${day}`, short(MapUI.weekOf(hours, zone, new Date(`${day}T${zone.startsWith('Pacific') ? '01' : '15'}:00:00Z`))), wanted)
for (const [hours, wanted] of TEXTS) same(hours, MapUI.hoursText(hours), wanted)
console.log(wrong ? `${wrong} wrong` : `opening hours: ${CASES.length * 3 + TEXTS.length} right`)
process.exit(wrong ? 1 : 0)
