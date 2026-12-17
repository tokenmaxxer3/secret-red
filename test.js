// Self-check: play thousands of games (random players and bots) and check the rules hold. Run: node test.js
const assert = require('assert'), G = require('./game')
const pick = a => a[Math.floor(Math.random() * a.length)]
const wins = { random: {}, bots: {} }

function randomMove(room) {
  const pres = room.president, alive = room.players.filter(p => p.alive)
  switch (room.phase) {
    case 'nominate': return [[pres, { type: 'nominate', target: pick(G.eligible(room)) }]]
    case 'vote': return alive.map(p => [p.id, { type: 'vote', yes: Math.random() < 0.7 }])
    case 'presLegislate': return [[pres, { type: 'discard', i: Math.floor(Math.random() * 3) }]]
    case 'chancLegislate': return [[room.chancellor, room.com >= 5 && !room.vetoAsked && Math.random() < 0.5 ? { type: 'veto' } : { type: 'enact', i: Math.floor(Math.random() * 2) }]]
    case 'veto': return [[pres, { type: 'vetoReply', agree: Math.random() < 0.5 }]]
    case 'power': {
      const targets = alive.filter(p => p.id !== pres && !(room.power === 'investigate' && p.investigated))
      return [[pres, { type: 'power', target: room.power === 'peek' ? undefined : pick(targets).id }]]
    }
  }
}

for (let g = 0; g < 4000; g++) {
  const n = 5 + (g % 6), bots = g % 2 === 1, room = G.newRoom('TEST')
  G.addPlayer(room, 'host', 'Host'); room.hostId = 'host'
  for (let i = 1; i < n; i++) assert.equal(G.act(room, 'host', { type: 'addBot' }), undefined)
  if (n === 10) assert.equal(G.act(room, 'host', { type: 'addBot' }), 'The room is full.')
  if (bots) room.players[room.players.findIndex(p => p.id === 'host')].bot = true // let a bot play the host's seat too
  assert.equal(G.act(room, room.players[1].id, { type: 'start' }), 'Only the host can start.')
  assert.equal(G.act(room, 'host', { type: 'start' }), undefined)
  const roles = room.players.map(p => p.role)
  assert.equal(roles.filter(r => r === 'chairman').length, 1)
  assert.equal(roles.filter(r => r === 'communist').length, n <= 6 ? 1 : n <= 8 ? 2 : 3)

  for (let steps = 0; room.phase !== 'over'; steps++) {
    assert(steps < 3000, 'game never ended')
    assert.equal(room.deck.length + room.discard.length + room.hand.length + room.lib + room.com, 17, 'cards lost')
    assert(room.players.find(p => p.id === room.president).alive, 'dead President')
    if (room.phase === 'chancLegislate') assert.equal(G.view(room, room.president).hand, null) // only the Chancellor sees it
    const moves = bots ? room.players.map(p => [p.id, G.botMove(room, p)]).filter(m => m[1]) : randomMove(room)
    assert(moves.length, `nobody can move in ${room.phase}`)
    const phase = room.phase
    for (const [id, m] of moves) if (room.phase === phase) assert.equal(G.act(room, id, m), undefined, `${phase} ${JSON.stringify(m)}`)
  }
  assert(G.view(room, room.players[0].id).players.every(p => p.role)) // roles revealed at the end
  wins[bots ? 'bots' : 'random'][room.winner] = (wins[bots ? 'bots' : 'random'][room.winner] || 0) + 1
}

// Hidden info at 7 players: a Liberal and the Chairman see only themselves; a Communist sees all 3 Reds.
const r = G.newRoom('X'); G.addPlayer(r, 'h', 'H'); r.hostId = 'h'
for (let i = 0; i < 6; i++) G.act(r, 'h', { type: 'addBot' })
G.act(r, 'h', { type: 'start' })
const seen = role => G.view(r, r.players.find(p => p.role === role).id).players.filter(p => p.role).length
assert.equal(seen('liberal'), 1); assert.equal(seen('chairman'), 1); assert.equal(seen('communist'), 3)

// Faces: only real PNG data, only in the lobby.
const f = G.newRoom('F'); G.addPlayer(f, 'h', 'H'); f.hostId = 'h'
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=='
assert.equal(G.act(f, 'h', { type: 'face', data: 'data:text/html;base64,PHNjcmlwdD4=' }), 'That drawing could not be saved.')
assert.equal(G.act(f, 'h', { type: 'face', data: png + 'A'.repeat(150000) }), 'That drawing could not be saved.')
assert.equal(G.act(f, 'h', { type: 'face', data: png }), undefined)
assert.equal(G.view(f, 'h').players[0].face, 1)

