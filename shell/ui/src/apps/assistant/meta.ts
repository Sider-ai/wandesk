import type { AppManifest } from '@wandesk/shared/apps/catalog'
export const order = 0
export default {
    id: "assistant",
    name: {
      zh: "助理",
      en: "Assistant",
    },
    sub: {
      zh: "云桌面 AI 助理",
      en: "AI assistant for your desktop",
    },
    category: "system",
    runtime: "native",
    extensions: [],
  } satisfies AppManifest
