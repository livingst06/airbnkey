import { createServerClient } from "@supabase/ssr"
import { cookies } from "next/headers"
import { NextResponse } from "next/server"

import { AUTH_NEXT_COOKIE, safeNextPath } from "@/lib/auth-next-path"
import { getSupabasePublicEnv } from "@/lib/supabase/env"

export async function GET(request: Request) {
  const requestUrl = new URL(request.url)
  const code = requestUrl.searchParams.get("code")
  const cookieStore = await cookies()
  const nextPath = safeNextPath(
    cookieStore.get(AUTH_NEXT_COOKIE)?.value ??
      requestUrl.searchParams.get("next"),
  )
  const response = NextResponse.redirect(new URL(nextPath, requestUrl.origin))
  response.cookies.set(AUTH_NEXT_COOKIE, "", { path: "/", maxAge: 0 })

  const env = getSupabasePublicEnv()
  if (!code || !env) return response

  const supabase = createServerClient(env.url, env.anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        for (const cookie of cookiesToSet) {
          cookieStore.set(cookie.name, cookie.value, cookie.options)
          response.cookies.set(cookie.name, cookie.value, cookie.options)
        }
      },
    },
  })

  await supabase.auth.exchangeCodeForSession(code)
  return response
}
