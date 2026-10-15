import assert from "node:assert/strict"
import test from "node:test"

import { listFilesRecursive } from "./backup-supabase-prod.mjs"

test("listFilesRecursive paginates every storage prefix", async () => {
  const childPageOne = Array.from({ length: 1000 }, (_, index) => ({
    id: `file-${index}`,
    name: `${String(index).padStart(4, "0")}.jpg`,
  }))
  const childPageTwo = [
    { id: "file-1000", name: "1000.jpg" },
    { id: "file-1001", name: "1001.jpg" },
  ]
  const calls = []

  const bucketClient = {
    async list(prefix, options) {
      calls.push({ prefix, offset: options.offset })

      if (prefix === "" && options.offset === 0) {
        return { data: [{ id: null, name: "apartments" }], error: null }
      }
      if (prefix === "apartments" && options.offset === 0) {
        return { data: childPageOne, error: null }
      }
      if (prefix === "apartments" && options.offset === 1000) {
        return { data: childPageTwo, error: null }
      }

      return { data: [], error: null }
    },
  }

  const files = await listFilesRecursive(bucketClient)

  assert.equal(files.length, 1002)
  assert.equal(files[0], "apartments/0000.jpg")
  assert.equal(files.at(-1), "apartments/1001.jpg")
  assert.deepEqual(calls, [
    { prefix: "", offset: 0 },
    { prefix: "apartments", offset: 0 },
    { prefix: "apartments", offset: 1000 },
  ])
})
