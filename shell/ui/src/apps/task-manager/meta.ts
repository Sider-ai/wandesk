import type { AppManifest } from '@wandesk/shared/apps/catalog'
export const order = 6
export default {
  id: 'task-manager',
  name: {
    zh: '任务管理器',
    en: 'Task Manager',
  },
  sub: {
    zh: '后台 AI 任务监控与记录',
    en: 'Background AI tasks & history',
  },
  category: 'system',
  runtime: 'native',
  extensions: [],
} satisfies AppManifest
