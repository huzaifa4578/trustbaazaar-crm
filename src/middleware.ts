import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { hasOrderOnlyTag, orderOnlyRoute } from '@/lib/auth/order-only'

export async function middleware(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl
  // Public, non-sensitive PWA assets only. Never bypass auth for an app or API route.
  if ((request.method === 'GET' || request.method === 'HEAD') &&
      (pathname === '/crm-install.webmanifest' || pathname === '/crm-sw.js')) {
    return NextResponse.next()
  }
  if (pathname === '/signup') {
    const url = new URL('/login', request.url)
    const invite = searchParams.get('invite')
    if (invite) url.searchParams.set('invite', invite)
    return NextResponse.redirect(url)
  }
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      !process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.ENCRYPTION_KEY) {
    if (pathname === '/login' || pathname === '/icon') return NextResponse.next()
    if (pathname.startsWith('/api/')) {
      // Only the initial GET challenge can use a standalone setup token.
      if (pathname === '/api/whatsapp/webhook' && request.method === 'GET' &&
          process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN) return NextResponse.next()
      // Keep the webhook signature check active even during setup.
      if (pathname === '/api/whatsapp/webhook' && request.method === 'POST' &&
          !process.env.META_APP_SECRET) return NextResponse.next()
      if (pathname === '/api/automations/cron' || pathname === '/api/flows/cron') {
        return NextResponse.json({ error: 'Scheduler unavailable' }, { status: 503 })
      }
      return NextResponse.json({ error: 'Workspace unavailable' }, { status: 503 })
    }
    return NextResponse.redirect(new URL('/login', request.url))
  }
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()

  // getUser() transparently refreshes an expired access token, which
  // ROTATES the refresh token and writes the new cookies onto
  // `supabaseResponse` via setAll() above. Any response we return in
  // place of `supabaseResponse` (every redirect / JSON branch below)
  // is a fresh object that does NOT carry those Set-Cookie headers, so
  // the rotated token never reaches the browser. The next request then
  // replays the old, now-consumed refresh token, the refresh fails, and
  // the session wedges — the user gets a broken reload after idling and
  // can only recover by manually clearing cookies (issue #288). Copy the
  // refreshed cookies onto whatever response we hand back to fix that.
  const withRefreshedCookies = <T extends NextResponse>(response: T): T => {
    supabaseResponse.cookies.getAll().forEach((cookie) => {
      response.cookies.set(cookie)
    })
    return response
  }

  // Order-only identities must never load the normal CRM shell, API or
  // invitation flow. Even inactive or malformed grants stay restricted.
  if (user && hasOrderOnlyTag(user.app_metadata)) {
    const result = orderOnlyRoute(pathname, request.method)
    if (result === 'allow') return supabaseResponse
    if (result === 'deny') return withRefreshedCookies(
      NextResponse.json({ error: 'Order-only access' }, { status: 403 })
    )
    const url = request.nextUrl.clone()
    url.pathname = '/order-viewer'
    url.search = ''
    return withRefreshedCookies(NextResponse.redirect(url))
  }

  // Auth pages - redirect to dashboard if already logged in.
  // Exception: when an invite token is in the query string we
  // send the already-signed-in user to /join/<token> instead so
  // they can accept the invitation in one click. Without this,
  // a forwarded invite link to someone who's already signed in
  // would silently drop them on /dashboard.
  if (user && (
    request.nextUrl.pathname === '/login' ||
    request.nextUrl.pathname === '/signup' ||
    request.nextUrl.pathname === '/forgot-password'
  )) {
    const url = request.nextUrl.clone()
    const inviteToken = request.nextUrl.searchParams.get('invite')
    if (
      inviteToken &&
      (request.nextUrl.pathname === '/login' ||
        request.nextUrl.pathname === '/signup')
    ) {
      url.pathname = `/join/${encodeURIComponent(inviteToken)}`
      url.search = ''
    } else {
      url.pathname = '/dashboard'
      url.search = ''
    }
    return withRefreshedCookies(NextResponse.redirect(url))
  }

  // Protected pages - redirect to login if not authenticated
  // Every top-level route under src/app/(dashboard)/ belongs here —
  // middleware.test.ts reads that directory and fails on a missing one.
  const protectedPaths = ['/dashboard', '/inbox', '/contacts', '/pipelines', '/website-orders', '/order-viewer', '/broadcasts', '/automations', '/flows', '/agents', '/notifications', '/settings']
  if (!user && protectedPaths.some(path => request.nextUrl.pathname.startsWith(path))) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return withRefreshedCookies(NextResponse.redirect(url))
  }

  // API routes that need auth (not webhooks)
  if (!user && request.nextUrl.pathname.startsWith('/api/whatsapp/') &&
      !request.nextUrl.pathname.includes('/webhook')) {
    return withRefreshedCookies(
      NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    )
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}

