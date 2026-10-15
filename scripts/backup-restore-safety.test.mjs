import assert from "node:assert/strict"
import test from "node:test"

import { resolveSupabaseBackupConfig } from "./backup-supabase-prod.mjs"
import {
  resolveTargetDatabaseMetadata,
  validateRestorePayload,
} from "./restore-prod-db-from-backup.mjs"

const PROJECT_A = "abcdefghijklmnopqrst"
const PROJECT_B = "tsrqponmlkjihgfedcba"

function jwt(payload) {
  return [
    Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString(
      "base64url",
    ),
    Buffer.from(JSON.stringify(payload)).toString("base64url"),
    "signature",
  ].join(".")
}

function backupPayload(rows, extra = {}) {
  return {
    schema: "public",
    source: "supabase-data-api-service-role",
    serviceRoleProjectRef: PROJECT_A,
    tables: [
      {
        table: "Apartment",
        rowCount: rows.length,
        rows,
      },
    ],
    ...extra,
  }
}

test("restore refuses an empty Apartment backup by default", () => {
  const target = resolveTargetDatabaseMetadata(
    `postgresql://postgres.${PROJECT_A}:secret@aws-0-eu-west-3.pooler.supabase.com:6543/postgres`,
  )

  assert.throws(
    () => validateRestorePayload(backupPayload([]), target),
    /Refusing to restore zero Apartment rows/,
  )
})

test("restore allows an empty Apartment backup only with an explicit override", () => {
  const target = resolveTargetDatabaseMetadata(
    `postgresql://postgres.${PROJECT_A}:secret@aws-0-eu-west-3.pooler.supabase.com:6543/postgres`,
  )

  assert.deepEqual(
    validateRestorePayload(backupPayload([]), target, {
      allowEmptyApartmentRestore: true,
    }),
    { rows: [] },
  )
})

test("restore refuses to load a backup into a different Supabase project", () => {
  const target = resolveTargetDatabaseMetadata(
    `postgresql://postgres.${PROJECT_B}:secret@aws-0-eu-west-3.pooler.supabase.com:6543/postgres`,
  )

  assert.throws(
    () => validateRestorePayload(backupPayload([{ id: "apt-1" }]), target),
    /Refusing to restore backup from Supabase project/,
  )
})

test("restore accepts same-project backups across direct and pooler database hosts", () => {
  const target = resolveTargetDatabaseMetadata(
    `postgresql://postgres.${PROJECT_A}:secret@aws-0-eu-west-3.pooler.supabase.com:6543/postgres`,
  )

  assert.deepEqual(
    validateRestorePayload(
      backupPayload([{ id: "apt-1" }], {
        databaseUrlHost: `db.${PROJECT_A}.supabase.co:5432`,
      }),
      target,
    ),
    { rows: [{ id: "apt-1" }] },
  )
})

test("restore refuses old backups whose recorded database host differs", () => {
  const target = resolveTargetDatabaseMetadata(
    `postgresql://postgres:secret@db.${PROJECT_B}.supabase.co:5432/postgres`,
  )
  const oldPayload = backupPayload([{ id: "apt-1" }], {
    serviceRoleProjectRef: null,
    supabaseProjectRef: null,
    databaseProjectRef: null,
    databaseUrlHost: `db.${PROJECT_A}.supabase.co:5432`,
  })

  assert.throws(
    () => validateRestorePayload(oldPayload, target),
    /Refusing to restore backup created from database host/,
  )
})

test("restore refuses corrupted Apartment row counts", () => {
  const target = resolveTargetDatabaseMetadata(
    `postgresql://postgres.${PROJECT_A}:secret@aws-0-eu-west-3.pooler.supabase.com:6543/postgres`,
  )
  const payload = backupPayload([{ id: "apt-1" }])
  payload.tables[0].rowCount = 2

  assert.throws(
    () => validateRestorePayload(payload, target),
    /Apartment rowCount mismatch/,
  )
})

test("backup config refuses a Supabase URL that does not match the service_role key", () => {
  assert.throws(
    () =>
      resolveSupabaseBackupConfig({
        DATABASE_URL: `postgresql://postgres.${PROJECT_A}:secret@aws-0-eu-west-3.pooler.supabase.com:6543/postgres`,
        NEXT_PUBLIC_SUPABASE_URL: `https://${PROJECT_B}.supabase.co`,
        SUPABASE_SERVICE_ROLE_KEY: jwt({
          role: "service_role",
          ref: PROJECT_A,
        }),
      }),
    /does not match service_role key project/,
  )
})

test("backup config refuses a database URL that does not match the service_role key", () => {
  assert.throws(
    () =>
      resolveSupabaseBackupConfig({
        DATABASE_URL: `postgresql://postgres.${PROJECT_B}:secret@aws-0-eu-west-3.pooler.supabase.com:6543/postgres`,
        NEXT_PUBLIC_SUPABASE_URL: `https://${PROJECT_A}.supabase.co`,
        SUPABASE_SERVICE_ROLE_KEY: jwt({
          role: "service_role",
          ref: PROJECT_A,
        }),
      }),
    /DATABASE_URL project/,
  )
})
