import "dotenv/config"

import fs from "node:fs/promises"
import path from "node:path"
import { pathToFileURL } from "node:url"

import { PrismaClient } from "@prisma/client"

function getRequiredEnv(name) {
  const value = process.env[name]
  if (!value) throw new Error(`Missing required env var: ${name}`)
  return value
}

function parseArg(name) {
  const prefix = `${name}=`
  const arg = process.argv.find((entry) => entry.startsWith(prefix))
  return arg ? arg.slice(prefix.length) : null
}

export function getDatabaseUrlHost(databaseUrl) {
  return new URL(databaseUrl).host
}

export function assertBackupMatchesTargetDatabase(payload, backupFile) {
  const backupHost = payload?.databaseUrlHost
  if (typeof backupHost !== "string" || !backupHost.trim()) {
    throw new Error(
      `Backup file is missing source database host metadata: ${backupFile}`
    )
  }

  const targetHost = getDatabaseUrlHost(getRequiredEnv("DATABASE_URL"))
  if (backupHost !== targetHost) {
    throw new Error(
      `Refusing to restore backup from "${backupHost}" into target database "${targetHost}"`
    )
  }
}

export function assertRestorableApartmentRows(rows, backupFile) {
  if (rows.length === 0) {
    throw new Error(
      `Refusing to restore backup with 0 Apartment rows: ${backupFile}`
    )
  }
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
  const apartmentTable = payload.tables?.find((table) => table.table === "Apartment")

  if (!apartmentTable || !Array.isArray(apartmentTable.rows)) {
    throw new Error(`Apartment table not found in backup file: ${backupFile}`)
  }

  const rows = apartmentTable.rows
  assertBackupMatchesTargetDatabase(payload, backupFile)
  assertRestorableApartmentRows(rows, backupFile)

  const prisma = new PrismaClient()

  try {
    await prisma.$transaction(async (tx) => {
      await tx.apartment.deleteMany({})
      await tx.apartment.createMany({ data: rows })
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
