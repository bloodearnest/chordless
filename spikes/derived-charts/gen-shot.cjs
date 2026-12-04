const { chromium } = require('playwright')
;(async () => {
  const b = await chromium.launch()
  const names = process.argv.slice(2)
  for (const n of names) {
    const p = await b.newPage({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: 1.5 })
    p.on('pageerror', e => console.log('page error', e.message.slice(0, 200)))
    await p.goto('http://localhost:5311/gen.html?s=' + n, { waitUntil: 'load' })
    await p.waitForSelector('body[data-ready]', { timeout: 30000 })
    await p.waitForTimeout(1500)
    await p.screenshot({ path: `/tmp/jz/img/gen-${n}.png`, fullPage: true })
    console.log('ok', n)
    await p.close()
  }
  await b.close()
})()
