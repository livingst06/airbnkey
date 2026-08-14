import { PrismaClient } from "@prisma/client"

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient }

/**
 * PgBouncer en mode transaction (port 6543) ne conserve pas les prepared
 * statements nommés de Prisma. Sans `pgbouncer=true`, les mutations (dont le
 * réordonnancement des cartes) échouent avec : prepared statement "s0" already exists.
 *
 * On patch `process.env.DATABASE_URL` avant `new PrismaClient()` pour que
 * Prisma lise la bonne URL via `env("DATABASE_URL")` du schema, pas seulement
 * via l’option constructor `datasourceUrl` (ignorée dans certains bundles Next).
 */
function datasourceUrlWithPoolerCompat(url: string | undefined): string | undefined {
  if (!url) return undefined
  const usesTransactionPooler = /:6543(?:\/|\?|$)/.test(url)
  if (!usesTransactionPooler || /(?:[?&])pgbouncer=/i.test(url)) return url
  return `${url}${url.includes("?") ? "&" : "?"}pgbouncer=true`
}

const patchedUrl = datasourceUrlWithPoolerCompat(process.env.DATABASE_URL)
if (patchedUrl) process.env.DATABASE_URL = patchedUrl

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    ...(patchedUrl ? { datasourceUrl: patchedUrl } : {}),
    log:
      process.env.NODE_ENV === "development"
        ? ["error", "warn"]
        : ["error"],
  })

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma
