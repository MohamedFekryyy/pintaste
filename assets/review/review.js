/* pintaste board layer. Served by the local board server on top of a taste canvas: a status line that
   says what is happening to the board as it happens (draft, updating, refining, applying comments), a
   comment button on every piece and a comments panel. Comments are stored in taste/<slug>/comments.json
   and applied by the person's agent to the board (index.html) and digest.json together. Plain script,
   no build. */
;(() => {
  'use strict'
  // Each board lives under /<slug>-<id>/ on the board server.
  const BASE = '/' + (location.pathname.split('/')[1] || '')
  const API = BASE + '/__pintaste/api'
  const POLL_MS = 1500
  const EVENT_MS = 6000
  const PUSH_GRACE_MS = 10000
  const KEY = 'pintaste-review:' + location.pathname

  // iconsax "Linear" glyphs, 24px grid.
  const PATHS = {
    message: ['M8.5 19H8c-4 0-6-1-6-6V8c0-4 2-6 6-6h8c4 0 6 2 6 6v5c0 4-2 6-6 6h-.5c-.31 0-.61.15-.8.4l-1.5 2c-.66.88-1.74.88-2.4 0l-1.5-2c-.16-.22-.53-.4-.8-.4Z', 'M7 8h10M7 13h6'],
    up: ['M18.07 9.57 12 3.5 5.93 9.57M12 20.5V3.67'],
    tick: ['M12 22c5.5 0 10-4.5 10-10S17.5 2 12 2 2 6.5 2 12s4.5 10 10 10Z', 'm7.75 12 2.83 2.83 5.67-5.66'],
    clock: ['M22 12c0 5.52-4.48 10-10 10S2 17.52 2 12 6.48 2 12 2s10 4.48 10 10Z', 'm15.71 15.18-3.1-1.85c-.54-.32-.98-1.09-.98-1.72v-4.1'],
    undo: ['M9.11 5.08c.87-.26 1.83-.43 2.89-.43 4.79 0 8.67 3.88 8.67 8.67s-3.88 8.67-8.67 8.67-8.67-3.88-8.67-8.67c0-1.78.54-3.44 1.46-4.82M7.87 5.32 10.76 2M7.87 5.32l3.37 2.46'],
    close: ['M7.76 16.24 16.24 7.76M16.24 16.24 7.76 7.76'],
    magic: ['m17.29 4.14-.07 3.79c-.01.52.32 1.21.74 1.52l2.48 1.88c1.59 1.2 1.33 2.67-.57 3.27l-3.23 1.01c-.54.17-1.11.76-1.25 1.31l-.77 2.94c-.61 2.32-2.13 2.55-3.39.51l-1.76-2.85c-.32-.52-1.08-.91-1.68-.88l-3.34.17c-2.39.12-3.07-1.26-1.51-3.08l1.98-2.3c.37-.43.54-1.23.37-1.77L4.28 6.43c-.59-1.9.47-2.95 2.36-2.33l2.95.97c.5.16 1.25.05 1.67-.26l3.08-2.22c1.66-1.2 2.99-.5 2.95 1.55ZM21.91 22l-3.03-3.03'],
    copy: ['M16 12.9v4.2c0 3.5-1.4 4.9-4.9 4.9H6.9C3.4 22 2 20.6 2 17.1v-4.2C2 9.4 3.4 8 6.9 8h4.2c3.5 0 4.9 1.4 4.9 4.9Z', 'M22 6.9v4.2c0 3.5-1.4 4.9-4.9 4.9H16v-3.1C16 9.4 14.6 8 11.1 8H8V6.9C8 3.4 9.4 2 12.9 2h4.2C20.6 2 22 3.4 22 6.9Z'],
    trash: ['M21 5.98c-3.33-.33-6.68-.5-10.02-.5-1.98 0-3.96.1-5.94.3L3 5.98M8.5 4.97l.22-1.31C8.88 2.71 9 2 10.69 2h2.62c1.69 0 1.82.75 1.97 1.67l.22 1.3M18.85 9.14l-.65 10.07C18.09 20.78 18 22 15.21 22H8.79C6 22 5.91 20.78 5.8 19.21L5.15 9.14'],
  }
  const icon = (name, size = 18, width = 1.5) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name].map((d) => `<path d="${d}"/>`).join('')}</svg>`

  const PAGE_CSS = `
