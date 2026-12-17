// Secret Red rules. Liberals vs Communists, with one hidden Chairman leading the Communists.
// Policies: 'lib' and 'com'.

const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a }
const pick = a => a[Math.floor(Math.random() * a.length)]

const powersFor = n => n <= 6 ? [null, null, 'peek', 'execute', 'execute', null]
  : n <= 8 ? [null, 'investigate', 'special', 'execute', 'execute', null]
  : ['investigate', 'investigate', 'special', 'execute', 'execute', null]

const BOT_NAMES = ['Sen. Vance', 'Gen. Moreau', 'Dr. Petrov', 'Agent Kowalski', 'Gov. Whitlock', 'Amb. Okafor',
  'Col. Brandt', 'Rep. Delgado', 'Judge Harlan', 'Min. Sato']

const newRoom = code => ({ code, hostId: null, players: [], phase: 'lobby', log: [], fx: [], fxN: 0, chat: [], chatN: 0, accuse: {}, voteSecs: 300 })
const VOTE_SECS = [60, 120, 300, 600]
const GRACE_MS = 60e3 // how long a dropped player has to come back before a bot takes the seat
const live = room => room.phase !== 'lobby' && room.phase !== 'over'

// Big moments the page dramatizes (sound + overlay). Numbered so clients play each once.
const fx = (room, kind, data = {}) => { room.fx.push({ n: ++room.fxN, kind, ...data }); if (room.fx.length > 20) room.fx.shift() }

function addPlayer(room, id, name, bot = false) {
  room.players.push({ id, name, bot, connected: bot, alive: true, notes: [], known: {} })
}

const log = (room, msg) => { room.log.push(msg); if (room.log.length > 80) room.log.shift() }
const nameOf = (room, id) => room.players.find(p => p.id === id)?.name
const alive = room => room.players.filter(p => p.alive)
// Who knows the Communist team: Communists always, the Chairman only in 5-6 player games.
const knowsReds = (room, p) => p?.role === 'communist' || (p?.role === 'chairman' && room.players.length <= 6)

function start(room) {
  room.players = room.players.filter(p => !p.kicked)
  const n = room.players.length
  if (n < 5) return 'Need 5 to 10 players.'
  shuffle(room.players) // random seating
  const reds = n <= 6 ? 1 : n <= 8 ? 2 : 3
  const roles = shuffle(['chairman', ...Array(reds).fill('communist'), ...Array(n - reds - 1).fill('liberal')])
  room.players.forEach((p, i) => Object.assign(p, { role: roles[i], alive: true, notes: [], known: {}, investigated: false }))
  Object.assign(room, {
    phase: 'nominate', deck: shuffle([...Array(6).fill('lib'), ...Array(11).fill('com')]), discard: [],
    lib: 0, com: 0, tracker: 0, presIdx: 0, president: room.players[0].id, chancellor: null,
    lastPres: null, lastChanc: null, votes: {}, lastVotes: null, hand: [], vetoAsked: false,
    specialPres: null, power: null, winner: null, reason: '', log: [], blame: {}, accuse: {}, voteEnds: 0,
  })
  log(room, `🏛️ The Republic convenes. Someone in this room is lying. ${room.players[0].name} holds the Presidency first.`)
}

function eligible(room) {
  const a = alive(room)
  return a.filter(p => p.id !== room.president && p.id !== room.lastChanc && !(a.length > 5 && p.id === room.lastPres)).map(p => p.id)
}

function win(room, team, reason) { Object.assign(room, { phase: 'over', winner: team, reason }); log(room, reason); fx(room, 'win', { team, reason }) }

function refill(room) {
  if (room.deck.length >= 3) return
  room.deck = shuffle([...room.deck, ...room.discard]); room.discard = []
  log(room, '🔀 The policy deck was reshuffled.')
}

function nextPresident(room) {
  Object.assign(room, { chancellor: null, votes: {}, phase: 'nominate', power: null })
  if (room.specialPres) { room.president = room.specialPres; room.specialPres = null }
  else {
    do room.presIdx = (room.presIdx + 1) % room.players.length; while (!room.players[room.presIdx].alive)
    room.president = room.players[room.presIdx].id
  }
}

function enact(room, card, withPower) {
  room[card]++; room.tracker = 0
  fx(room, 'policy', { card, by: withPower ? room.chancellor : null })
  // Public record bots judge people by: who was in office when each law passed.
  if (withPower) for (const id of [room.president, room.chancellor]) room.blame[id] = (room.blame[id] || 0) + (card === 'com' ? 1 : -1)
  log(room, card === 'lib' ? '🕊️ A Liberal policy was enacted. Democracy limps on.' : '☭ A Communist policy was enacted. The Party tightens its grip.')
  refill(room)
  if (room.lib >= 5) return win(room, 'liberals', '🕊️ Five Liberal policies. The Republic survives — for now. Liberals win.')
  if (room.com >= 6) return win(room, 'communists', '☭ Six Communist policies. The Republic is dead. Communists win.')
  const power = withPower && card === 'com' && powersFor(room.players.length)[room.com - 1]
  if (power) { room.phase = 'power'; room.power = power } else nextPresident(room)
}

function failElection(room) {
  if (++room.tracker < 3) return nextPresident(room)
  log(room, '🔥 Three failed governments. The mob storms the capitol and forces the top policy through.'); fx(room, 'riot')
  room.lastPres = room.lastChanc = null
  enact(room, room.deck.shift(), false)
}

// Missing ballots (time ran out, or the host closed the vote) count as abstentions: it passes on more ayes than nays.
function tally(room) {
  const v = Object.values(room.votes), yes = v.filter(Boolean).length, passed = yes > v.length - yes
  room.lastVotes = room.votes
  const pres = nameOf(room, room.president), chanc = nameOf(room, room.chancellor)
  fx(room, 'vote', { votes: room.votes, passed, pres: room.president, chanc: room.chancellor })
  if (!passed) { log(room, `❌ The government fell (${yes} aye). ${pres} & ${chanc} were voted down.`); return failElection(room) }
  log(room, `✅ The government passed (${yes} aye). President ${pres} & Chancellor ${chanc} take office.`)
  room.lastPres = room.president; room.lastChanc = room.chancellor
  if (room.com >= 3 && room.players.find(p => p.id === room.chancellor).role === 'chairman')
    return win(room, 'communists', `★ ${chanc} was the Chairman — and you just made them Chancellor. Communists win.`)
  Object.assign(room, { hand: room.deck.splice(0, 3), phase: 'presLegislate', vetoAsked: false })
}

