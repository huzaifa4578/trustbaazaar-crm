// Only send fixed error categories and code locations. No messages, URLs or request data.
let nextReport = 0
export async function reportFailure(error: unknown, side: 'browser' | 'server') {
  try {
    if (process.env.NODE_ENV !== 'production' || Date.now() < nextReport) return
    nextReport = Date.now() + 60000
    const type = error instanceof TypeError ? 'TypeError' :
      error instanceof RangeError ? 'RangeError' :
      error instanceof ReferenceError ? 'ReferenceError' : 'Error'
    const stack = error instanceof Error ? error.stack || '' : ''
    const frames = stack.split('\n').slice(1, 25).flatMap(line => {
      const match = line.match(/\/([\w.-]+\.[cm]?[jt]sx?):(\d+):(\d+)\)?$/)
      if (!match) return []
      return [{filename:match[1], lineno:Number(match[2]), colno:Number(match[3])}]
    }).reverse()
    const event_id = crypto.randomUUID().replace(/-/g, '')
    const event = {event_id, timestamp: Date.now()/1000, platform:'javascript',
      environment:'production', level:'error', tags:{side},
      exception:{values:[{type, value:'CRM '+side+' exception', stacktrace:{frames}}]}}
    const dsn = 'https://aa75418ff040ff34d4fa4103bbde4793@o4512702217846784.ingest.de.sentry.io/4512706527428688'
    const body = [{event_id,dsn},{type:'event'},event].map(item=>JSON.stringify(item)).join('\n')+'\n'
    await fetch('https://o4512702217846784.ingest.de.sentry.io/api/4512706527428688/envelope/', {
      method:'POST', credentials:'omit', referrerPolicy:'no-referrer',
      body, signal:AbortSignal.timeout(1500), cache:'no-store'
    })
  } catch { /* Monitoring must never break CRM requests. */ }
}
