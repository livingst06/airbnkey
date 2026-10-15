import assert from "node:assert/strict"
import { test } from "node:test"

import { listFilesRecursive } from "./backup-supabase-prod.mjs"

test("listFilesRecursive follows all storage pages recursively", async () => {
  const calls = []
  const entriesByPrefix = new Map([
    [
      "",
      [
        { id: "root-1", name: "root-1.jpg" },
        { id: null, name: "apartments" },
        { id: "root-2", name: "root-2.jpg" },
      ],
    ],
    [
      "apartments",
      [
        { id: "nested-1", name: "nested-1.jpg" },
        { id: "nested-2", name: "nested-2.jpg" },
        { id: "nested-3", name: "nested-3.jpg" },
      ],
    ],
  ])

  const bucketClient = {
    async list(prefix, { limit, offset }) {
      calls.push({ prefix, limit, offset })
      const entries = entriesByPrefix.get(prefix) ?? []
      return { data: entries.slice(offset, offset + limit), error: null }
    },
  }

  const files = await listFilesRecursive(bucketClient, "", 2)

  assert.deepEqual(files, [
    "root-1.jpg",
    "apartments/nested-1.jpg",
    "apartments/nested-2.jpg",
    "apartments/nested-3.jpg",
    "root-2.jpg",
  ])
  assert.deepEqual(calls, [
    { prefix: "", limit: 2, offset: 0 },
    { prefix: "apartments", limit: 2, offset: 0 },
    { prefix: "apartments", limit: 2, offset: 2 },
    { prefix: "", limit: 2, offset: 2 },
  ])
})
