import "dotenv/config"

import fs from "node:fs/promises"
import path from "node:path"
import { pathToFileURL } from "node:url"

import { createClient } from "@supabase/supabase-js"

export function stripEnvQuotes(value) {
  const trimmed = value.trim()
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

function getRequiredEnv(env, name) {
  const value = stripEnvQuotes(env[name] ?? "")
  if (!value) throw new Error(`Missing required env var: ${name}`)
  return value
}

export function decodeSupabaseJwtPayload(jwt) {
  const parts = jwt.trim().split(".")
  if (parts.length !== 3) return null
  try {
    let b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/")
    const pad = b64.length % 4
    if (pad) b64 += "=".repeat(4 - pad)
    return JSON.parse(Buffer.from(b64, "base64").toString("utf8"))
  } catch {
    return null
  }
}

export function getSupabaseProjectRefFromUrl(url) {
  const host = new URL(url).hostname.toLowerCase()
  const match = host.match(/^([a-z0-9]+)\.supabase\.co$/)
  return match?.[1] ?? null
}

export function getSupabaseProjectRefFromDatabaseUrl(databaseUrl) {
  const parsed = new URL(databaseUrl)
  const host = parsed.hostname.toLowerCase()
  const directHostMatch = host.match(/^db\.([a-z0-9]+)\.supabase\.co$/)
  if (directHostMatch) return directHostMatch[1]

  const usernameRef = decodeURIComponent(parsed.username).split(".").pop()
  return usernameRef && /^[a-z0-9]+$/.test(usernameRef) ? usernameRef : null
}

export function resolveSupabaseBackupConfig(env = process.env) {
  const url = stripEnvQuotes(
    env.SUPABASE_URL?.trim() || env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "",
  )
  if (!url) {
    throw new Error("Missing required env var: SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL")
  }

  const serviceRoleKey = getRequiredEnv(env, "SUPABASE_SERVICE_ROLE_KEY")
  const databaseUrl = getRequiredEnv(env, "DATABASE_URL")
  const payload = decodeSupabaseJwtPayload(serviceRoleKey)

  if (!payload) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is not a valid JWT.")
  }
  if (payload.role !== "service_role") {
    throw new Error(
      `SUPABASE_SERVICE_ROLE_KEY must have role "service_role" (received "${String(payload.role)}").`,
    )
  }

  const supabaseProjectRef = getSupabaseProjectRefFromUrl(url)
  const serviceRoleProjectRef =
    typeof payload.ref === "string" ? payload.ref : null
  if (
    supabaseProjectRef &&
    serviceRoleProjectRef &&
    supabaseProjectRef !== serviceRoleProjectRef
  ) {
    throw new Error(
      `Supabase URL project "${supabaseProjectRef}" does not match service_role key project "${serviceRoleProjectRef}".`,
    )
  }

  const databaseProjectRef = getSupabaseProjectRefFromDatabaseUrl(databaseUrl)
  if (
    databaseProjectRef &&
    serviceRoleProjectRef &&
    databaseProjectRef !== serviceRoleProjectRef
  ) {
    throw new Error(
      `DATABASE_URL project "${databaseProjectRef}" does not match service_role key project "${serviceRoleProjectRef}".`,
    )
  }

  return {
    url,
    serviceRoleKey,
    databaseUrlHost: new URL(databaseUrl).host,
    databaseProjectRef,
    supabaseUrlHost: new URL(url).host,
    supabaseProjectRef,
    serviceRoleProjectRef,
  }
}

function isoStamp() {
  return new Date().toISOString().replace(/[:.]/g, "-")
}

async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true })
}

async function fetchAllRows(supabase, table) {
  const rows = []
  const pageSize = 1000

  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .range(offset, offset + pageSize - 1)

    if (error) {
      throw new Error(`Data API read failed for table "${table}": ${error.message}`)
    }

    const page = data ?? []
    rows.push(...page)
    if (page.length < pageSize) break
  }

  return rows
}

