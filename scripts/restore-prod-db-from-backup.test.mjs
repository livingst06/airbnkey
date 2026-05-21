import assert from "node:assert/strict"
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import test from "node:test"

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const scriptPath = path.join(repoRoot, "scripts", "restore-prod-db-from-backup.mjs")
const targetDatabaseUrl =
  "postgresql://postgres:password@db.target-project.supabase.co:5432/postgres"
const targetDatabaseHost = new URL(targetDatabaseUrl).host

async function writeBackup({ databaseUrlHost = targetDatabaseHost, rowCount, rows }) {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "airbnkey-restore-test-"))
  const backupDir = path.join(tempRoot, "prod-backup-test")
  await mkdir(backupDir, { recursive: true })

  await writeFile(
    path.join(backupDir, "database-public-schema.json"),
    JSON.stringify(
      {
        databaseUrlHost,
        tables: [
          {
            table: "Apartment",
            rowCount,
            rows,
          },
        ],
      },
      null,
      2,
    ),
    "utf8",
  )
  await writeFile(
    path.join(backupDir, "SUMMARY.json"),
    JSON.stringify(
      {
        tableCounts: [{ table: "Apartment", rowCount }],
      },
      null,
      2,
    ),
    "utf8",
  )

  return { backupDir, tempRoot }
}

function runRestore(backupDir) {
  return spawnSync(
    process.execPath,
    [scriptPath, `--backup=${backupDir}`, "--yes-i-understand"],
    {
      cwd: repoRoot,
      env: {
        ...process.env,
        DATABASE_URL: targetDatabaseUrl,
      },
      encoding: "utf8",
    },
  )
}

test("restore refuses empty apartment backups by default", async () => {
  const { backupDir, tempRoot } = await writeBackup({ rowCount: 0, rows: [] })
  try {
    const result = runRestore(backupDir)

    assert.notEqual(result.status, 0)
    assert.match(
      result.stderr,
      /Refusing to restore an empty Apartment backup/,
    )
  } finally {
    await rm(tempRoot, { recursive: true, force: true })
  }
})

test("restore refuses backups from a different database host", async () => {
  const { backupDir, tempRoot } = await writeBackup({
    databaseUrlHost: "db.source-project.supabase.co:5432",
    rowCount: 1,
    rows: [{ id: "apartment-1" }],
  })
  try {
    const result = runRestore(backupDir)

    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /Refusing to restore backup from database host/)
  } finally {
    await rm(tempRoot, { recursive: true, force: true })
  }
})

test("restore refuses backups whose declared row count does not match rows", async () => {
  const { backupDir, tempRoot } = await writeBackup({
    rowCount: 2,
    rows: [{ id: "apartment-1" }],
  })
  try {
    const result = runRestore(backupDir)

    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /Refusing to restore inconsistent backup/)
  } finally {
    await rm(tempRoot, { recursive: true, force: true })
  }
})
