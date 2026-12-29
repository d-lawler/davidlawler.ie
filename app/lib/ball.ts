// The grid from the Studio Kandy site, on this site's paper.
import {
  CanvasTexture, Color, DataTexture, GLSL3, Group, HalfFloatType, LinearFilter, Matrix3, Matrix4, Mesh, NoBlending,
  NoColorSpace, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Quaternion, Scene, ShaderMaterial,
  Vector2, Vector3, WebGLRenderer, WebGLRenderTarget, type Texture,
} from 'three'
import { finalFragment, inkFragment, screenVertex, tileFragment, tileVertex } from './shaders'
import { BOX, CELL, layoutGrid, PERIOD, wrap, type Slot } from './layout'
import { VideoPool } from './videoPool'

const DEG = Math.PI / 180
const RADIUS = 10
/** How far in front of the viewer an opened tile sits. */
const OPEN_DISTANCE = 5
/** How long the virtual shutter stays open, in seconds. Longer means more blur. */
const SHUTTER = 1 / 80
/** The page's own background, so the canvas has no edge. */
export const PAPER = '#f5f5f5'
const DARK = { value: 0 }
/** The longest side of a still in the grid, in pixels. The full picture is only loaded when one is opened. */
const EDGE = { mouse: 800, touch: 448 }
/** The ripple: how much bigger the tile in focus gets, and how many columns its pull reaches. */
const RIPPLE = { mouse: 1.4, touch: 0.62 }
const REACH = 1.05 * CELL

export interface Tile {
  /** The picture, or the first frame of the video. */
  still: string
  /** A short silent loop, or nothing. */
  loop: string
  /** Pictures to show in turn, a second each, in place of a loop. The first is `still`. */
  frames?: string[]
  /** Width divided by height. */
  aspect: number
  /** Tiles of the same project are kept far apart. */
  project: string
}

interface Still {
  texture: CanvasTexture | null
  /** All the pictures, for a tile that shows several in turn. */
  frames: CanvasTexture[]
  asked: boolean
  /** Shared by every copy of the tile: 0 until the picture is in, then fades to 1. */
  shown: { value: number }
}

const AHEAD = new Vector3(0, 0, -1)

interface Item extends Slot {
  /** How far through the loop this copy starts, 0 to 1. */
  phase: number
  mesh: Mesh<PlaneGeometry, ShaderMaterial>
  /** Where the tile is now, after magnifying the middle of the view. */
  liveDir: Vector3
  liveQuat: Quaternion
  liveScale: number
  /** The ripple's size for this tile now, and how fast it is changing. */
  swell: number
  swelling: number
  /** How far neighbours have pushed it aside, and how fast. This keeps the space between tiles even. */
  shift: Vector2
  shifting: Vector2
  angle: number
}

export interface BallOptions {
  onOpened: () => void
  /** How tall an opened tile ends up, in CSS pixels. */
  heightOf: (tile: number) => number
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
const smooth = (x: number) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x) }
const ease = (x: number) => { x = clamp(x, 0, 1); return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2 }

export class Ball {
  private renderer: WebGLRenderer
  private scene = new Scene()
  private group = new Group()
  private camera = new PerspectiveCamera(60, 1, 0.1, 60)
  private flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private quad = new Mesh(new PlaneGeometry(2, 2))
  private screen = new Scene()
  private sceneTarget: WebGLRenderTarget
  private inks: [WebGLRenderTarget, WebGLRenderTarget]
  private inkMaterial: ShaderMaterial
  private finalMaterial: ShaderMaterial
  private items: Item[] = []
  private stills: Still[] = []
  private blank = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
  private pool: VideoPool

  private touch = matchMedia('(hover: none), (pointer: coarse)').matches
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  private raf = 0
  private last = 0
  private clock = 0
  private stopped = new AbortController()

