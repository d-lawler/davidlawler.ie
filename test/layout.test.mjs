import assert from 'node:assert/strict'
import { test } from 'node:test'
import { layoutGrid } from '../app/lib/layout.ts'

const pieces = count => Array.from({ length: count }, (_, i) => ({ aspect: i % 2 ? 1.6 : 0.5, project: `project ${i % 20}` }))
const places = slots => new Set(slots.map(({ x, y }) => `${x} ${y}`)).size

test('a full set shows every piece once, each in its own place', () => {
    const { slots } = layoutGrid(pieces(202))
    assert.equal(slots.length, 202)
    assert.equal(new Set(slots.map(({ tile }) => tile)).size, 202)
    assert.equal(places(slots), 202)
})

test('a small set is repeated until the grid is full', () => {
    const { slots } = layoutGrid(pieces(30))
    assert.equal(slots.length, 160)
    assert.equal(new Set(slots.map(({ tile }) => tile)).size, 30)
})

test('the order is the same on every visit', () => {
    assert.deepEqual(layoutGrid(pieces(202)), layoutGrid(pieces(202)))
})