// A 5-human game for the timer, reconnect, chat and accuse rules.
function humans() {
  const r = G.newRoom('H'); G.addPlayer(r, 'h', 'Host'); r.hostId = 'h'
  for (const id of ['a', 'b', 'c', 'd']) G.addPlayer(r, id, id.toUpperCase())
  r.players.forEach(p => G.presence(r, p.id, true))
  assert.equal(G.act(r, 'a', { type: 'voteTime', secs: 60 }), 'Cannot change the vote timer.')
  assert.equal(G.act(r, 'h', { type: 'voteTime', secs: 120 }), undefined)
  G.act(r, 'h', { type: 'start' })
  G.act(r, r.president, { type: 'nominate', target: G.eligible(r)[0] })
  return r
}
// Vote timer: runs out with 2 aye, 1 nay, 2 missing -> passes on the ballots cast.
let h = humans()
assert.equal(h.voteEnds - Date.now() > 119e3, true)
const ids = h.players.map(p => p.id)
G.act(h, ids[0], { type: 'vote', yes: true }); G.act(h, ids[1], { type: 'vote', yes: true }); G.act(h, ids[2], { type: 'vote', yes: false })
assert.equal(G.tick(h, h.voteEnds - 1), false)
assert.equal(G.tick(h, h.voteEnds + 1), true); assert.equal(h.phase, 'presLegislate')
// Host closes the ballot early; a tie fails.
h = humans()
assert.equal(G.act(h, 'a', { type: 'skipVote' }), 'No vote to close.')
G.act(h, 'a', { type: 'vote', yes: true }); G.act(h, 'b', { type: 'vote', yes: false })
assert.equal(G.act(h, 'h', { type: 'skipVote' }), undefined); assert.equal(h.phase, 'nominate'); assert.equal(h.tracker, 1)
// Reconnect: a minute of grace, the host can add more, then a bot sits in; coming back reclaims the seat.
h = humans()
G.presence(h, 'a', false); const pa = h.players.find(p => p.id === 'a')
assert(pa.dropAt > Date.now() + 59e3 && !pa.connected)
assert.equal(G.act(h, 'b', { type: 'extend', target: 'a' }), 'Nobody to wait for.')
assert.equal(G.act(h, 'h', { type: 'extend', target: 'a' }), undefined); assert(pa.dropAt > Date.now() + 119e3)
G.tick(h, pa.dropAt + 1); assert(pa.bot && pa.subbed && !pa.dropAt)
assert(G.botMove(h, pa) || h.phase !== 'vote' || 'a' in h.votes) // the bot can play the seat
G.presence(h, 'a', true); assert(!pa.bot && !pa.subbed && pa.connected)
// Mid-game kick: the seat becomes a bot for good, the host moves on if the host is the one gone.
assert.equal(G.act(h, 'b', { type: 'kick', target: 'a' }), 'Cannot kick.')
assert.equal(G.act(h, 'h', { type: 'kick', target: 'a' }), undefined); assert(pa.bot && pa.kicked)
G.presence(h, 'a', true); assert(pa.bot && !pa.connected) // no reclaiming after a kick
G.presence(h, 'h', false); G.tick(h, Date.now() + 61e3); assert.notEqual(h.hostId, 'h')
// Chat: trimmed, capped, rate-limited.
assert.equal(G.act(h, 'b', { type: 'chat', text: '   ' }), 'Say something.')
assert.equal(G.act(h, 'b', { type: 'chat', text: '  hi \n there  ' + 'x'.repeat(300) }), undefined)
assert.equal(h.chat.at(-1).text.length, 200); assert(h.chat.at(-1).text.startsWith('hi there'))
assert.equal(G.act(h, 'b', { type: 'chat', text: 'again' }), 'Slow down, comrade.')
// Accuse: toggles, not yourself, cleared when someone dies.
assert.equal(G.act(h, 'b', { type: 'accuse', target: 'b' }), 'You cannot accuse them.')
assert.equal(G.act(h, 'b', { type: 'accuse', target: 'c' }), undefined); assert.equal(G.view(h, 'd').accuse.b, 'c')
assert.equal(G.act(h, 'b', { type: 'accuse', target: 'c' }), undefined); assert.equal(h.accuse.b, undefined)
G.act(h, 'b', { type: 'accuse', target: 'c' }); h.players.find(p => p.id === 'c').alive = false
h.phase = 'power'; h.power = 'execute'; const pres = h.players.find(p => p.id === h.president)
const victim = h.players.find(p => p.alive && p.id !== pres.id && p.id !== 'b'); h.accuse.b = victim.id
G.act(h, pres.id, { type: 'power', target: victim.id }); assert.equal(h.accuse.b, undefined)

console.log('ok', wins)
