import { expect } from '@open-wc/testing'
import {
  checkInstalledHere,
  currentInstallMode,
  INSTALL_CHANGE_EVENT,
  type InstallEnvironment,
  installModeFor,
  isIosApp,
  promptInstall,
} from '../src/js/app/install.ts'

const { describe, it } = window

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
// iPadOS reports itself as a Mac
const IPAD =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15'
const MAC_SAFARI = IPAD
const MAC_CHROME =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36'
const FIREFOX = 'Mozilla/5.0 (X11; Linux x86_64; rv:126.0) Gecko/20100101 Firefox/126.0'

const env = (overrides: Partial<InstallEnvironment>): InstallEnvironment => ({
  standalone: false,
  hasPrompt: false,
  installedHere: false,
  userAgent: FIREFOX,
  maxTouchPoints: 0,
  ...overrides,
})

describe('installModeFor', () => {
  it('says installed when it runs as an installed app, whatever the browser', () => {
    expect(installModeFor(env({ standalone: true, userAgent: IPHONE }))).to.equal('installed')
    expect(installModeFor(env({ standalone: true, hasPrompt: true }))).to.equal('installed')
  })

  it('offers the browser prompt when it has one', () => {
    expect(installModeFor(env({ hasPrompt: true, userAgent: MAC_CHROME }))).to.equal('prompt')
  })

  it('says the app is on the device in a tab of a browser that has it installed', () => {
    const tab = env({ installedHere: true, userAgent: MAC_CHROME })
    expect(installModeFor(tab)).to.equal('elsewhere')
    expect(installModeFor({ ...tab, standalone: true })).to.equal('installed')
    // A prompt is only offered when it is not installed (any more)
    expect(installModeFor({ ...tab, hasPrompt: true })).to.equal('prompt')
  })

  it('gives the Share instructions on an iPhone, and on an iPad that calls itself a Mac', () => {
    expect(installModeFor(env({ userAgent: IPHONE, maxTouchPoints: 5 }))).to.equal('ios')
    expect(installModeFor(env({ userAgent: IPAD, maxTouchPoints: 5 }))).to.equal('ios')
  })

  it('gives the Dock instructions in Safari on a Mac, which has no touch screen', () => {
    expect(installModeFor(env({ userAgent: MAC_SAFARI, maxTouchPoints: 0 }))).to.equal('mac-safari')
  })

  it('has nothing to offer in a browser that cannot install', () => {
    expect(installModeFor(env({ userAgent: FIREFOX }))).to.equal('none')
    // Chrome on a Mac without a prompt (already installed elsewhere, say) is not Safari
    expect(installModeFor(env({ userAgent: MAC_CHROME }))).to.equal('none')
  })
})

describe('the install prompt', () => {
  /** The event Chromium fires when the app can be installed */
  const promptEvent = (outcome: 'accepted' | 'dismissed') => {
    const event = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
      prompt(): Promise<void>
      userChoice: Promise<{ outcome: string }>
      shown: number
    }
    event.shown = 0
    event.prompt = async () => {
      event.shown++
    }
    event.userChoice = Promise.resolve({ outcome })
    return event
  }

  const changes = () => {
    const seen: number[] = []
    window.addEventListener(INSTALL_CHANGE_EVENT, () => seen.push(1))
    return seen
  }

  it('has nothing to show before the browser offers one', async () => {
    expect(await promptInstall()).to.equal(false)
  })

  it('is kept when the browser offers it, and shown when asked for, once', async () => {
    const seen = changes()
    const event = promptEvent('accepted')
    window.dispatchEvent(event)
    expect(event.defaultPrevented, 'the browser’s own prompt is held back').to.equal(true)
    expect(seen).to.have.length(1)
    expect(currentInstallMode()).to.equal('prompt')

    expect(await promptInstall()).to.equal(true)
    expect(event.shown).to.equal(1)
    expect(await promptInstall(), 'it can be used once').to.equal(false)
  })

  it('says no when the user turns the prompt down', async () => {
    window.dispatchEvent(promptEvent('dismissed'))
    expect(await promptInstall()).to.equal(false)
  })

  it('is on the device once the browser says so, whatever the prompt, but this is still a tab', async () => {
    window.dispatchEvent(promptEvent('accepted'))
    const seen = changes()
    window.dispatchEvent(new Event('appinstalled'))
    expect(seen).to.have.length(1)
    expect(currentInstallMode()).to.equal('elsewhere')
    expect(await promptInstall()).to.equal(false)
  })

  it('asks the browser whether the app is installed', async () => {
    // (the prompt says it is not, and turning it down leaves no prompt)
    window.dispatchEvent(promptEvent('dismissed'))
    await promptInstall()
    const before = currentInstallMode()
    expect(before).to.not.equal('elsewhere')

    const seen = changes()
    await checkInstalledHere({})
    await checkInstalledHere({ getInstalledRelatedApps: async () => [] })
    await checkInstalledHere({
      getInstalledRelatedApps: () => Promise.reject(new Error('in a frame')),
    })
    expect(currentInstallMode()).to.equal(before)
    expect(seen).to.have.length(0)

    await checkInstalledHere({ getInstalledRelatedApps: async () => [{ platform: 'webapp' }] })
    expect(currentInstallMode()).to.equal('elsewhere')
    expect(seen).to.have.length(1)
  })
})

describe('isIosApp', () => {
  it('is the installed app on an iPhone, and on an iPad that calls itself a Mac', () => {
    expect(isIosApp(env({ standalone: true, userAgent: IPHONE, maxTouchPoints: 5 }))).to.equal(true)
    expect(isIosApp(env({ standalone: true, userAgent: IPAD, maxTouchPoints: 5 }))).to.equal(true)
  })

  it('is not a Safari tab, nor the installed app anywhere else (which can print)', () => {
    expect(isIosApp(env({ userAgent: IPHONE, maxTouchPoints: 5 }))).to.equal(false)
    // (a Mac has no touch screen)
    expect(isIosApp(env({ standalone: true, userAgent: MAC_SAFARI }))).to.equal(false)
    expect(isIosApp(env({ standalone: true, userAgent: MAC_CHROME }))).to.equal(false)
    expect(isIosApp(env({ standalone: true, userAgent: FIREFOX }))).to.equal(false)
  })
})
