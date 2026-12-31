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
/** The fewest rows. There are more, and may be more columns, when there are more pieces than places. */
const ROWS = 10
const MOST_COLUMNS = 22
/** Share of a cell left as white space between the squares. */
const GUTTER = 0.16
/** The most of its square a piece may cover, so square films don't look bigger than long ones. */
const COVER = 0.64
// Sixteen columns make one full turn, so with those a full turn with the phone ends where it began.
export const CELL = Math.PI * 2 / COLUMNS
export const BOX = CELL * (1 - GUTTER)

/** The biggest size that fits the square without cropping, at an even visual weight. */
function fit(aspect: number) {
  const w = Math.min(1, Math.sqrt(COVER * aspect), aspect)
  const h = Math.min(w / aspect, 1)
  return { w: h * aspect * BOX, h: h * BOX }
}

/** The shortest way round to a distance on a repeating line. */
export function wrap(distance: number, period: number) {
  return distance - Math.round(distance / period) * period
}

/** The same run of random numbers every time, so the order never changes between visits. */
function shuffler(seed: number) {
  return (below: number) => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return Math.floor(seed / 2 ** 32 * below)
  }
}

/** The columns and rows that hold every piece once with the fewest places left empty. */
function shape(count: number) {
  let best = { columns: COLUMNS, rows: Math.max(ROWS, Math.ceil(count / COLUMNS)) }
  for (let columns = COLUMNS + 1; columns <= MOST_COLUMNS; columns++) {
    const rows = Math.max(ROWS, Math.ceil(count / columns))
    if (columns * rows < best.columns * best.rows) best = { columns, rows }
  }
  return best
}

/** An empty place. */
const NONE = -1
/** How much more it matters to keep a project apart than to mix the shapes. */
const APART = 40
/** How far, in places, a piece minds the shapes around it. */
const SHAPES_NEAR = 2
/** How much more it minds the ones straight across and straight down, where a run of one shape shows most. */
const IN_LINE = 3

/**
 * Deals the pieces out at random, then swaps pairs for as long as that does two things, over the
 * joins too: moves pieces of the same project further from each other, and mixes wide pieces with
 * tall ones, so neither kind gathers in one place.
 *
 * Every piece has one place, and the few places over stay empty. Only a set too small to fill the
 * smallest grid is used more than once.
 *
 * `period` is how far you travel before the grid repeats: always wider than the view, so the join
 * is never seen.
 */
export function layoutGrid(pieces: { aspect: number, project: string }[]): { slots: Slot[], period: { x: number, y: number } } {
  const count = pieces.length
  if (!count) return { slots: [], period: { x: CELL * COLUMNS, y: CELL * ROWS } }
  const { columns, rows } = shape(count)
  const places = rows * columns
  const random = shuffler(29)
  const shuffle = (list: number[]) => {
    for (let i = list.length - 1; i > 0; i--) {
      const j = random(i + 1)
      ;[list[i], list[j]] = [list[j]!, list[i]!]
    }
    return list
  }

  const order = shuffle(pieces.map((_, i) => i))
  const repeats = count < COLUMNS * ROWS
  const dealt = shuffle(Array.from({ length: places }, (_, i) => repeats || i < count ? order[i % count]! : NONE))

  // How wide or tall each piece is, from the average of them all: two of a kind next to each
  // other count against a place, and two that balance each other count for it.
  const wide = pieces.map(({ aspect }) => Math.max(-1, Math.min(1, Math.log(aspect) / 0.4)))
  const average = wide.reduce((sum, value) => sum + value, 0) / count
  const names = pieces.map(({ project }) => project)
  const projects = names.map(name => names.indexOf(name))
  // The same three things by place, kept up to date as the pieces move.
  const shapes = Float64Array.from(dealt, tile => tile === NONE ? 0 : wide[tile]! - average)
  const owners = Int32Array.from(dealt, tile => tile === NONE ? NONE : projects[tile]!)
  const tiles = Int32Array.from(dealt)

  // How strongly two places affect each other, by how many columns and rows lie between them.
  const apart = new Float64Array(places)
  const mixed = new Float64Array(places)
  for (let i = 1; i < places; i++) {
    const across = Math.abs(wrap(i % columns, columns))
    const down = Math.abs(wrap(Math.floor(i / columns), rows))
    const square = across * across + down * down
    apart[i] = APART / square ** 2
    mixed[i] = Math.max(across, down) <= SHAPES_NEAR ? (across && down ? 1 : IN_LINE) / square : 0
  }
  const apartBy = (a: number, b: number) =>
    Math.abs(Math.floor(a / columns) - Math.floor(b / columns)) * columns + Math.abs(a % columns - b % columns)
  // The places close enough to each place to mind its shape, and the places each project is in.
  const near = Array.from({ length: places }, (_, a) => Array.from({ length: places }, (_, b) => b).filter(b => mixed[apartBy(a, b)]))
  const homes = pieces.map((_, project) => Array.from(owners.keys()).filter(i => owners[i] === project))

  /** How much of one shape there is around a place, leaving out another. */
  const around = (place: number, except: number) => {
    let sum = 0
    for (const i of near[place]!) if (i !== except) sum += shapes[i]! * mixed[apartBy(place, i)]!
    return sum
  }
  /** How much closer the piece at a place gets to the rest of its project by moving to another. */
  const closer = (from: number, to: number) => {
    let sum = 0
    if (owners[from] === NONE) return sum
    for (const i of homes[owners[from]!]!) {
      // Copies of one piece mind each other even more than pieces of one project.
      if (i !== from && i !== to) sum += (tiles[i] === tiles[from] ? 3 : 1) * (apart[apartBy(i, to)]! - apart[apartBy(i, from)]!)
    }
    return sum
  }
  /** What changes if the pieces at two places trade them: less than nothing is better. */
  const change = (a: number, b: number) =>
    (shapes[b]! - shapes[a]!) * (around(a, b) - around(b, a)) + closer(a, b) + closer(b, a)
  const trade = (list: Float64Array | Int32Array, a: number, b: number) => {
    const held = list[a]!
    list[a] = list[b]!
    list[b] = held
  }
  for (let turn = 0; turn < 120000; turn++) {
    const a = random(places)
    const b = random(places)
    if (tiles[a] === tiles[b] || change(a, b) >= 0) continue
    if (owners[a] !== owners[b]) {
      for (const [from, to] of [[a, b], [b, a]] as const) {
        const home = homes[owners[from]!]
        if (home) home[home.indexOf(from)] = to
      }
    }
    trade(tiles, a, b)
    trade(owners, a, b)
    trade(shapes, a, b)
  }

  const slots = Array.from(tiles).flatMap((tile, i) => tile === NONE ? [] : [{
    tile, x: (i % columns) * CELL, y: -Math.floor(i / columns) * CELL, ...fit(pieces[tile]!.aspect),
  }])
  return { slots, period: { x: CELL * columns, y: CELL * rows } }
}
