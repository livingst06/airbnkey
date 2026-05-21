import "dotenv/config"

import fs from "node:fs/promises"
import path from "node:path"

import { PrismaClient } from "@prisma/client"

function parseArg(name) {
  const prefix = `${name}=`
  const arg = process.argv.find((entry) => entry.startsWith(prefix))
  return arg ? arg.slice(prefix.length) : null
}

function getDatabaseUrlHost() {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) {
    throw new Error("Missing required env var: DATABASE_URL")
  }

  try {
    return new URL(databaseUrl).host
  } catch {
    throw new Error("DATABASE_URL is not a valid URL")
  }
}

async function readSummaryApartmentCount(backupDir) {
  try {
    const raw = await fs.readFile(path.join(backupDir, "SUMMARY.json"), "utf8")
    const summary = JSON.parse(raw)
    const table = summary.tableCounts?.find(
      (entry) => entry.table === "Apartment",
    )
    return typeof table?.rowCount === "number" ? table.rowCount : null
  } catch (error) {
    if (error && error.code === "ENOENT") {
      return null
    }
    throw error
  }
}

async function assertBackupIsSafeToRestore({
  backupDir,
  backupFile,
  payload,
  rows,
}) {
  if (typeof payload.databaseUrlHost === "string") {
    const currentDatabaseHost = getDatabaseUrlHost()
    const allowDifferentHost = process.argv.includes("--allow-different-db-host")
    if (payload.databaseUrlHost !== currentDatabaseHost && !allowDifferentHost) {
      throw new Error(
        `Refusing to restore backup from database host "${payload.databaseUrlHost}" into "${currentDatabaseHost}". Re-run with --allow-different-db-host only after verifying the target.`,
      )
    }
  }

  const declaredRowCount = payload.tables?.find(
    (table) => table.table === "Apartment",
  )?.rowCount
  if (typeof declaredRowCount === "number" && declaredRowCount !== rows.length) {
    throw new Error(
      `Refusing to restore inconsistent backup: Apartment rowCount is ${declaredRowCount}, but ${rows.length} rows were found in ${backupFile}.`,
    )
  }

  const summaryRowCount = await readSummaryApartmentCount(backupDir)
  if (summaryRowCount !== null && summaryRowCount !== rows.length) {
    throw new Error(
      `Refusing to restore inconsistent backup: SUMMARY.json reports ${summaryRowCount} Apartment rows, but ${rows.length} rows were found in ${backupFile}.`,
    )
  }

  const allowEmptyRestore = process.argv.includes(
    "--allow-empty-apartment-restore",
  )
  if (rows.length === 0 && !allowEmptyRestore) {
    throw new Error(
      "Refusing to restore an empty Apartment backup because this would delete every current apartment. Re-run with --allow-empty-apartment-restore only if production should be empty.",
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
  await assertBackupIsSafeToRestore({ backupDir, backupFile, payload, rows })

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

main().catch((error) => {
  console.error(error?.stack || error?.message || String(error))
  process.exit(1)
})
