import assert from "node:assert/strict"
import test from "node:test"

import { listFilesRecursive } from "./backup-supabase-prod.mjs"

function fileEntry(name) {
  return { id: name, name }
}

function folderEntry(name) {
  return { id: null, name }
}

test("listFilesRecursive paginates every storage prefix", async () => {
  const rootFiles = Array.from({ length: 1005 }, (_, index) =>
    fileEntry(`root-${String(index).padStart(4, "0")}.jpg`),
  )
  const nestedFiles = Array.from({ length: 1002 }, (_, index) =>
    fileEntry(`nested-${String(index).padStart(4, "0")}.jpg`),
  )

  const entriesByPrefix = new Map([
    ["", [...rootFiles, folderEntry("nested")]],
    ["nested", nestedFiles],
  ])
  const calls = []

  const bucketClient = {
    async list(prefix, options) {
      calls.push({ prefix, ...options })
      const entries = entriesByPrefix.get(prefix) ?? []
      return {
        data: entries.slice(options.offset, options.offset + options.limit),
        error: null,
      }
    },
  }

  const files = await listFilesRecursive(bucketClient)

  assert.equal(files.length, rootFiles.length + nestedFiles.length)
  assert.ok(files.includes("root-1004.jpg"))
  assert.ok(files.includes("nested/nested-1001.jpg"))
  assert.deepEqual(
    calls.map(({ prefix, offset }) => ({ prefix, offset })),
    [
      { prefix: "", offset: 0 },
      { prefix: "", offset: 1000 },
      { prefix: "nested", offset: 0 },
      { prefix: "nested", offset: 1000 },
    ],
  )
})
