// 桌面和设置缩略图共用同一份壁纸清单。

type Stop = [offset: number, color: string, opacity?: number]

const stopTags = (stops: Stop[]) =>
  stops
    .map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a === undefined ? '' : ` stop-opacity="${a}"`}/>`)
    .join('')

const linear = (id: string, x1: number, y1: number, x2: number, y2: number, stops: Stop[]) =>
  `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stopTags(stops)}</linearGradient>`

const radial = (id: string, cx: number, cy: number, r: number, stops: Stop[], squash = 1) =>
  `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${r}"` +
  (squash === 1 ? '' : ` gradientTransform="translate(${cx} ${cy}) scale(1 ${squash}) translate(${-cx} ${-cy})"`) +
  `>${stopTags(stops)}</radialGradient>`

const blur = (id: string, deviation: number) =>
  `<filter id="${id}" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${deviation}"/></filter>`

const cover = (paint: string) => `<rect width="1600" height="1000" fill="${paint}"/>`

// 确定性伪随机：同一个种子永远得到同一片星空
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647

const stars = (seed: number, count: number, maxY: number, color: string) => {
  const next = seeded(seed)
  let out = ''
  for (let i = 0; i < count; i++) {
    const x = Math.round(next() * 1600)
    const y = Math.round(next() * maxY)
    const r = (0.45 + next() * next() * 1.2).toFixed(2)
    const o = (0.2 + next() * 0.6).toFixed(2)
    out += `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" opacity="${o}"/>`
  }
  return out
}

// 海盐玻璃：四根斜置的磨砂玻璃柱，受右上方的光，在浅青底面上投下柔影
const saltPill = (x: number, y: number, w: number, h: number) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${w / 2}"/>`
const saltPills =
  saltPill(560, 640, 170, 760) +
  saltPill(800, 250, 230, 1100) +
  saltPill(1060, 90, 280, 1300) +
  saltPill(1370, 380, 200, 1000)
const salt =
  `<defs>` +
  linear('salt-base', 0, 0, 1600, 1000, [
    [0, '#f7faf9'],
    [0.45, '#e9f1f1'],
    [1, '#d2e4e8'],
  ]) +
  radial('salt-light', 1340, 40, 900, [
    [0, '#ffffff', 0.95],
    [0.5, '#ffffff', 0.3],
    [1, '#ffffff', 0],
  ]) +
  `<linearGradient id="salt-glass" x1="0" y1="0" x2="1" y2="0">` +
  stopTags([
    [0, '#ffffff', 0.85],
    [0.16, '#ffffff', 0.34],
    [0.58, '#d6eaed', 0.2],
    [0.86, '#a9ced7', 0.36],
    [1, '#ffffff', 0.7],
  ]) +
  `</linearGradient>` +
  `<linearGradient id="salt-rim" x1="0" y1="0" x2="1" y2="0">${stopTags([
    [0, '#ffffff', 0.95],
    [0.5, '#ffffff', 0.25],
    [1, '#ffffff', 0.8],
  ])}</linearGradient>` +
  blur('salt-soft', 26) +
  `</defs>` +
  cover('url(#salt-base)') +
  cover('url(#salt-light)') +
  `<g transform="rotate(24 1100 560)">` +
  `<g transform="translate(52 22)" fill="#6c9daa" opacity="0.24" filter="url(#salt-soft)">${saltPills}</g>` +
  `<g fill="url(#salt-glass)" stroke="url(#salt-rim)" stroke-width="1.6">${saltPills}</g>` +
  `</g>`

// 阳极拉丝钛（Fable 01）：横向极细拉丝的阳极氧化钛板，冷灰顶光沿丝路扫过一道哑光高光
const titanium =
  `<defs>` +
  linear('titanium-base', 0, 0, 0, 1000, [
    [0, '#0d0e11'],
    [1, '#060607'],
  ]) +
  radial(
    'titanium-top',
    800,
    -100,
    1220,
    [
      [0, '#c6ccd8', 0.22],
      [0.45, '#7a8294', 0.07],
      [0.75, '#7a8294', 0],
    ],
    0.56,
  ) +
  linear('titanium-sheen', 0, 0, 1600, 280, [
    [0, '#ffffff', 0],
    [0.22, '#ffffff', 0],
    [0.46, '#ffffff', 0.045],
    [0.6, '#ffffff', 0],
    [1, '#ffffff', 0],
  ]) +
  radial(
    'titanium-mp',
    800,
    0,
    1480,
    [
      [0, '#ffffff', 1],
      [0.55, '#ffffff', 0.6],
      [1, '#ffffff', 0],
    ],
    0.62,
  ) +
  `<mask id="titanium-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="1600" height="1000">${cover('url(#titanium-mp)')}</mask>` +
  `<filter id="titanium-grain" filterUnits="userSpaceOnUse" x="0" y="0" width="1600" height="1000" color-interpolation-filters="sRGB">` +
  `<feTurbulence type="fractalNoise" baseFrequency="0.006 0.9" numOctaves="2" seed="7" stitchTiles="stitch"/>` +
  `<feColorMatrix values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1.1 -0.32"/>` +
  `</filter>` +
  `</defs>` +
  cover('url(#titanium-base)') +
  cover('url(#titanium-top)') +
  cover('url(#titanium-sheen)') +
  `<rect width="1600" height="1000" filter="url(#titanium-grain)" opacity="0.44" mask="url(#titanium-mask)"/>`

