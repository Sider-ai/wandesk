import { appEntryPath, packagesDir } from '../ui-build'
import fs from 'node:fs'
import {createHash} from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, transformWithEsbuild, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// 开发时页面跑在 Vite 上，接口、应用和实时通道转给本机 Server（默认 localhost:8787）。
const server = process.env.WANDESK_API_TARGET || `http://127.0.0.1:9600`
const SDK_DIR = path.join(packagesDir, 'sdk')

function bundleAppSdk(): Plugin {
  let outDir = 'dist'
  return {
    name: 'bundle-app-sdk',
    apply: 'build',
    configResolved(cfg) {
      outDir = path.resolve(cfg.root, cfg.build.outDir)
    },
    async closeBundle() {
      const assets = fs.readdirSync(path.join(outDir,'assets')).map(name => '/assets/'+name)
      const version = createHash('sha256').update(assets.join(' ')).digest('hex').slice(0,16)
      const sw=fs.readFileSync(fileURLToPath(new URL('./sw.js',import.meta.url)),'utf8')
      fs.writeFileSync(path.join(outDir,'sw.js'),sw.replace('BUILD_ID',version).replace('BUILD_FILES',JSON.stringify(['/index.html',...assets])))
      const appsOut = path.join(outDir, 'apps')
      fs.mkdirSync(appsOut, { recursive: true })
      const runSrcFile = path.join(SDK_DIR, 'wandesk-run.js')
      const sdkSrcFile = path.join(SDK_DIR, 'wandesk-sdk.js')
      for (const f of [runSrcFile, sdkSrcFile]) {
        if (!fs.existsSync(f)) throw new Error(`Missing required SDK runtime file: ${f}`)
      }
      const runMin = await transformWithEsbuild(fs.readFileSync(runSrcFile, 'utf8'), runSrcFile, {
        loader: 'js',
        minify: true,
        target: 'es2022',
      })
      const runHash = createHash('sha256').update(runMin.code).digest('hex')
      fs.writeFileSync(path.join(appsOut, 'wandesk-run.js'), runMin.code, 'utf8')

      const localesSrc = path.join(SDK_DIR, 'locales')
      const locales = Object.fromEntries(fs.readdirSync(localesSrc).filter(name=>name.endsWith('.json')).sort().map(name=>[
        name.slice(0,-5),createHash('sha256').update(fs.readFileSync(path.join(localesSrc,name))).digest('hex')
      ]))
      fs.cpSync(localesSrc, path.join(appsOut, 'locales'), { recursive: true })
      const sdkSrc = fs.readFileSync(sdkSrcFile, 'utf8').replaceAll('__WANDESK_RUN_VERSION__', runHash)
        .replace('"__WANDESK_LOCALE_HASHES__"', JSON.stringify(locales))
      const sdkMin = await transformWithEsbuild(sdkSrc, sdkSrcFile, {
        loader: 'js',
        minify: true,
        target: 'es2022',
      })
      const sdkHash = createHash('sha256').update(sdkMin.code).digest('hex')
      fs.writeFileSync(path.join(appsOut, 'wandesk-sdk.js'), sdkMin.code, 'utf8')
      fs.writeFileSync(
        path.join(appsOut, 'sdk-manifest.json'),
        JSON.stringify({ sdk: sdkHash, run: runHash, locales }),
        'utf8',
      )
    },
  }
}

const icons = fileURLToPath(new URL('./public/icons/', import.meta.url))
const iconHash = createHash('sha256')
for (const name of fs.readdirSync(icons, { recursive: true }).sort()) {
  const file = path.join(icons, name)
  if (fs.statSync(file).isFile()) iconHash.update(name).update(fs.readFileSync(file))
}

const now = new Date()
const buildVersion = `2.0.${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`

export default defineConfig({
  resolve: { alias: { "@wandesk": packagesDir } },
  define: {
    'import.meta.env.VITE_ICON_HASH': JSON.stringify(iconHash.digest('hex')),
    'import.meta.env.VITE_BUILD_VERSION': JSON.stringify(buildVersion),
  },
  appType:'mpa',build:{outDir:'../../dist/ui',emptyOutDir:true},
  plugins: [react(), bundleAppSdk(), {
    name: 'wandesk-app-entry',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url && appEntryPath.test(req.url.split('?')[0])) req.url = '/index.html'
        next()
      })
    },
  }],
  server: {
    proxy: {
      '/api': { target: server, ws: true },
      '/apps': server,
      '/admin': server,
      '/.well-known': server,
    },
  },
})
