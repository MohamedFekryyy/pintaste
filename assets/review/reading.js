/* pintaste reading page. Shown by the board server at a board's address while its first sync is still
   reading the pins; it follows the sync step by step and becomes the board as soon as the board exists.
   Plain script, no build. */
;(() => {
  'use strict'
  const BASE = '/' + (location.pathname.split('/')[1] || '')
  const API = BASE + '/__pintaste/api'
  const POLL_MS = 900

  const STEPS = [
    ['fetch', (s) => (s.pinCount ? `Found ${s.pinCount} pin${s.pinCount === 1 ? '' : 's'} on Pinterest` : 'Finding the pins')],
    ['download', (s) => (s.sampledCount ? `Collecting ${s.sampledCount} of them` : 'Collecting the pins')],
    ['measure', () => 'Measuring palette, type and form'],
    ['write', () => 'Writing the first draft'],
  ]

  const CSS = `
:root{color-scheme:light;--bg:#f5f5f3;--ink:#171717;--soft:#5c5c58;--muted:#9a9a95;--line:rgba(0,0,0,.08)}
*{box-sizing:border-box}
html,body{margin:0;height:100%}
body{display:grid;place-items:center;background:var(--bg);color:var(--ink);font:15px/1.45 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
main{width:min(360px,calc(100vw - 48px))}
.eyebrow{display:flex;align-items:center;gap:8px;color:var(--muted);font-size:12px;letter-spacing:.02em}
.eyebrow i{width:6px;height:6px;border-radius:50%;background:var(--ink);animation:pulse 1.4s ease-in-out infinite}
h1{margin:10px 0 28px;font-size:24px;font-weight:500;letter-spacing:-.015em;line-height:1.2}
ol{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:14px}
li{display:flex;align-items:center;gap:12px;color:var(--muted)}
ol.first li{animation:in .3s cubic-bezier(.22,1,.36,1) both}
li .m{flex:none;display:grid;place-items:center;width:18px;height:18px;border-radius:50%;box-shadow:inset 0 0 0 1.5px var(--line)}
li.done{color:var(--soft)}
li.done .m{background:var(--ink);box-shadow:none;color:var(--bg)}
li.now{color:var(--ink)}
li.now .m{box-shadow:inset 0 0 0 1.5px var(--ink)}
li.now .m::after{content:"";width:6px;height:6px;border-radius:50%;background:var(--ink);animation:pulse 1.4s ease-in-out infinite}
li.now span{background:linear-gradient(90deg,var(--muted) 0%,var(--ink) 50%,var(--muted) 100%);background-size:200% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:sh 1.6s linear infinite}
.foot{margin-top:28px;color:var(--muted);font-size:13px}
.foot code{font:12px ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--soft)}
@keyframes pulse{50%{opacity:.35}}
@keyframes sh{from{background-position:100% 0}to{background-position:-100% 0}}
@keyframes in{from{opacity:0;transform:translateY(3px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}li.now span{color:var(--ink);background:none}}`

  const TICK = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>'

  const main = document.getElementById('pt-reading')
  const style = document.createElement('style')
  style.textContent = CSS
  document.head.append(style)

  const name = main.dataset.name || 'Your board'
  main.innerHTML = '<div class="eyebrow"><i></i><span>pintaste is reading your board</span></div><h1></h1><ol aria-live="polite"></ol><p class="foot"></p>'
  main.querySelector('h1').textContent = name
  const list = main.querySelector('ol')
  const foot = main.querySelector('.foot')
  let rendered = ''

  function render(s) {
    const current = s.activity && s.activity.current
    if (s.phase === 'waiting') {
      main.querySelector('.eyebrow span').textContent = 'The sync stopped'
      main.querySelector('.eyebrow i').style.animation = 'none'
      foot.innerHTML = 'The board was not finished. Run the sync again from your agent, or with <code>pintaste sync</code>.'
      list.textContent = ''
      rendered = ''
      return
    }
    const at = current && current.step ? STEPS.findIndex(([id]) => id === current.step) : 1
    const key = at + '|' + s.pinCount + '|' + s.sampledCount
    if (key === rendered) return
    list.classList.toggle('first', rendered === '')
    rendered = key
    list.textContent = ''
    STEPS.forEach(([, label], i) => {
      const li = document.createElement('li')
      li.className = i < at ? 'done' : i === at ? 'now' : ''
      li.innerHTML = `<b class="m">${i < at ? TICK : ''}</b><span></span>`
      li.querySelector('span').textContent = label(s)
      li.style.animationDelay = `${i * 40}ms`
      list.append(li)
    })
    foot.textContent = 'This page turns into your board when it is ready.'
  }

  async function poll() {
    try {
      const res = await fetch(API + '/state', { cache: 'no-store' })
      if (!res.ok) return
      const s = await res.json()
      if (s.canvasVersion) return location.reload()
      render(s)
    } catch {
      // the board server is starting or stopped: keep what is on screen
    }
  }
  poll()
  setInterval(poll, POLL_MS)
})()
