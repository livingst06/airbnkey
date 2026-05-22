import "dotenv/config"

import fs from "node:fs/promises"
import path from "node:path"
import { pathToFileURL } from "node:url"

import { PrismaClient } from "@prisma/client"

function parseArg(name) {
  const prefix = `${name}=`
  const arg = process.argv.find((entry) => entry.startsWith(prefix))
  return arg ? arg.slice(prefix.length) : null
}

function hasFlag(name) {
  return process.argv.includes(name)
}

function stripEnvQuotes(value) {
  const trimmed = value.trim()
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

export function getSupabaseProjectRefFromDatabaseUrl(databaseUrl) {
  const parsed = new URL(databaseUrl)
  const host = parsed.hostname.toLowerCase()
  const directHostMatch = host.match(/^db\.([a-z0-9]+)\.supabase\.co$/)
  if (directHostMatch) return directHostMatch[1]

  const usernameRef = decodeURIComponent(parsed.username).split(".").pop()
  return usernameRef && /^[a-z0-9]+$/.test(usernameRef) ? usernameRef : null
}

export function resolveTargetDatabaseMetadata(databaseUrl) {
  const value = stripEnvQuotes(databaseUrl ?? process.env.DATABASE_URL ?? "")
  if (!value) throw new Error("Missing required env var: DATABASE_URL")

  return {
    databaseUrlHost: new URL(value).host,
    databaseProjectRef: getSupabaseProjectRefFromDatabaseUrl(value),
  }
}

export function validateRestorePayload(payload, target, options = {}) {
  const apartmentTable = payload.tables?.find((table) => table.table === "Apartment")

  if (!apartmentTable || !Array.isArray(apartmentTable.rows)) {
    throw new Error("Apartment table not found in backup payload.")
  }

  const rows = apartmentTable.rows
  if (
    typeof apartmentTable.rowCount === "number" &&
    apartmentTable.rowCount !== rows.length
  ) {
    throw new Error(
      `Apartment rowCount mismatch in backup payload: expected ${apartmentTable.rowCount}, found ${rows.length} rows.`,
    )
  }

  if (rows.length === 0 && !options.allowEmptyApartmentRestore) {
    throw new Error(
      "Refusing to restore zero Apartment rows because that would delete every current apartment. If this is intentional, re-run with --allow-empty-apartment-restore.",
    )
  }

  const sourceProjectRef =
    payload.serviceRoleProjectRef ??
    payload.supabaseProjectRef ??
    payload.databaseProjectRef ??
    null

  if (
    sourceProjectRef &&
    target.databaseProjectRef &&
    sourceProjectRef !== target.databaseProjectRef &&
    !options.allowDatabaseTargetMismatch
  ) {
    throw new Error(
      `Refusing to restore backup from Supabase project "${sourceProjectRef}" into DATABASE_URL project "${target.databaseProjectRef}". If this cross-project restore is intentional, re-run with --allow-database-target-mismatch.`,
    )
  }

  if (
    !sourceProjectRef &&
    payload.databaseUrlHost &&
    payload.databaseUrlHost !== target.databaseUrlHost &&
    !options.allowDatabaseTargetMismatch
  ) {
    throw new Error(
      `Refusing to restore backup created from database host "${payload.databaseUrlHost}" into DATABASE_URL host "${target.databaseUrlHost}". If this host change is intentional, re-run with --allow-database-target-mismatch.`,
    )
  }

  return { rows }
}

async function resolveLatestBackupDir() {
  const backupsRoot = path.resolve("backups")
  const entries = await fs.readdir(backupsRoot, { withFileTypes: true })
  const dirs = entries
    .filter((entry) => entry.isDirectory() && entry.name.startsWith("prod-backup-"))
    .map((entry) => entry.name)
    .sort()

  if (dirs.length === 0) {
    throw new Error("No backup directory found in ./backups")
  }

  return path.join(backupsRoot, dirs[dirs.length - 1])
}

async function main() {
  const confirm = process.argv.includes("--yes-i-understand")
  if (!confirm) {
    throw new Error(
      "Refusing to run without confirmation flag. Re-run with --yes-i-understand"
    )
  }

  const backupArg = parseArg("--backup")
  const backupDir = backupArg ? path.resolve(backupArg) : await resolveLatestBackupDir()
  const backupFile = path.join(backupDir, "database-public-schema.json")

  const raw = await fs.readFile(backupFile, "utf8")
  const payload = JSON.parse(raw)
  const target = resolveTargetDatabaseMetadata()
  const { rows } = validateRestorePayload(payload, target, {
    allowDatabaseTargetMismatch: hasFlag("--allow-database-target-mismatch"),
    allowEmptyApartmentRestore: hasFlag("--allow-empty-apartment-restore"),
  })
  const prisma = new PrismaClient()

  try {
    await prisma.$transaction(async (tx) => {
      await tx.apartment.deleteMany({})
      if (rows.length > 0) {
        await tx.apartment.createMany({ data: rows })
      }
    })
  } finally {
    await prisma.$disconnect()
  }

  console.log(
    JSON.stringify(
      {
        restoredTable: "Apartment",
        restoredRowCount: rows.length,
        backupDir,
        backupFile,
        targetDatabaseUrlHost: target.databaseUrlHost,
        targetDatabaseProjectRef: target.databaseProjectRef,
      },
      null,
      2
    )
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error?.stack || error?.message || String(error))
    process.exit(1)
  })
}
