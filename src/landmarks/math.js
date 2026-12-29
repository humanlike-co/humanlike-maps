export const RADIAN = Math.PI / 180
export const EARTH = 40075016.686 // metres around the equator

export const clamp = (value, low, high) => Math.max(low, Math.min(high, value))

/** Starts and ends slowly, between 0 and 1. */
export const ease = (value) => value * value * (3 - 2 * value)

/** Longitude and latitude as places on the square world of web maps, 0 to 1. */
export const worldX = (lon) => (lon + 180) / 360
export const worldY = (lat) => (1 - Math.asinh(Math.tan(lat * RADIAN)) / Math.PI) / 2

/** One metre at a latitude, on that square world. */
export const metre = (lat) => 1 / (EARTH * Math.cos(lat * RADIAN))
