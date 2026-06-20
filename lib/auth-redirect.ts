const INTERNAL_REDIRECT_ORIGIN = "https://airbnkey.local"

export function safeNextPath(nextParam: string | null): string {
  if (!nextParam) return "/"

  let nextUrl: URL
  try {
    nextUrl = new URL(nextParam, INTERNAL_REDIRECT_ORIGIN)
  } catch {
    return "/"
  }

  if (nextUrl.origin !== INTERNAL_REDIRECT_ORIGIN) return "/"

  return `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`
}
