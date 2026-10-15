import "dotenv/config"

import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

function parseArg(name) {
  const prefix = `${name}=`
  const arg = process.argv.find((entry) => entry.startsWith(prefix))
  return arg ? arg.slice(prefix.length) : null
}

function getRequiredEnv(name) {
  const value = process.env[name]
  if (!value) throw new Error(`Missing required env var: ${name}`)
  return value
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

export function assertRestoreIsSafe({
  payload,
  backupFile,
  databaseUrl,
  allowDatabaseHostMismatch = false,
  allowEmptyApartmentRestore = false,
}) {
  const apartmentTable = payload.tables?.find((table) => table.table === "Apartment")

  if (!apartmentTable || !Array.isArray(apartmentTable.rows)) {
    throw new Error(`Apartment table not found in backup file: ${backupFile}`)
  }

  if (!allowEmptyApartmentRestore && apartmentTable.rows.length === 0) {
    throw new Error(
      "Refusing to restore an empty Apartment backup. Re-run with --allow-empty-apartment-restore if this is intentional."
    )
  }

  const backupHost = payload.databaseUrlHost
  if (!backupHost) {
    throw new Error(`Backup file does not record its source database host: ${backupFile}`)
  }

  const targetHost = new URL(databaseUrl).host
  if (!allowDatabaseHostMismatch && backupHost !== targetHost) {
    throw new Error(
      `Refusing to restore backup from database host "${backupHost}" into "${targetHost}". Re-run with --allow-database-host-mismatch if this is intentional.`
    )
  }

  return apartmentTable.rows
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
  const allowDatabaseHostMismatch = process.argv.includes("--allow-database-host-mismatch")
  const allowEmptyApartmentRestore = process.argv.includes("--allow-empty-apartment-restore")

  const raw = await fs.readFile(backupFile, "utf8")
  const payload = JSON.parse(raw)
  const rows = assertRestoreIsSafe({
    payload,
    backupFile,
    databaseUrl: getRequiredEnv("DATABASE_URL"),
    allowDatabaseHostMismatch,
    allowEmptyApartmentRestore,
  })

  const { PrismaClient } = await import("@prisma/client")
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
