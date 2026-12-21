import type { AppManifest } from '@wandesk/shared/apps/catalog';

export interface DesktopUser {
  id: string;
  name: string;
  email: string;
}

export interface FsEntry {
  id: string;
  revision: string;
  mime: string;
  name: string;
  path: string;
  is_dir: boolean;
  size: number;
  mtime: number;
  ctime: number;
  ext: string;
}

export interface RecentFile extends FsEntry {
  path: string;
  app_id: string;
  name: string;
  opened_at: number;
}

export type IconOrders = Record<'desktop' | 'mobile', string[]>;

export interface DesktopMe {
  user: DesktopUser;
  platform: string;
  direct_uploads: boolean;
  recent: RecentFile[];
  hosted_apps: AppManifest[];
  granted_apps: string[];
  installed_apps: string[];
  miniapps: AppManifest[];
  icon_orders: IconOrders;
}

export interface DesktopRunRequest {
  session_id: string;
  task: string;
  call_id: string;
  app_id: string;
  code?: string;
  action?: string;
  args?: Record<string, unknown>;
  file_path?: string;
  source_window_id?: string;
  timeout_ms?: number;
}

export interface DesktopRunError {
  name: string;
  message: string;
  line?: number;
  stack?: string;
}

export interface DesktopRunResult {
  ok: boolean;
  result?: unknown;
  error?: DesktopRunError;
  logs: string[];
  ms: number;
}

export interface TaskItem {
  id: string;
  kind: 'app_ai' | 'schedule' | 'service';
  app_id: string;
  source_id: string | null;
  title: string;
  status: 'running' | 'completed' | 'failed' | 'skipped';
  input_preview: string;
  output_preview: string | null;
  output_files: string[];
  credits: number;
  error: string | null;
  scheduled_at: number | null;
  created_at: number;
  finished_at: number | null;
}

export interface TaskSummary {
  total: number;
  running: number;
  completed: number;
  failed: number;
  total_credits: number;
}

export interface TasksResponse {
  tasks: TaskItem[];
  summary: TaskSummary;
}

export interface OpenWindow {
  id: string;
  appId: string;
  customTitle?: string;
  fileId?: string;
  filePath?: string;
  minimized: boolean;
  maximized: boolean;
  aiOpen?: boolean;
  aiMounted?: boolean;
  aiWidth?: number;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
}
