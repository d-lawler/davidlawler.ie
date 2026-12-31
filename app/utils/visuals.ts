// A piece on /visuals. The list is in app/data/visuals-main.ts, which
// scripts/build-visuals.py writes.
export interface Visual {
    // The image, or the first frame of a video.
    src: string
    // A short silent loop, where there is one.
    video?: string
    // A moving piece with a see-through background: its pictures, shown for a
    // second each. The first is also `src`.
    frames?: string[]
    width: number
    height: number
    // Pieces of the same project are kept apart on the grid.
    project?: string
}
