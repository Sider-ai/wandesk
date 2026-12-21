import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './boot.css'

const reloadOnce = () => {
  try {
    const key = 'wandesk:asset-reload'
    const last = Number(sessionStorage.getItem(key) || 0)
    if (Date.now() - last < 15_000) return
    sessionStorage.setItem(key, String(Date.now()))
  } catch {}
  location.reload()
}

window.addEventListener(
  'error',
  (e) => {
    const el = e.target
    if (el instanceof HTMLLinkElement && el.rel === 'stylesheet' && el.href.includes('/assets/')) reloadOnce()
  },
  true,
)
window.addEventListener('vite:preloadError', reloadOnce)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {void navigator.serviceWorker.register('/sw.js').catch(()=>{})})
}

createRoot(document.getElementById('app')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
