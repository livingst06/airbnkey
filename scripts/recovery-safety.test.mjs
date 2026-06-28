import assert from "node:assert/strict"
import test from "node:test"

import { listFilesRecursive } from "./backup-supabase-prod.mjs"
import { validateRestorePayload } from "./restore-prod-db-from-backup.mjs"

test("listFilesRecursive paginates storage listings before downloading", async () => {
  const calls = []
  const bucketClient = {
    async list(prefix, options) {
      calls.push({ prefix, offset: options.offset })

      if (prefix === "" && options.offset === 0) {
        return {
          data: Array.from({ length: 1000 }, (_, index) => ({
            id: `file-${index}`,
            name: `file-${index}.jpg`,
          })),
          error: null,
        }
      }

      if (prefix === "" && options.offset === 1000) {
        return {
          data: [
            { id: "file-1000", name: "file-1000.jpg" },
            { id: null, name: "nested" },
          ],
          error: null,
        }
      }

      if (prefix === "nested" && options.offset === 0) {
        return {
          data: [{ id: "nested-file", name: "inside.jpg" }],
          error: null,
        }
      }

      return { data: [], error: null }
    },
  }

  const files = await listFilesRecursive(bucketClient)

  assert.equal(files.length, 1002)
  assert.equal(files.at(-2), "file-1000.jpg")
  assert.equal(files.at(-1), "nested/inside.jpg")
  assert.deepEqual(calls, [
    { prefix: "", offset: 0 },
    { prefix: "", offset: 1000 },
    { prefix: "nested", offset: 0 },
  ])
})

test("validateRestorePayload rejects empty Apartment backups before deleteMany", () => {
  assert.throws(
    () =>
      validateRestorePayload({
        payload: {
          databaseUrlHost: "db.example.com:5432",
          tables: [{ table: "Apartment", rows: [] }],
        },
        backupFile: "/tmp/backup/database-public-schema.json",
        databaseUrl: "postgresql://user:pass@db.example.com:5432/postgres",
      }),
    /Refusing to restore an empty Apartment backup/,
  )
})

test("validateRestorePayload rejects source and target database host mismatches", () => {
  assert.throws(
    () =>
      validateRestorePayload({
        payload: {
          databaseUrlHost: "prod-db.example.com:5432",
          tables: [{ table: "Apartment", rows: [{ id: "apt-1" }] }],
        },
        backupFile: "/tmp/backup/database-public-schema.json",
        databaseUrl: "postgresql://user:pass@dev-db.example.com:5432/postgres",
      }),
    /Refusing to restore backup from database host/,
  )
})

test("validateRestorePayload returns rows for non-empty matching-host backups", () => {
  const rows = [{ id: "apt-1", title: "Cannes apartment" }]

  assert.equal(
    validateRestorePayload({
      payload: {
        databaseUrlHost: "db.example.com:5432",
        tables: [{ table: "Apartment", rows }],
      },
      backupFile: "/tmp/backup/database-public-schema.json",
      databaseUrl: "postgresql://user:pass@db.example.com:5432/postgres",
    }),
    rows,
  )
})
