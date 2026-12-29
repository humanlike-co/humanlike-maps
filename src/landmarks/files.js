// Fetches the landmarks: their list once, and each model, badge and drawing when the map needs it.

export function landmarkFiles({ url, fetch }) {
  const base = url.endsWith('/') ? url : `${url}/`
  const pictures = new Map()
  let houses

  const get = async (path) => {
    const answer = await fetch(base + path)
    if (!answer.ok) throw new Error(`humanlike-maps: no ${base}${path} (${answer.status})`)
    return answer
  }

  return {
    list: async () => (await get('index.json')).json(),

    /** Which houses of the map the landmarks stand in for. Without this file all houses stay. */
    houses() {
      houses ??= get('houses.json')
        .then((answer) => answer.json())
        .catch((error) => (console.warn(error.message), {}))
      return houses
    },

    async model(id) {
      const model = await (await get(`models/${id}.json`)).json()
      const [roof, walls] = await Promise.all([decoded(model.roof), model.walls && decoded(model.walls)])
      return { ...model, roof, walls }
    },

    /** A badge or a drawing. It stays in memory, the page and the map both show it. */
    picture(path) {
      if (!pictures.has(path)) {
        const picture = get(path).then(async (answer) => decoded(URL.createObjectURL(await answer.blob())))
        picture.catch(() => pictures.delete(path))
        pictures.set(path, picture)
      }
      return pictures.get(path)
    },
  }
}

async function decoded(url) {
  const image = new Image()
  image.src = url
  await image.decode()
  return image
}

/** The pixels of a picture, as `map.addImage` wants them. */
export function pixels(image, width = image.naturalWidth, height = image.naturalHeight) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context.drawImage(image, 0, 0, width, height)
  return context.getImageData(0, 0, width, height)
}

/** A clear picture that holds the place of one that is still on its way. */
export const clearPicture = (width, height = width) => ({ width, height, data: new Uint8Array(4 * width * height) })
