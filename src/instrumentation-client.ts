import { reportFailure } from './tb-monitor'

if (location.hostname === 'crm.trustbaazaar.in') {
  window.addEventListener('error', e => { void reportFailure(e.error, 'browser') })
  window.addEventListener('unhandledrejection', e => { void reportFailure(e.reason, 'browser') })
}
