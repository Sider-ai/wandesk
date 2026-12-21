import type { AppManifest } from '@wandesk/shared/apps/catalog'
export const order = 1
export default {
    id: "files",
    name: {
      zh: "文件",
      en: "Files",
    },
    sub: {
      zh: "云桌面文件管理",
      en: "Cloud Desktop files",
    },
    category: "system",
    runtime: "native",
    extensions: [],
  } satisfies AppManifest
