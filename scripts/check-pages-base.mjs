import fs from 'node:fs'

const html = fs.readFileSync('dist/index.html', 'utf8')
const css = fs
  .readdirSync('dist/assets')
  .filter((name) => name.endsWith('.css'))
  .map((name) => fs.readFileSync(`dist/assets/${name}`, 'utf8'))
  .join('\n')

if (!html.includes('/datum/assets/')) {
  console.error('index.html is missing /datum/assets/ URLs')
  process.exit(1)
}

const rootAbsolute = /(?:src|href)="\/(?!datum\/)[^"]+"/
if (rootAbsolute.test(html)) {
  console.error('index.html has a root-absolute URL that skips /datum/')
  console.error(html)
  process.exit(1)
}

if (/url\(\/(?!datum\/)/.test(css)) {
  console.error('CSS has a root-absolute url() that skips /datum/')
  process.exit(1)
}

const manifest = JSON.parse(fs.readFileSync('dist/manifest.webmanifest', 'utf8'))
if (manifest.start_url !== '/datum/' || manifest.scope !== '/datum/') {
  console.error('manifest start_url and scope must be /datum/')
  process.exit(1)
}
if (!String(manifest.icons?.[0]?.src).startsWith('/datum/')) {
  console.error('manifest icon must live under /datum/')
  process.exit(1)
}

if (!fs.existsSync('dist/.nojekyll')) {
  console.error('dist/.nojekyll is missing')
  process.exit(1)
}

console.log('Project-site paths point at /datum/')
