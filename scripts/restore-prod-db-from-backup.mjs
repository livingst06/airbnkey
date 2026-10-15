import "dotenv/config"

import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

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

function parseDatabaseUrlHost(databaseUrl) {
  if (!databaseUrl) {
    throw new Error("Missing required env var: DATABASE_URL")
  }

  try {
    return new URL(databaseUrl).host
  } catch {
    throw new Error("DATABASE_URL must be a valid database URL")
  }
}

export function validateRestorePayload(payload, databaseUrl = process.env.DATABASE_URL) {
  const apartmentTable = payload?.tables?.find((table) => table.table === "Apartment")

  if (!apartmentTable || !Array.isArray(apartmentTable.rows)) {
    throw new Error("Apartment table not found in backup file")
  }

  const rows = apartmentTable.rows
  if (rows.length === 0) {
    throw new Error("Refusing to restore an empty Apartment backup")
  }

  const backupHost =
    typeof payload?.databaseUrlHost === "string" ? payload.databaseUrlHost.trim() : ""
  if (backupHost.length === 0) {
    throw new Error("Backup is missing databaseUrlHost; refusing destructive restore")
  }

  const targetHost = parseDatabaseUrlHost(databaseUrl)
  if (targetHost !== backupHost) {
    throw new Error(
      `Refusing to restore backup from ${backupHost} into ${targetHost}`
    )
  }

  return { rows, backupHost, targetHost }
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
  const { rows, backupHost, targetHost } = validateRestorePayload(payload)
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
        backupDatabaseHost: backupHost,
        targetDatabaseHost: targetHost,
        backupDir,
        backupFile,
      },
      null,
      2
    )
  )
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error?.stack || error?.message || String(error))
    process.exit(1)
  })
}
