import type { DesktopRunRequest, DesktopRunResult } from '../lib/types'

type Listener = {
  onMessage: (message: unknown) => void
  onConnection: (connected: boolean) => void
}

export class DesktopConnection {
  readonly clientId = crypto.randomUUID()
  private socket: WebSocket | null = null
  private pending: Promise<void> | null = null
  private retry: number | undefined
  private heartbeat: number | undefined
  private pongTimeout: number | undefined
  private closed = true
  private listeners = new Set<Listener>()

  constructor(
    private run: (request: DesktopRunRequest) => Promise<DesktopRunResult>,
    private cancel: (sessionId: string, callId: string, runId: string) => void,
  ) {}

  subscribe(listener: Listener) {
    this.listeners.add(listener)
    listener.onConnection(this.socket?.readyState === WebSocket.OPEN)
    return () => { this.listeners.delete(listener) }
  }

  start() {
    this.closed = false
    void this.connect().catch(() => {})
  }

  connect(): Promise<void> {
    if (this.closed) return Promise.reject(new Error('Connection closed'))
    if (this.socket?.readyState === WebSocket.OPEN) return Promise.resolve()
    if (this.pending) return this.pending
    window.clearTimeout(this.retry)
    this.clearHeartbeat()
    const url = new URL('/api/desktop/ws', location.href)
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    url.searchParams.set('client_id', this.clientId)
    const socket = new WebSocket(url)
    this.socket = socket
    this.pending = new Promise<void>((resolve, reject) => {
      socket.onopen = () => {
        if (this.socket !== socket) return
        this.pending = null
        resolve()
        this.heartbeat = window.setInterval(() => {
          if (this.socket !== socket || socket.readyState !== WebSocket.OPEN) return
          this.pongTimeout = window.setTimeout(() => {
            if (this.socket !== socket) return
            socket.close()
            this.socket = null
            for (const listener of this.listeners) listener.onConnection(false)
            void this.connect().catch(() => {})
          }, 10_000)
          socket.send('{"type":"ping"}')
        }, 25_000)
        for (const listener of this.listeners) listener.onConnection(true)
      }
      socket.onclose = event => {
        reject(new Error('Connection closed'))
        if (this.socket !== socket) return
        this.socket = null
        this.pending = null
        this.clearHeartbeat()
        for (const listener of this.listeners) listener.onConnection(false)
        if (event.code === 4401) {
          this.close()
          window.dispatchEvent(new Event('wandesk:auth-expired'))
        } else if (!this.closed) {
          this.retry = window.setTimeout(() => { void this.connect().catch(() => {}) }, 2_000)
        }
      }
      socket.onmessage = event => {
        if (this.socket !== socket) return
        let message
        try { message = JSON.parse(event.data) } catch { return }
        if (message?.type === 'pong') {
          window.clearTimeout(this.pongTimeout)
          return
        }
        for (const listener of this.listeners) listener.onMessage(message)
        if (message?.type !== 'event' || typeof message.session_id !== 'string') return
        if (message.event === 'desktop_app_run_cancel') this.cancel(message.session_id, message.data.call_id, message.data.run_id)
        if (message.event === 'desktop_app_run') {
          void this.runRequest({ ...message.data, session_id: message.session_id })
        }
      }
    })
    return this.pending
  }

  private clearHeartbeat() {
    window.clearInterval(this.heartbeat)
    window.clearTimeout(this.pongTimeout)
  }

  private async runRequest(request: DesktopRunRequest) {
    let result: DesktopRunResult
    try {
      result = await this.run(request)
    } catch (error) {
      result = { ok: false, error: { name: 'Error', message: String(error) }, logs: [], ms: 0 }
    }
    const { session_id, call_id, task: run_id } = request
    const payload = JSON.stringify({ ...result, type: 'desktop_app_run_result', session_id, call_id, run_id })
    const deadline = Date.now() + 30_000
    while (!this.closed && Date.now() < deadline) {
      if (this.socket?.readyState === WebSocket.OPEN) {
        try {
          this.socket.send(payload)
          return
        } catch {
          this.socket.close()
        }
      }
      void this.connect().catch(() => {})
      await new Promise(resolve => setTimeout(resolve, 500))
    }
  }

  close() {
    this.closed = true
    this.clearHeartbeat()
    window.clearTimeout(this.retry)
    const socket = this.socket
    this.socket = null
    this.pending = null
    socket?.close()
    for (const listener of this.listeners) listener.onConnection(false)
  }
}
