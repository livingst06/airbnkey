import assert from "node:assert/strict"
import test from "node:test"

import { listFilesRecursive } from "./backup-supabase-prod.mjs"
import { getRestoreSafetyErrors } from "./restore-prod-db-from-backup.mjs"

test("listFilesRecursive paginates each storage prefix", async () => {
  const rootEntries = Array.from({ length: 1000 }, (_, index) => ({
    id: `file-${index}`,
    name: `file-${String(index).padStart(4, "0")}.jpg`,
  }))
  rootEntries.push({ id: null, name: "nested" })
  rootEntries.push({ id: "late-file", name: "late-file.jpg" })

  const entriesByPrefix = new Map([
    ["", rootEntries],
    ["nested", [{ id: "nested-file", name: "photo.jpg" }]],
  ])
  const listCalls = []
  const bucketClient = {
    async list(prefix, options) {
      listCalls.push({ prefix, offset: options.offset, limit: options.limit })
      const entries = entriesByPrefix.get(prefix) ?? []
      return {
        data: entries.slice(options.offset, options.offset + options.limit),
        error: null,
      }
    },
  }

  const files = await listFilesRecursive(bucketClient)

  assert.equal(files.length, 1002)
  assert.ok(files.includes("file-0999.jpg"))
  assert.ok(files.includes("late-file.jpg"))
  assert.ok(files.includes("nested/photo.jpg"))
  assert.deepEqual(listCalls, [
    { prefix: "", offset: 0, limit: 1000 },
    { prefix: "", offset: 1000, limit: 1000 },
    { prefix: "nested", offset: 0, limit: 1000 },
  ])
})

test("restore safety refuses host mismatches before destructive writes", () => {
  const errors = getRestoreSafetyErrors({
    payload: { databaseUrlHost: "prod.example.com" },
    rows: [{ id: "apartment-1" }],
    databaseUrl: "postgresql://user:pass@staging.example.com:5432/db",
  })

  assert.deepEqual(errors, [
    'backup source host "prod.example.com" does not match target DATABASE_URL host "staging.example.com:5432"',
  ])
})

test("restore safety refuses empty Apartment backups by default", () => {
  const errors = getRestoreSafetyErrors({
    payload: { databaseUrlHost: "prod.example.com:5432" },
    rows: [],
    databaseUrl: "postgresql://user:pass@prod.example.com:5432/db",
  })

  assert.deepEqual(errors, [
    "backup contains 0 Apartment rows; use --allow-empty-restore only for an intentional wipe",
  ])
})

test("restore safety allows explicit operational overrides", () => {
  const errors = getRestoreSafetyErrors({
    payload: { databaseUrlHost: "prod.example.com" },
    rows: [],
    databaseUrl: "postgresql://user:pass@staging.example.com:5432/db",
    allowEmptyRestore: true,
    allowHostMismatch: true,
  })

  assert.deepEqual(errors, [])
})
