import assert from "node:assert/strict"
import test from "node:test"

import { listFilesRecursive } from "./backup-supabase-prod.mjs"
import { getValidatedApartmentRows } from "./restore-prod-db-from-backup.mjs"

test("listFilesRecursive paginates storage listings at each folder level", async () => {
  const pageSize = 1000
  const rootFirstPage = Array.from({ length: pageSize }, (_, index) => ({
    id: `root-${index}`,
    name: `root-${index}.jpg`,
  }))
  const nestedFirstPage = Array.from({ length: pageSize }, (_, index) => ({
    id: `nested-${index}`,
    name: `nested-${index}.jpg`,
  }))
  const pages = new Map([
    ["|0", rootFirstPage],
    [
      "|1000",
      [
        { id: null, name: "nested" },
        { id: "root-last", name: "root-last.jpg" },
      ],
    ],
    ["nested|0", nestedFirstPage],
    ["nested|1000", [{ id: "nested-last", name: "nested-last.jpg" }]],
  ])
  const calls = []
  const bucketClient = {
    async list(prefix, options) {
      calls.push({ prefix, offset: options.offset, limit: options.limit })
      return { data: pages.get(`${prefix}|${options.offset}`) ?? [] }
    },
  }

  const files = await listFilesRecursive(bucketClient)

  assert.equal(files.length, 2002)
  assert.ok(files.includes("root-999.jpg"))
  assert.ok(files.includes("root-last.jpg"))
  assert.ok(files.includes("nested/nested-999.jpg"))
  assert.ok(files.includes("nested/nested-last.jpg"))
  assert.deepEqual(calls, [
    { prefix: "", offset: 0, limit: pageSize },
    { prefix: "", offset: 1000, limit: pageSize },
    { prefix: "nested", offset: 0, limit: pageSize },
    { prefix: "nested", offset: 1000, limit: pageSize },
  ])
})

test("getValidatedApartmentRows accepts non-empty backups from the target database host", () => {
  const rows = [{ id: "apartment-1" }]
  const payload = {
    databaseUrlHost: "db.example.com:5432",
    tables: [{ table: "Apartment", rows }],
  }

  assert.equal(
    getValidatedApartmentRows(
      payload,
      "/backups/prod-backup/database-public-schema.json",
      "postgresql://user:password@db.example.com:5432/postgres"
    ),
    rows
  )
})

test("getValidatedApartmentRows refuses destructive empty Apartment restores", () => {
  const payload = {
    databaseUrlHost: "db.example.com:5432",
    tables: [{ table: "Apartment", rows: [] }],
  }

  assert.throws(
    () =>
      getValidatedApartmentRows(
        payload,
        "/backups/prod-backup/database-public-schema.json",
        "postgresql://user:password@db.example.com:5432/postgres"
      ),
    /Refusing to restore an empty Apartment table/
  )
})

test("getValidatedApartmentRows refuses backups without source database metadata", () => {
  const payload = {
    tables: [{ table: "Apartment", rows: [{ id: "apartment-1" }] }],
  }

  assert.throws(
    () =>
      getValidatedApartmentRows(
        payload,
        "/backups/prod-backup/database-public-schema.json",
        "postgresql://user:password@db.example.com:5432/postgres"
      ),
    /missing databaseUrlHost/
  )
})

test("getValidatedApartmentRows refuses backups from a different database host", () => {
  const payload = {
    databaseUrlHost: "staging-db.example.com:5432",
    tables: [{ table: "Apartment", rows: [{ id: "apartment-1" }] }],
  }

  assert.throws(
    () =>
      getValidatedApartmentRows(
        payload,
        "/backups/prod-backup/database-public-schema.json",
        "postgresql://user:password@prod-db.example.com:5432/postgres"
      ),
    /Refusing to restore backup from database host/
  )
})
