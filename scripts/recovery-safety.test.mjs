import assert from "node:assert/strict"
import test from "node:test"

import { listFilesRecursive } from "./backup-supabase-prod.mjs"
import { getApartmentRowsForRestore } from "./restore-prod-db-from-backup.mjs"

const TARGET_DATABASE_URL =
  "postgresql://postgres:secret@db.target-project.supabase.co:5432/postgres"
const TARGET_DATABASE_HOST = new URL(TARGET_DATABASE_URL).host

test("restore refuses an empty Apartment backup before destructive writes", () => {
  assert.throws(
    () =>
      getApartmentRowsForRestore(
        {
          databaseUrlHost: TARGET_DATABASE_HOST,
          tables: [{ table: "Apartment", rows: [] }],
        },
        {
          backupFile: "/tmp/empty/database-public-schema.json",
          targetDatabaseUrl: TARGET_DATABASE_URL,
        },
      ),
    /Refusing to restore an empty Apartment backup/,
  )
})

test("restore refuses to restore a backup from a different database host", () => {
  assert.throws(
    () =>
      getApartmentRowsForRestore(
        {
          databaseUrlHost: "db.source-project.supabase.co:5432",
          tables: [{ table: "Apartment", rows: [{ id: "apartment-1" }] }],
        },
        {
          backupFile: "/tmp/source/database-public-schema.json",
          targetDatabaseUrl: TARGET_DATABASE_URL,
        },
      ),
    /Refusing to restore backup from database host/,
  )
})

test("restore accepts a non-empty Apartment backup for the target database", () => {
  const rows = [{ id: "apartment-1" }]

  assert.deepEqual(
    getApartmentRowsForRestore(
      {
        databaseUrlHost: TARGET_DATABASE_HOST,
        tables: [{ table: "Apartment", rows }],
      },
      {
        backupFile: "/tmp/valid/database-public-schema.json",
        targetDatabaseUrl: TARGET_DATABASE_URL,
      },
    ),
    rows,
  )
})

test("storage backup paginates root and nested folders", async () => {
  const firstRootPage = Array.from({ length: 1000 }, (_, index) => ({
    id: `root-${index}`,
    name: `root-${index}.jpg`,
  }))
  const firstNestedPage = Array.from({ length: 1000 }, (_, index) => ({
    id: `nested-${index}`,
    name: `nested-${index}.jpg`,
  }))
  const pages = new Map([
    ["|0", firstRootPage],
    ["|1000", [{ id: null, name: "nested" }, { id: "root-last", name: "root-last.jpg" }]],
    ["nested|0", firstNestedPage],
    ["nested|1000", [{ id: "nested-last", name: "nested-last.jpg" }]],
  ])
  const calls = []
  const bucketClient = {
    async list(prefix, options) {
      calls.push({ prefix, offset: options.offset })
      return {
        data: pages.get(`${prefix}|${options.offset}`) ?? [],
        error: null,
      }
    },
  }

  const files = await listFilesRecursive(bucketClient)

  assert.equal(files.length, 2002)
  assert.equal(files.at(0), "root-0.jpg")
  assert(files.includes("root-last.jpg"))
  assert(files.includes("nested/nested-last.jpg"))
  assert.deepEqual(calls, [
    { prefix: "", offset: 0 },
    { prefix: "", offset: 1000 },
    { prefix: "nested", offset: 0 },
    { prefix: "nested", offset: 1000 },
  ])
})
