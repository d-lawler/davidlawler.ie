// The scrolling of /info: a text that goes round for ever, whose words arrive
// and leave by themselves.
import gsap from 'gsap'
import { exitsUp, letterEntrances, pick, wholeWordEntrances } from '~/utils/entrances'

// The fastest the page scrolls, in lines a second, so that every line is
// seen to leave, and how many lines it can still have to go when the
// visitor stops.
const TOP_SPEED = 7
const RUN_ON = 5

// How far above where the first line hangs when the page opens a line gets
// before it starts to leave, in lines.
const LEAVE_ABOVE = 0.75

// Once the scrolling stops, the first line in sight settles this far under the
// header's text, in pixels from the foot of its letters to the top of the
// line's capitals. It waits this long first, in milliseconds.
const REST_GAP = 24
const REST_AFTER = 140

const { random } = gsap.utils

// The text is a page that scrolls. Only the lines between just above where the
// first one hangs at the start and the foot of the screen are in sight. Scrolling
// on, a line that passes that point leaves while it goes on up, each word in
// its own way, and a new line arrives at the bottom, as the words of the home
// page do; scrolling back, they arrive there again. The text never ends: a
// copy of it that has gone by at one end is put back at the other. The page
// does its own scrolling, so that it can go round without a jolt and never so
// fast that a line is gone before it has been seen to leave. Words out of
// sight are only invisible: they can still be read out, found and selected.
//
// `text` holds the copies of the text, `head` is the veil at the top of the
// screen, and `reading` says whether the text is being read, or listened to.
export function endlessText(text: HTMLElement, head: HTMLElement, reading: () => boolean) {
    const wordEls = [...text.querySelectorAll<HTMLElement>('.info-word')]
    const copyEls = [...text.querySelectorAll<HTMLElement>('.info-copy')]
    const perCopy = wordEls.length / copyEls.length
    const charEls = wordEls.map(el => [...el.querySelectorAll<HTMLElement>('.char')])
    // Each word's movement, while it is arriving or leaving.
    const moving: (gsap.core.Tween | undefined)[] = wordEls.map(() => undefined)
    // Whether each word is in sight. They all start out of it.
    const shown = wordEls.map(() => false)
    for (const el of wordEls) el.classList.add('away')

    // The lines the text has wrapped into, by where they sit on the page
    // (a word's own movement does not change those measurements).
    interface Line {
        // Its top edge, in pixels down its copy of the text.
        top: number
        copy: number
        words: number[]
        // It has left at the top, and stays gone until the page goes back.
        gone: boolean
    }
    let lines: Line[] = []
    let lineHeight = 1
    // How far up the screen a line can come before it leaves, while the page
    // is scrolling, and where the first line settles when it stops.
    let ceiling = 0
    let rest = 0
    // Where lines leave now. When the page has settled that is just above the
    // first line; as it goes on again it comes down to the ceiling, so the
    // lines in between leave one after another.
    let edge = 0

    // The copies of the text, from the top of the page down, and how tall
    // each one is.
    const order = copyEls.map((_, n) => n)
    let period = 1
    let textTop = 0
    const place = () => order.forEach((copy, at) => {
        copyEls[copy]!.style.order = String(at)
    })

    // Where the page is, where it is going, and where the browser last had it.
    let pos = window.scrollY
    let target = pos
    let last = pos
    // How fast it is going, in lines a second.
    let speed = 0
    let onwards = false

    // Whether the page has been scrolled at all, and when it last was.
    let scrolled = false
    let lastSent = 0
    // The page on its way to where it settles, and the line that will be the
    // first in sight there.
    let settling: { line: Line, from: number, to: number, time: number, length: number } | undefined
    let unsettled = false

    // Room for a line to rest on the edge without coming and going.
    const give = () => lineHeight * 0.15

    // How far down the screen a line is.
    const onScreen = (line: Line) => textTop + order.indexOf(line.copy) * period + line.top - pos

    const measure = () => {
        lines = []
        textTop = text.getBoundingClientRect().top + window.scrollY
        period = copyEls[0]!.getBoundingClientRect().height
        let top = NaN
        wordEls.forEach((el, i) => {
            const copy = Math.floor(i / perCopy)
            if (el.offsetTop !== top || i % perCopy === 0) {
                top = el.offsetTop
                lines.push({ top: top - copyEls[copy]!.offsetTop, copy, words: [], gone: false })
            }
            lines[lines.length - 1]!.words.push(i)
        })
        lineHeight = parseFloat(getComputedStyle(wordEls[0]!).lineHeight) || wordEls[0]!.offsetHeight
        // The browser rounds the measurements above to whole pixels; the lines
        // are evenly spaced, which gives the exact ones.
        for (const line of lines) {
            const exact = Math.round(line.top / lineHeight) * lineHeight
            if (Math.abs(exact - line.top) < 1) line.top = exact
        }
        ceiling = head.offsetHeight - lineHeight * (LEAVE_ABOVE + 0.15)
        // The header is set in the same type, so a line's capitals sit as far
        // below its own top as the header's do.
        const header = document.querySelector('.site-header-name')
        const pen = document.createElement('canvas').getContext('2d')
        const type = getComputedStyle(wordEls[0]!)
        let capital = parseFloat(type.fontSize) * 0.71
        if (pen) {
            pen.font = `${type.fontWeight} ${type.fontSize} ${type.fontFamily}`
            capital = pen.measureText('H').actualBoundingBoxAscent
        }
        rest = (header?.getBoundingClientRect().top ?? 10) + capital + REST_GAP
        // The veil over the leaving words ends where the first line settles.
        head.style.setProperty('--veil', `${rest}px`)
        edge = scrolled ? rest - give() : ceiling
    }

    // How far down the screen a line can reach: right off its foot, so the
    // text fills the screen and the last line is cut by the edge.
    const floor = () => window.innerHeight + lineHeight

    // The faster the page goes on, the further down the screen lines start
    // to leave, so that there is time to see it.
    const lead = () => onwards ? lineHeight * Math.min(speed * 0.25, 1.75) : 0

    // A line is in sight between the edge and that. One already in sight is
    // given a little further before it goes at the foot than a line coming in
    // needs. One that has left at the top is not brought back by the page
    // slowing down or settling, only by scrolling back.
    const inSight = (line: Line, foot: number) => {
        const y = onScreen(line)
        if (y + lineHeight > foot + (shown[line.words[0]!] ? give() : 0)) {
            line.gone = false
            return false
        }
        if (line === settling?.line) {
            line.gone = false
            return true
        }
        if (y < edge + lead()) {
            line.gone = true
            return false
        }
        if (line.gone && onwards) return false
        line.gone = false
        return true
    }

    // A word as it is laid out, with nothing in motion. Its movement is
    // stopped as a whole (one that has not begun yet would otherwise still
    // start, on letters it no longer moves), and whatever it had moved is
    // put back.
    const settle = (i: number) => {
        moving[i]?.kill()
        moving[i] = undefined
        for (const part of [wordEls[i]!, ...charEls[i]!]) {
            if (part.hasAttribute('style')) gsap.set(part, { clearProps: 'all' })
        }
    }

    // A word arrives by one of the home page's entrances. The page's first
    // words take their time, like the home page's; after that they keep up
    // with the scrolling.
    const arrive = (i: number, opening: boolean) => {
        const el = wordEls[i]!
        const chars = charEls[i]!
        settle(i)
        el.classList.remove('away')
        moving[i] = gsap.from(chars.length ? chars : el, {
            duration: opening ? random(0.6, 1.1) : random(0.5, 0.9),
            delay: opening ? random(0.15, 0.75) : random(0, 0.25),
            // Each word turns in its own space, wherever it is on the page.
            transformPerspective: 600,
            ...pick(chars.length ? letterEntrances : wholeWordEntrances).vars(),
            clearProps: 'all',
            onComplete: () => {
                moving[i] = undefined
            },
        })
    }

    // And leaves by one of its exits, still going up with the page, behind
    // the header and off the top of the screen if it gets that far.
    const leave = (i: number) => {
        const el = wordEls[i]!
        settle(i)
        const quick = gsap.utils.clamp(0.7, 1, 5 / Math.max(speed, 0.1))
        moving[i] = gsap.to(el, {
            ...pick(exitsUp)(),
            transformPerspective: 600,
            duration: random(0.35, 0.55) * quick,
            delay: random(0, 0.1) * quick,
            ease: 'sine.inOut',
            onComplete: () => {
                moving[i] = undefined
                el.classList.add('away')
                gsap.set(el, { clearProps: 'all' })
            },
        })
    }

    // Bring the words into line with where the page is. A line that passes
    // from below the screen to above it in one go was never in sight, and
    // nothing happens to it.
    const update = (animate: boolean, opening = false) => {
        const foot = floor()
        for (const line of lines) {
            const see = reading() && inSight(line, foot)
            for (const i of line.words) {
                if (shown[i] === see) continue
                shown[i] = see
                if (animate) {
                    if (see) arrive(i, opening)
                    else leave(i)
                }
                else {
                    settle(i)
                    wordEls[i]!.classList.toggle('away', !see)
                }
            }
        }
    }

    // The visitor has moved the page, or is holding it.
    const touched = () => {
        settling = undefined
        scrolled = unsettled = true
        lastSent = performance.now()
    }

    // The scrolling has stopped: ease the page to where a line sits just
    // under the header, so that no gap is left there. Going on, that is the
    // first line still in sight; going back, the next one to come in.
    const comeToRest = () => {
        unsettled = false
        let line: Line | undefined
        let y = 0
        for (const each of lines) {
            const at = onScreen(each)
            const better = onwards
                ? shown[each.words[0]!] && (!line || at < y)
                : at <= rest + lineHeight * 0.2 && (!line || at > y)
            if (!better) continue
            line = each
            y = at
        }
        if (!line) return
        edge = rest - give()
        const by = y - rest
        settling = { line, from: pos, to: pos + by, time: 0, length: 450 + Math.min(Math.abs(by) / lineHeight, 4) * 120 }
        moved = true
    }

    // Send the page on by some pixels.
    const push = (pixels: number) => {
        // There is nothing to scroll while listening.
        if (!reading()) return
        touched()
        const reach = lineHeight * RUN_ON
        target = gsap.utils.clamp(pos - reach, pos + reach, target + pixels)
    }

    // Going round: a copy that has gone by at one end is put back at the
    // other, and the page moves by as much, so nothing on the screen does.
    const goRound = () => {
        const shift = (by: number) => {
            pos += by
            target += by
            if (settling) {
                settling.from += by
                settling.to += by
            }
            place()
        }
        while (pos < 0) {
            order.unshift(order.pop()!)
            shift(period)
        }
        while (pos >= period + lineHeight * 2) {
            order.push(order.shift()!)
            shift(-period)
        }
    }

    const easeToRest = gsap.parseEase('power2.inOut')

    // The finger, where and when it last was, and its speed.
    let finger: { y: number, time: number, speed: number } | undefined

    // Each frame: move towards where the page is going, or to rest, and bring the words
    // into line with it.
    let moved = false
    const tick = (_time: number, elapsed: number) => {
        if (!reading()) return
        const delta = Math.min(elapsed, 50)
        // Moved by something else, such as finding a word on the page.
        if (Math.abs(window.scrollY - last) > 1) {
            touched()
            pos = target = window.scrollY
            moved = true
        }
        if (settling) {
            settling.time += delta
            const part = Math.min(settling.time / settling.length, 1)
            pos = target = settling.from + (settling.to - settling.from) * easeToRest(part)
            speed = 0
            moved = true
        }
        else {
            const most = lineHeight * TOP_SPEED * delta / 1000
            const left = target - pos
            const step = Math.abs(left) < 0.1 ? left : gsap.utils.clamp(-most, most, left * (1 - Math.exp(-delta / 90)))
            speed = delta ? Math.abs(step) / lineHeight / delta * 1000 : 0
            if (step) {
                onwards = step > 0
                edge = onwards ? Math.min(ceiling, edge + step) : rest - give()
                pos += step
                moved = true
            }
            else if (unsettled && !finger && performance.now() - lastSent > REST_AFTER) {
                comeToRest()
            }
        }
        if (!moved) return
        moved = false
        goRound()
        window.scrollTo(0, pos)
        last = window.scrollY
        update(true)
        if (settling && settling.time >= settling.length) settling = undefined
    }

    // The wheel, a finger and the keys all send the page on.
    const onWheel = (event: WheelEvent) => {
        // Pinching a trackpad, to zoom.
        if (event.ctrlKey) return
        event.preventDefault()
        push(event.deltaY * (event.deltaMode === 1 ? lineHeight : event.deltaMode === 2 ? window.innerHeight : 1))
    }
    const onTouchStart = (event: TouchEvent) => {
        finger = event.touches.length === 1 ? { y: event.touches[0]!.clientY, time: event.timeStamp, speed: 0 } : undefined
        // A finger put down stops the page, even on its way to rest.
        if (settling) touched()
        target = pos
    }
    const onTouchMove = (event: TouchEvent) => {
        if (!finger || event.touches.length !== 1) return
        if (event.cancelable) event.preventDefault()
        const y = event.touches[0]!.clientY
        const by = finger.y - y
        const time = Math.max(event.timeStamp - finger.time, 1)
        finger = { y, time: event.timeStamp, speed: finger.speed * 0.4 + by / time * 0.6 }
        push(by)
    }
    const onTouchEnd = (event: TouchEvent) => {
        // Let go while moving, it runs on.
        if (finger && event.timeStamp - finger.time < 80) push(finger.speed * 350)
        finger = undefined
    }
    const onKey = (event: KeyboardEvent) => {
        if (event.metaKey || event.ctrlKey || event.altKey) return
        // Those keys mean something else on a button or a link.
        if (event.key === ' ' && (event.target as Element).closest?.('a, button')) return
        const by = {
            'ArrowDown': 1.5,
            'ArrowUp': -1.5,
            'PageDown': RUN_ON,
            'PageUp': -RUN_ON,
            ' ': event.shiftKey ? -RUN_ON : RUN_ON,
        }[event.key]
        if (!by) return
        event.preventDefault()
        push(by * lineHeight)
    }
    // The page put straight to where it would come to rest, with nothing in
    // sight to be seen jumping: the first line still to be read goes up to its
    // place under the header.
    const startAtRest = () => {
        wordEls.forEach((el, i) => {
            if (!moving[i] || shown[i]) return
            settle(i)
            el.classList.add('away')
        })
        edge = rest - give()
        const first = lines.reduce<number | undefined>((nearest, line) => {
            const y = onScreen(line)
            return y >= edge && (nearest === undefined || y < nearest) ? y : nearest
        }, undefined)
        if (first !== undefined) pos += first - rest
        target = pos
        for (const line of lines) line.gone = false
        scrolled = true
        unsettled = false
        goRound()
        window.scrollTo(0, pos)
        last = window.scrollY
    }

    // The lines change when the text's box does, and how many are in sight
    // when the window does. Words that change sides then do so at once: the
    // page is being reshaped, not read.
    const reshape = () => {
        settling = undefined
        measure()
        update(false)
        unsettled = scrolled
    }
    const textWatch = new ResizeObserver(reshape)
    const stopped = new AbortController()

    // Call it once the fonts are in, as the lines may change when they arrive.
    const start = () => {
        const { signal } = stopped
        measure()
        update(true, true)
        gsap.ticker.add(tick)

        window.addEventListener('wheel', onWheel, { passive: false, signal })
        window.addEventListener('touchstart', onTouchStart, { passive: true, signal })
        window.addEventListener('touchmove', onTouchMove, { passive: false, signal })
        window.addEventListener('touchend', onTouchEnd, { signal })
        window.addEventListener('touchcancel', onTouchEnd, { signal })
        window.addEventListener('keydown', onKey, { signal })

        textWatch.observe(text)
        window.addEventListener('resize', reshape, { signal })
        // If the wait for the fonts ran out first, they can still arrive, and move
        // words from one line to another without changing the size of the box.
        document.fonts.ready.then(() => {
            if (!signal.aborted) reshape()
        })
    }

    const stop = () => {
        stopped.abort()
        textWatch.disconnect()
        gsap.ticker.remove(tick)
        for (const tween of moving) tween?.kill()
    }

    // Listening, the words all leave, and the page waits where it was; reading
    // again, they come back as they did at first.
    const modeChanged = () => {
        settling = undefined
        target = pos
        speed = 0
        if (reading()) startAtRest()
        update(true, true)
    }

    return { start, stop, modeChanged }
}
