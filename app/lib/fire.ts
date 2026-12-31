// The fire from the PlayStation version of Doom. The bottom row is always
// alight; every other pixel copies the one below it, a little cooler and a
// little to the side. How it works: https://fabiensanglard.net/doom_fire_psx/

// The height of the screen in fire pixels: fewer makes them bigger.
const ROWS = 84
// Steps a second.
const SPEED = 24

// How many times a pixel can cool before it is out: more makes taller flames.
const HOTTEST = 20

// The colours, from out to hottest: mostly reds, a little gold, then white.
const STOPS: [number, number, number, number][] = [
  [0, 0, 0, 0],
  [0.1, 40, 0, 0],
  [0.32, 130, 8, 0],
  [0.55, 214, 26, 0],
  [0.7, 255, 84, 0],
  [0.8, 255, 160, 10],
  [0.88, 255, 222, 96],
  [0.95, 255, 255, 255],
  [1, 255, 255, 255],
]
const COLOURS = Array.from({ length: HOTTEST + 1 }, (_, heat) => {
  const at = heat / HOTTEST
  const next = Math.max(1, STOPS.findIndex(stop => stop[0] >= at))
  const [from, ...low] = STOPS[next - 1]!
  const [to, ...high] = STOPS[next]!
  return low.map((value, i) => value + (high[i]! - value) * (at - from) / (to - from))
})

/** Sets a canvas alight. It fills its box, and burns until the returned function is called. */
export function burn(canvas: HTMLCanvasElement) {
  const pen = canvas.getContext('2d')
  if (!pen) return () => {}
  let columns = 0
  let heat = new Uint8Array(0)
  let image: ImageData

  function resize() {
    const next = Math.max(1, Math.ceil(ROWS * canvas.clientWidth / Math.max(1, canvas.clientHeight)))
    if (next === columns) return
    columns = next
    canvas.width = columns
    canvas.height = ROWS
    image = pen!.createImageData(columns, ROWS)
    heat = new Uint8Array(columns * ROWS)
    heat.fill(HOTTEST, columns * (ROWS - 1))
  }

  function step() {
    // A column at a time, like the original: that is what draws tongues of
    // flame. Going along the rows gives an even haze.
    for (let x = 0; x < columns; x++) {
      for (let from = columns + x; from < heat.length; from += columns) {
        const above = from - columns
        if (!heat[from]) {
          heat[above] = 0
          continue
        }
        const chance = Math.floor(Math.random() * 4)
        heat[Math.max(0, above - chance + 1)] = heat[from]! - (chance & 1)
      }
    }
  }

  function draw() {
    for (let i = 0; i < heat.length; i++) {
      image.data.set(COLOURS[heat[i]!]!, i * 4)
      image.data[i * 4 + 3] = 255
    }
    pen!.putImageData(image, 0, 0)
  }

  let raf = 0
  let last = 0
  function frame(now: number) {
    raf = requestAnimationFrame(frame)
    if (now - last < 1000 / SPEED - 2) return
    last = now
    step()
    draw()
  }

  resize()
  raf = requestAnimationFrame(frame)
  window.addEventListener('resize', resize)
  return () => {
    cancelAnimationFrame(raf)
    window.removeEventListener('resize', resize)
  }
}
