import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { encrypt } from '@/lib/whatsapp/encryption'

const select = vi.hoisted(() => vi.fn())
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ from: () => ({ select }) }),
}))

import { GET } from './route'

const setup = randomBytes(32).toString('hex')
const check = (token: string, mode = 'subscribe') => {
  const query = new URLSearchParams({
    'hub.mode': mode, 'hub.challenge': '00172003', 'hub.verify_token': token,
  })
  return GET(new Request('https://example.test/api/whatsapp/webhook?' + query))
}

beforeEach(() => {
  vi.stubEnv('WHATSAPP_WEBHOOK_VERIFY_TOKEN', setup)
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.test')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'fixture')
  select.mockResolvedValue({ data: [], error: null })
})
afterEach(() => vi.unstubAllEnvs())

it('returns the exact plain-text challenge before the first sender is saved', async () => {
  const res = await check(setup)
  expect(res.status).toBe(200)
  expect(res.headers.get('content-type')).toBe('text/plain')
  expect(await res.text()).toBe('00172003')
  expect((await check('wrong')).status).toBe(403)
  expect((await check(setup, 'bad')).status).toBe(400)
  expect((await check('')).status).toBe(400)
})

it('requires a strong configured token when the database is not connected', async () => {
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '')
  expect((await check(setup)).status).toBe(200)
  vi.stubEnv('WHATSAPP_WEBHOOK_VERIFY_TOKEN', 'weak')
  expect((await check('weak')).status).toBe(403)
  vi.stubEnv('WHATSAPP_WEBHOOK_VERIFY_TOKEN', '')
  expect((await check(setup)).status).toBe(403)
  expect(select).not.toHaveBeenCalled()
})

it('does not accept the setup token after account configuration or on database failure', async () => {
  const saved = randomBytes(32).toString('hex')
  select.mockResolvedValue({ data: [{ verify_token: encrypt(saved) }], error: null })
  expect((await check(setup)).status).toBe(403)
  expect((await check(saved)).status).toBe(200)
  select.mockResolvedValue({ data: [{ verify_token: null }], error: null })
  expect((await check(setup)).status).toBe(403)
  select.mockResolvedValue({ data: null, error: { message: 'unavailable' } })
  expect((await check(setup)).status).toBe(403)
})
