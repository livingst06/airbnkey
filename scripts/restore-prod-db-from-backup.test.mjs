import assert from "node:assert/strict"
import { test } from "node:test"

import { assertRestoreIsSafe } from "./restore-prod-db-from-backup.mjs"

function backupPayload(overrides = {}) {
  return {
    databaseUrlHost: "db.prod.example.com:5432",
    tables: [
      {
        table: "Apartment",
        rows: [{ id: "apartment-1", title: "Apartment 1" }],
      },
    ],
    ...overrides,
  }
}

test("assertRestoreIsSafe accepts a backup for the target database host", () => {
  const rows = assertRestoreIsSafe({
    payload: backupPayload(),
    backupFile: "/tmp/database-public-schema.json",
    databaseUrl: "postgresql://user:pass@db.prod.example.com:5432/postgres",
  })

  assert.deepEqual(rows, [{ id: "apartment-1", title: "Apartment 1" }])
})

test("assertRestoreIsSafe rejects a host mismatch before destructive restore", () => {
  assert.throws(
    () =>
      assertRestoreIsSafe({
        payload: backupPayload(),
        backupFile: "/tmp/database-public-schema.json",
        databaseUrl: "postgresql://user:pass@db.staging.example.com:5432/postgres",
      }),
    /Refusing to restore backup from database host/
  )
})

test("assertRestoreIsSafe requires the backup source database host", () => {
  assert.throws(
    () =>
      assertRestoreIsSafe({
        payload: backupPayload({ databaseUrlHost: undefined }),
        backupFile: "/tmp/database-public-schema.json",
        databaseUrl: "postgresql://user:pass@db.prod.example.com:5432/postgres",
      }),
    /does not record its source database host/
  )
})

test("assertRestoreIsSafe rejects empty Apartment backups by default", () => {
  assert.throws(
    () =>
      assertRestoreIsSafe({
        payload: backupPayload({
          tables: [{ table: "Apartment", rows: [] }],
        }),
        backupFile: "/tmp/database-public-schema.json",
        databaseUrl: "postgresql://user:pass@db.prod.example.com:5432/postgres",
      }),
    /Refusing to restore an empty Apartment backup/
  )
})

test("assertRestoreIsSafe allows explicit host mismatch and empty restores", () => {
  const rows = assertRestoreIsSafe({
    payload: backupPayload({
      tables: [{ table: "Apartment", rows: [] }],
    }),
    backupFile: "/tmp/database-public-schema.json",
    databaseUrl: "postgresql://user:pass@db.staging.example.com:5432/postgres",
    allowDatabaseHostMismatch: true,
    allowEmptyApartmentRestore: true,
  })

  assert.deepEqual(rows, [])
})
