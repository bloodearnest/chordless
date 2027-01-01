import { expect } from '@open-wc/testing'
import { holdReloadWhilePlaying, isPlayerActive } from '../src/js/media/playing.ts'
import { suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, afterEach } = window

describe('a reload while the player plays', () => {
  suppressConsoleLogs()

  let player: HTMLElement | undefined

  afterEach(() => {
    player?.remove()
    player = undefined
    document.querySelector('app-toast')?.remove()
  })

  /** A player on the page, as far as anything else can tell (its own code is not needed) */
  const show = (active: boolean) => {
    player = document.createElement('media-player')
    player.toggleAttribute('active', active)
    document.body.append(player)
  }

  it('goes ahead with no player, or one with nothing playing', () => {
    expect(isPlayerActive()).to.equal(false)
    expect(holdReloadWhilePlaying(() => undefined)).to.equal(false)
    show(false)
    expect(holdReloadWhilePlaying(() => undefined)).to.equal(false)
    expect(document.querySelector('app-toast')).to.equal(null)
  })

  it('is offered, and not done, while a song plays', async () => {
    show(true)
    let reloads = 0
    expect(holdReloadWhilePlaying(() => reloads++)).to.equal(true)
    const toast = document.querySelector('app-toast')
    await toast?.updateComplete
    expect(reloads).to.equal(0)
    const reload = [...(toast?.shadowRoot?.querySelectorAll('button') ?? [])].find(
      button => button.textContent?.trim() === 'Reload'
    )
    reload?.click()
    expect(reloads).to.equal(1)
  })
})