// Returns an error string, or nothing on success.
function act(room, id, a) {
  const me = room.players.find(p => p.id === id)
  if (!me) return 'You are not in this room.'
  const isPres = id === room.president, isChanc = id === room.chancellor
  const target = room.players.find(p => p.id === a.target)
  const phase = room.phase
  const okCard = Number.isInteger(a.i) && room.hand?.[a.i]
  switch (a.type) {
    case 'start':
      if (id !== room.hostId) return 'Only the host can start.'
      if (phase !== 'lobby' && phase !== 'over') return 'Game already running.'
      if (room.players.length < 5 || room.players.length > 10) return 'Need 5 to 10 players.'
      return start(room)
    case 'addBot': {
      if (id !== room.hostId || phase !== 'lobby') return 'Only the host can add bots in the lobby.'
      if (room.players.length >= 10) return 'The room is full.'
      const used = new Set(room.players.map(p => p.name))
      return addPlayer(room, 'bot-' + Math.random().toString(36).slice(2), BOT_NAMES.find(n => !used.has(n)) || 'Bot', true)
    }
    case 'face': {
      if (phase !== 'lobby') return 'Mugshots are drawn in the lobby.'
      // Only accept a real PNG (base64 of the PNG signature starts "iVBORw0KGgo"), capped at ~110 KB.
      const m = typeof a.data === 'string' && a.data.length < 150000 && a.data.match(/^data:image\/png;base64,(iVBORw0KGgo[A-Za-z0-9+/=]*)$/)
      if (!m) return 'That drawing could not be saved.'
      me.face = m[1]; me.faceV = (me.faceV || 0) + 1; return
    }
    case 'kick':
      if (id !== room.hostId || !target || target.id === id) return 'Cannot kick.'
      if (phase === 'lobby') { room.players = room.players.filter(p => p !== target); return }
      // Mid-game the seat (and its secret role) has to stay, so a bot takes it over.
      if (target.bot && !target.subbed) return 'Cannot kick a bot mid-game.'
      target.kicked = true; target.connected = false
      return target.subbed ? undefined : sub(room, target, 'was thrown out by the host')
    case 'extend':
      if (id !== room.hostId || !target?.dropAt) return 'Nobody to wait for.'
      target.dropAt += GRACE_MS; log(room, `⏳ The host gives ${target.name} another minute to come back.`); return
    case 'voteTime':
      if (id !== room.hostId || phase !== 'lobby' || !VOTE_SECS.includes(a.secs)) return 'Cannot change the vote timer.'
      room.voteSecs = a.secs; return
    case 'skipVote':
      if (id !== room.hostId || phase !== 'vote') return 'No vote to close.'
      log(room, '⏱️ The host sealed the ballot box. Missing ballots count as abstentions.'); return tally(room)
    case 'chat': {
      const text = typeof a.text === 'string' ? a.text.replace(/\s+/g, ' ').trim().slice(0, 200) : ''
      if (!text) return 'Say something.'
      if (Date.now() - (me.chatAt || 0) < 700) return 'Slow down, comrade.'
      me.chatAt = Date.now()
      room.chat.push({ n: ++room.chatN, id, name: me.name, text }); if (room.chat.length > 60) room.chat.shift(); return
    }
    case 'accuse':
      if (!live(room) || !me.alive || !target?.alive || target.id === id) return 'You cannot accuse them.'
      if (room.accuse[id] === target.id) { delete room.accuse[id]; log(room, `🤝 ${me.name} takes back the accusation against ${target.name}.`); return }
      room.accuse[id] = target.id; log(room, `👉 ${me.name} accuses ${target.name}!`); return
    case 'nominate':
      if (phase !== 'nominate' || !isPres) return 'Not your turn to nominate.'
      if (!eligible(room).includes(a.target)) return 'That player cannot be Chancellor.'
      Object.assign(room, { chancellor: a.target, votes: {}, phase: 'vote', voteEnds: Date.now() + room.voteSecs * 1000 })
      log(room, `🎖️ President ${me.name} nominated ${target.name} for Chancellor.`); fx(room, 'nominate'); return
    case 'vote':
      if (phase !== 'vote' || !me.alive || typeof a.yes !== 'boolean') return 'You cannot vote now.'
      room.votes[id] = a.yes
      if (Object.keys(room.votes).length === alive(room).length) tally(room)
      return
    case 'discard':
      if (phase !== 'presLegislate' || !isPres || !okCard) return 'You cannot discard now.'
      room.discard.push(...room.hand.splice(a.i, 1)); room.phase = 'chancLegislate'; return
    case 'enact': {
      if (phase !== 'chancLegislate' || !isChanc || !okCard) return 'You cannot enact now.'
      const [card] = room.hand.splice(a.i, 1)
      room.discard.push(...room.hand); room.hand = []
      return enact(room, card, true)
    }
    case 'veto':
      if (phase !== 'chancLegislate' || !isChanc || room.com < 5 || room.vetoAsked) return 'You cannot veto now.'
      room.vetoAsked = true; room.phase = 'veto'; log(room, `✋ Chancellor ${me.name} demands a veto.`); return
    case 'vetoReply':
      if (phase !== 'veto' || !isPres) return 'Not your call.'
      if (!a.agree) { room.phase = 'chancLegislate'; log(room, `🙅 President ${me.name} refused the veto. Pick one, Chancellor.`); return }
      room.discard.push(...room.hand); room.hand = []; refill(room)
      log(room, `🗑️ President ${me.name} agreed. Both policies went in the shredder.`)
      return failElection(room)
    case 'power': {
      if (phase !== 'power' || !isPres) return 'No power to use.'
      if (room.power === 'peek') { log(room, `🗂️ President ${me.name} peeked at the next 3 policies.`); return nextPresident(room) }
      if (!target || !target.alive || target.id === id) return 'Pick another living player.'
      if (room.power === 'investigate') {
        if (target.investigated) return 'Already investigated.'
        const party = target.role === 'liberal' ? 'liberal' : 'communist'
        target.investigated = true; me.known[target.id] = party
        me.notes.push(`🕵️ ${target.name}'s file says: ${party === 'liberal' ? '🕊️ LIBERAL' : '☭ COMMUNIST'}`)
        log(room, `🕵️ President ${me.name} pulled ${target.name}'s secret file.`)
      } else if (room.power === 'special') {
        room.specialPres = target.id; log(room, `🗳️ President ${me.name} called a special election. ${target.name} is next President.`)
      } else {
        target.alive = false; fx(room, 'execute', { target: target.id })
        for (const [k, v] of Object.entries(room.accuse)) if (k === target.id || v === target.id) delete room.accuse[k]
        log(room, `🔫 By order of President ${me.name}, ${target.name} was taken out back and shot.`)
        if (target.role === 'chairman') return win(room, 'liberals', `★ ${target.name} was the Chairman. The revolution dies in a ditch. Liberals win.`)
      }
      return nextPresident(room)
    }
  }
  return 'Unknown action.'
}

// A bot takes over a human's seat (dropped too long, or kicked). The host role moves to someone still here.
function sub(room, p, why) {
  Object.assign(p, { bot: true, subbed: true, dropAt: null })
  log(room, `🤖 ${p.name} ${why}. A bot takes their seat.`)
  if (room.hostId === p.id) { const h = room.players.find(q => !q.bot && q.connected); if (h) { room.hostId = h.id; log(room, `★ ${h.name} is the host now.`) } }
}

// A player's connection opened or closed. Mid-game a drop starts the grace clock; coming back reclaims a bot-held seat.
function presence(room, id, online) {
  const p = room.players.find(p => p.id === id)
  if (!p || p.kicked || (p.bot && !p.subbed)) return
  p.connected = online
  if (online) {
    p.dropAt = null
    if (p.subbed) { p.bot = p.subbed = false; log(room, `🔌 ${p.name} is back and takes their seat again.`) }
  } else if (live(room) && !p.subbed) p.dropAt = Date.now() + GRACE_MS
}

// Called every second: drop players whose grace ran out, and close votes whose time is up. True if anything changed.
function tick(room, now = Date.now()) {
  let changed = false
  for (const p of room.players) if (p.dropAt && (!live(room) || now > p.dropAt)) {
    if (live(room)) sub(room, p, 'never came back'); else p.dropAt = null
    changed = true
  }
  if (room.phase === 'vote' && now > room.voteEnds) { log(room, '⏱️ Time is up. The ballot box is sealed. Missing ballots count as abstentions.'); tally(room); changed = true }
  return changed
}

// A bot's next action, or null. Always returns a legal action.
function botMove(room, b) {
  if (!b.bot || !b.alive) return null
  const red = b.role !== 'liberal', insider = knowsReds(room, b)
  const ally = p => insider && p.role !== 'liberal' && p.id !== b.id
  const suspect = p => b.known[p.id] === 'communist' || (b.known[p.id] !== 'liberal' && (room.blame[p.id] || 0) > 0)
  const others = alive(room).filter(p => p.id !== b.id)
  const P = id => room.players.find(p => p.id === id)
  const isPres = b.id === room.president, isChanc = b.id === room.chancellor
  const choose = (prefer, all) => pick(prefer.length ? prefer : all)
  switch (room.phase) {
    case 'nominate': {
      if (!isPres) return null
      const el = eligible(room).map(P)
      const king = insider && room.com >= 3 && el.find(p => p.role === 'chairman')
      const t = king || (red ? choose(Math.random() < 0.6 ? el.filter(ally) : [], el) : choose(el.filter(p => !suspect(p)), el))
      return { type: 'nominate', target: t.id }
    }
    case 'vote': {
      if (b.id in room.votes) return null
      const gov = [P(room.president), P(room.chancellor)]
      const yes = red ? gov.some(p => p.id === b.id || ally(p)) || Math.random() < 0.5
        : gov.some(suspect) ? false : room.tracker === 2 || Math.random() < 0.7
      return { type: 'vote', yes }
    }
    case 'presLegislate':
      return isPres ? { type: 'discard', i: Math.max(0, room.hand.indexOf(red ? 'lib' : 'com')) } : null
    case 'chancLegislate':
      if (!isChanc) return null
      if (!red && room.com >= 5 && !room.vetoAsked && room.hand.every(c => c === 'com')) return { type: 'veto' }
      return { type: 'enact', i: Math.max(0, room.hand.indexOf(red ? 'com' : 'lib')) }
    case 'veto': return isPres ? { type: 'vetoReply', agree: !red } : null
    case 'power': {
      if (!isPres) return null
      if (room.power === 'peek') return { type: 'power' }
      const ts = room.power === 'investigate' ? others.filter(p => !p.investigated) : others
      const t = red ? choose(room.power === 'special' ? ts.filter(ally) : ts.filter(p => !ally(p)), ts)
        : choose(room.power === 'execute' ? ts.filter(suspect) : ts.filter(p => !suspect(p)), ts)
      return { type: 'power', target: t.id }
    }
  }
  return null
}

// What one player is allowed to see.
function view(room, id) {
  const me = room.players.find(p => p.id === id)
  const over = room.phase === 'over', seesReds = knowsReds(room, me)
  const isPres = id === room.president, isChanc = id === room.chancellor
  const showHand = (room.phase === 'presLegislate' && isPres) || (room.phase === 'chancLegislate' && isChanc)
  const now = Date.now()
  return {
    code: room.code, hostId: room.hostId, phase: room.phase, me: id, chat: room.chat, voteSecs: room.voteSecs,
    players: room.players.map(p => ({
      id: p.id, name: p.name, bot: p.bot, alive: p.alive, face: p.faceV || 0, connected: p.connected, investigated: !!p.investigated,
      subbed: !!p.subbed, kicked: !!p.kicked, dropLeft: p.dropAt ? Math.max(0, p.dropAt - now) : 0, // ms left, so client clocks don't matter
      role: over || p.id === id || (seesReds && p.role !== 'liberal') ? p.role : null,
    })),
    log: room.log, notes: me?.notes || [], fx: room.fx,
    ...(room.phase !== 'lobby' && {
      president: room.president, chancellor: room.chancellor, lastPres: room.lastPres, lastChanc: room.lastChanc,
      lib: room.lib, com: room.com, tracker: room.tracker, deck: room.deck.length, discard: room.discard.length,
      powers: powersFor(room.players.length), eligible: eligible(room), voted: Object.keys(room.votes), lastVotes: room.lastVotes,
      hand: showHand ? room.hand : null, vetoAsked: room.vetoAsked, power: room.power,
      peek: room.phase === 'power' && room.power === 'peek' && isPres ? room.deck.slice(0, 3) : null,
      winner: room.winner, reason: room.reason, accuse: room.accuse,
      voteLeft: room.phase === 'vote' ? Math.max(0, room.voteEnds - now) : 0,
    }),
  }
}

module.exports = { newRoom, addPlayer, act, view, eligible, botMove, presence, tick, VOTE_SECS }