// 等高地形（Fable 08）：噪声场切出的等高线，疏密随坡度自然变化，像一张夜间测绘图
const CONTOUR_BANDS = Array.from({ length: 32 }, () => '0 0 0 1').join(' ')
const contour =
  `<defs>` +
  linear('contour-base', 0, 0, 0, 1000, [
    [0, '#090c0b'],
    [1, '#050606'],
  ]) +
  radial(
    'contour-emerald',
    992,
    0,
    1080,
    [
      [0, '#4aa078', 0.18],
      [0.7, '#4aa078', 0],
    ],
    0.58,
  ) +
  radial(
    'contour-warm',
    160,
    800,
    780,
    [
      [0, '#b4a060', 0.08],
      [0.72, '#b4a060', 0],
    ],
    0.6,
  ) +
  radial(
    'contour-mp',
    1060,
    240,
    1420,
    [
      [0, '#ffffff', 1],
      [0.55, '#ffffff', 0.48],
      [1, '#ffffff', 0],
    ],
    0.66,
  ) +
  `<mask id="contour-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="1600" height="1000">${cover('url(#contour-mp)')}</mask>` +
  `<filter id="contour-topo" filterUnits="userSpaceOnUse" x="0" y="0" width="1600" height="1000" color-interpolation-filters="sRGB">` +
  `<feTurbulence type="fractalNoise" baseFrequency="0.0038" numOctaves="2" seed="23"/>` +
  `<feComponentTransfer><feFuncA type="discrete" tableValues="${CONTOUR_BANDS}"/></feComponentTransfer>` +
  `<feColorMatrix values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1 0"/>` +
  `<feGaussianBlur stdDeviation="0.4"/>` +
  `</filter>` +
  `</defs>` +
  cover('url(#contour-base)') +
  cover('url(#contour-emerald)') +
  cover('url(#contour-warm)') +
  `<rect width="1600" height="1000" filter="url(#contour-topo)" opacity="0.22" mask="url(#contour-mask)"/>`

// 海盐玻璃（深色配套：深海磨砂玻璃）
const saltDark =
  `<defs>` +
  linear('saltd-base', 0, 0, 1600, 1000, [
    [0, '#080e14'],
    [0.5, '#0c1822'],
    [1, '#102430'],
  ]) +
  radial('saltd-light', 1340, 40, 860, [
    [0, '#56c2d6', 0.24],
    [0.5, '#3b8ea5', 0.08],
    [1, '#3b8ea5', 0],
  ]) +
  `<linearGradient id="saltd-glass" x1="0" y1="0" x2="1" y2="0">` +
  stopTags([
    [0, '#8fe3f5', 0.2],
    [0.18, '#5eb5cc', 0.07],
    [0.58, '#1a3848', 0.16],
    [0.88, '#0b1822', 0.28],
    [1, '#a5ebf8', 0.18],
  ]) +
  `</linearGradient>` +
  `<linearGradient id="saltd-rim" x1="0" y1="0" x2="1" y2="0">${stopTags([
    [0, '#b6f0fc', 0.34],
    [0.5, '#68b8cc', 0.08],
    [1, '#b6f0fc', 0.26],
  ])}</linearGradient>` +
  blur('saltd-soft', 26) +
  `</defs>` +
  cover('url(#saltd-base)') +
  cover('url(#saltd-light)') +
  `<g transform="rotate(24 1100 560)">` +
  `<g transform="translate(52 22)" fill="#02060a" opacity="0.58" filter="url(#saltd-soft)">${saltPills}</g>` +
  `<g fill="url(#saltd-glass)" stroke="url(#saltd-rim)" stroke-width="1.4">${saltPills}</g>` +
  `</g>`

