import assert from 'node:assert/strict'
import { test } from 'node:test'
import { morph, tokenize } from '../app/utils/morph.ts'

const links = { site: { text: 'a site', href: 'https://example.com' }, email: { text: 'email' } }

test('text around a link stays on the line with it', () => {
    const [site, more, email] = tokenize('See\u00A0{site}. More: {email}', links)
    assert.equal(site.kind, 'link')
    assert.equal(site.prefix, 'See\u00A0')
    assert.equal(site.suffix, '.')
    assert.equal(site.space, true)
    assert.equal(more.text, 'More:')
    assert.equal(email.kind, 'email')
})

test('words in both texts keep their ids, in order, and the rest are new', () => {
    const before = morph([], tokenize('one two three four'))
    const after = morph(before, tokenize('zero two four five'))
    assert.deepEqual(after.map(word => word.fresh), [true, false, false, true])
    assert.equal(after[1].id, before[1].id)
    assert.equal(after[2].id, before[3].id)
    assert.equal(new Set(after.map(word => word.id)).size, 4)
})
