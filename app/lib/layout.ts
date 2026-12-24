export interface Slot {
  tile: number
  /** Center of its square on the endless flat grid, in radians. y runs upwards. */
  x: number
  y: number
  w: number
  h: number
}

/** The grid. Every cell is a square, and it repeats for ever across and down. */
const COLUMNS = 16
const ROWS = 10
/** Share of a cell left as white space between the squares. */
const GUTTER = 0.16
/** The most of its square a piece may cover, so square films don't look bigger than long ones. */
const COVER = 0.64
// The columns make one full turn, so a full turn with the phone ends where it began.
export const CELL = Math.PI * 2 / COLUMNS
export const BOX = CELL * (1 - GUTTER)

/** The biggest size that fits the square without cropping, at an even visual weight. */
function fit(aspect: number) {
  const w = Math.min(1, Math.sqrt(COVER * aspect), aspect)
  const h = Math.min(w / aspect, 1)
  return { w: h * aspect * BOX, h: h * BOX }
}

/** How far you travel before the grid repeats. Always wider than the view, so the join is never seen. */
export const PERIOD = { x: CELL * COLUMNS, y: CELL * ROWS }

/** The shortest way round to a distance on a repeating line. */
export function wrap(distance: number, period: number) {
  return distance - Math.round(distance / period) * period
}

export function layoutGrid(aspects: number[]): Slot[] {
  const count = aspects.length
  const slots: Slot[] = []
  const used = Array.from({ length: count }, () => 0)
  for (let row = 0; row < ROWS; row++) {
    for (let column = 0; column < COLUMNS; column++) {
      const x = column * CELL
      const y = -row * CELL
      // Use every project evenly, and keep copies of one as far apart as possible, over the joins too.
      let tile = 0
      let best = -Infinity
      for (let i = 0; i < count; i++) {
        let near = 2
        for (const slot of slots) {
          if (slot.tile === i) near = Math.min(near, Math.hypot(wrap(slot.x - x, PERIOD.x), wrap(slot.y - y, PERIOD.y)))
        }
        // A fixed shuffle, so the order looks mixed but never changes between visits.
        const score = near - used[i]! * 0.3 + ((i * 17 + 5) % count) / count * 0.05
        if (score > best) { best = score; tile = i }
      }
      used[tile]!++
      slots.push({ tile, x, y, ...fit(aspects[tile]!) })
    }
  }
  return slots
}