// 奇点（静态缩略图 & WebGL 降级图；桌面实际由 SingularityWallpaper 实时动态渲染）
const singularityThumb =
  `<defs>` +
  radial('sing-bg', 960, 500, 920, [
    [0, '#121024'],
    [0.55, '#06070d'],
    [1, '#020205'],
  ]) +
  radial('sing-halo', 960, 500, 320, [
    [0, '#000000', 1],
    [0.42, '#000000', 1],
    [0.52, '#ffffff', 0.92],
    [0.62, '#6ea8ff', 0.55],
    [0.76, '#8b5cff', 0.22],
    [1, '#8b5cff', 0],
  ]) +
  linear('sing-disk', 460, 500, 1460, 500, [
    [0, '#8b5cff', 0],
    [0.18, '#ff6fa8', 0.72],
    [0.36, '#fff3e0', 0.96],
    [0.5, '#ffffff', 1],
    [0.66, '#38bdf8', 0.82],
    [0.84, '#6a5cff', 0.52],
    [1, '#6a5cff', 0],
  ]) +
  blur('sing-soft', 16) +
  `</defs>` +
  cover('url(#sing-bg)') +
  stars(73, 130, 1000, '#dbeafe') +
  `<g transform="rotate(-8 960 500)">` +
  `<ellipse cx="960" cy="500" rx="460" ry="76" fill="url(#sing-disk)" opacity="0.45" filter="url(#sing-soft)"/>` +
  `<ellipse cx="960" cy="500" rx="430" ry="30" fill="url(#sing-disk)" opacity="0.92"/>` +
  `<circle cx="960" cy="500" r="145" fill="url(#sing-halo)"/>` +
  `<circle cx="960" cy="500" r="108" fill="#000000"/>` +
  `<path d="M540 504 Q960 532 1380 496" fill="none" stroke="url(#sing-disk)" stroke-width="10" stroke-linecap="round" opacity="0.92"/>` +
  `</g>`

const cloudSeaThumb =
  '<defs>' +
  linear('sea-sky', 0, 0, 0, 550, [
    [0, '#dce7ef'],
    [1, '#f1f4f7'],
  ]) +
  linear('sea-water', 0, 530, 0, 1000, [
    [0, '#e9eff4'],
    [1, '#bbcddc'],
  ]) +
  radial('sea-light', 1140, 290, 630, [
    [0, '#fffaf1', 0.65],
    [1, '#fffaf1', 0],
  ]) +
  '</defs>' +
  cover('url(#sea-sky)') +
  cover('url(#sea-light)') +
  '<path d="M0 531Q370 536 710 524T1600 530V1000H0Z" fill="url(#sea-water)"/>' +
  '<path d="M0 670Q395 638 760 669T1600 656M0 809Q380 764 840 809T1600 787" fill="none" stroke="#f7fafc" stroke-opacity=".45" stroke-width="15"/>'

export interface Wallpaper {
  readonly id: string
  readonly name: keyof import('../lib/i18n').DesktopMessages
  readonly dark: boolean
  readonly art?: string
  readonly darkArt?: string
  readonly motion?: 'cloud-sea' | 'singularity'
  readonly src?: string
}

export const WALLPAPERS = [
  { id: 'cloud-sea', name: 'uiSeaOfClouds', dark: false, art: cloudSeaThumb, motion: 'cloud-sea' },
  { id: 'singularity', name: 'uiSingularity', dark: true, art: singularityThumb, motion: 'singularity' },
  { id: 'contour', name: 'uiGentleSlope', dark: false, src: '/wallpapers/contour-gentle.svg' },
  { id: 'night-contour', name: 'uiNightContours', dark: true, art: contour },
  { id: 'birch', name: 'uiBirchWood', dark: false, src: '/wallpapers/birch.svg' },
  { id: 'titanium', name: 'uiBrushedTitanium', dark: true, art: titanium },
  { id: 'salt', name: 'uiSeaGlass', dark: false, art: salt, darkArt: saltDark },
  { id: 'aurora-night', name: 'uiAuroraNight', dark: true, src: '/wallpapers/aurora.svg' },
] as const satisfies readonly Wallpaper[]

export type WallpaperId = (typeof WALLPAPERS)[number]['id']

export function normalizeWallpaperId(raw: string | null | undefined): WallpaperId {
  if (!raw) return WALLPAPERS[0].id
  return WALLPAPERS.find((w) => w.id === raw)?.id ?? WALLPAPERS[0].id
}

export function wallpaperById(id: WallpaperId): Wallpaper {
  return WALLPAPERS.find((w) => w.id === id) || WALLPAPERS[0]
}

export function resolveWallpaperArt(
  wp: Wallpaper,
  darkMode: boolean,
): { art: string; isDarkWall: boolean } {
  if (darkMode && wp.darkArt) {
    return { art: wp.darkArt, isDarkWall: true }
  }
  return { art: wp.art || '', isDarkWall: wp.dark }
}
