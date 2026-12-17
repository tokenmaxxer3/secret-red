// Zero-dependency server: serves the page, POST /api for actions, Server-Sent Events for live state.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), os = require('os')
const G = require('./game')

const PORT = process.env.PORT || 3000
const page = fs.readFileSync(path.join(__dirname, 'index.html'))
const rooms = new Map()   // code -> room
const streams = new Map() // code -> Set<{id, res}>

function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ' // no I/O, easy to read aloud
  let c; do c = Array.from({ length: 4 }, () => A[crypto.randomInt(A.length)]).join(''); while (rooms.has(c))
  return c
}

function push(room) {
  for (const s of streams.get(room.code) || []) s.res.write(`data: ${JSON.stringify(G.view(room, s.id))}\n\n`)
  scheduleBots(room)
}

// How long (ms) the page's reveal for each event lasts. Bots wait it out so nobody misses a moment.
const FX_MS = { vote: 6000, policy: 4500, execute: 5000, riot: 3000, nominate: 0, win: 0 }
// Bots "think" this long (min, max ms) before acting in each phase.
const PACE = { nominate: [4000, 8000], vote: [1000, 3500], presLegislate: [4000, 7000], chancLegislate: [4000, 9000], veto: [3000, 6000], power: [5000, 9000] }

// Runs a change to the room; bots then hold still while any reveal it caused plays.
function run(room, change) {
  const before = room.fxN, r = change()
  const ms = room.fx.filter(f => f.n > before).reduce((t, f) => t + FX_MS[f.kind], 0)
  if (ms) room.calmUntil = Math.max(room.calmUntil || 0, Date.now()) + ms
  return r
}
// Reconnect deadlines and vote timers.
setInterval(() => { for (const room of rooms.values()) if (run(room, () => G.tick(room))) push(room) }, 1000)

// One bot at a time, after a think delay, so the table can watch (and sweat).
const botTimers = new Set()
function scheduleBots(room) {
  if (botTimers.has(room.code) || !room.players.some(p => G.botMove(room, p))) return
  botTimers.add(room.code)
  const [lo, hi] = PACE[room.phase] || [1500, 1500]
  const wait = lo + Math.random() * (hi - lo) + Math.max(0, (room.calmUntil || 0) - Date.now())
  setTimeout(() => {
    botTimers.delete(room.code)
    if (!rooms.has(room.code)) return
    const ready = room.players.filter(p => G.botMove(room, p))
    const b = ready[Math.floor(Math.random() * ready.length)]
    if (b) { const m = G.botMove(room, b), err = run(room, () => G.act(room, b.id, m)); if (err) console.error('bot move failed:', b.name, m, err) }
    push(room)
  }, wait)
}

const setConnected = (room, id) => G.presence(room, id, [...(streams.get(room.code) || [])].some(s => s.id === id))

const send = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)) }
const cleanName = n => typeof n === 'string' ? n.trim().slice(0, 16) : ''

function handleApi(body, res) {
  const code = typeof body.code === 'string' ? body.code.toUpperCase() : ''
  if (body.type === 'create') {
    const name = cleanName(body.name); if (!name) return send(res, 400, { error: 'Pick a name first.' })
    const room = G.newRoom(newCode()), id = crypto.randomUUID()
    G.addPlayer(room, id, name); room.hostId = id; rooms.set(room.code, room)
    return send(res, 200, { code: room.code, id })
  }
  const room = rooms.get(code)
  if (!room) return send(res, 404, { error: `No government with code ${code || '????'}.` })
  if (body.type === 'join') {
    const back = room.players.find(p => p.id === body.id)
    if (back) return back.kicked ? send(res, 403, { error: 'The host threw you out of that game.' }) : send(res, 200, { code, id: body.id }) // rejoin
    const name = cleanName(body.name); if (!name) return send(res, 400, { error: 'Pick a name first.' })
    if (room.phase !== 'lobby') return send(res, 400, { error: 'That game already started.' })
    if (room.players.length >= 10) return send(res, 400, { error: 'That government is full (10 max).' })
    const id = crypto.randomUUID(); G.addPlayer(room, id, name); push(room)
    return send(res, 200, { code, id })
  }
  if (room.players.find(p => p.id === body.id)?.kicked) return send(res, 403, { error: 'The host threw you out of that game.' })
  // The President's crosshair during an execution: relayed as a tiny event, not a full state update, so it can be live.
  if (body.type === 'aim') {
    if (room.phase !== 'power' || room.power !== 'execute' || body.id !== room.president) return send(res, 400, { error: 'Not aiming.' })
    const num = v => Number.isFinite(v) ? Math.round(Math.min(Math.max(v, -1), 5000) * 1000) / 1000 : 0
    const aim = JSON.stringify({ x: num(body.x), y: num(body.y), target: room.players.some(p => p.id === body.target) ? body.target : null, fired: body.fired === true })
    for (const s of streams.get(code) || []) if (s.id !== body.id) s.res.write(`event: aim\ndata: ${aim}\n\n`)
    return send(res, 200, {})
  }
  const err = run(room, () => G.act(room, body.id, body))
  if (err) return send(res, 400, { error: err })
  push(room); send(res, 200, {})
  if (body.type === 'kick') for (const s of streams.get(code) || []) if (s.id === body.target) s.res.end() // after they got the news
}

function handleEvents(req, res, url) {
  const room = rooms.get((url.searchParams.get('code') || '').toUpperCase()), id = url.searchParams.get('id')
  if (!room || !room.players.some(p => p.id === id && !p.kicked)) { res.writeHead(404); return res.end() }
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
  const s = { id, res }, set = streams.get(room.code) || new Set()
  streams.set(room.code, set); set.add(s); setConnected(room, id); push(room)
  const ping = setInterval(() => res.write(':\n\n'), 25000) // keep proxies from closing the stream
  req.on('close', () => {
    clearInterval(ping); set.delete(s); setConnected(room, id); push(room)
    // Drop rooms nobody has watched for 30 minutes.
    if (!set.size) setTimeout(() => { if (!set.size) { rooms.delete(room.code); streams.delete(room.code) } }, 30 * 60e3)
  })
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  if (req.method === 'GET' && url.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page) }
  if (req.method === 'GET' && url.pathname === '/events') return handleEvents(req, res, url)
  // Faces are fetched as images (cached by version) instead of riding along in every state update.
  if (req.method === 'GET' && url.pathname === '/face') {
    const p = rooms.get((url.searchParams.get('code') || '').toUpperCase())?.players.find(p => p.id === url.searchParams.get('id'))
    if (!p?.face) { res.writeHead(404); return res.end() }
    res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'max-age=86400', 'x-content-type-options': 'nosniff' })
    return res.end(Buffer.from(p.face, 'base64'))
  }
  if (req.method === 'POST' && url.pathname === '/api') {
    let data = ''
    req.on('data', d => { data += d; if (data.length > 200000) req.destroy() }) // room for a drawn face
    return req.on('end', () => {
      let body; try { body = JSON.parse(data) } catch { return send(res, 400, { error: 'Bad request.' }) }
      if (!body || typeof body !== 'object') return send(res, 400, { error: 'Bad request.' })
      handleApi(body, res)
    })
  }
  res.writeHead(404); res.end()
}).listen(PORT, () => {
  console.log(`☭ Secret Red running at http://localhost:${PORT}`)
  for (const nets of Object.values(os.networkInterfaces()))
    for (const n of nets) if (n.family === 'IPv4' && !n.internal) console.log(`   Same Wi-Fi: http://${n.address}:${PORT}`)
})
