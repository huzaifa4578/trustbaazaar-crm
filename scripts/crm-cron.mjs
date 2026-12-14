// Run from the CRM host scheduler. Never send a credential to a redirect.
const secret = process.env.AUTOMATION_CRON_SECRET
const job = process.argv[2]
if (!['automations', 'flows'].includes(job) || !secret || secret.length < 32) {
  console.error('Select automations or flows and supply the scheduler secret privately.')
  process.exitCode = 1
} else {
  try {
    const res = await fetch('https://crm.trustbaazaar.in/api/' + job + '/cron', {
      headers: { 'x-cron-secret': secret },
      redirect: 'error',
      signal: AbortSignal.timeout(55000),
    })
    if (!res.ok) throw new Error()
  } catch {
    console.error('CRM scheduler request failed.')
    process.exitCode = 1
  }
}
