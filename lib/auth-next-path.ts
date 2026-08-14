export const AUTH_NEXT_COOKIE = "abk-auth-next"

export function safeNextPath(nextParam: string | null | undefined): string {
  if (!nextParam || !nextParam.startsWith("/")) return "/"
  if (nextParam.startsWith("//")) return "/"
  return nextParam
}
