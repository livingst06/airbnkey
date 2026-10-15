import assert from "node:assert/strict"
import { test } from "node:test"

import { listFilesRecursive } from "./backup-supabase-prod.mjs"

test("listFilesRecursive paginates every storage prefix", async () => {
  const firstPage = Array.from({ length: 1000 }, (_, index) => ({
    id: `file-${index}`,
    name: `file-${index}.jpg`,
  }))
  const secondPage = [{ id: "file-1000", name: "file-1000.jpg" }]
  const calls = []
  const bucketClient = {
    async list(prefix, options) {
      calls.push({ prefix, ...options })
      return {
        data: options.offset === 0 ? firstPage : secondPage,
        error: null,
      }
    },
  }

  const files = await listFilesRecursive(bucketClient)

  assert.equal(files.length, 1001)
  assert.equal(files[0], "file-0.jpg")
  assert.equal(files[1000], "file-1000.jpg")
  assert.deepEqual(
    calls.map(({ offset }) => offset),
    [0, 1000]
  )
})

test("listFilesRecursive paginates nested folders independently", async () => {
  const nestedFirstPage = Array.from({ length: 1000 }, (_, index) => ({
    id: `nested-${index}`,
    name: `nested-${index}.jpg`,
  }))
  const calls = []
  const bucketClient = {
    async list(prefix, options) {
      calls.push({ prefix, ...options })
      if (prefix === "") {
        return { data: [{ id: null, name: "folder" }], error: null }
      }
      return {
        data: options.offset === 0 ? nestedFirstPage : [{ id: "nested-1000", name: "nested-1000.jpg" }],
        error: null,
      }
    },
  }

  const files = await listFilesRecursive(bucketClient)

  assert.equal(files.length, 1001)
  assert.equal(files[0], "folder/nested-0.jpg")
  assert.equal(files[1000], "folder/nested-1000.jpg")
  assert.deepEqual(
    calls.map(({ prefix, offset }) => `${prefix}:${offset}`),
    [":0", "folder:0", "folder:1000"]
  )
})
