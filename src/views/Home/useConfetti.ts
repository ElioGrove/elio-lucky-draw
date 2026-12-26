import type { Options as ConfettiOptions } from 'canvas-confetti'
import confetti from 'canvas-confetti'

export function useConfetti() {
  const confettiFrameIds = new Set<number>()
  function stopConfetti() {
    confettiFrameIds.forEach(frameId => cancelAnimationFrame(frameId))
    confettiFrameIds.clear()
    confetti.reset()
  }
  // 庆祝动画
  function confettiFire() {
    const duration = 3 * 1000
    const end = Date.now() + duration;
    (function frame() {
      // launch a few confetti from the left edge
      confetti({
        particleCount: 2,
        angle: 60,
        spread: 55,
        origin: { x: 0 },
      })
      // and launch a few from the right edge
      confetti({
        particleCount: 2,
        angle: 120,
        spread: 55,
        origin: { x: 1 },
      })

      // keep going until we are out of time
      if (Date.now() < end) {
        const frameId = requestAnimationFrame(() => {
          confettiFrameIds.delete(frameId)
          frame()
        })
        confettiFrameIds.add(frameId)
      }
    }())
    centerFire(0.25, {
      spread: 26,
      startVelocity: 55,
    })
    centerFire(0.2, {
      spread: 60,
    })
    centerFire(0.35, {
      spread: 100,
      decay: 0.91,
      scalar: 0.8,
    })
    centerFire(0.1, {
      spread: 120,
      startVelocity: 25,
      decay: 0.92,
      scalar: 1.2,
    })
    centerFire(0.1, {
      spread: 120,
      startVelocity: 45,
    })
  }
  function centerFire(particleRatio: number, opts: ConfettiOptions) {
    const count = 200
    confetti({
      origin: { y: 0.7 },
      ...opts,
      particleCount: Math.floor(count * particleRatio),
    })
  }
  return { confettiFire, stopConfetti }
}
