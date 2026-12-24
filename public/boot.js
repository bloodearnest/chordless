// Loaded by index.html as a classic script (a file, not inline, so the Content-Security-Policy
// needs no 'unsafe-inline' for scripts)
// Set window name so bookmarklet can find and reuse this tab
window.name = 'chordless'

// On Android the page runs to the bottom of the screen, behind the bar that is swiped to go home, instead of the
// system filling that strip with the app's navy. What must be clear of the bar keeps to --safe-bottom (style.css).
// Not on an iPhone: there it also puts the page under the status bar, which was tried and taken out (#601, #604)
if (/Android/.test(navigator.userAgent)) {
  const viewport = document.querySelector('meta[name="viewport"]')
  if (viewport) viewport.content += ', viewport-fit=cover'
}

// Register service worker (not below the floor: floor.js has shown its message)
if ('serviceWorker' in navigator && !window.chordlessBelowFloor) {
  // The page should be controlled by the service worker (the auth blob lives behind it). On
  // the first visit the worker takes control of the open page itself (clients.claim()), which
  // is quick where it works. Where it does not reach a page that began loading before the
  // worker was active (some browsers), reload once instead, so the page is controlled.
  // The flag is set from the start until the page is controlled, so the page is known to be
  // settling (tests wait for it to go) and a failure cannot loop.
  const CLAIM_WAIT_MS = 2000
  const firstInstall =
    !navigator.serviceWorker.controller && !sessionStorage.getItem('sw-first-load')
  if (firstInstall) sessionStorage.setItem('sw-first-load', '1')

  /** Resolve true when the page is controlled, or false after waiting for the worker to claim it */
  const controlled = () =>
    new Promise(resolve => {
      if (navigator.serviceWorker.controller) return resolve(true)
      const timer = setTimeout(() => resolve(false), CLAIM_WAIT_MS)
      navigator.serviceWorker.addEventListener(
        'controllerchange',
        () => {
          clearTimeout(timer)
          resolve(true)
        },
        { once: true }
      )
    })

  navigator.serviceWorker
    .register('/service-worker.js')
    // Wait until it is active: only an active worker can claim the page
    .then(() => navigator.serviceWorker.ready)
    .then(async registration => {
      console.log('Service Worker registered:', registration)
      if (await controlled()) {
        console.log('Service Worker is active and controlling page')
        sessionStorage.removeItem('sw-first-load')
      } else if (firstInstall) {
        console.log('First install - reloading page to activate Service Worker')
        window.location.reload()
      }
    })
    .catch(error => {
      console.error('Service Worker registration failed:', error)
    })
}
// If the app has not started: a script of it that did not load (a page of HTML kept as one, 2026-12-01) leaves
// a blank page or a header with no menu, and nothing in the page to say so. The repair page (repair.html,
// docs/RECOVERY.md) fetches the app's own files again and touches none of what the person has.
// - A script or a style that fails to load, before the app has started: once per visit, with a network, the
//   person is sent there to do it by itself (it brings them back). If that was done and the app still does
//   not start, the message below says so and offers it.
// - A start that is only slow (a venue's wifi, a first visit) is not sent anywhere: after a while the
//   message is shown, with the same offer, and goes again if the app does start.
// Never once the app has started (a live setlist must not be sent anywhere), and never below the floor
// (floor.js has its own message).
;(() => {
  const AUTO_KEY = 'chordless-auto-repair'
  const WAIT_MS = window.chordlessBootWaitMs || 12000
  let redirected = false
  let reported = false
  let firstFailed = ''

  /**
   * One span, to the Worker's telemetry route (docs/OBSERVABILITY.md, docs/RECOVERY.md), unless the person has
   * turned reports off (Preferences: where storage cannot be read, they are off). The app's own telemetry is a
   * module, so a page that did not start was never heard of: this is what says it happened, and why. Only what
   * failed to load and what was done about it: no content, no id. Sent with sendBeacon, which survives the
   * page being sent to the repair.
   */
  function report(attributes, isError) {
    if (reported) return
    reported = true
    try {
      const setting = localStorage.getItem('telemetry')
      if (setting === 'false' || setting === '0') return
      const hex = length => {
        let text = ''
        for (let i = 0; i < length; i++) text += Math.floor(Math.random() * 16).toString(16)
        return text
      }
      const now = `${Date.now()}000000`
      const list = []
      for (const key in attributes) {
        const value = attributes[key]
        list.push({
          key: key,
          value: typeof value === 'boolean' ? { boolValue: value } : { stringValue: String(value) },
        })
      }
      const body = {
        resourceSpans: [
          {
            resource: {
              attributes: [{ key: 'service.name', value: { stringValue: 'chordless-web' } }],
            },
            scopeSpans: [
              {
                scope: { name: 'chordless-boot' },
                spans: [
                  {
                    traceId: hex(32),
                    spanId: hex(16),
                    name: 'chordless.boot.failed',
                    kind: 1,
                    startTimeUnixNano: now,
                    endTimeUnixNano: now,
                    attributes: list,
                    status: isError ? { code: 2, message: 'The app did not start' } : { code: 0 },
                  },
                ],
              },
            ],
          },
        ],
      }
      navigator.sendBeacon(
        '/api/otlp/v1/traces',
        new Blob([JSON.stringify(body)], { type: 'application/json' })
      )
    } catch (_error) {
      // (a report that cannot be sent is not a problem the person has)
    }
  }

  function stored() {
    try {
      return sessionStorage.getItem(AUTO_KEY) === '1'
    } catch (_error) {
      return false
    }
  }

  function message(shown) {
    const box = document.getElementById('boot-failed')
    if (box) box.hidden = !shown
    const reload = document.getElementById('boot-failed-reload')
    if (reload) {
      reload.onclick = () => {
        location.reload()
      }
    }
  }

  /** `evidence`: something of the app did not load (not only that it has not started yet) */
  function failed(evidence) {
    if (window.chordlessBooted || window.chordlessBelowFloor) return
    const online = navigator.onLine !== false
    const done = stored()
    report(
      {
        'chordless.boot.reason': evidence ? 'script-error' : 'slow',
        'chordless.boot.failed_path': firstFailed,
        'chordless.boot.repair': !evidence
          ? 'none'
          : done
            ? 'already-done'
            : online
              ? 'sent'
              : 'offline',
        'chordless.boot.online': online,
        'user_agent.original': navigator.userAgent,
      },
      evidence
    )
    if (evidence && !redirected && !done && online) {
      redirected = true
      try {
        sessionStorage.setItem(AUTO_KEY, '1')
        return location.replace('/repair.html?auto=1')
      } catch (_error) {
        // (then it cannot be told it has been done: say so, rather than send again and again)
      }
    }
    message(true)
  }

  window.addEventListener(
    'error',
    event => {
      const target = event.target
      const tag = target && target !== window && target.tagName
      if (tag === 'SCRIPT' || tag === 'LINK') {
        if (!firstFailed) {
          try {
            firstFailed = new URL(target.src || target.href, location.href).pathname
          } catch (_error) {
            // (a name that is no address: then none is said)
          }
        }
        setTimeout(failed, 1500, true)
      }
    },
    true
  )
  setTimeout(failed, WAIT_MS, false)
  const check = setInterval(() => {
    if (!window.chordlessBooted) return
    clearInterval(check)
    message(false)
    try {
      // (so a later visit that goes wrong may be repaired once again)
      sessionStorage.removeItem(AUTO_KEY)
    } catch (_error) {
      // (nothing kept)
    }
  }, 1000)
})()
