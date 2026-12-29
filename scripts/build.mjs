// Joins the code into dist/: one file for `import`, one for a plain <script>. The demo page has its own copy of the
// second, so that it always shows the code of this repository.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const { version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const banner = `/*! humanlike-maps ${version} | MIT | earcut (c) Mapbox, ISC | place icons from Maki, CC0 */`
const root = fileURLToPath(new URL('..', import.meta.url))
const common = {
  absWorkingDir: root,
  entryPoints: ['src/index.js'],
  bundle: true,
  target: 'es2022',
  banner: { js: banner },
}

await Promise.all([
  build({ ...common, format: 'esm', outfile: 'dist/humanlike-maps.mjs' }),
  build({
    ...common,
    format: 'iife',
    globalName: 'HumanlikeMaps',
    minify: true,
    outfile: 'dist/humanlike-maps.min.js',
  }),
])
const copy = (from, to) => fs.copyFileSync(new URL(`../${from}`, import.meta.url), new URL(`../${to}`, import.meta.url))
copy('src/index.d.ts', 'dist/humanlike-maps.d.ts')
copy('dist/humanlike-maps.min.js', 'docs/humanlike-maps.min.js')
for (const file of fs.readdirSync(new URL('../dist/', import.meta.url))) {
  console.log(file, Math.round(fs.statSync(new URL(`../dist/${file}`, import.meta.url)).size / 1024), 'KB')
}
