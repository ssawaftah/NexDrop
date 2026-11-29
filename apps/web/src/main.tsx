import { createRoot } from 'react-dom/client'
import { App } from './components/App'
import { web } from './lib/web'
import './styles.css'

const root = document.getElementById('root')
if (root) createRoot(root).render(<App platform={web} initial="send" />)
if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => undefined)
