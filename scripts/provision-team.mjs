// Run locally with node --env-file=.env.local scripts/provision-team.mjs.
// Never upload the four CRM_* fields or include this step in the host build.
import { createClient } from '@supabase/supabase-js'
import { createHash, randomBytes } from 'node:crypto'

const env = process.env
const url = env.NEXT_PUBLIC_SUPABASE_URL
const publicKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY
const options = { auth: { autoRefreshToken: false, persistSession: false } }
let step = 'Check the dedicated Supabase project and local configuration'

function check(condition) {
  if (!condition) throw new Error('Setup stopped')
}

async function identity(admin, email, password) {
  const client = createClient(url, publicKey, options)
  const result = await admin.auth.admin.listUsers({ perPage: 100 })
  check(!result.error && result.data.users.length < 100)
  const existing = result.data.users.find(u => u.email?.toLowerCase() === email)
  if (existing) {
    // Never take over, reset or move an unrelated account.
    check(existing.app_metadata.crm_provisioned === true)
  } else {
    const created = await admin.auth.admin.createUser({
      email, password, email_confirm: true, app_metadata: { crm_provisioned: true },
    })
    check(!created.error)
  }
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  check(!error && data.user?.app_metadata.crm_provisioned === true)
  const profile = await client.from('profiles').select('account_id,account_role')
    .eq('user_id', data.user.id).single()
  check(!profile.error && profile.data?.account_id)
  return { client, id: data.user.id, ...profile.data }
}

const sessions = []
try {
  check(url === 'https://jwdhkcbvpcthzptonxrh.supabase.co' && publicKey && env.SUPABASE_SERVICE_ROLE_KEY)
  const ownerEmail = env.CRM_OWNER_EMAIL?.trim().toLowerCase()
  const teamEmail = env.CRM_TEAM_EMAIL?.trim().toLowerCase()
  check(ownerEmail && env.CRM_OWNER_PASSWORD?.length >= 16)
  if (teamEmail || env.CRM_TEAM_PASSWORD) {
    check(teamEmail && teamEmail !== ownerEmail && env.CRM_TEAM_PASSWORD?.length >= 16 &&
      env.CRM_TEAM_PASSWORD !== env.CRM_OWNER_PASSWORD)
  }
  step = 'Disable public registration in Supabase Auth and confirm network access'
  const settings = await fetch(url + '/auth/v1/settings', {
    headers: { apikey: publicKey }, redirect: 'error',
  })
  check(settings.ok && (await settings.json()).disable_signup === true)
  const admin = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, options)
  step = 'Create or verify the owner using the local server key and owner credentials'
  const owner = await identity(admin, ownerEmail, env.CRM_OWNER_PASSWORD)
  sessions.push(owner.client)
  check(owner.account_role === 'owner')
  console.log('Owner sign-in and role verified.')
  if (teamEmail) {
    step = 'Verify the second identity and its existing membership'
    const team = await identity(admin, teamEmail, env.CRM_TEAM_PASSWORD)
    sessions.push(team.client)
    if (team.account_id !== owner.account_id) {
      check(team.account_role === 'owner')
      step = 'Check upstream invitation policies and empty personal workspace requirement'
      const hash = createHash('sha256').update(randomBytes(32)).digest('hex')
      const invitation = await owner.client.from('account_invitations').insert({
        account_id: owner.account_id, created_by_user_id: owner.id,
        role: 'viewer', token_hash: hash, expires_at: new Date(Date.now() + 300000).toISOString(),
      })
      check(!invitation.error)
      const joined = await team.client.rpc('redeem_invitation', { p_token_hash: hash })
      check(!joined.error)
    }
    step = 'Confirm viewer access without administrator privileges'
    const profile = await team.client.from('profiles').select('account_id,account_role')
      .eq('user_id', team.id).single()
    check(!profile.error && profile.data.account_id === owner.account_id &&
      profile.data.account_role === 'viewer')
    console.log('Second sign-in and shared viewer membership verified.')
  }
  console.log('Remove temporary CRM_* credentials from the local file and store them securely.')
} catch {
  console.error('Provisioning stopped. ' + step + '.')
  process.exitCode = 1
} finally {
  await Promise.allSettled(sessions.map(client => client.auth.signOut({ scope: 'local' })))
}
