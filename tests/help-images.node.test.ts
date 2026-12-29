// Every picture the Help pages name is in public/help/, for the light theme and the dark (taken by `just help-images`)
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { helpFor } from '../src/js/app/help-content.ts'
import type { Route } from '../src/js/app/router.ts'

const routes: Route[] = [
  { name: 'home' },
  { name: 'import-song' },
  { name: 'import-setlist' },
  { name: 'device' },
  { name: 'account' },
  { name: 'church', churchId: 'c' },
  { name: 'church-activity', churchId: 'c' },
  { name: 'setlist', setlistId: 'a', songIndex: -1 },
  { name: 'setlist', setlistId: 'a', songIndex: 0 },
  { name: 'songs' },
]

test('the pictures the Help pages name have been taken (just help-images)', () => {
  const missing: string[] = []
  for (const route of routes) {
    for (const section of helpFor(route)?.sections ?? []) {
      for (const { image } of section.items ?? []) {
        if (!image) continue
        for (const file of [`${image}.png`, `${image}-dark.png`]) {
          if (!existsSync(`public/help/${file}`)) missing.push(file)
        }
      }
    }
  }
  assert.deepEqual(missing, [])
})
