type PermissionEvent = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<PermissionState> }

export interface Motion { stop: () => void }

/** Starts reading the phone's motion sensors. Call it straight from a tap, or iPhones refuse to ask. */
export async function startMotion(read: (alpha: number, beta: number, gamma: number, screen: number) => void): Promise<Motion> {
  if (!window.isSecureContext) throw new Error('Move needs a secure page. Open this site with https:// at the start.')
  if (typeof DeviceOrientationEvent === 'undefined') throw new Error('This device has no motion sensor.')
  const { requestPermission } = DeviceOrientationEvent as PermissionEvent
  if (requestPermission) {
    const answer = await requestPermission.call(DeviceOrientationEvent).catch(() => 'denied')
    if (answer !== 'granted') throw new Error('Motion access is off. Reload the page, tap Move, then choose Allow.')
  }
  return new Promise((resolve, reject) => {
    let heard = false
    const listen = (event: DeviceOrientationEvent) => {
      if (event.beta === null || event.gamma === null) return
      if (!heard) { heard = true; clearTimeout(timer); resolve({ stop }) }
      read(event.alpha ?? 0, event.beta, event.gamma, screen.orientation?.angle ?? 0)
    }
    const stop = () => window.removeEventListener('deviceorientation', listen)
    const timer = setTimeout(() => { stop(); reject(new Error('No motion sensor answered, so you are back on Scroll.')) }, 2000)
    window.addEventListener('deviceorientation', listen)
  })
}
