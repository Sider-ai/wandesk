import type { AppManifest } from '@wandesk/shared/apps/catalog'
export const order = 2
export default {
    id: "store",
    name: {
      zh: "应用商店",
      en: "App Store",
    },
    sub: {
      zh: "安装与管理 开源应用",
      en: "Install & manage open-source apps",
    },
    category: "system",
    runtime: "native",
    extensions: [],
  } satisfies AppManifest
