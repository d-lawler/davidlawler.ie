// The ways a word arrives and leaves, shared by the home page and /info.
import gsap from 'gsap'

const { random } = gsap.utils

// Each new word gets one of these entrances at random, with its own delay,
// so the text assembles itself all over the paragraph rather than sweeping
// left to right. `chars` entrances animate the word's letters individually.
export interface Entrance {
    chars?: boolean
    vars: () => gsap.TweenVars
}

export const entrances: Entrance[] = [
    // Rise out of a blur.
    { vars: () => ({ yPercent: 90, opacity: 0, filter: 'blur(8px)', ease: 'expo.out' }) },
    // Drop in from above.
    { vars: () => ({ yPercent: -90, opacity: 0, filter: 'blur(8px)', ease: 'expo.out' }) },
    // Pop up from nothing with overshoot.
    { vars: () => ({ scale: 0.2, opacity: 0, ease: 'back.out(2.6)' }) },
    // Hinge up off the baseline.
    { vars: () => ({ rotateX: -100, transformOrigin: '50% 100%', opacity: 0, ease: 'power4.out' }) },
    // Swing in at a slight tilt.
    { vars: () => ({ rotate: random(-14, 14), x: random(-24, 24), opacity: 0, ease: 'elastic.out(1, 0.55)' }) },
    // Stretch in from a smear.
    { vars: () => ({ scaleX: 2.2, transformOrigin: '0% 50%', opacity: 0, filter: 'blur(12px)', ease: 'expo.out' }) },
    // Type on, letter by letter.
    { chars: true, vars: () => ({ opacity: 0, duration: 0.01, stagger: 0.035, ease: 'none' }) },
    // Letters converge from a scatter.
    { chars: true, vars: () => ({ x: () => random(-30, 30), y: () => random(-30, 30), rotate: () => random(-60, 60), opacity: 0, stagger: { each: 0.02, from: 'random' }, ease: 'expo.out' }) },
    // Letters flip up one after another.
    { chars: true, vars: () => ({ rotateX: -90, yPercent: 40, opacity: 0, transformOrigin: '50% 100%', stagger: 0.025, ease: 'back.out(2)' }) },
]

export const wholeWordEntrances = entrances.filter(e => !e.chars)
export const letterEntrances = entrances.filter(e => e.chars)

// Departing words leave in one of these ways. These leave the word's own box
// as it is, so a word can go from the middle of a line without moving the
// words beside it.
export const exitsInPlace: (() => gsap.TweenVars)[] = [
    () => ({ yPercent: -70, opacity: 0, filter: 'blur(8px)' }),
    () => ({ yPercent: 70, opacity: 0, filter: 'blur(8px)' }),
    () => ({ scale: 0.4, opacity: 0 }),
    () => ({ rotateX: 90, transformOrigin: '50% 0%', opacity: 0 }),
    () => ({ x: random(-40, 40), opacity: 0, filter: 'blur(12px)' }),
]

// The ones that do not drop a word onto the line below it.
export const exitsUp = exitsInPlace.filter(exit => !(Number(exit().yPercent) > 0))

// A word lifted out of the text first (the home page's departing words are
// clones) can also spread its letters as it goes.
export const exits: (() => gsap.TweenVars)[] = [
    ...exitsInPlace,
    () => ({ letterSpacing: '0.4em', opacity: 0, filter: 'blur(6px)' }),
]

export function pick<T>(list: T[]) {
    return list[Math.floor(Math.random() * list.length)]!
}
