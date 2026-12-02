// Loaded by index.html as a classic script (a file, not inline, so the Content-Security-Policy
// needs no 'unsafe-inline' for scripts)
// Set window name so bookmarklet can find and reuse this tab
window.name = 'chordless'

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
  var AUTO_KEY = 'chordless-auto-repair'
  var WAIT_MS = window.chordlessBootWaitMs || 12000
  var redirected = false

  function stored() {
    try {
      return sessionStorage.getItem(AUTO_KEY) === '1'
    } catch (_error) {
      return false
    }
  }

  function message(shown) {
    var box = document.getElementById('boot-failed')
    if (box) box.hidden = !shown
    var reload = document.getElementById('boot-failed-reload')
    if (reload) {
      reload.onclick = () => {
        location.reload()
      }
    }
  }

  /** `evidence`: something of the app did not load (not only that it has not started yet) */
  function failed(evidence) {
    if (window.chordlessBooted || window.chordlessBelowFloor) return
    if (evidence && !redirected && !stored() && navigator.onLine !== false) {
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
      var target = event.target
      var tag = target && target !== window && target.tagName
      if (tag === 'SCRIPT' || tag === 'LINK') setTimeout(failed, 1500, true)
    },
    true
  )
  setTimeout(failed, WAIT_MS, false)
  var check = setInterval(() => {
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
