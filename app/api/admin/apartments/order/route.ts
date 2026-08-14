import { revalidatePath } from "next/cache"
import { NextResponse } from "next/server"

import { isCurrentUserAdmin } from "@/lib/admin-auth"
import {
  getApartmentsFresh,
  updateApartmentsOrderDb,
} from "@/lib/apartments-db"

export const runtime = "nodejs"

function jsonError(error: string, status: number) {
  return NextResponse.json({ ok: false as const, error }, { status })
}

export async function POST(request: Request) {
  try {
    if (!(await isCurrentUserAdmin())) {
      return jsonError("Not authorized", 403)
    }

    const body = (await request.json()) as {
      ordered?: { id?: unknown; position?: unknown }[]
    }
    const raw = Array.isArray(body.ordered) ? body.ordered : []
    const ordered = raw.map((row) => ({
      id: String(row?.id ?? ""),
      position: Number(row?.position),
    }))

    if (ordered.length === 0) {
      return NextResponse.json({ ok: true as const })
    }
    if (ordered.some((row) => !row.id || !Number.isInteger(row.position))) {
      return jsonError("Invalid apartment positions", 400)
    }

    const current = await getApartmentsFresh()
    if (ordered.length !== current.length) {
      return jsonError("Incomplete list", 409)
    }

    const expectedIds = new Set(current.map((apartment) => apartment.id))
    const seen = new Set<string>()
    for (const row of ordered) {
      if (!expectedIds.has(row.id) || seen.has(row.id)) {
        return jsonError("Invalid apartment IDs", 400)
      }
      seen.add(row.id)
    }

    const byPos = [...ordered].sort((a, b) => a.position - b.position)
    for (let i = 0; i < byPos.length; i++) {
      if (byPos[i].position !== i) {
        return jsonError("Invalid apartment positions", 400)
      }
    }

    await updateApartmentsOrderDb(byPos)
    try {
      revalidatePath("/")
    } catch (error) {
      console.error("[apartments] revalidatePath failed", error)
    }
    return NextResponse.json({ ok: true as const })
  } catch (error) {
    console.error("[apartments] order not saved", error)
    return jsonError("Order not saved", 500)
  }
}