async function backupDatabase({
  outputDir,
  supabase,
  metadata,
  allowEmptyApartmentBackup,
}) {
  // Keep explicit list to avoid missing hidden/system-like tables and to stay restore-friendly.
  const tablesToBackup = ["Apartment", "_prisma_migrations"]
  const tableBackups = []

  for (const tableName of tablesToBackup) {
    const rows = await fetchAllRows(supabase, tableName)
    if (
      tableName === "Apartment" &&
      rows.length === 0 &&
      !allowEmptyApartmentBackup
    ) {
      throw new Error(
        "Refusing to write a production backup with zero Apartment rows. If this is intentional, re-run with --allow-empty-apartment-backup.",
      )
    }
    tableBackups.push({
      table: tableName,
      rowCount: rows.length,
      rows,
    })
  }

  const payload = {
    createdAt: new Date().toISOString(),
    databaseUrlHost: metadata.databaseUrlHost,
    databaseProjectRef: metadata.databaseProjectRef,
    supabaseUrlHost: metadata.supabaseUrlHost,
    supabaseProjectRef: metadata.supabaseProjectRef,
    serviceRoleProjectRef: metadata.serviceRoleProjectRef,
    schema: "public",
    source: "supabase-data-api-service-role",
    tables: tableBackups,
  }

  const outputFile = path.join(outputDir, "database-public-schema.json")
  await fs.writeFile(outputFile, JSON.stringify(payload, null, 2), "utf8")
  return {
    outputFile,
    tables: tableBackups.map((t) => ({ table: t.table, rowCount: t.rowCount })),
  }
}

async function listFilesRecursive(bucketClient, prefix = "") {
  const files = []
  const { data, error } = await bucketClient.list(prefix, {
    limit: 1000,
    offset: 0,
    sortBy: { column: "name", order: "asc" },
  })
  if (error) throw new Error(`Storage list failed at "${prefix}": ${error.message}`)
  if (!data) return files

  for (const entry of data) {
    const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name
    const isFolder = entry.id == null
    if (isFolder) {
      files.push(...(await listFilesRecursive(bucketClient, fullPath)))
    } else {
      files.push(fullPath)
    }
  }
  return files
}

async function backupStorage({ outputDir, bucket, supabase }) {
  const bucketClient = supabase.storage.from(bucket)
  const files = await listFilesRecursive(bucketClient)

  const localRoot = path.join(outputDir, "storage", bucket)
  await ensureDir(localRoot)

  const downloaded = []
  for (const filePath of files) {
    const { data, error } = await bucketClient.download(filePath)
    if (error || !data) {
      throw new Error(`Storage download failed for "${filePath}": ${error?.message ?? "unknown error"}`)
    }
    const bytes = Buffer.from(await data.arrayBuffer())
    const localFile = path.join(localRoot, filePath)
    await ensureDir(path.dirname(localFile))
    await fs.writeFile(localFile, bytes)
    downloaded.push({ filePath, bytes: bytes.length })
  }

  const manifestFile = path.join(outputDir, "storage-manifest.json")
  await fs.writeFile(
    manifestFile,
    JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        bucket,
        fileCount: downloaded.length,
        files: downloaded,
      },
      null,
      2
    ),
    "utf8"
  )

  return { manifestFile, fileCount: downloaded.length }
}

async function main() {
  const allowEmptyApartmentBackup = process.argv.includes(
    "--allow-empty-apartment-backup",
  )
  const metadata = resolveSupabaseBackupConfig()
  const supabase = createClient(metadata.url, metadata.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const backupRoot = path.resolve("backups")
  const stamp = isoStamp()
  const outputDir = path.join(backupRoot, `prod-backup-${stamp}`)
  await ensureDir(outputDir)

  const dbResult = await backupDatabase({
    outputDir,
    supabase,
    metadata,
    allowEmptyApartmentBackup,
  })
  const storageResult = await backupStorage({
    outputDir,
    bucket: "apartments",
    supabase,
  })

  const summary = {
    createdAt: new Date().toISOString(),
    outputDir,
    databaseBackupFile: dbResult.outputFile,
    storageManifestFile: storageResult.manifestFile,
    databaseUrlHost: metadata.databaseUrlHost,
    databaseProjectRef: metadata.databaseProjectRef,
    supabaseUrlHost: metadata.supabaseUrlHost,
    supabaseProjectRef: metadata.supabaseProjectRef,
    tableCounts: dbResult.tables,
    storageFileCount: storageResult.fileCount,
  }
  await fs.writeFile(path.join(outputDir, "SUMMARY.json"), JSON.stringify(summary, null, 2), "utf8")

  console.log(JSON.stringify(summary, null, 2))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error?.stack || error?.message || String(error))
    process.exit(1)
  })
}
