import assert from "node:assert/strict"
import { test } from "node:test"

import { listFilesRecursive } from "./backup-supabase-prod.mjs"
import {
  assertBackupMatchesTargetDatabase,
  assertRestorableApartmentRows,
  getDatabaseUrlHost,
} from "./restore-prod-db-from-backup.mjs"

test("listFilesRecursive paginates root storage listings", async () => {
  const calls = []
  const firstPage = Array.from({ length: 1000 }, (_, index) => ({
    id: `file-${index}`,
    name: `root-${index}.jpg`,
  }))
  const bucketClient = {
    async list(prefix, options) {
      calls.push({ prefix, options })
      assert.equal(prefix, "")
      if (options.offset === 0) return { data: firstPage, error: null }
      if (options.offset === 1000) {
        return { data: [{ id: "file-last", name: "root-last.jpg" }], error: null }
      }
      return { data: [], error: null }
    },
  }

  const files = await listFilesRecursive(bucketClient)

  assert.equal(files.length, 1001)
  assert.equal(files.at(-1), "root-last.jpg")
  assert.deepEqual(
    calls.map((call) => call.options.offset),
    [0, 1000],
  )
})

test("listFilesRecursive paginates nested storage folders", async () => {
  const calls = []
  const nestedFirstPage = Array.from({ length: 1000 }, (_, index) => ({
    id: `nested-file-${index}`,
    name: `${index}.jpg`,
  }))
  const bucketClient = {
    async list(prefix, options) {
      calls.push({ prefix, options })
      if (prefix === "") return { data: [{ id: null, name: "folder" }], error: null }
      if (prefix === "folder" && options.offset === 0) {
        return { data: nestedFirstPage, error: null }
      }
      if (prefix === "folder" && options.offset === 1000) {
        return { data: [{ id: "nested-last", name: "last.jpg" }], error: null }
      }
      return { data: [], error: null }
    },
  }

  const files = await listFilesRecursive(bucketClient)

  assert.equal(files.length, 1001)
  assert.equal(files.at(-1), "folder/last.jpg")
  assert.deepEqual(
    calls.map((call) => [call.prefix, call.options.offset]),
    [
      ["", 0],
      ["folder", 0],
      ["folder", 1000],
    ],
  )
})

test("restore safety validates backup source host before deleting rows", () => {
  process.env.DATABASE_URL =
    "postgresql://user:password@db.target-project.supabase.co:5432/postgres"

  assert.equal(
    getDatabaseUrlHost(process.env.DATABASE_URL),
    "db.target-project.supabase.co:5432",
  )

  assert.doesNotThrow(() =>
    assertBackupMatchesTargetDatabase(
      { databaseUrlHost: "db.target-project.supabase.co:5432" },
      "database-public-schema.json",
    ),
  )

  assert.throws(
    () =>
      assertBackupMatchesTargetDatabase(
        { databaseUrlHost: "db.source-project.supabase.co:5432" },
        "database-public-schema.json",
      ),
    /Refusing to restore backup from/,
  )

  assert.throws(
    () => assertBackupMatchesTargetDatabase({}, "database-public-schema.json"),
    /missing source database host metadata/,
  )
})

test("restore safety rejects empty Apartment backups before destructive restore", () => {
  assert.throws(
    () => assertRestorableApartmentRows([], "database-public-schema.json"),
    /0 Apartment rows/,
  )
  assert.doesNotThrow(() =>
    assertRestorableApartmentRows([{ id: "apartment-1" }], "database-public-schema.json"),
  )
})
