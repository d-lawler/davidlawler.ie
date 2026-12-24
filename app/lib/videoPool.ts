import { LinearFilter, NoColorSpace, VideoTexture } from 'three'

export interface Request {
  /** The tile in the grid that wants to play. */
  key: number
  src: string
  /** How far through the loop this copy runs ahead of the others, 0 to 1. */
  phase: number
}

class Player {
  video = document.createElement('video')
  texture: VideoTexture | null = null
  src = ''
  key = -1
  ready = false
  private startAt: ((duration: number) => number) | null = null

  constructor() {
    const { video } = this
    video.muted = video.defaultMuted = true
    video.loop = true
    video.playsInline = true
    video.preload = 'auto'
    video.addEventListener('loadedmetadata', () => {
      if (this.startAt && video.duration) video.currentTime = this.startAt(video.duration)
    })
    // Wait for the seek, so a copy never flashes the frame another one is showing.
    video.addEventListener('timeupdate', () => { if (!video.seeking && !video.paused && video.readyState >= 2) this.ready = true })
  }

  play(src: string, startAt: (duration: number) => number) {
    this.stop()
    this.src = src
    this.startAt = startAt
    this.video.src = src
    this.texture = new VideoTexture(this.video)
    this.texture.colorSpace = NoColorSpace
    this.texture.minFilter = this.texture.magFilter = LinearFilter
    this.texture.generateMipmaps = false
    this.resume()
  }

  resume() { this.video.play().catch(() => {}) }

  stop() {
    this.ready = false
    this.key = -1
    if (!this.src) return
    this.src = ''
    this.video.pause()
    this.video.removeAttribute('src')
    this.video.load()
    this.texture?.dispose()
    this.texture = null
  }
}

/** A fixed set of video players, shared by whichever tiles are in or near view. */
export class VideoPool {
  private players: Player[]

  constructor(size: number) {
    this.players = Array.from({ length: size }, () => new Player())
  }

  /** Give players to these tiles, most important first. Tiles that already have one keep it. */
  assign(requests: Request[], clock: number) {
    const wanted = requests.slice(0, this.players.length)
    const keys = new Set(wanted.map(request => request.key))
    const free = this.players.filter(player => !keys.has(player.key))
    for (const { key, src, phase } of wanted) {
      const current = this.players.find(player => player.key === key)
      if (current) {
        if (current.video.paused) current.resume()
        continue
      }
      const player = free.shift()!
      // Every copy runs off one clock plus its own head start, whenever it comes into view.
      player.play(src, duration => (clock / duration + phase) % 1 * duration)
      player.key = key
    }
  }

  texture(key: number) {
    const player = this.players.find(player => player.key === key)
    return player?.ready ? player.texture : null
  }

  /** How far into its loop a tile is, in seconds, so the open video can carry on from there. */
  time(key: number) {
    const player = this.players.find(player => player.key === key)
    return player?.ready ? player.video.currentTime : 0
  }

  pause(paused: boolean) {
    for (const player of this.players) {
      if (!player.src) continue
      if (paused) player.video.pause()
      else player.resume()
    }
  }

  get playing() { return this.players.filter(player => player.ready).length }

  destroy() { for (const player of this.players) player.stop() }
}
