import assert from 'node:assert/strict'
import { test } from 'node:test'
import recording from '../app/assets/voice/info.json' with { type: 'json' }
import { story } from '../app/utils/story.ts'

test('the recording is of the text on the page', () => {
    assert.equal(recording.words.join(' '), story.join(' '), 'The text has changed: record it again with `pnpm voice`')
    assert.equal(recording.times.length, recording.words.length)
})
