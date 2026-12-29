import { visuals as live, type Visual } from '~/utils/visuals'

// The other sets are only on the computer they were made on, so any of them
// can be missing.
const others = import.meta.glob<Visual[]>(['~/data/visuals-*.ts', '!~/data/visuals-main.ts'], { eager: true, import: 'visuals' })
const other = (set: string) => Object.entries(others).find(([path]) => path.endsWith(`/visuals-${set}.ts`))?.[1] ?? []
export const visualSets = { main: live, loops: other('loops'), new: other('new'), old: other('old') }

// Only used while developing: which set /visuals shows, and the files picked
// from any of them. Both are remembered by the browser.
export type ReviewSet = keyof typeof visualSets | 'added' | 'picks'

const SHOWN = 'visuals-review-set'
const PICKS = 'visuals-review-picks'

// A big set of captures shows this many: its suggested files and an even
// spread of its other loops. All of them are under Pick files. Loops that have
// a newer version are left out, and the latest run comes first.
const PLACES = 160
// From the third run of recording.
export const isLatest = (visual: Visual) => /-r3(-still)?\.webp$/.test(visual.src)

function spread(list: Visual[], room: number) {
    const count = Math.min(room, list.length)
    return Array.from({ length: count }, (_, i) => list[Math.floor(i * list.length / count)]!)
}
function fitted(all: Visual[]) {
    const list = all.filter(visual => !visual.replaced)
    if (list.length <= PLACES) return list
    const first = spread(list.filter(visual => visual.suggested), PLACES)
    const rest = list.filter(visual => !visual.suggested && visual.video && !visual.src.includes('-clean.'))
    const latest = spread(rest.filter(isLatest), PLACES - first.length)
    const earlier = spread(rest.filter(visual => !isLatest(visual)), PLACES - first.length - latest.length)
    return [...first, ...latest, ...earlier]
}

function read(key: string) {
    try { return localStorage.getItem(key) }
    catch { return null }
}

export function useVisualsReview() {
    const all = Object.values(visualSets).flat()
    let saved: string[] = []
    try { saved = JSON.parse(read(PICKS) ?? '[]') }
    catch { /* start again with nothing picked */ }
    // A file that has since been taken away is no longer a pick.
    const picks = ref(saved.filter(src => all.some(visual => visual.src === src)))
    watch(picks, value => localStorage.setItem(PICKS, JSON.stringify(value)), { deep: true })

    const lists: Record<ReviewSet, Visual[]> = {
        ...visualSets,
        added: all.filter(visual => visual.added),
        picks: all.filter(visual => picks.value.includes(visual.src)),
    }
    const asked = read(SHOWN) as ReviewSet | null
    // An empty set has nothing to draw.
    const set = asked && lists[asked]?.length ? asked : undefined
    const chosen = set ? lists[set] : live
    // Dave's own pieces and the picks are all shown: the grid grows to hold them.
    const shown = set === 'picks' || set === 'added' || chosen === visualSets.main ? chosen : fitted(chosen)
    const name = (Object.keys(lists) as ReviewSet[]).find(key => lists[key] === chosen)!

    // The grid is built once, so another set means loading the page again.
    function show(next: ReviewSet) {
        localStorage.setItem(SHOWN, next)
        location.reload()
    }

    return { shown, name, picks, added: lists.added.length, show }
}
