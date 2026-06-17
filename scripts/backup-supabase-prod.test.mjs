import assert from "node:assert/strict"
import test from "node:test"

import { listFilesRecursive } from "./backup-supabase-prod.mjs"

test("listFilesRecursive reads every storage page for a prefix", async () => {
  const rootFiles = Array.from({ length: 1005 }, (_, index) => ({
    id: `file-${index}`,
    name: `file-${String(index).padStart(4, "0")}.jpg`,
  }))
  const calls = []

  const bucketClient = {
    async list(prefix, options) {
      calls.push({ prefix, offset: options.offset, limit: options.limit })

      if (prefix === "") {
        return {
          data: rootFiles.slice(options.offset, options.offset + options.limit),
          error: null,
        }
      }

      return { data: [], error: null }
    },
  }

  const files = await listFilesRecursive(bucketClient)

  assert.equal(files.length, 1005)
  assert.equal(files[0], "file-0000.jpg")
  assert.equal(files[1004], "file-1004.jpg")
  assert.deepEqual(calls, [
    { prefix: "", offset: 0, limit: 1000 },
    { prefix: "", offset: 1000, limit: 1000 },
  ])
})

test("listFilesRecursive paginates nested storage folders", async () => {
  const nestedFiles = Array.from({ length: 1001 }, (_, index) => ({
    id: `nested-file-${index}`,
    name: `nested-${String(index).padStart(4, "0")}.jpg`,
  }))

  const bucketClient = {
    async list(prefix, options) {
      if (prefix === "") {
        return {
          data: options.offset === 0 ? [{ id: null, name: "apartments" }] : [],
          error: null,
        }
      }

      if (prefix === "apartments") {
        return {
          data: nestedFiles.slice(options.offset, options.offset + options.limit),
          error: null,
        }
      }

      return { data: [], error: null }
    },
  }

  const files = await listFilesRecursive(bucketClient)

  assert.equal(files.length, 1001)
  assert.equal(files[0], "apartments/nested-0000.jpg")
  assert.equal(files[1000], "apartments/nested-1000.jpg")
})
