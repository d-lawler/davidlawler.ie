import { visuals as main } from '~/data/visuals-main'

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
    // Its position among the layers of the Figma page it came from. Close
    // numbers are usually the same project.
    place: number
    // Pieces of the same project are kept apart on the grid.
    project?: string
    // Among the latest pieces to go in: they can be looked at on their own
    // while developing.
    added?: boolean
    // One of the best of its set, to start from while choosing.
    suggested?: boolean
    // A newer version of it is in the same set.
    replaced?: boolean
}

// What /visuals shows. While developing, the bar on the page can show other sets.
export const visuals: Visual[] = main
