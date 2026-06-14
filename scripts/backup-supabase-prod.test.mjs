import assert from "node:assert/strict"
import test from "node:test"

import {
  fetchAllRows,
  listFilesRecursive,
} from "./backup-supabase-prod.mjs"

test("fetchAllRows orders each page by id and reads until the last page", async () => {
  const calls = []
  const pages = [
    { data: Array.from({ length: 1000 }, (_, index) => ({ id: `a-${index}` })) },
    { data: [{ id: "b-0" }] },
  ]
  const supabase = {
    from(table) {
      assert.equal(table, "Apartment")
      return {
        select(columns) {
          assert.equal(columns, "*")
          return {
            order(column, options) {
              calls.push({ column, options })
              return {
                async range(from, to) {
                  calls[calls.length - 1].range = [from, to]
                  return pages.shift()
                },
              }
            },
          }
        },
      }
    },
  }

  const rows = await fetchAllRows(supabase, "Apartment")

  assert.equal(rows.length, 1001)
  assert.deepEqual(calls, [
    { column: "id", options: { ascending: true }, range: [0, 999] },
    { column: "id", options: { ascending: true }, range: [1000, 1999] },
  ])
})

test("listFilesRecursive paginates each storage prefix", async () => {
  const calls = []
  const rootFirstPage = Array.from({ length: 1000 }, (_, index) => ({
    id: `file-${index}`,
    name: `file-${index}.jpg`,
  }))
  const responses = new Map([
    ["::0", rootFirstPage],
    [
      "::1000",
      [
        { id: null, name: "nested" },
        { id: "last-file", name: "last.jpg" },
      ],
    ],
    ["nested::0", [{ id: "nested-file", name: "inside.jpg" }]],
  ])
  const bucketClient = {
    async list(prefix, options) {
      calls.push({ prefix, options })
      return { data: responses.get(`${prefix}::${options.offset}`) ?? [] }
    },
  }

  const files = await listFilesRecursive(bucketClient)

  assert.equal(files.length, 1002)
  assert.equal(files.at(-2), "nested/inside.jpg")
  assert.equal(files.at(-1), "last.jpg")
  assert.deepEqual(
    calls.map(({ prefix, options }) => ({
      prefix,
      limit: options.limit,
      offset: options.offset,
    })),
    [
      { prefix: "", limit: 1000, offset: 0 },
      { prefix: "", limit: 1000, offset: 1000 },
      { prefix: "nested", limit: 1000, offset: 0 },
    ]
  )
})
