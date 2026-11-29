import { createRoot } from 'react-dom/client'
import { App } from '../../../web/src/components/App'
import '../../../web/src/styles.css'
import { extension } from '../lib/platform'

void chrome.runtime.sendMessage({ type: 'sync' }).catch(() => undefined)
const root = document.getElementById('root')
if (root) createRoot(root).render(<App platform={extension} initial="inbox" />)
