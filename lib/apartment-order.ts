/** Décalage hors de 0..n-1 et des restes `-(i+1)` d’un réordonnancement interrompu. */
export const APARTMENT_ORDER_STAGING_SHIFT = 1_000_000

/**
 * Positions temporaires uniques pour le premier UPDATE.
 * PostgreSQL vérifie `@@unique([position])` ligne par ligne : ces valeurs
 * ne doivent pas chevaucher des positions déjà persistées.
 */
export function stagingPositionsForApartmentOrder(
  ordered: { id: string }[],
): { id: string; position: number }[] {
  return ordered.map((row, index) => ({
    id: row.id,
    position: -APARTMENT_ORDER_STAGING_SHIFT - (index + 1),
  }))
}
