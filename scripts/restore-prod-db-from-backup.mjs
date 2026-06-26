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

export function getDatabaseUrlHost(databaseUrl) {
  return new URL(databaseUrl).host
}

export function getRestoreSafetyErrors({
  payload,
  rows,
  databaseUrl,
  allowEmptyRestore = false,
  allowHostMismatch = false,
}) {
  const errors = []
  const backupHost =
    typeof payload?.databaseUrlHost === "string" && payload.databaseUrlHost.trim()
      ? payload.databaseUrlHost.trim()
      : null
  let targetHost = null

  if (!backupHost) {
    errors.push("backup metadata is missing databaseUrlHost")
  }

  try {
    targetHost = getDatabaseUrlHost(databaseUrl)
  } catch {
    errors.push("DATABASE_URL is not a valid URL")
  }

  if (
    backupHost &&
    targetHost &&
    backupHost !== targetHost &&
    !allowHostMismatch
  ) {
    errors.push(
      `backup source host "${backupHost}" does not match target DATABASE_URL host "${targetHost}"`
    )
  }

  if (rows.length === 0 && !allowEmptyRestore) {
    errors.push(
      "backup contains 0 Apartment rows; use --allow-empty-restore only for an intentional wipe"
    )
  }

  return errors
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
  const apartmentTable = payload.tables?.find((table) => table.table === "Apartment")

  if (!apartmentTable || !Array.isArray(apartmentTable.rows)) {
    throw new Error(`Apartment table not found in backup file: ${backupFile}`)
  }

  const rows = apartmentTable.rows
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) {
    throw new Error("Missing required env var: DATABASE_URL")
  }

  const safetyErrors = getRestoreSafetyErrors({
    payload,
    rows,
    databaseUrl,
    allowEmptyRestore: process.argv.includes("--allow-empty-restore"),
    allowHostMismatch: process.argv.includes("--allow-host-mismatch"),
  })
  if (safetyErrors.length > 0) {
    throw new Error(
      `Refusing destructive restore:\n- ${safetyErrors.join("\n- ")}`
    )
  }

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
        backupDatabaseUrlHost: payload.databaseUrlHost,
        targetDatabaseUrlHost: getDatabaseUrlHost(databaseUrl),
        backupDir,
        backupFile,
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
