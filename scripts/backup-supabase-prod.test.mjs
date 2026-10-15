import assert from "node:assert/strict"
import test from "node:test"

import { listFilesRecursive } from "./backup-supabase-prod.mjs"

function file(name) {
  return { id: name, name }
}

function folder(name) {
  return { id: null, name }
}

function createBucketClient(entriesByPrefix) {
  const calls = []

  return {
    calls,
    async list(prefix = "", options = {}) {
      calls.push({ prefix, offset: options.offset, limit: options.limit })
      const entries = entriesByPrefix[prefix] ?? []
      const offset = options.offset ?? 0
      const limit = options.limit ?? entries.length
      return {
        data: entries.slice(offset, offset + limit),
        error: null,
      }
    },
  }
}

test("listFilesRecursive paginates every storage prefix", async () => {
  const rootFiles = Array.from({ length: 1001 }, (_, index) =>
    file(`root-${String(index).padStart(4, "0")}.jpg`),
  )
  const nestedFiles = Array.from({ length: 1001 }, (_, index) =>
    file(`nested-${String(index).padStart(4, "0")}.jpg`),
  )
  const bucketClient = createBucketClient({
    "": [folder("apartments"), ...rootFiles],
    apartments: nestedFiles,
  })

  const files = await listFilesRecursive(bucketClient)

  assert.equal(files.length, 2002)
  assert.equal(files[0], "apartments/nested-0000.jpg")
  assert.equal(files[1000], "apartments/nested-1000.jpg")
  assert.equal(files[1001], "root-0000.jpg")
  assert.equal(files[2001], "root-1000.jpg")
  assert.deepEqual(
    bucketClient.calls.filter((call) => call.prefix === "").map((call) => call.offset),
    [0, 1000],
  )
  assert.deepEqual(
    bucketClient.calls
      .filter((call) => call.prefix === "apartments")
      .map((call) => call.offset),
    [0, 1000],
  )
})
