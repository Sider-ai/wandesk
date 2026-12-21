import type { AppManifest } from '@wandesk/shared/apps/catalog'
export const order = 7
export default {
    id: "settings",
    name: {
      zh: "设置",
      en: "Settings",
    },
    sub: {
      zh: "壁纸、语言与账户",
      en: "Wallpaper, language & account",
    },
    category: "system",
    runtime: "native",
    extensions: [],
  } satisfies AppManifest
