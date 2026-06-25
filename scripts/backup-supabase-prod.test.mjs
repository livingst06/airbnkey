import assert from "node:assert/strict"
import test from "node:test"

import { listFilesRecursive } from "./backup-supabase-prod.mjs"

test("listFilesRecursive paginates every storage prefix", async () => {
  const firstPage = Array.from({ length: 1000 }, (_, index) => ({
    id: `file-${index}`,
    name: `file-${index}.jpg`,
  }))
  const pages = new Map([
    [":0", firstPage],
    [
      ":1000",
      [
        { id: "last-file", name: "last-file.jpg" },
        { id: null, name: "nested" },
      ],
    ],
    ["nested:0", [{ id: "nested-file", name: "child.jpg" }]],
  ])
  const calls = []

  const bucketClient = {
    async list(prefix, options) {
      assert.equal(options.limit, 1000)
      calls.push({ prefix, offset: options.offset })
      return { data: pages.get(`${prefix}:${options.offset}`) ?? [] }
    },
  }

  const files = await listFilesRecursive(bucketClient)

  assert.equal(files.length, 1002)
  assert.equal(files[0], "file-0.jpg")
  assert.ok(files.includes("last-file.jpg"))
  assert.ok(files.includes("nested/child.jpg"))
  assert.deepEqual(calls, [
    { prefix: "", offset: 0 },
    { prefix: "", offset: 1000 },
    { prefix: "nested", offset: 0 },
  ])
})