  // Looking around
  /** Where the middle of the view is on the endless grid. */
  private at = new Vector2()
  /** How far the view leans, which only happens while moving the phone. */
  private lean = 0
  /** How the view turned in the last frame, as an axis scaled by its angle. */
  private step = new Vector3()
  private pending = new Vector2()
  private follow = 9
  private drag: { id: number, x: number, y: number, moved: number, vx: number, vy: number, time: number } | null = null
  private touched = false
  private speed = 0
  private pointer: Vector2 | null = null
  /** The tile whose square the pointer is in. It holds steady across the white space. */
  private focus: Item | null = null
  private poolTime = 0

  // Moving the phone
  private moving = false
  private device: Quaternion | null = null
  private deviceBefore: Quaternion | null = null

  // Opening
  private opened: Item | null = null
  private opening = 0
  private openGoal = 0
  private paper = new Color().setStyle(PAPER, NoColorSpace)

  constructor(private canvas: HTMLCanvasElement, private tiles: Tile[], private options: BallOptions) {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
    this.renderer.autoClear = false
    this.pool = new VideoPool(this.touch ? 8 : 26)

    const half = { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false }
    this.sceneTarget = new WebGLRenderTarget(1, 1, { ...half, depthBuffer: true, samples: 4 })
    this.inks = [new WebGLRenderTarget(1, 1, half), new WebGLRenderTarget(1, 1, half)]

    const screen = { glslVersion: GLSL3, vertexShader: screenVertex, blending: NoBlending, depthTest: false } as const
    const turn = () => ({ uTurn: { value: new Matrix3() }, uTan: { value: new Vector2() } })
    this.inkMaterial = new ShaderMaterial({
      ...screen, fragmentShader: inkFragment,
      uniforms: {
        ...turn(), uPrevious: { value: null }, uScene: { value: null }, uPixel: { value: new Vector2() },
        uDry: { value: 0 }, uSoak: { value: 0 }, uGain: { value: 0 }, uDark: DARK,
      },
    })
    this.finalMaterial = new ShaderMaterial({
      ...screen, fragmentShader: finalFragment,
      uniforms: { ...turn(), uScene: { value: null }, uInk: { value: null }, uPaper: { value: new Vector3() }, uInkMix: { value: 1 }, uDark: DARK },
    })
    this.quad.frustumCulled = false
    this.screen.add(this.quad)

    this.blank.needsUpdate = true
    this.build()
    this.listen()
    this.resize()
    this.raf = requestAnimationFrame(this.frame)
  }

  private build() {
    this.stills = this.tiles.map(() => ({ texture: null, frames: [], asked: false, shown: { value: 0 } }))
    const plane = new PlaneGeometry(1, 1, 24, 6)
    const slots = layoutGrid(this.tiles)
    this.items = slots.map((slot) => {
      const copies = slots.filter(other => other.tile === slot.tile)
      const material = new ShaderMaterial({
        glslVersion: GLSL3, vertexShader: tileVertex, fragmentShader: tileFragment, transparent: true, depthTest: false,
        uniforms: {
          uStill: { value: this.blank }, uVideo: { value: this.blank }, uStillReady: this.stills[slot.tile]!.shown,
          uVideoMix: { value: 0 }, uAlpha: { value: 1 }, uDark: DARK,
          uSize: { value: new Vector2(slot.w * RADIUS, slot.h * RADIUS) }, uRadius: { value: RADIUS }, uBend: { value: 1 },
        },
      })
      const mesh = new Mesh(plane, material)
      mesh.frustumCulled = false
      this.group.add(mesh)
      return {
        ...slot, phase: copies.indexOf(slot) / copies.length, mesh,
        liveDir: new Vector3(), liveQuat: new Quaternion(), liveScale: 1, swell: 1, swelling: 0, shift: new Vector2(), shifting: new Vector2(), angle: 0,
      }
    })
    this.scene.add(this.group)
  }

  /** Loads a tile's picture the first time it comes near, drawn down to the size the grid needs. */
  private async load(index: number) {
    const still = this.stills[index]!
    if (still.asked) return
    still.asked = true
    const { still: first, frames = [] } = this.tiles[index]!
    const texture = await this.picture(first)
    if (!texture) return
    still.texture = texture
    for (const item of this.items) if (item.tile === index) item.mesh.material.uniforms.uStill!.value = texture
    // Someone who prefers less motion only gets the first.
    if (frames.length < 2 || this.calm) return
    const others = await Promise.all(frames.slice(1).map(src => this.picture(src)))
    if (!this.stopped.signal.aborted) still.frames = [texture, ...others.filter(other => other !== null)]
    else for (const other of others) other?.dispose()
  }

