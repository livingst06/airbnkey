import "dotenv/config"

import fs from "node:fs/promises"
import path from "node:path"

import { PrismaClient } from "@prisma/client"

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
  if (rows.length === 0 && !process.argv.includes("--allow-empty")) {
    throw new Error(
      "Refusing to restore an empty Apartment backup. Re-run with --allow-empty only if the target should be emptied."
    )
  }

  const currentDatabaseHost = new URL(getRequiredEnv("DATABASE_URL")).host
  const backupDatabaseHost =
    typeof payload.databaseUrlHost === "string" ? payload.databaseUrlHost : null
  const confirmedHost = parseArg("--confirm-database-host")
  if (
    backupDatabaseHost &&
    backupDatabaseHost !== currentDatabaseHost &&
    confirmedHost !== currentDatabaseHost
  ) {
    throw new Error(
      `Backup was created from database host "${backupDatabaseHost}", but DATABASE_URL points to "${currentDatabaseHost}". Re-run with --confirm-database-host=${currentDatabaseHost} only if this target is intentional.`
    )
  }
  if (!backupDatabaseHost && confirmedHost !== currentDatabaseHost) {
    throw new Error(
      `Backup does not record its source database host. Re-run with --confirm-database-host=${currentDatabaseHost} to confirm this destructive restore target.`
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
        backupDir,
        backupFile,
        targetDatabaseHost: currentDatabaseHost,
        backupDatabaseHost,
      },
      null,
      2
    )
  )
}

main().catch((error) => {
  console.error(error?.stack || error?.message || String(error))
  process.exit(1)
})
