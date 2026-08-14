import assert from "node:assert/strict"
import { describe, it } from "node:test"

import {
  APARTMENT_ORDER_STAGING_SHIFT,
  stagingPositionsForApartmentOrder,
} from "./apartment-order"

describe("stagingPositionsForApartmentOrder", () => {
  const ordered = [
    { id: "a", position: 0 },
    { id: "b", position: 1 },
    { id: "c", position: 2 },
  ]

  it("keeps ids in input order and uses unique integer temps", () => {
    const staged = stagingPositionsForApartmentOrder(ordered)
    assert.deepEqual(
      staged.map((row) => row.id),
      ["a", "b", "c"],
    )
    const positions = staged.map((row) => row.position)
    assert.equal(new Set(positions).size, positions.length)
    for (const position of positions) {
      assert.equal(Number.isInteger(position), true)
      assert.equal(position < -APARTMENT_ORDER_STAGING_SHIFT, true)
    }
  })

  it("does not collide with display positions or leftover -(i+1) temps", () => {
    const staged = new Set(
      stagingPositionsForApartmentOrder(ordered).map((row) => row.position),
    )
    const leftoverFromInterruptedReorder = ordered.map((_, index) => -(index + 1))
    const displayPositions = ordered.map((_, index) => index)

    for (const position of [...leftoverFromInterruptedReorder, ...displayPositions]) {
      assert.equal(staged.has(position), false)
    }
  })
})
