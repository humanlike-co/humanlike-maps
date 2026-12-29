// Small drawings of our own: the tiles of the layers, and the picture of a place without a photo.
const LAND = '<path fill="#f1f3f2" d="M0 0h48v48H0z"/>'
const TILES = {
  transit: `${LAND}<path fill="#d9ecdf" d="M0 0h20L12 17 0 20z"/><path fill="none" stroke="#fff" stroke-width="6" d="M-4 40 52 22M30-4 20 52"/><path fill="none" stroke="#3f6fd8" stroke-width="4" d="M-4 32C14 30 22 20 34 16S48 8 52 6"/><path fill="none" stroke="#c0443a" stroke-width="4" d="M8 52C12 40 26 38 32 32S42 20 52 22"/><circle cx="31" cy="17" r="4" fill="#fff" stroke="#24324a" stroke-width="2"/>`,
  bike: `${LAND}<path fill="#c3e8cb" d="M0 0h48v18C36 24 26 12 14 18S4 26 0 26z"/><path fill="none" stroke="#fff" stroke-width="7" d="M-4 34C14 34 20 26 52 30"/><path fill="none" stroke="#1c8a4c" stroke-width="3.500" d="M-4 44C10 26 20 40 28 22S40 6 52 4"/><path fill="none" stroke="#1c8a4c" stroke-width="2.200" stroke-dasharray="3 3" d="M28 52C30 42 40 40 52 42"/>`,
  terrain: '<path fill="#d8e3cf" d="M0 0h48v48H0z"/><path fill="#b9c9a9" d="M0 48V30L13 15l9 9 9-14 17 21v17z"/><path fill="#93a884" d="M13 15l9 9-7 24H3l8-19zM31 10l17 21v17H33l3-22z"/><path fill="#fff" fill-opacity=".85" d="M31 10l5 6-3 3-2-2-4 2zM13 15l3.500 3.500-2.500 2-2-1.500-2.500 1z"/>',
  street: '<path fill="#bfe3f4" d="M0 0h48v26H0z"/><path fill="#d3d7da" d="M0 26h48v22H0z"/><path fill="#eceff1" d="M0 6h13v24H0zM35 2h13v28H35z"/><path fill="#c2c8cc" d="M3 11h3v4H3zM8 11h3v4H8zM3 19h3v4H3zM8 19h3v4H8zM38 7h3v4h-3zM43 7h3v4h-3zM38 15h3v4h-3zM43 15h3v4h-3z"/><path fill="#8d969c" d="M20 26h8l10 22H10z"/><path fill="none" stroke="#fff" stroke-width="1.800" stroke-dasharray="4 4" d="M24 28v20"/><circle cx="24" cy="21" r="6.500" fill="#19a7ce" stroke="#fff" stroke-width="2"/>',
  reach: `${LAND}<path fill="none" stroke="#fff" stroke-width="6" d="M-4 16 52 34M14-4 28 52"/><path fill="#38a7b6" fill-opacity=".28" d="M24 5c10-1 18 6 18 17s-7 21-19 20S5 33 6 21 14 6 24 5z"/><path fill="#007b8b" fill-opacity=".34" d="M24 14c6-1 10 4 10 9s-5 11-11 10-9-5-8-11 4-7 9-8z"/><circle cx="24" cy="24" r="4" fill="#00505c" stroke="#fff" stroke-width="2"/>`,
  measure: `${LAND}<path fill="#d9ecdf" d="M48 0v18L28 0z"/><path fill="none" stroke="#fff" stroke-width="6" d="M-4 30 52 12"/><path fill="none" stroke="#1f1f1f" stroke-width="2.500" d="M10 38 38 11"/><g fill="#fff" stroke="#1f1f1f" stroke-width="2.200"><circle cx="10" cy="38" r="3.600"/><circle cx="24" cy="24.500" r="3"/><circle cx="38" cy="11" r="3.600"/></g>`,
  standard: `${LAND}<path fill="#c5ead0" d="M0 0h22L14 20 0 24z"/><path fill="#a9dcf2" d="M48 48H27C29 38 40 37 48 29z"/><path fill="none" stroke="#fff" stroke-width="5" d="M-4 36 52 6M20-4 30 52"/><path fill="none" stroke="#8fa3c0" stroke-width="4" d="M-4 26C14 28 26 14 52 18"/>`,
  satellite: '<path fill="#5b6a49" d="M0 0h48v48H0z"/><path fill="#46573b" d="M0 0h22L14 20 0 24z"/><path fill="#2f5a6b" d="M48 48H27C29 38 40 37 48 29z"/><path fill="#a39b86" d="M26 8l9 3-3 8-9-3zM8 30l8 3-3 9-8-3zM36 14l8 3-3 7-7-2z"/><path fill="none" stroke="#b9b39f" stroke-width="2.500" d="M-4 26C14 28 26 14 52 18M20-4 30 52"/>',
}
export const tile = (name) => `<svg viewBox="0 0 48 48" aria-hidden="true">${TILES[name]}</svg>`

/** A quiet hillside town, for places without a photo */
export const town = `<svg class="town" viewBox="0 0 408 240" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
  <path class="a" d="M0 240v-70c40-34 78-52 120-44 36 7 52 30 92 24 52-8 74-58 122-58 34 0 56 22 74 40v108z"/>
  <path class="b" d="M250 116h64v-8l-32-16-32 16zM256 120h8v26h-8zM271 120h8v26h-8zM286 120h8v26h-8zM301 120h8v26h-8zM246 148h72v7h-72z"/>
  <path class="c" d="M0 240v-34h26v-22h34v22h18v-40l20-14 20 14v40h16v-20h40v20h20v-44h30v44h22v-28h36v28h18v-52l17-12 17 12v52h22v-18h34v18h18v34z"/>
  <path class="d" d="M34 194h6v8h-6zM46 194h6v8h-6zM90 176h7v10h-7zM102 176h7v10h-7zM146 196h7v8h-7zM160 196h7v8h-7zM202 172h6v9h-6zM214 172h6v9h-6zM202 188h6v9h-6zM214 188h6v9h-6zM256 188h7v8h-7zM270 188h7v8h-7zM318 166h6v9h-6zM330 166h6v9h-6zM368 196h7v8h-7z"/>
</svg>`
