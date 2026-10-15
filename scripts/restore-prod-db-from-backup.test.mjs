import assert from "node:assert/strict"
import test from "node:test"

import {
  resolveTargetDatabaseMetadata,
  validateRestorePayload,
} from "./restore-prod-db-from-backup.mjs"

const apartmentRow = {
  id: "apartment-1",
  title: "Apartment",
}

test("validateRestorePayload rejects a backup from a different Supabase project", () => {
  const payload = {
    databaseProjectRef: "sourceproj",
    databaseUrlHost: "db.sourceproj.supabase.co:5432",
    tables: [{ table: "Apartment", rowCount: 1, rows: [apartmentRow] }],
  }
  const target = resolveTargetDatabaseMetadata(
    "postgresql://postgres.targetproj:secret@aws-0-eu-west-3.pooler.supabase.com:6543/postgres"
  )

  assert.throws(
    () => validateRestorePayload(payload, target),
    /Refusing to restore backup from Supabase project "sourceproj"/
  )
})

test("validateRestorePayload accepts matching Supabase project across direct and pooler hosts", () => {
  const payload = {
    databaseProjectRef: "sameproj",
    databaseUrlHost: "db.sameproj.supabase.co:5432",
    tables: [{ table: "Apartment", rowCount: 1, rows: [apartmentRow] }],
  }
  const target = resolveTargetDatabaseMetadata(
    "postgresql://postgres.sameproj:secret@aws-0-eu-west-3.pooler.supabase.com:6543/postgres"
  )

  const result = validateRestorePayload(payload, target)

  assert.deepEqual(result.rows, [apartmentRow])
})

test("validateRestorePayload rejects host mismatch when project refs are unavailable", () => {
  const payload = {
    databaseUrlHost: "prod.example.com:5432",
    tables: [{ table: "Apartment", rowCount: 1, rows: [apartmentRow] }],
  }
  const target = resolveTargetDatabaseMetadata(
    "postgresql://user:secret@staging.example.com:5432/postgres"
  )

  assert.throws(
    () => validateRestorePayload(payload, target),
    /Refusing to restore backup created from database host "prod.example.com:5432"/
  )
})

test("validateRestorePayload rejects destructive empty restores by default", () => {
  const payload = {
    databaseProjectRef: "sameproj",
    tables: [{ table: "Apartment", rowCount: 0, rows: [] }],
  }
  const target = resolveTargetDatabaseMetadata(
    "postgresql://postgres.sameproj:secret@db.sameproj.supabase.co:5432/postgres"
  )

  assert.throws(
    () => validateRestorePayload(payload, target),
    /Refusing to restore zero Apartment rows/
  )
})

test("validateRestorePayload rejects row count mismatches", () => {
  const payload = {
    databaseProjectRef: "sameproj",
    tables: [{ table: "Apartment", rowCount: 2, rows: [apartmentRow] }],
  }
  const target = resolveTargetDatabaseMetadata(
    "postgresql://postgres.sameproj:secret@db.sameproj.supabase.co:5432/postgres"
  )

  assert.throws(
    () => validateRestorePayload(payload, target),
    /Apartment rowCount mismatch/
  )
})