.tc-bar .pt-pin{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:3px;height:20px;padding:0 5px;margin-left:2px;border-radius:6px;opacity:.55;cursor:pointer;color:inherit;font:600 11px/1 ui-sans-serif,system-ui,sans-serif}
.tc-bar .pt-pin:hover,.tc-bar .pt-pin:focus-visible{opacity:1;background:rgba(0,0,0,.06)}
.tc-bar .pt-pin:focus-visible{outline:2px solid var(--canvas-focus,#3b82f6);outline-offset:1px}
.tc-bar .pt-pin[data-count]{opacity:1}
.tc-bar .pt-pin svg{display:block}
body.pt-open .tc-controls{right:416px}
.tc-controls{transition:right .22s cubic-bezier(.22,1,.36,1)}
body.pt-open .tc-controls{transition:right .28s cubic-bezier(.22,1,.36,1)}
@media (prefers-reduced-motion:reduce){.tc-controls,body.pt-open .tc-controls{transition:none}}`

  const CSS = `
:host{all:initial}
*{box-sizing:border-box}
.ui{--bg:#101010;--surface:#171717;--raised:#1d1d1d;--line:rgba(255,255,255,.08);--line-strong:rgba(255,255,255,.14);--ink:#ececec;--soft:#a3a3a3;--muted:#6e6e6e;--ok:#5bc489;--ease:cubic-bezier(.22,1,.36,1);--panel-w:min(392px,calc(100vw - 24px));--panel-h:calc(100dvh - 24px);
  font:14px/1.45 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--ink);-webkit-font-smoothing:antialiased}
button{all:unset;box-sizing:border-box;cursor:pointer}
button:focus-visible{outline:2px solid #8ab4ff;outline-offset:2px}
.shell{position:fixed;top:12px;right:12px;z-index:31;width:var(--pill-w,124px);height:40px;border-radius:20px;background:var(--bg);color:var(--ink);box-shadow:0 0 0 1px var(--line),0 8px 24px rgba(0,0,0,.25);overflow:hidden;contain:layout style;transform-origin:top right;
  transition:width .22s var(--ease),height .22s var(--ease),box-shadow .22s var(--ease),background-color .16s ease,transform .14s var(--ease)}
.shell:not(.open):hover{background:var(--surface)}
.shell:not(.open):active{transform:scale(.97)}
.shell.open{width:var(--panel-w);height:var(--panel-h);background:var(--bg);box-shadow:0 0 0 1px var(--line),0 24px 64px rgba(0,0,0,.4);transform:none;
  transition:width .28s var(--ease),height .28s var(--ease),box-shadow .28s var(--ease),background-color .16s ease,transform .14s var(--ease)}
.shell.no-anim,.shell.no-anim .toggle,.shell.no-anim .panel-body{transition:none!important}
.toggle{position:absolute;top:0;right:0;z-index:2;display:inline-flex;align-items:center;gap:8px;height:40px;padding:0 14px 0 12px;border-radius:20px;color:var(--ink);font-weight:500;white-space:nowrap;opacity:1;transform:scale(1);transform-origin:center;
  transition:opacity .12s ease-out .1s,transform .12s var(--ease) .1s}
.toggle .n{min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:var(--ink);color:var(--bg);font:600 11px/18px ui-sans-serif,system-ui,sans-serif;text-align:center}
.toggle .n[hidden]{display:none}
.shell.open .toggle{opacity:0;transform:scale(.96);pointer-events:none;transition:opacity .09s ease-out 0s,transform .09s var(--ease) 0s}
.panel-body{position:absolute;top:0;right:0;width:var(--panel-w);height:var(--panel-h);display:flex;flex-direction:column;opacity:0;transform:translateY(-3px);pointer-events:none;
  transition:opacity .1s ease-out 0s,transform .1s var(--ease) 0s}
.shell.open .panel-body{opacity:1;transform:none;pointer-events:auto;transition:opacity .2s ease-out .06s,transform .2s var(--ease) .06s}
@media (prefers-reduced-motion:reduce){
  .shell,.shell.open{transition:background-color .12s ease}
  .toggle,.shell.open .toggle,.panel-body,.shell.open .panel-body{transform:none;transition:opacity .12s ease 0s}
  .shell:not(.open):active{transform:none}
}
.pill{position:fixed;top:12px;left:12px;z-index:30;display:flex;align-items:center;gap:10px;max-width:calc(100vw - 180px);height:40px;padding:0 16px 0 14px;border-radius:999px;background:var(--bg);color:var(--ink);box-shadow:0 0 0 1px var(--line),0 8px 24px rgba(0,0,0,.25);font-weight:500;white-space:nowrap}
.pill[hidden]{display:none}
.pill .in{display:flex;align-items:center;gap:10px;min-width:0}
.pill.enter .in{animation:pt-in .24s cubic-bezier(.22,1,.36,1)}
@keyframes pt-in{from{opacity:0;transform:translateY(3px)}to{opacity:1;transform:none}}
.pill .dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--soft)}
.pill.busy .dot{background:var(--ink);animation:pt-pulse 1.4s ease-in-out infinite}
.pill.draft .dot{background:transparent;box-shadow:inset 0 0 0 1.5px var(--soft)}
.pill.calm{color:var(--soft)}
.pill.calm .dot{width:6px;height:6px;background:var(--muted)}
.pill.wait .dot{background:var(--ink)}
.pill.ok .dot{display:none}
.pill.ok svg{flex:none;color:var(--ok)}
.pill .t{overflow:hidden;text-overflow:ellipsis}
.pill .note{color:var(--muted);font-weight:400;overflow:hidden;text-overflow:ellipsis}
.pill .note::before{content:"·";margin-right:8px;color:var(--muted)}
@keyframes pt-pulse{50%{opacity:.35}}
@media (max-width:640px){.pill .note{display:none}}
@media (prefers-reduced-motion:reduce){.pill.enter .in,.pill.busy .dot{animation:none}}
.head{display:flex;align-items:center;gap:10px;padding:16px 16px 14px 20px;border-bottom:1px solid var(--line)}
.head .t{flex:1;min-width:0}
.head h2{margin:0;font-size:15px;font-weight:600;letter-spacing:-.01em}
.icon-btn{display:grid;place-items:center;width:32px;height:32px;border-radius:10px;color:var(--soft)}
.icon-btn:hover{background:var(--surface);color:var(--ink)}
.chip-btn{display:flex;align-items:center;gap:6px;height:30px;padding:0 10px;border-radius:999px;color:var(--soft);font-size:12px;box-shadow:0 0 0 1px var(--line)}
.chip-btn:hover{color:var(--ink);background:var(--surface)}
.chip-btn[hidden]{display:none}
.list{flex:1;overflow:auto;padding:12px 12px 4px;display:flex;flex-direction:column;gap:10px;overscroll-behavior:contain}
.empty{margin:auto;max-width:260px;text-align:center;color:var(--muted);font-size:13px;padding:24px 0}
.empty .ic{display:grid;place-items:center;width:44px;height:44px;margin:0 auto 12px;border-radius:14px;background:var(--surface);color:var(--soft)}
.thread{padding:14px;border-radius:16px;background:var(--surface);display:flex;flex-direction:column;gap:10px}
.meta{display:flex;align-items:center;gap:8px;color:var(--muted);font-size:12px}
.meta .on{display:inline-flex;align-items:center;gap:6px;padding:2px 8px;border-radius:999px;background:var(--raised);color:var(--soft)}
.meta .on i{width:6px;height:6px;border-radius:50%;background:var(--soft)}
.meta .sp{flex:1}
.meta button{color:var(--muted);display:grid;place-items:center;width:24px;height:24px;border-radius:7px}
.meta button:hover{color:var(--ink);background:var(--raised)}
.text{white-space:pre-wrap;word-wrap:break-word}
.status{display:flex;align-items:center;gap:7px;font-size:12.5px;color:var(--soft)}
.status.applied{color:var(--ok)}
.status svg{flex:none}
.shimmer{background:linear-gradient(90deg,var(--muted) 0%,var(--ink) 50%,var(--muted) 100%);background-size:200% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:sh 1.6s linear infinite}
@keyframes sh{from{background-position:100% 0}to{background-position:-100% 0}}
@media (prefers-reduced-motion:reduce){.shimmer{animation:none;color:var(--soft)}}
.reply{color:var(--soft);font-size:13px;white-space:pre-wrap}
.changes{display:flex;flex-direction:column;gap:2px;padding:8px 10px;border-radius:12px;background:var(--bg);font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--soft)}
.change{display:flex;align-items:center;gap:6px;min-width:0}
.change.txt{align-items:baseline}
.change .k{color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.change.txt .k{flex:none}
.change.txt .v{white-space:normal;min-width:0}
.change .v{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
.change .del{color:#e88b8b;text-decoration:line-through;text-decoration-color:rgba(232,139,139,.5)}
.change .add{color:var(--ok)}
.sw{width:10px;height:10px;border-radius:3px;box-shadow:0 0 0 1px var(--line-strong);flex:none}
.foot{padding:12px 12px 14px}
.composer{display:flex;flex-direction:column;gap:12px;padding:16px;border-radius:28px;background:var(--surface);box-shadow:0 0 0 1px var(--line)}
.composer:focus-within{box-shadow:0 0 0 1px var(--line-strong)}
textarea{all:unset;display:block;width:100%;min-height:22px;max-height:160px;overflow:auto;white-space:pre-wrap;word-wrap:break-word;color:var(--ink);font:inherit}
textarea::placeholder{color:var(--muted)}
.row{display:flex;align-items:center;gap:8px}
.target{display:inline-flex;align-items:center;gap:6px;height:28px;max-width:240px;padding:0 6px 0 10px;border-radius:999px;background:var(--raised);color:var(--soft);font-size:12px}
.target span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.target i{width:6px;height:6px;border-radius:50%;background:var(--ink);flex:none}
.target button{display:grid;place-items:center;width:20px;height:20px;border-radius:50%;color:var(--muted)}
.target button:hover{color:var(--ink);background:var(--line)}
.target.whole{padding-right:10px}
.send{margin-left:auto;display:grid;place-items:center;width:34px;height:34px;border-radius:50%;background:var(--ink);color:var(--bg)}
.send:disabled,.send[aria-disabled=true]{background:var(--raised);color:var(--muted);cursor:default}
.ask{display:flex;flex-direction:column;gap:10px;padding:14px;border-radius:16px;background:var(--raised);box-shadow:0 0 0 1px var(--line)}
.ask[hidden]{display:none}
.ask p{margin:0;color:var(--soft);font-size:13px}
.ask .actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.ask .actions[hidden]{display:none}
.ask .nudge{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 12px;border-radius:999px;background:var(--ink);color:var(--bg);font:500 12px ui-sans-serif,system-ui,sans-serif}
.ask .nudge:hover{opacity:.9}
.ask .nudge[hidden]{display:none}
.ask .tip{color:var(--muted);font-size:11.5px;line-height:1.45}
.ask .tip[hidden]{display:none}
.ask .tip code{font:11px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--soft);background:var(--bg);padding:1px 5px;border-radius:5px;word-break:break-all}
.ask .say{display:flex;align-items:center;gap:8px;padding:8px 8px 8px 12px;border-radius:12px;background:var(--bg);font:12.5px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--ink)}
.ask .say span{flex:1;min-width:0}
.ask .say button{display:flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:999px;color:var(--soft);font:500 12px ui-sans-serif,system-ui,sans-serif;box-shadow:0 0 0 1px var(--line)}
.ask .say button:hover{color:var(--ink);background:var(--surface)}
.toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:32;display:flex;align-items:center;gap:8px;padding:10px 16px;border-radius:999px;background:var(--bg);color:var(--ink);box-shadow:0 0 0 1px var(--line),0 12px 32px rgba(0,0,0,.35);font-size:13px}
.toast[hidden]{display:none}
.toast svg{color:var(--ok)}
.err{color:#e88b8b;font-size:12px;margin:8px 8px 0}
.err[hidden]{display:none}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}`

  const STATUS = {
    open: { icon: 'clock', text: 'Saved · waiting for your agent' },
    working: { icon: 'magic', text: 'Your agent is working on this' },
    applied: { icon: 'tick', text: 'Applied' },
    declined: { icon: 'message', text: 'Your agent replied' },
    reverted: { icon: 'undo', text: 'Undone' },
  }

  const el = (tag, cls, parent, text) => {
    const n = document.createElement(tag)
    if (cls) n.className = cls
    if (text != null) n.textContent = text
    if (parent) parent.append(n)
    return n
  }
  const isColor = (v) => typeof v === 'string' && v.length < 80 && !/var\(/.test(v) && window.CSS.supports('color', v)

  let state = null
  let target = null // { id, name } of the piece the next comment is on
  let loadedCanvas = null
  let busy = false
  let lastPushAt = 0

  function boot() {
    const host = el('div', '', document.body)
    host.id = 'pintaste-review'
    const page = el('style', '', document.head)
    page.textContent = PAGE_CSS
    const shadow = host.attachShadow({ mode: 'open' })
    const style = el('style', '', shadow)
    style.textContent = CSS
    const ui = el('div', 'ui', shadow)

    const pill = el('div', 'pill', ui)
    pill.setAttribute('role', 'status')
    pill.setAttribute('aria-live', 'polite')
    pill.hidden = true
    const pillIn = el('div', 'in', pill)
    let pillKey = ''

    const shell = el('div', 'shell', ui)

    const toggle = el('button', 'toggle', shell)
    toggle.type = 'button'
    toggle.setAttribute('aria-expanded', 'false')
    toggle.innerHTML = icon('message', 18)
    const tLabel = el('span', '', toggle, 'Comments')
    const tCount = el('span', 'n', toggle)
    tCount.hidden = true

    const panel = el('section', 'panel-body', shell)
    panel.setAttribute('aria-label', 'Comments')
    panel.inert = true
    const head = el('div', 'head', panel)
    const titles = el('div', 't', head)
    el('h2', '', titles, 'Comments')
    const reload = el('button', 'chip-btn', head, 'Board updated · Reload')
    reload.type = 'button'
    reload.hidden = true
    const undo = el('button', 'chip-btn', head)
    undo.type = 'button'
    undo.hidden = true
    const close = el('button', 'icon-btn', head)
    close.type = 'button'
    close.innerHTML = icon('close', 18)
    close.setAttribute('aria-label', 'Close comments')
    const list = el('div', 'list', panel)
    list.setAttribute('aria-live', 'polite')
    // When a channel-capable agent is connected, comments are pushed straight into it; otherwise show what to ask.
    const PHRASE = 'Apply my pintaste board comments'
    const CHANNEL_CMD = 'claude --dangerously-load-development-channels server:pintaste'
    const ask = el('div', 'ask')
    ask.hidden = true
    const askLead = el('p', '', ask, 'Saved. Your agent picks comments up when you ask it, in its chat:')
    const askActions = el('div', 'actions', ask)
    const nudge = el('button', 'nudge', askActions)
    nudge.type = 'button'
    nudge.hidden = true
    nudge.innerHTML = icon('up', 14, 1.8)
    el('span', '', nudge, 'Send to agent again')
    const say = el('div', 'say', ask)
    el('span', '', say, PHRASE)
    const copy = el('button', '', say)
    copy.type = 'button'
    copy.innerHTML = icon('copy', 14)
    const copyLabel = el('span', '', copy, 'Copy')
    const askTip = el('div', 'tip', ask)
    askTip.hidden = true
    askTip.append('Auto-pickup in Claude Code needs ', el('code', '', null, CHANNEL_CMD))
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(PHRASE)
        copyLabel.textContent = 'Copied'
        setTimeout(() => (copyLabel.textContent = 'Copy'), 1600)
      } catch {
        copyLabel.textContent = 'Select and copy'
      }
    })
    const foot = el('div', 'foot', panel)
    const composer = el('form', 'composer', foot)
    const box = el('textarea', '', composer)
    box.rows = 1
    box.placeholder = 'What should change?'
    box.setAttribute('aria-label', 'Comment')
    const row = el('div', 'row', composer)
    const chip = el('div', 'target', row)
    const send = el('button', 'send', row)
    send.type = 'submit'
    send.innerHTML = icon('up', 18, 1.8)
    send.setAttribute('aria-label', 'Send comment')
    const err = el('div', 'err', foot)
    err.hidden = true
    const toast = el('div', 'toast', ui)
    toast.hidden = true

    const saved = JSON.parse(sessionStorage.getItem(KEY) || '{}')
    if (saved.target) target = saved.target
    let isOpen = false
    const persist = () => sessionStorage.setItem(KEY, JSON.stringify({ open: isOpen, target, draft: box.value }))
    if (saved.draft) box.value = saved.draft

    function syncPillWidth() {
      const w = Math.ceil(toggle.offsetWidth)
      if (w > 40) shell.style.setProperty('--pill-w', w + 'px')
    }
    requestAnimationFrame(syncPillWidth)

    function setOpen(open, { instant = false } = {}) {
      syncPillWidth()
      if (instant) shell.classList.add('no-anim')
      isOpen = open
      shell.classList.toggle('open', open)
      toggle.setAttribute('aria-expanded', String(open))
      toggle.inert = open
      panel.inert = !open
      document.body.classList.toggle('pt-open', open)
      persist()
      if (instant) {
        void shell.offsetWidth
        shell.classList.remove('no-anim')
      }
      if (open) requestAnimationFrame(() => box.focus())
    }
    toggle.addEventListener('click', () => setOpen(true))
    close.addEventListener('click', () => {
      setOpen(false)
      requestAnimationFrame(() => toggle.focus())
    })
    panel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        setOpen(false)
        requestAnimationFrame(() => toggle.focus())
      }
    })
    reload.addEventListener('click', () => location.reload())

    function renderTarget() {
      chip.textContent = ''
      chip.className = target ? 'target' : 'target whole'
      el('i', '', chip)
      el('span', '', chip, target ? target.name : 'Whole board')
      if (target) {
        const x = el('button', '', chip)
        x.type = 'button'
        x.innerHTML = icon('close', 14)
        x.setAttribute('aria-label', 'Comment on the whole board instead')
        x.addEventListener('click', () => {
          target = null
          persist()
          renderTarget()
          box.focus()
        })
      }
    }
    renderTarget()

    function fit() {
      box.style.height = 'auto'
      box.style.height = Math.min(160, box.scrollHeight) + 'px'
      send.setAttribute('aria-disabled', String(!box.value.trim() || busy))
    }
    box.addEventListener('input', () => (fit(), persist()))
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault()
        composer.requestSubmit()
      }
    })
    fit()

    async function call(method, path, body) {
      const write = method !== 'GET'
      const res = await fetch(API + path, {
        method,
        headers: write ? { 'Content-Type': 'application/json' } : undefined,
        body: write ? JSON.stringify(body ?? {}) : undefined,
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Something went wrong.')
      return data
    }
    const showError = (msg) => {
      err.textContent = msg || ''
      err.hidden = !msg
    }

    composer.addEventListener('submit', async (e) => {
      e.preventDefault()
      const text = box.value.trim()
      if (!text || busy) return
      busy = true
      fit()
      try {
        const out = await call('POST', '/comments', { text, piece: target?.id, pieceName: target?.name })
        if (out.pushed) lastPushAt = Date.now()
        box.value = ''
        showError('')
        persist()
        apply(out.state)
        list.scrollTop = list.scrollHeight
      } catch (ex) {
        showError(ex.message)
      } finally {
        busy = false
        fit()
      }
    })

    nudge.addEventListener('click', async () => {
      try {
        const out = await call('POST', '/nudge')
        if (out.sent) {
          lastPushAt = Date.now()
          flash('Sent to your agent', 'magic')
        } else {
          flash('No connected agent channel yet', 'clock')
        }
        apply(out.state)
      } catch (ex) {
        showError(ex.message)
      }
    })

    undo.addEventListener('click', async () => {
      try {
        const out = await call('POST', '/undo')
        flash(`Back to how it was · v${out.revision}`, 'undo')
        apply(out.state)
      } catch (ex) {
        showError(ex.message)
      }
    })

    let toastTimer = 0
    function flash(text, ic = 'tick') {
      toast.innerHTML = icon(ic, 16)
      el('span', '', toast, text)
      toast.hidden = false
      clearTimeout(toastTimer)
      toastTimer = setTimeout(() => (toast.hidden = true), 3200)
    }

    function renderChange(c, parent) {
      const line = el('div', 'change', parent)
      const label = c.kind === 'token' ? c.name : c.kind === 'piece' ? c.name || 'Piece' : c.kind === 'rule' ? 'Rule' : c.kind === 'avoid' ? 'Avoid' : 'Note'
      el('span', 'k', line, label + (c.kind === 'token' ? '' : ':'))
      if (c.kind === 'token') {
        if (c.before != null) {
          const b = el('span', 'v del', line)
          if (isColor(c.before)) el('i', 'sw', b).style.background = c.before
          el('span', '', b, c.before)
          el('span', '', line, '→')
        }
        const a = el('span', 'v add', line)
        if (isColor(c.after)) el('i', 'sw', a).style.background = c.after
        el('span', '', a, c.after ?? '')
      } else {
        line.classList.add('txt')
        el('span', c.before && !c.after ? 'v del' : c.after ? 'v add' : 'v', line, c.text || c.after || c.before || '')
      }
    }

    function isRecentlyPushed(s) {
      if (!s || !s.channel || !s.channel.connected) return false
      const now = Date.now()
      if (now - lastPushAt < PUSH_GRACE_MS) return true
      return s.comments.some((c) => c.status === 'open' && now - Date.parse(c.createdAt) < PUSH_GRACE_MS)
    }

    function renderThread(c, s) {
      const t = el('article', 'thread')
      const meta = el('div', 'meta', t)
      const on = el('span', 'on', meta)
      el('i', '', on)
      el('span', '', on, c.pieceName || (c.piece ? c.piece : 'Whole board'))
      el('span', 'sp', meta)
      el('time', '', meta, new Date(c.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))
      if (c.status === 'open') {
        const del = el('button', '', meta)
        del.type = 'button'
        del.innerHTML = icon('trash', 15)
        del.setAttribute('aria-label', 'Remove comment')
        del.addEventListener('click', async () => {
          try {
            apply((await call('DELETE', '/comments/' + c.id)).state)
          } catch (ex) {
            showError(ex.message)
          }
        })
      }
      el('div', 'text', t, c.text)
      const connected = Boolean(s && s.channel && s.channel.connected)
      const freshPush = connected && c.status === 'open' && (Date.now() - Math.max(lastPushAt, Date.parse(c.createdAt) || 0) < PUSH_GRACE_MS)
      const stInfo =
        c.status === 'open' && freshPush
          ? { icon: 'magic', text: 'Sent to your agent' }
          : c.status === 'open' && connected
            ? { icon: 'clock', text: 'Sent · waiting for your agent' }
            : STATUS[c.status] || STATUS.open
      const st = el('div', 'status ' + c.status, t)
      st.innerHTML = icon(stInfo.icon, 15)
      el('span', c.status === 'working' || freshPush ? 'shimmer' : '', st, c.status === 'applied' && c.revision ? `Applied · v${c.revision}` : stInfo.text)
      if (c.reply && c.status !== 'open' && c.status !== 'working') el('div', 'reply', t, c.reply)
      if (c.status === 'applied' && Array.isArray(c.changes) && c.changes.length) {
        const box = el('div', 'changes', t)
        c.changes.slice(0, 12).forEach((ch) => renderChange(ch, box))
      }
      return t
    }

    // What the board is doing, in one line. Working states shimmer; a finished update shows briefly.
    let eventAt = sessionStorage.getItem(KEY + ':event') || ''
    let eventUntil = 0
    let eventPins = 0
    function statusFor(s) {
      const pins = s.pinCount ? `${s.pinCount} pin${s.pinCount === 1 ? '' : 's'}` : 'your pins'
      const last = s.activity && s.activity.last
      if (last && last.kind === 'updated' && last.newPins > 0 && last.at !== eventAt && Date.now() - Date.parse(last.at) < 2 * 60_000) {
        eventAt = last.at
        eventPins = last.newPins
        eventUntil = Date.now() + EVENT_MS
        sessionStorage.setItem(KEY + ':event', last.at)
      }
      if (Date.now() < eventUntil && s.phase !== 'updating') {
        return { tone: 'ok', text: 'Updated from Pinterest', note: `${eventPins} new pin${eventPins === 1 ? '' : 's'}` }
      }
      const waiting = s.comments.filter((c) => c.status === 'open').length
      if (waiting && (s.phase === 'draft' || s.phase === 'refined')) {
        if (isRecentlyPushed(s)) {
          return {
            tone: 'busy',
            text: `${waiting} comment${waiting === 1 ? '' : 's'} sent`,
            note: 'waiting for your agent to pick it up',
          }
        }
        return {
          tone: 'wait',
          text: `${waiting} comment${waiting === 1 ? '' : 's'} waiting`,
          note: s.channel && s.channel.connected ? 'send again or ask your agent' : `tell your agent to apply ${waiting === 1 ? 'it' : 'them'}`,
        }
      }
      switch (s.phase) {
        case 'updating':
          return { tone: 'busy', text: 'Updating from Pinterest' }
        case 'applying':
          return { tone: 'busy', text: s.applying > 1 ? `Applying ${s.applying} comments` : 'Applying your comment' }
        case 'refining':
          return { tone: 'busy', text: 'Your agent is refining this board' }
        case 'draft':
          return { tone: 'draft', text: 'Draft', note: `first read of ${pins} · ask your agent to refine it` }
        case 'refined':
          return { tone: 'calm', text: s.revision > 1 ? `Refined · v${s.revision}` : 'Refined' }
        default:
          return null
      }
    }
    function renderStatus(s) {
      const st = statusFor(s)
      pill.hidden = !st
      if (!st) return
      const key = st.tone + '|' + st.text + '|' + (st.note || '')
      if (key === pillKey) return
      const first = pillKey === ''
      pillKey = key
      pill.className = 'pill ' + st.tone + (first ? '' : ' enter')
      pillIn.textContent = ''
      if (st.tone === 'ok') pillIn.innerHTML = icon('tick', 16)
      el('i', 'dot', pillIn)
      el('span', st.tone === 'busy' ? 't shimmer' : 't', pillIn, st.text)
      if (st.note) el('span', 'note', pillIn, st.note)
      if (!first) setTimeout(() => pill.classList.remove('enter'), 300)
    }

    function apply(next) {
      const prev = state
      state = next
      renderStatus(next)
      if (loadedCanvas == null) loadedCanvas = next.canvasVersion
      undo.hidden = !next.canUndo
      undo.innerHTML = icon('undo', 14)
      el('span', '', undo, 'Undo')
      const pending = next.comments.filter((c) => c.status === 'open' || c.status === 'working').length
      tCount.hidden = pending === 0
      tCount.textContent = String(pending)
      tLabel.textContent = 'Comments'
      syncPillWidth()

      list.textContent = ''
      const hasOpen = next.comments.some((c) => c.status === 'open')
      const channelConnected = Boolean(next.channel && next.channel.connected)
      const freshPush = isRecentlyPushed(next)
      ask.hidden = !(hasOpen && !next.working && !freshPush)
      if (!ask.hidden) {
        askLead.textContent = channelConnected
          ? 'Sent to your agent, still waiting. Send again or ask it in chat:'
          : 'Saved. Your agent picks comments up when you ask it, in its chat:'
        askActions.hidden = !channelConnected
        nudge.hidden = !channelConnected
        askTip.hidden = !(channelConnected && /claude[-_\s]?code/i.test(next.channel.client || ''))
        list.append(ask)
      }
      if (!next.comments.length) {
        const empty = el('div', 'empty', list)
        el('div', 'ic', empty).innerHTML = icon('message', 20)
        el('div', '', empty, 'Click the comment icon on any piece, or write about the whole board below.')
      } else {
        next.comments.forEach((c) => list.append(renderThread(c, next)))
      }
      decorateBars()

      if (prev && next.revision > prev.revision && next.comments.some((c) => c.status === 'applied' && c.revision === next.revision)) {
        flash(`Saved as v${next.revision} · board and digest.json`)
      }
      // The agent rewrote index.html: show the new board, unless that would lose something being typed.
      if (next.canvasVersion !== loadedCanvas) {
        const typing = box.value.trim() !== ''
        if (typing) reload.hidden = false
        else {
          persist()
          location.reload()
        }
      }
    }

    function decorateBars() {
      for (const item of document.querySelectorAll('section.tc-item[data-id]')) {
        const bar = item.querySelector('.tc-bar')
        if (!bar) continue
        let pin = bar.querySelector('.pt-pin')
        const id = item.dataset.id
        const name = item.getAttribute('aria-label') || id
        if (!pin) {
          pin = el('button', 'pt-pin', bar)
          pin.type = 'button'
          pin.title = `Comment on ${name}`
          pin.setAttribute('aria-label', `Comment on ${name}`)
          pin.addEventListener('click', (e) => {
            e.stopPropagation()
            target = { id, name }
            renderTarget()
            setOpen(true)
          })
        }
        const n = state ? state.comments.filter((c) => c.piece === id && (c.status === 'open' || c.status === 'working')).length : 0
        pin.innerHTML = icon('message', 13)
        if (n) {
          pin.dataset.count = String(n)
          el('span', '', pin, String(n))
        } else delete pin.dataset.count
      }
    }

    async function poll() {
      let next
      try {
        next = await call('GET', '/state')
      } catch {
        return // the review server stopped: keep what is on screen
      }
      apply(next)
    }
    if (saved.open) setOpen(true, { instant: true })
    poll()
    setInterval(poll, POLL_MS)
    // canvas.js builds its pieces on DOMContentLoaded; give them buttons once they exist.
    const watch = new MutationObserver(() => decorateBars())
    watch.observe(document.body, { childList: true })
    setTimeout(() => watch.disconnect(), 5000)
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => requestAnimationFrame(boot))
  else requestAnimationFrame(boot)
})()
