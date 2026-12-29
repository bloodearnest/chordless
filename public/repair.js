// The script of the Repair page (src/repair.html, docs/RECOVERY.md). A classic script that needs nothing of
// the app, as the app is what has failed to start: no modules, no service worker, no framework.
//
// What it mends: the browser kept something wrong for a file of the app (the service worker's copy, or the
// HTTP cache's: a page of HTML kept as a script, 2026-12-01), and clearing the service worker alone does not
// replace what the HTTP cache has. Fetching a file with `cache: 'reload'` does, so the files the app is
// made of are fetched that way. It never touches IndexedDB or localStorage (the songs, setlists and
// settings), nor the pad sets and the shares waiting to be opened, which live in caches of their own.
//
// It checks the network first: with none, clearing the copies would leave a device that cannot start the
// app at all, so nothing is changed. `?auto=1` (the page that did not start sends people here, once, from
// boot.js) does it without the button and goes back to the app when it is done.
;(() => {
  const STEP_MS = 8000
  const FETCH_AT_ONCE = 6
  // The app's own caches (service-worker-core.ts): a version's files, the heavy files fetched later, and what
  // was seen while running. Not 'padsets-cache-v1' or 'shared-incoming-v1': those hold what the person has
  const APP_CACHE = /^(cache-.+|deferred-v1|runtime-v1)$/
  const AUTO_KEY = 'chordless-auto-repair'
  const PHASE_KEY = 'chordless-repair-phase-one'
  const auto = /[?&]auto=1(&|$)/.test(location.search)
  let running = false

  function $(selector) {
    return document.querySelector(selector)
  }

  function step(name, state, detail) {
    const item = $(`[data-step="${name}"]`)
    if (!item) return
    item.setAttribute('data-state', state)
    item.querySelector('.state').textContent = state
    item.querySelector('.detail').textContent = detail || ''
  }

  /** What the promise gives, or an error if it has not by then: the browser's cache storage has hung before */
  function timed(promise, label) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`${label} did not answer`))
      }, STEP_MS)
      promise.then(
        value => {
          clearTimeout(timer)
          resolve(value)
        },
        error => {
          clearTimeout(timer)
          reject(error)
        }
      )
    })
  }

  function say(text) {
    $('#repair-result').textContent = text
  }

  /**
   * One span to the Worker's telemetry route, unless the person has turned reports off (as boot.js does): how a
   * repair went, so that it is known whether they mend what they are for. No content and no id.
   */
  function report(name, attributes, isError) {
    try {
      const setting = localStorage.getItem('telemetry')
      if (setting === 'false' || setting === '0') return
      const hex = length => {
        let text = ''
        for (let i = 0; i < length; i++) text += Math.floor(Math.random() * 16).toString(16)
        return text
      }
      const now = `${Date.now()}000000`
      const list = Object.keys(attributes).map(key => ({
        key,
        value:
          typeof attributes[key] === 'boolean'
            ? { boolValue: attributes[key] }
            : typeof attributes[key] === 'number'
              ? { intValue: attributes[key] }
              : { stringValue: String(attributes[key]) },
      }))
      const body = {
        resourceSpans: [
          {
            resource: {
              attributes: [{ key: 'service.name', value: { stringValue: 'chordless-web' } }],
            },
            scopeSpans: [
              {
                scope: { name: 'chordless-repair' },
                spans: [
                  {
                    traceId: hex(32),
                    spanId: hex(16),
                    name,
                    kind: 1,
                    startTimeUnixNano: now,
                    endTimeUnixNano: now,
                    attributes: list,
                    status: isError
                      ? { code: 2, message: 'The repair did not finish' }
                      : { code: 1 },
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

  function isHtml(response) {
    return /text\/html/i.test(response.headers.get('Content-Type') || '')
  }

  /** A path that is a page, so HTML is what it is: the app's own, and the documents (privacy.html ...) */
  function isPage(path) {
    return path === '/' || /\.html$/.test(path)
  }

  /**
   * The files of the app: what the service worker precaches (its own list, as the build wrote it into the
   * worker's script: `precache:` and the paths), and the scripts that start the page. Nothing is guessed
   * from the rest of the script: a string in it that looks like a path is not a file.
   */
  function filesOf(workerScript) {
    const found = {}
    const listed = /precache:\s*(?:\[([^\]]*)\]|([`"'])([^`"']*)\2)/.exec(workerScript)
    const entries = listed ? (listed[1] || listed[3]).split(',') : []
    for (let i = 0; i < entries.length; i++) {
      const path = entries[i].replace(/^[\s"'`]+|[\s"'`]+$/g, '')
      if (path.charAt(0) === '/' && path.length > 1) found[path] = true
    }
    const paths = Object.keys(found)
    found['/boot.js'] = true
    found['/floor.js'] = true
    return { paths: Object.keys(found), listed: paths.length > 0 }
  }

  /** Fetch each file past the HTTP cache, which replaces what it kept; the ones that are not the file */
  async function refetch(paths) {
    const problems = []
    let done = 0
    let next = 0
    async function worker() {
      while (next < paths.length) {
        const path = paths[next++]
        try {
          const response = await fetch(path, { cache: 'reload', credentials: 'same-origin' })
          await response.arrayBuffer()
          if (!response.ok) problems.push(`${path}: HTTP ${response.status}`)
          else if (isHtml(response) && !isPage(path))
            problems.push(`${path}: a page of HTML, not the file`)
        } catch (error) {
          problems.push(`${path}: ${error?.message ? error.message : 'did not load'}`)
        }
        done++
        step('files', 'working', `${done} of ${paths.length}`)
      }
    }
    const workers = []
    for (let i = 0; i < FETCH_AT_ONCE; i++) workers.push(worker())
    await Promise.all(workers)
    return problems
  }

  /** What phase one did, for the page that phase two is, so it can say it (a navigation forgets the page's state) */
  const done = {}
  function record(name, state, detail) {
    done[name] = { state: state, detail: detail || '' }
    step(name, state, detail)
  }

  function begin() {
    running = true
    $('#repair-start').disabled = true
    $('#repair-problems').textContent = ''
    $('#repair-open').hidden = true
    say('')
  }

  function stop(text) {
    running = false
    $('#repair-start').disabled = false
    say(text)
  }

  /**
   * Phase one: the connection, the helper and the saved copies. The helper still controls this page, so what
   * the files need (a fetch it does not answer from what it kept, and does not keep) comes in phase two, in
   * a page that is not controlled: the page is loaded again, and the steps done are carried over.
   */
  async function clearWhatWasKept() {
    if (running) return
    begin()

    // 1. Is there a network: nothing is changed before the answer is yes
    record('network', 'working')
    try {
      const response = await timed(
        fetch('/service-worker.js', { cache: 'reload', credentials: 'same-origin' }),
        'The connection'
      )
      if (!response.ok || isHtml(response)) throw new Error(`Chordless answered ${response.status}`)
      await timed(response.text(), 'The connection')
      record('network', 'done')
    } catch (error) {
      record('network', 'failed', error.message)
      report(
        'chordless.repair.finished',
        { 'chordless.repair.outcome': 'no-connection', 'chordless.repair.auto': auto },
        true
      )
      stop(
        'Chordless could not be reached, so nothing was changed. Connect to the internet and try again.'
      )
      return
    }

    // 2. The helper: a worker that is gone cannot serve what is wrong
    record('worker', 'working')
    try {
      const registrations = await timed(navigator.serviceWorker.getRegistrations(), 'The helper')
      await timed(
        Promise.all(registrations.map(registration => registration.unregister())),
        'The helper'
      )
      record('worker', 'done', `${registrations.length} stopped`)
    } catch (error) {
      record('worker', 'skipped', error.message)
    }

    // 3. The app's saved copies (the browser's cache storage has been found stuck: that is said, not waited for)
    record('caches', 'working')
    try {
      const names = await timed(caches.keys(), 'The saved copies')
      let cleared = 0
      for (let i = 0; i < names.length; i++) {
        if (!APP_CACHE.test(names[i])) continue
        await timed(caches.delete(names[i]), 'The saved copies')
        cleared++
      }
      record('caches', 'done', `${cleared} cleared`)
    } catch (error) {
      record('caches', 'skipped', error.message)
    }

    // On to phase two, in a page of its own
    try {
      sessionStorage.setItem(PHASE_KEY, JSON.stringify(done))
    } catch (_error) {
      // (the steps are then not shown again, which does not change what is done)
    }
    location.replace(`/repair.html?phase=2${auto ? '&auto=1' : ''}`)
  }

  /** Phase two: the files, past the HTTP cache, in a page the helper no longer controls */
  async function fetchTheFiles() {
    if (running) return
    begin()
    try {
      const before = JSON.parse(sessionStorage.getItem(PHASE_KEY) || '{}')
      sessionStorage.removeItem(PHASE_KEY)
      for (const name in before) step(name, before[name].state, before[name].detail)
    } catch (_error) {
      // (nothing to show of phase one)
    }

    step('files', 'working')
    let problems
    try {
      const response = await timed(
        fetch('/service-worker.js', { cache: 'reload', credentials: 'same-origin' }),
        'The connection'
      )
      if (!response.ok || isHtml(response)) throw new Error(`Chordless answered ${response.status}`)
      const files = filesOf(await timed(response.text(), 'The connection'))
      const paths = files.paths
      paths.push('/')
      problems = await refetch(paths)
      // (a worker whose list cannot be read is not repaired by what is left: that is said)
      if (!files.listed) problems.push("The worker's list of files could not be read")
      step(
        'files',
        problems.length ? 'failed' : 'done',
        `${paths.length - problems.length} of ${paths.length} fetched`
      )
    } catch (error) {
      problems = [error.message]
      step('files', 'failed', error.message)
    }

    report(
      'chordless.repair.finished',
      {
        'chordless.repair.outcome': problems.length ? 'problems' : 'repaired',
        'chordless.repair.problems': problems.length,
        'chordless.repair.first_problem': problems[0] || '',
        'chordless.repair.auto': auto,
      },
      problems.length > 0
    )
    if (problems.length) {
      $('#repair-problems').textContent = problems.slice(0, 20).join('\n')
      stop(
        'Some files could not be fetched correctly. Wait a minute and try again. If it keeps happening, tell us what is listed below.'
      )
      return
    }
    running = false
    $('#repair-start').disabled = false
    say('Repaired. Your songs and setlists were not touched.')
    $('#repair-open').hidden = false
    if (auto) location.replace('/')
  }

  const button = $('#repair-start')
  if (button) button.addEventListener('click', clearWhatWasKept)
  // From the page that did not start: once, and the app is opened again when it is done
  if (auto) {
    try {
      sessionStorage.setItem(AUTO_KEY, '1')
    } catch (_error) {
      // (without storage the page cannot tell it has already been here: boot.js does not send twice anyway)
    }
  }
  if (/[?&]phase=2(&|$)/.test(location.search)) void fetchTheFiles()
  else if (auto) void clearWhatWasKept()
})()
