import assert from "node:assert/strict"
import test from "node:test"

import { safeNextPath } from "./auth-redirect"

test("safeNextPath preserves internal paths", () => {
  assert.equal(safeNextPath("/"), "/")
  assert.equal(safeNextPath("/apartments"), "/apartments")
  assert.equal(
    safeNextPath("/apartments?city=Cannes#map"),
    "/apartments?city=Cannes#map",
  )
})

test("safeNextPath rejects external redirect forms", () => {
  assert.equal(safeNextPath(null), "/")
  assert.equal(safeNextPath("https://evil.example"), "/")
  assert.equal(safeNextPath("//evil.example"), "/")
  assert.equal(safeNextPath("/\\evil.example"), "/")
  assert.equal(safeNextPath("/\\/evil.example"), "/")
})