  private async picture(src: string) {
    const image = new Image()
    image.src = src
    try { await image.decode() }
    catch { return null }
    if (this.stopped.signal.aborted) return null
    const scale = Math.min(1, (this.touch ? EDGE.touch : EDGE.mouse) / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(image.naturalWidth * scale)
    canvas.height = Math.round(image.naturalHeight * scale)
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
    const texture = new CanvasTexture(canvas)
    texture.colorSpace = NoColorSpace
    texture.premultiplyAlpha = true // no dark fringe around cut-out pictures
    texture.anisotropy = 4
    return texture
  }

  // ── Input ────────────────────────────────────────────────────────────────

  private listen() {
    const { canvas } = this
    const signal = this.stopped.signal
    const perPixel = () => (this.camera.fov * DEG) / innerHeight

    addEventListener('resize', () => this.resize(), { signal })
    document.addEventListener('visibilitychange', () => {
      this.pool.pause(document.hidden || this.opening === 1)
      this.last = 0
    }, { signal })

    window.addEventListener('wheel', (event) => {
      event.preventDefault()
      if (this.openGoal) return
      const unit = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? innerHeight : 1
      const k = perPixel() * unit * 0.9
      // Holding Shift turns a plain mouse wheel sideways.
      const sideways = event.shiftKey && !event.deltaX
      this.push(-(sideways ? event.deltaY : event.deltaX) * k, -(sideways ? 0 : event.deltaY) * k, 9)
    }, { passive: false, signal })

    canvas.addEventListener('pointerdown', (event) => {
      if (this.openGoal || this.drag || event.button) return
      canvas.setPointerCapture(event.pointerId)
      this.pending.set(0, 0)
      this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: 0, vx: 0, vy: 0, time: event.timeStamp }
    }, { signal })

    canvas.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'mouse') this.pointer = new Vector2(event.clientX, event.clientY)
      const { drag } = this
      if (!drag || drag.id !== event.pointerId) return
      const dx = event.clientX - drag.x
      const dy = event.clientY - drag.y
      const dt = Math.max(1, event.timeStamp - drag.time) / 1000
      const k = perPixel() * 1.25
      drag.vx += (dx * k / dt - drag.vx) * 0.35
      drag.vy += (dy * k / dt - drag.vy) * 0.35
      Object.assign(drag, { x: event.clientX, y: event.clientY, time: event.timeStamp, moved: drag.moved + Math.hypot(dx, dy) })
      this.push(dx * k, dy * k, 28)
    }, { signal })

    const release = (event: PointerEvent) => {
      const { drag } = this
      if (!drag || drag.id !== event.pointerId) return
      this.drag = null
      // Keep gliding after a flick.
      if (event.timeStamp - drag.time < 60 && drag.moved > 8) {
        this.push(clamp(drag.vx, -9, 9) * 0.42, clamp(drag.vy, -9, 9) * 0.42, 2.6)
      }
      this.wasDrag = drag.moved > 8
    }
    canvas.addEventListener('pointerup', release, { signal })
    canvas.addEventListener('pointercancel', release, { signal })
    canvas.addEventListener('pointerleave', () => { this.pointer = null }, { signal })
  }

  private wasDrag = false

  private push(yaw: number, pitch: number, follow: number) {
    this.touched = true
    this.pending.x += yaw
    this.pending.y += pitch
    this.follow = follow
  }

  /** Turn with the arrow keys. */
  nudge(x: number, y: number) { if (!this.openGoal) this.push(x * 0.3, y * 0.3, 7) }

  /** The tile under a click, or null for a drag or a miss. */
  pickAt(x: number, y: number): number | null {
    if (this.wasDrag || this.openGoal || this.opening > 0.05) { this.wasDrag = false; return null }
    // The white space around a picture counts as part of it, as it does for the ripple.
    const item = this.hit(x, y, true) ?? this.focus
    return item ? this.items.indexOf(item) : null
  }

  tileOf(index: number) { return this.items[index]!.tile }

  /** The tile nearest the middle of the view, for opening with the keyboard. */
  get middle() { return this.items.reduce((best, item, i) => item.angle < this.items[best]!.angle ? i : best, 0) }

  /** How far into its loop a tile is, in seconds. */
  timeOf(index: number) { return this.pool.time(index) }

  /** The tile at a point on the screen. With `cell`, the white space around it counts too. */
  private hit(x: number, y: number, cell = false) {
    const ray = new Vector3((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2, 0.5).unproject(this.camera).normalize()
    const right = new Vector3()
    const up = new Vector3()
    let best: Item | null = null
    for (const item of this.items) {
      const ahead = ray.dot(item.liveDir)
      if (ahead < 0.5) continue
      right.set(1, 0, 0).applyQuaternion(item.liveQuat)
      up.set(0, 1, 0).applyQuaternion(item.liveQuat)
      if (Math.abs(Math.atan2(ray.dot(right), ahead)) < (cell ? CELL : item.w) * item.liveScale / 2
        && Math.abs(Math.atan2(ray.dot(up), ahead)) < (cell ? CELL : item.h) * item.liveScale / 2
        && (!best || item.angle < best.angle)) best = item
    }
    return best
  }

  // ── Moving the phone ─────────────────────────────────────────────────────

  setMoving(on: boolean) {
    this.moving = on
    this.device = null
    this.deviceBefore = null
    this.pending.set(0, 0)
    if (on) this.touched = true
  }

  /** Called with each reading from the phone's motion sensors, in degrees. */
  setDevice(alpha: number, beta: number, gamma: number, screenAngle: number) {
    if (!this.moving) return
    const a = alpha * DEG / 2, b = beta * DEG / 2, c = -gamma * DEG / 2
    const y = new Quaternion(0, Math.sin(a), 0, Math.cos(a))
    const x = new Quaternion(Math.sin(b), 0, 0, Math.cos(b))
    const z = new Quaternion(0, 0, Math.sin(c), Math.cos(c))
    this.device = y.multiply(x).multiply(z)
      .multiply(new Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2)) // the camera looks out of the back of the phone
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -screenAngle * DEG))
  }

  // ── Opening and closing ──────────────────────────────────────────────────

  /** Scatter the other tiles and bring this one up to fill the screen. */
  open(index: number) {
    this.opened = this.items[index]!
    this.openGoal = 1
    this.pending.set(0, 0)
    this.drag = null
  }

  close() {
    this.openGoal = 0
    this.pool.pause(false)
  }

  // ── Every frame ──────────────────────────────────────────────────────────

  private resize() {
    const w = innerWidth
    const h = innerHeight
    const aspect = w / h
    const ratio = Math.min(devicePixelRatio, this.touch ? 2 : 1.75)
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = aspect
    // Tall screens get a wider lens so a landscape tile still fits across.
    this.camera.fov = Math.max(72, 2 * Math.atan(Math.tan(25 * DEG) / aspect) / DEG)
    this.camera.updateProjectionMatrix()
    this.sceneTarget.setSize(Math.round(w * ratio), Math.round(h * ratio))
    for (const ink of this.inks) {
      ink.setSize(Math.round(w * ratio / 2), Math.round(h * ratio / 2))
      this.renderer.setRenderTarget(ink)
      this.renderer.clear()
    }
    const tan = Math.tan(this.camera.fov * DEG / 2)
    this.finalMaterial.uniforms.uTan!.value.set(tan * aspect, tan)
    this.inkMaterial.uniforms.uTan!.value.set(tan * aspect, tan)
    this.inkMaterial.uniforms.uPixel!.value.set(2 / (w * ratio), 2 / (h * ratio))
  }

  private turn(dt: number) {
    this.step.set(0, 0, 0)
    if (this.openGoal || this.opening > 0.4) {
      // However the phone turns while a piece is open, the grid stays where it was.
      this.deviceBefore = null
      return
    }
    // Drift slowly until someone takes hold of it.
    if (!this.touched && !this.calm) this.pending.x -= 0.03 * dt

    const share = 1 - Math.exp(-this.follow * dt)
    this.step.set(this.pending.y * share, this.pending.x * share, 0)
    this.pending.multiplyScalar(1 - share)

    if (this.moving && this.device) this.followDevice(dt)
    else this.lean *= Math.exp(-5 * dt)

    // Turning the view slides the grid past the middle of it. The grid has no ends, so neither does this.
    const cos = Math.cos(this.lean)
    const sin = Math.sin(this.lean)
    const x = -this.step.y
    const y = this.step.x
    this.at.x = wrap(this.at.x + x * cos - y * sin, PERIOD.x)
    this.at.y = wrap(this.at.y + x * sin + y * cos, PERIOD.y)
  }

  /** Adds however far the phone has turned since the last frame, in the phone's own directions. */
  private followDevice(dt: number) {
    const device = this.device!
    if (!this.deviceBefore) { this.deviceBefore = device.clone(); return }
    const smoothed = this.deviceBefore.clone().slerp(device, 1 - Math.exp(-16 * dt))
    const change = this.deviceBefore.clone().invert().multiply(smoothed)
    if (change.w < 0) change.set(-change.x, -change.y, -change.z, -change.w)
    this.deviceBefore = smoothed
    this.step.add(new Vector3(change.x, change.y, change.z).multiplyScalar(2))
    this.lean += change.z * 2
    // Ease level with the ground. Looking straight up or down there is no level, so leave it alone.
    const right = new Vector3(1, 0, 0).applyQuaternion(smoothed)
    const up = new Vector3(0, 1, 0).applyQuaternion(smoothed)
    const upright = 1 - AHEAD.clone().applyQuaternion(smoothed).y ** 2
    this.lean += wrap(Math.atan2(right.y, up.y) - this.lean, Math.PI * 2) * (1 - Math.exp(-4 * upright ** 2 * dt))
  }

  /** Eases a tile towards its size and place. Tiles further out answer later, so the change travels outwards. */
  private ripple(item: Item, dx: number, dy: number, dt: number) {
    const distance = Math.hypot(dx, dy)
    const ripple = this.touch ? RIPPLE.touch : RIPPLE.mouse
    const goal = 1 + ripple * Math.exp(-((distance / REACH) ** 2))
    // Make room for exactly as much as the tiles in between have grown. (tanh stands in for the bell curve's area.)
    const push = distance > 1e-6 ? ripple * BOX / CELL * REACH * 0.886 * Math.tanh(1.2 * distance / REACH) / distance : 0
    if (this.calm) { item.swell = goal; item.shift.set(dx * push, dy * push); return }
    const pace = 13 / (1 + 0.5 * Math.min(4, distance / CELL))
    // Small fixed steps keep the spring steady when a frame is late.
    const steps = Math.ceil(dt / 0.01)
    const t = dt / steps
    for (let i = 0; i < steps; i++) {
      item.swelling += (pace * pace * (goal - item.swell) - 1.4 * pace * item.swelling) * t
      item.swell += item.swelling * t
      item.shifting.x += (pace * pace * (dx * push - item.shift.x) - 1.8 * pace * item.shifting.x) * t
      item.shifting.y += (pace * pace * (dy * push - item.shift.y) - 1.8 * pace * item.shifting.y) * t
      item.shift.addScaledVector(item.shifting, t)
    }
  }

  private place(dt: number) {
    const ahead = AHEAD
    const side = new Vector3()
    // The ripple starts from the hovered tile, or from the middle of the view on phones.
    const focus = this.opened ?? this.focus
    const fx = focus ? wrap(focus.x - this.at.x, PERIOD.x) : 0
    const fy = focus ? wrap(focus.y - this.at.y, PERIOD.y) : 0
    const open = ease(this.opening)
    const tan = Math.tan(this.camera.fov * DEG / 2)

    for (const item of this.items) {
      // Wrap the flat grid onto the ball around wherever you are looking. A stereographic map keeps
      // every tile's shape, and treats all directions alike, so there is no top or bottom to reach.
      const flatX = wrap(item.x - this.at.x, PERIOD.x)
      const flatY = wrap(item.y - this.at.y, PERIOD.y)
      this.ripple(item, flatX - fx, flatY - fy, dt)
      const x = flatX + item.shift.x
      const y = flatY + item.shift.y
      const far = Math.hypot(x, y)
      const angle = 2 * Math.atan(far / 2)
      item.angle = angle
      // The flat screen stretches things near its edges. Take most of that back, so focus reads as biggest.
      item.liveScale = item.swell / (1 + far * far / 4) * (0.25 + 0.75 * Math.max(0, Math.cos(angle)))
      const out = far > 1e-6 ? Math.sin(angle) / far : 0
      item.liveDir.set(x * out, y * out, -Math.cos(angle))
      item.liveQuat.setFromUnitVectors(ahead, item.liveDir)

      const { mesh } = item
      const u = mesh.material.uniforms
      const w = item.w * RADIUS * item.liveScale
      const h = item.h * RADIUS * item.liveScale
      mesh.position.copy(item.liveDir).multiplyScalar(RADIUS)
      mesh.quaternion.copy(item.liveQuat)
      mesh.renderOrder = item.swell - 2 // the biggest tile sits on top
      u.uSize!.value.set(w, h)
      u.uBend!.value = 1
      u.uAlpha!.value = 1

      if (open > 0 && item === this.opened) {
        const { aspect } = this.tiles[item.tile]!
        const viewH = tan * 2 * OPEN_DISTANCE
        const fullH = viewH * this.options.heightOf(item.tile) / innerHeight
        mesh.position.lerp(side.copy(ahead).multiplyScalar(OPEN_DISTANCE), open)
        mesh.quaternion.slerp(this.camera.quaternion, open)
        mesh.renderOrder = 2
        // Allow for the tile coming closer, so its size on screen grows steadily.
        u.uSize!.value.set(w + (fullH * aspect - w) * open, h + (fullH - h) * open)
        u.uBend!.value = 1 - open
      }
      else if (open > 0) {
        if (!this.calm) {
          const away = side.copy(item.liveDir).addScaledVector(ahead, -item.liveDir.dot(ahead))
          if (away.lengthSq() > 1e-6) mesh.position.addScaledVector(away.normalize(), open * 16)
        }
        u.uAlpha!.value = 1 - smooth((this.opening - 0.45) / 0.45)
      }
      mesh.visible = item === this.opened || u.uAlpha!.value > 0.01
    }
  }

  private videos(dt: number) {
    if (!this.openGoal) {
      const { pointer } = this
      this.focus = pointer && !this.touch ? this.hit(pointer.x, pointer.y, true) ?? this.focus : null
      // Hand the players to the tiles nearest the middle of the view.
      if (this.clock - this.poolTime > 0.2) {
        this.poolTime = this.clock
        const tan = Math.tan(this.camera.fov * DEG / 2)
        const corner = Math.atan(tan * Math.hypot(this.camera.aspect, 1))
        const near = this.items
          .filter(item => item.angle < corner + 6 * DEG)
          .sort((a, b) => a.angle - b.angle)
        for (const item of near) this.load(item.tile)
        // Someone who prefers less motion gets the stills.
        const seen = this.calm
          ? []
          : near
              .filter(item => this.tiles[item.tile]!.loop)
              .map(item => ({ key: this.items.indexOf(item), src: this.tiles[item.tile]!.loop, phase: item.phase }))
        this.pool.assign(seen, this.clock)
      }
    }
    for (const still of this.stills) if (still.texture) still.shown.value = Math.min(1, still.shown.value + dt * 4)
    for (const [i, item] of this.items.entries()) {
      const u = item.mesh.material.uniforms
      const { frames } = this.stills[item.tile]!
      if (frames.length) u.uStill!.value = frames[Math.floor(this.clock + item.phase * frames.length) % frames.length]
      const texture: Texture | null = this.pool.texture(i)
      if (texture) u.uVideo!.value = texture
      else if (u.uVideo!.value !== this.blank) { u.uVideo!.value = this.blank; u.uVideoMix!.value = 0 }
      u.uVideoMix!.value = texture ? Math.min(1, u.uVideoMix!.value + dt * 4) : 0
    }
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame)
    if (document.hidden) return
    const dt = this.last ? clamp((now - this.last) / 1000, 0.001, 0.05) : 1 / 60
    this.last = now
    this.clock += dt

    const wasOpening = this.opening
    const rate = this.calm ? 4 : 1 / 0.95
    this.opening = this.openGoal ? Math.min(1, this.opening + dt * rate) : Math.max(0, this.opening - dt * rate * 1.15)
    if (this.opening === 1 && wasOpening < 1) { this.pool.pause(true); this.options.onOpened() }
    if (this.opening === 0 && wasOpening > 0) this.opened = null

    this.turn(dt)
    this.camera.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), this.lean)
    this.camera.updateMatrixWorld()
    this.speed += (this.step.length() / dt - this.speed) * (1 - Math.exp(-14 * dt))
    this.place(dt)
    this.videos(dt)
    this.draw(dt)
  }

  private pass(material: ShaderMaterial, target: WebGLRenderTarget | null) {
    this.quad.material = material
    this.renderer.setRenderTarget(target)
    this.renderer.render(this.screen, this.flat)
  }

  private draw(dt: number) {
    const { renderer, sceneTarget } = this
    renderer.setRenderTarget(sceneTarget)
    renderer.setClearColor(0x000000, 0)
    renderer.clear()
    renderer.render(this.scene, this.camera)

    // The turn since the last frame, from this frame's view to the last one's.
    const angle = this.step.length()
    const axis = angle > 1e-6 ? this.step.clone().divideScalar(angle) : new Vector3(0, 1, 0)
    const step = new Quaternion().setFromAxisAngle(axis, angle)
    const matrix = new Matrix4()
    const moving = !this.calm && this.speed > 0.02
    const [previous, next] = this.inks
    const t = this.inkMaterial.uniforms
    t.uTurn!.value.setFromMatrix4(matrix.makeRotationFromQuaternion(step))
    t.uPrevious!.value = previous.texture
    t.uScene!.value = sceneTarget.texture
    t.uDry!.value = Math.exp(-dt / 0.15)
    t.uSoak!.value = 3.6 * Math.sqrt(dt * 60)
    t.uGain!.value = moving ? smooth((this.speed - 0.08) / 1.1) * 0.75 : 0
    this.pass(this.inkMaterial, next)
    this.inks = [next, previous]

    // Motion blur covers a fixed shutter time, so it looks the same at 60 and 120 frames a second.
    const blur = new Quaternion().setFromAxisAngle(axis, moving ? Math.min(0.5, angle * SHUTTER / dt) : 0)
    const f = this.finalMaterial.uniforms
    f.uTurn!.value.setFromMatrix4(matrix.makeRotationFromQuaternion(blur))
    f.uScene!.value = sceneTarget.texture
    f.uInk!.value = next.texture
    f.uInkMix!.value = 1 - this.opening
    f.uPaper!.value.set(this.paper.r, this.paper.g, this.paper.b)
    this.pass(this.finalMaterial, null)
  }

  /** For checking performance while building. */
  get stats() { return { tiles: this.items.length, playing: this.pool.playing, speed: this.speed, opening: this.opening } }

  destroy() {
    cancelAnimationFrame(this.raf)
    this.stopped.abort()
    this.pool.destroy()
    for (const still of this.stills) for (const texture of new Set([still.texture, ...still.frames])) texture?.dispose()
    this.blank.dispose()
    for (const item of this.items) item.mesh.material.dispose()
    this.items[0]?.mesh.geometry.dispose()
    this.inkMaterial.dispose()
    this.finalMaterial.dispose()
    this.quad.geometry.dispose()
    this.sceneTarget.dispose()
    for (const ink of this.inks) ink.dispose()
    this.renderer.dispose()
    // The canvas stays on screen while the page fades out, so give its memory back after that.
    setTimeout(() => this.renderer.forceContextLoss(), 1500)
  }
}
