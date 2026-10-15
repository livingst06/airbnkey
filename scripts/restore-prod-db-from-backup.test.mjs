import assert from "node:assert/strict"
import test from "node:test"

import { validateRestorePayload } from "./restore-prod-db-from-backup.mjs"

const DATABASE_URL = "postgresql://user:pass@db.example.com:5432/postgres"

function backupPayload(rows, databaseUrlHost = "db.example.com:5432") {
  return {
    databaseUrlHost,
    tables: [
      {
        table: "Apartment",
        rows,
      },
    ],
  }
}

test("validateRestorePayload accepts non-empty backups for the same database host", () => {
  const rows = [{ id: "apartment-1", title: "Safe restore" }]

  assert.deepEqual(validateRestorePayload(backupPayload(rows), DATABASE_URL), {
    rows,
    backupHost: "db.example.com:5432",
    targetHost: "db.example.com:5432",
  })
})

test("validateRestorePayload refuses empty Apartment backups", () => {
  assert.throws(
    () => validateRestorePayload(backupPayload([]), DATABASE_URL),
    /empty Apartment backup/,
  )
})

test("validateRestorePayload refuses backups from another database host", () => {
  assert.throws(
    () =>
      validateRestorePayload(
        backupPayload([{ id: "apartment-1" }], "other.example.com"),
        DATABASE_URL,
      ),
    /Refusing to restore backup from other\.example\.com into db\.example\.com:5432/,
  )
})

test("validateRestorePayload refuses backups without a recorded database host", () => {
  const payload = backupPayload([{ id: "apartment-1" }])
  delete payload.databaseUrlHost

  assert.throws(
    () =>
      validateRestorePayload(
        payload,
        DATABASE_URL,
      ),
    /missing databaseUrlHost/,
  )
})
