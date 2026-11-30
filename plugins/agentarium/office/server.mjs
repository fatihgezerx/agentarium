// Agentarium server: local only (127.0.0.1), no dependencies.
// Receives Claude Code hook events at POST /event, serves the 3D office and a live state stream.
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const WEB = path.join(HERE, 'web')
const roster = JSON.parse(fs.readFileSync(path.join(HERE, 'roster.json'), 'utf8'))
const PORT = Number(process.env.STUDIO_OFFICE_PORT) || roster.port
const DATA_DIR = path.join(os.homedir(), '.claude', 'agentarium')
const SKINS_DIR = path.join(DATA_DIR, 'skins')
const OLD_DATA_DIR =path.join(os.homedir(), '.claude', 'studio-office')
try { if (!fs.existsSync(DATA_DIR) && fs.existsSync(OLD_DATA_DIR)) fs.renameSync(OLD_DATA_DIR, DATA_DIR) } catch { /* the old folder stays; a fresh one starts */ }
const STATE_FILE = path.join(DATA_DIR, 'state.json')
const STALE_MS = 10 * 60 * 1000
const FEED_MAX = 80
let projectCwd = '' // the folder of the session being looked at: its own agents (.claude/agents) join the office, and it has its own rooms

const today = () => new Date().toISOString().slice(0, 10)
const base = type => String(type || '').split(':').pop()
const zero = () => ({ in: 0, out: 0, cacheWrite: 0, cacheRead: 0, usd: 0 })

// ---- rooms: the office's departments, editable from the settings ---------------------

const STUDIO_FILE = path.join(DATA_DIR, 'studio.json')
const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback } }
// Edits live in the user's folder; the plugin's own roster.json stays the default.
const studio = readJson(STUDIO_FILE, {})
studio.roles ??= { en: {}, tr: {} }
studio.created ??= []
studio.projects ??= {}
const projKey = cwd => String(cwd ?? '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
const legacy = { rooms: studio.rooms, seenPacks: studio.seenPacks, setupDone: studio.setupDone } // before 0.5 these were global
delete studio.rooms; delete studio.seenPacks; delete studio.setupDone
for (const k of ['rooms', 'seenPacks', 'setupDone']) {
  Object.defineProperty(studio, k, { get: () => studio.projects[projKey(projectCwd)]?.[k], set: v => { (studio.projects[projKey(projectCwd)] ??= {})[k] = v }, enumerable: false })
}
const PALETTE = ['#3b82f6', '#f59e0b', '#a855f7', '#14b8a6', '#ec4899', '#22c55e', '#ef4444', '#6366f1']
const prettyKey = key => key.split(/[-_]/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ')

/** The studio's own departments for the agents that exist here; with none of them, one room per place agents come from. */
function defaultRooms() {
  const found = discoverAgents()
  const studioRooms = roster.departments.map(d => ({ ...d, agents: d.agents.filter(a => found.has(a)) })).filter(d => d.agents.length)
  if (studioRooms.length) return studioRooms
  const bySource = new Map()
  for (const [key, a] of found) {
    const id = packId(a)
    if (!bySource.has(id)) {
      const name = a.source === 'user' ? { en: 'My agents', tr: 'Ajanlarım' } : a.source === 'project' ? { en: 'Project agents', tr: 'Proje ajanları' } : { en: prettyKey(a.label || a.plugin), tr: prettyKey(a.label || a.plugin) }
      bySource.set(id, { id, name, color: PALETTE[bySource.size % PALETTE.length], agents: [] })
    }
    bySource.get(id).agents.push(key)
  }
  return [...bySource.values()].slice(0, 8)
}
const rooms = () => studio.rooms ?? defaultRooms()
const packId = a => `src-${(a.label || a.plugin || a.source).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`

/** Agent packs on this machine: the Claude Code Game Studios team (recognised by its agent names), then everything else by where it comes from. */
function detectPacks() {
  const found = discoverAgents()
  const studioKeys = new Set(roster.departments.flatMap(d => d.agents))
  const gs = [...found.keys()].filter(k => studioKeys.has(k))
  const packs = []
  if (gs.length >= 5) packs.push({ id: 'game-studio', name: { en: 'Claude Code Game Studios', tr: 'Claude Code Game Studios' }, agents: gs, layout: 'departments' })
  const rest = new Map()
  for (const [key, a] of found) {
    if (gs.length >= 5 && studioKeys.has(key)) continue
    const id = packId(a)
    if (!rest.has(id)) rest.set(id, { id, name: a.source === 'user' ? { en: 'My agents', tr: 'Ajanlarım' } : a.source === 'project' ? { en: 'Project agents', tr: 'Proje ajanları' } : { en: prettyKey(a.label || a.plugin), tr: prettyKey(a.label || a.plugin) }, agents: [] })
    rest.get(id).agents.push(key)
  }
  return [...packs, ...rest.values()]
}

/** Rooms for the packs the user picked in Setup: the studio keeps its departments, any other pack gets one room. */
function packsToRooms(packs) {
  const out = []
  for (const p of packs) {
    if (p.layout === 'departments') {
      for (const d of roster.departments) { const agents = d.agents.filter(a => p.agents.includes(a)); if (agents.length) out.push({ ...structuredClone(d), agents }) }
    } else out.push({ id: p.id, name: p.name, color: PALETTE[out.length % PALETTE.length], agents: p.agents.slice(0, 30) })
  }
  return out
}

// ---- finding the agents that exist on this machine ----------------------------------------
let agentCache = { t: 0, map: new Map() }

/** key -> { file, source, plugin, editable }: studio plugin, your own agents, the project's, then every installed plugin's. */
function discoverAgents() {
  if (Date.now() - agentCache.t < 10_000) return agentCache.map
  const map = new Map()
  const add = (dir, source, plugin, editable, pluginDir = '', label = '') => {
    let files = []
    try { files = fs.readdirSync(dir) } catch { return }
    for (const f of files) {
      const key = f.slice(0, -3)
      if (f.endsWith('.md') && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(key) && !map.has(key)) map.set(key, { file: path.join(dir, f), source, plugin, editable, pluginDir, label })
    }
  }
  for (const dir of studio.agentDirs ?? []) { // folders the user added: a plugin, a project template, any folder with agent files
    const plugin = readJson(path.join(dir, '.claude-plugin', 'plugin.json'), {}).name ?? ''
    for (const sub of ['agents', path.join('.claude', 'agents')]) add(path.join(dir, sub), 'folder', plugin, true, plugin ? dir : '', path.basename(dir))
  }
  add(path.join(os.homedir(), '.claude', 'agents'), 'user', '', true)
  if (projectCwd) add(path.join(projectCwd, '.claude', 'agents'), 'project', '', true)
  const cache = path.join(os.homedir(), '.claude', 'plugins', 'cache')
  try {
    for (const market of fs.readdirSync(cache)) for (const plugin of fs.readdirSync(path.join(cache, market))) {
      const ver = fs.readdirSync(path.join(cache, market, plugin)).sort().pop()
      if (ver) add(path.join(cache, market, plugin, ver, 'agents'), plugin, plugin, false)
    }
  } catch { /* no plugin cache */ }
  agentCache = { t: Date.now(), map }
  return map
}

function saveStudio() {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  fs.writeFileSync(`${STUDIO_FILE}.tmp`, JSON.stringify(studio, null, 2))
  fs.renameSync(`${STUDIO_FILE}.tmp`, STUDIO_FILE)
}

// ---- state -----------------------------------------------------------------

const deptOf = new Map()
const indexRooms = () => { deptOf.clear(); for (const d of rooms()) for (const a of d.agents) deptOf.set(a, d.id) }
indexRooms()

function freshAgent(type) {
  return { type, dept: deptOf.get(type) ?? 'diger', status: 'idle', tool: '', task: '', since: 0, last: 0, runs: 0, running: 0, tokens: zero() }
}

/** One office per Claude session: the CEO is the session itself, the agents are what it called in. */
function office(o) {
  o.cwd ??= ''; o.last ??= 0; o.ended ??= 0; o.opened ??= 0; o.title ??= ''; o.model ??= ''
  o.tokens ??= zero(); o.ctx ??= 0
  o.lead = { ...freshAgent('lead'), ...(o.lead ?? {}), dept: 'lobi' }
  o.agents ??= {}; o.feed ??= []; o.pending ??= [] // pending: Agent tool calls waiting for their SubagentStart
  return o
}

let state = { day: today(), sessions: {} }
try {
  const saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
  if (saved.day === today()) {
    state.sessions = saved.sessions ?? {}
    const old = saved.bound && state.sessions[saved.bound] // before 0.5 one office followed one session
    if (old && saved.agents) Object.assign(old, { lead: saved.lead, agents: saved.agents, feed: saved.feed, model: saved.model })
  }
} catch { /* first run */ }
for (const o of Object.values(state.sessions)) {
  office(o)
  // A restart cannot know who still works: show everyone resting until events say otherwise.
  for (const a of [o.lead, ...Object.values(o.agents)]) { a.status = 'idle'; a.running = 0 }
}
if (legacy.rooms || legacy.seenPacks) { // the old global layout goes to the folder it was built in
  const from = JSON.parse(fs.existsSync(STATE_FILE) ? fs.readFileSync(STATE_FILE, 'utf8') : '{}').cwd ?? ''
  studio.projects[projKey(from)] ??= { rooms: legacy.rooms, seenPacks: legacy.seenPacks, setupDone: legacy.setupDone }
  saveStudio()
}

const instances = new Map() // agent_id -> type
const offsets = new Map() // transcript path -> { pos, seen:Set }

const ACTIVE_MS = 12 * 3600_000
function rollDay() {
  if (state.day === today()) return
  state.day = today() // a session that runs past midnight keeps its tab; its day's numbers start over
  for (const [id, o] of Object.entries(state.sessions)) {
    if (Date.now() - o.last > 2 * 86400_000) { delete state.sessions[id]; continue }
    Object.assign(o, { tokens: zero(), agents: {}, feed: [] }); office(o)
  }
}

function agentFor(o, type) {
  const key = base(type)
  return (o.agents[key] ??= freshAgent(key))
}

function feed(o, text, who) {
  o.feed.unshift({ t: Date.now(), who, text })
  o.feed.length = Math.min(o.feed.length, FEED_MAX)
}

/** Point the rooms, agents and skills at the project of this session. */
function view(sid) {
  const cwd = state.sessions[sid]?.cwd ?? ''
  if (cwd !== projectCwd) { projectCwd = cwd; agentCache.t = 0; catalogCache.t = 0; infoCache.clear() }
  indexRooms()
}

// ---- tokens ----------------------------------------------------------------

function priceOf(model) {
  const m = /opus|sonnet|haiku/.exec(String(model).toLowerCase())?.[0] ?? 'sonnet'
  return roster.prices[m]
}

/** Adds the new assistant usage of a transcript (jsonl) to `target`; each message counts once. */
function ingest(file, target) {
  if (!file) return
  let st = offsets.get(file)
  if (!st) offsets.set(file, (st = { pos: 0, seen: new Set() }))
  let buf
  try {
    const fd = fs.openSync(file, 'r')
    try {
      const size = fs.fstatSync(fd).size
      if (size <= st.pos) return
      buf = Buffer.alloc(size - st.pos)
      fs.readSync(fd, buf, 0, buf.length, st.pos)
    } finally { fs.closeSync(fd) }
  } catch { return }
  const end = buf.lastIndexOf(10) // only whole lines
  if (end < 0) return
  st.pos += end + 1
  for (const line of buf.subarray(0, end).toString('utf8').split('\n')) {
    let o
    try { o = JSON.parse(line) } catch { continue }
    if (o?.type === 'custom-title' && typeof o.customTitle === 'string') target.title = o.customTitle.slice(0, 120) // the name the session has in the app
    const u = o?.message?.usage
    if (!u || o.message.role !== 'assistant') continue
    const id = o.message.id ?? o.uuid
    if (id && st.seen.has(id)) continue
    if (id) st.seen.add(id)
    const p = priceOf(o.message.model)
    const add = {
      in: u.input_tokens ?? 0, out: u.output_tokens ?? 0,
      cacheWrite: u.cache_creation_input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0,
    }
    add.usd = (add.in * p.in + add.out * p.out + add.cacheWrite * p.cacheWrite + add.cacheRead * p.cacheRead) / 1e6
    for (const k of Object.keys(add)) target.tokens[k] += add[k]
    const used = add.in + add.cacheWrite + add.cacheRead // what the last request sent in = how full the context is
    if (used > 0 && !o.isSidechain) target.ctx = used
  }
}

// ---- events ----------------------------------------------------------------

const short = s => String(s ?? '').replace(/\s+/g, ' ').slice(0, 60)
const targetOf = input =>
  short(input?.file_path ? path.basename(input.file_path) : input?.pattern ?? input?.command?.split(' ')[0] ?? input?.description ?? '')

const lastRead = new Map()
function ingestSoon(file, target, gapMs = 5000) {
  if (Date.now() - (lastRead.get(file) ?? 0) < gapMs) return
  lastRead.set(file, Date.now())
  ingest(file, target)
}

function work(a, tool = '') {
  if (a.status !== 'working') { a.status = 'working'; a.since = Date.now() }
  a.last = Date.now()
  if (tool) a.tool = tool
}

function rest(a) { a.status = 'idle'; a.tool = ''; a.last = Date.now() }

/** Hooks fire in every Claude session on this machine; each session has its own office. */
function apply(e) {
  rollDay()
  const ev = e.hook_event_name
  const sid = String(e.session_id ?? '')
  if (!sid) return false
  const o = office(state.sessions[sid] ??= {})
  if (typeof e.cwd === 'string' && e.cwd) o.cwd = e.cwd
  if (typeof e.model === 'string' && e.model) o.model = e.model
  o.last = Date.now()
  o.ended = 0
  // The office follows the session the user works in: the one they opened it from or last typed into.
  if (ev === 'OfficeBind' || ev === 'UserPromptSubmit') { state.focus = sid; state.focusAt = Date.now() }
  if (typeof e.transcript_path === 'string' && e.transcript_path) o.transcript = e.transcript_path
  if (ev === 'OfficeBind') { // /agentarium:open was run in this session: it gets a tab
    o.opened = Date.now()
    o.transcript ||= findTranscript(sid)
    if (o.transcript) ingest(o.transcript, o)
    return true
  }
  if (e.transcript_path && ev !== 'SubagentStop' && ev !== 'SessionStart') (ev === 'Stop' || ev === 'SessionEnd' ? ingest : ingestSoon)(e.transcript_path, o)
  const sub = e.agent_type ? agentFor(o, e.agent_type) : null
  switch (ev) {
    case 'SessionStart':
      rest(o.lead)
      feed(o, 'Oturum başladı', 'lead')
      break
    case 'UserPromptSubmit':
      work(o.lead, 'istek')
      feed(o, 'Yeni istek', 'lead')
      break
    case 'PreToolUse': {
      const tool = e.tool_name
      const label = `${tool} ${targetOf(e.tool_input)}`.trim()
      if ((tool === 'Task' || tool === 'Agent') && e.tool_input?.subagent_type) {
        o.pending.push({ type: base(e.tool_input.subagent_type), task: short(e.tool_input.description) })
        if (o.pending.length > 50) o.pending.shift()
      }
      if (sub) work(sub, label)
      else work(o.lead, label)
      break
    }
    case 'SubagentStart': {
      const type = base(e.agent_type)
      instances.set(e.agent_id, type)
      const a = agentFor(o, type)
      const at = o.pending.findIndex(p => p.type === type)
      const task = at >= 0 ? o.pending.splice(at, 1)[0].task : ''
      a.running++
      a.runs++
      a.task = task
      work(a, 'başladı')
      feed(o, task ? `Göreve başladı: ${task}` : 'Göreve başladı', type)
      break
    }
    case 'SubagentStop': {
      const type = instances.get(e.agent_id) ?? base(e.agent_type)
      instances.delete(e.agent_id)
      const a = agentFor(o, type)
      a.running = Math.max(0, a.running - 1)
      ingest(e.agent_transcript_path, a)
      if (a.running === 0) rest(a)
      feed(o, 'Görevi bitirdi', type)
      break
    }
    case 'Stop':
    case 'SessionEnd':
      rest(o.lead)
      if (ev === 'Stop') feed(o, 'Yanıt verdi', 'lead')
      else o.ended = Date.now() // the office closes with its session
      break
    default:
      return false
  }
  return true
}

// Something that never reported back (crash, closed window) must not work forever.
setInterval(() => {
  let changed = false
  for (const o of Object.values(state.sessions)) for (const a of [o.lead, ...Object.values(o.agents)]) {
    if (a.status === 'working' && Date.now() - a.last > STALE_MS) { rest(a); a.running = 0; changed = true }
  }
  if (changed) schedule()
}, 30_000).unref()

// ---- agent info (model, skills) --------------------------------------------

function frontmatter(file) {
  try {
    const text = fs.readFileSync(file, 'utf8')
    const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
    if (!m) return {}
    const out = {}
    const lines = m[1].split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      const kv = /^([A-Za-z-]+):\s*(.*)$/.exec(lines[i])
      if (!kv) continue
      let v = kv[2].trim()
      if (/^[>|][+-]?$/.test(v)) { // a folded or literal block: the indented lines that follow
        const parts = []
        while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) parts.push(lines[++i].trim())
        v = parts.join(' ')
      }
      if (v.startsWith('[') && v.endsWith(']')) v = v.slice(1, -1).split(',').map(x => x.trim()).filter(Boolean)
      else v = v.replace(/^"(.*)"$/, '$1')
      out[kv[1]] = v
    }
    return out
  } catch { return {} }
}

const infoCache = new Map()
function agentInfo(type, sid = '') {
  if (infoCache.has(type)) return infoCache.get(type)
  let info
  if (type === 'lead') {
    info = { type, model: state.sessions[sid]?.model || 'session model', tools: [], skills: [], description: 'The main Claude Code session: the one you talk to. It plans and hands work to the specialists.' }
  } else {
    const found = discoverAgents().get(type)
    const fm = found ? frontmatter(found.file) : {}
    const global = new Set(skillManifest().global)
    const skills = (Array.isArray(fm.skills) ? fm.skills : []).map(name => ({
      name, isGlobal: global.has(name),
      desc: skillCatalog().find(c => c.name === name)?.desc ?? '',
    }))
    info = {
      type, model: String(fm.model ?? 'inherit'), recommended: String(skillManifest().models?.recommended?.[type] ?? fm.model ?? 'inherit'), skills, description: String(fm.description ?? '').slice(0, 400),
      tools: String(fm.tools ?? '').split(',').map(x => x.trim()).filter(Boolean),
      source: found?.label || found?.plugin || found?.source || '', editable: !!found?.editable, // skills and models are edited where the agent file is yours to change
    }
  }
  if (type !== 'lead') infoCache.set(type, info)
  return info
}

// ---- skills and models: what each agent loads and runs on ---------------------------------

const SKILL_NAME = /^[A-Za-z0-9_.:-]{1,80}$/
const MODEL_SET = new Set(['', 'opus', 'sonnet', 'haiku', 'inherit'])
const MAX_SKILLS = 32 // Claude Code preloads at most this many into one agent
const CFG_FILE = path.join(DATA_DIR, 'config.json')
const dirsOf = d => { try { return fs.readdirSync(d) } catch { return [] } }

function splitFm(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n[\s\S]*)?$/.exec(text)
  return m ? { head: m[1].split(/\r?\n/), rest: m[2] ?? '', eol: text.includes('\r\n') ? '\r\n' : '\n' } : null
}
const skillsOf = head => {
  const v = head.find(l => /^skills:/.test(l))?.replace(/^skills:\s*/, '').trim() ?? ''
  return v.startsWith('[') ? v.slice(1, -1).split(',').map(x => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean) : []
}
const modelOf = head => head.find(l => /^model:/.test(l))?.replace(/^model:\s*/, '').trim() ?? ''
function withSkills(head, skills) {
  const at = head.findIndex(l => /^skills:/.test(l))
  if (!skills.length) return head.filter(l => !/^skills:/.test(l))
  const line = `skills: [${skills.join(', ')}]`
  if (at >= 0) return head.map((l, i) => (i === at ? line : l)) // the line keeps its place
  const model = head.findIndex(l => /^model:/.test(l))
  const out = [...head]
  out.splice(model >= 0 ? model + 1 : out.length, 0, line)
  return out
}
function withModel(head, model) {
  if (!model) return head
  const at = head.findIndex(l => /^model:/.test(l))
  if (at >= 0) return head.map((l, i) => (i === at ? `model: ${model}` : l))
  const desc = head.findIndex(l => /^description:/.test(l))
  const out = [...head]
  out.splice(desc >= 0 ? desc + 1 : out.length, 0, `model: ${model}`)
  return out
}
function writeRetry(file, data) { // on Windows another program may hold a file for a moment
  for (let attempt = 1; ; attempt++) {
    try { fs.writeFileSync(file, data); return } catch (e) {
      if (attempt >= 6 || !['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw e
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150 * attempt)
    }
  }
}

let cfgCache = null
const saveCfg = () => { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(`${CFG_FILE}.tmp`, JSON.stringify(cfgCache, null, 2)); fs.renameSync(`${CFG_FILE}.tmp`, CFG_FILE) }

/** { global, agents, models:{recommended, chosen}, seen }: what the user assigned. `recommended` is what each agent file said when we first saw it. */
function loadCfg() {
  if (!cfgCache) {
    cfgCache = readJson(CFG_FILE, null)
    if (!cfgCache) {
      cfgCache = { global: [], agents: {}, models: { recommended: {}, chosen: {} }, seen: {} }
      // an earlier version kept this in the game-studio plugin's skills.json: carry it over once
      const old = readJson(path.resolve(HERE, '..', '..', 'game-studio', 'skills.json'), null)
      if (old) {
        cfgCache.global = old.global ?? []; cfgCache.agents = old.agents ?? {}
        cfgCache.models = { recommended: old.models?.recommended ?? {}, chosen: old.models?.chosen ?? {} }
        for (const k of [...Object.keys(cfgCache.agents), ...Object.keys(cfgCache.models.recommended)]) cfgCache.seen[k] = true
      }
    }
    cfgCache.global ??= []; cfgCache.agents ??= {}; cfgCache.seen ??= {}
    cfgCache.models ??= {}; cfgCache.models.recommended ??= {}; cfgCache.models.chosen ??= {}
  }
  let dirty = false
  for (const [key, a] of discoverAgents()) { // an agent seen for the first time: its file today is the pack's own choice
    if (!a.editable || cfgCache.seen[key]) continue
    let fm = null
    try { fm = splitFm(fs.readFileSync(a.file, 'utf8')) } catch { /* unreadable: try again later */ }
    if (!fm) continue
    const own = skillsOf(fm.head)
    if (own.length) cfgCache.agents[key] = own
    cfgCache.models.recommended[key] = modelOf(fm.head)
    cfgCache.seen[key] = true
    dirty = true
  }
  if (dirty) saveCfg()
  return cfgCache
}
const skillManifest = () => { const c = loadCfg(); return { global: c.global, agents: c.agents, models: c.models } }

/** Writes each editable agent's `skills:` and `model:` lines from the config. Agents you cannot edit are left alone. */
function applyConfig() {
  const cfg = loadCfg()
  for (const [key, a] of discoverAgents()) {
    if (!a.editable) continue
    let text
    try { text = fs.readFileSync(a.file, 'utf8') } catch { continue }
    const fm = splitFm(text)
    if (!fm) continue
    const want = [...new Set([...(cfg.agents[key] ?? []), ...cfg.global])]
    if (want.length > MAX_SKILLS) throw Object.assign(new Error(`${key}: ${want.length} skills, the limit is ${MAX_SKILLS}`), { code: 'apply' })
    const model = cfg.models.chosen[key] ?? cfg.models.recommended[key]
    const head = withModel(withSkills(fm.head, want), model)
    const next = `---${fm.eol}${head.join(fm.eol)}${fm.eol}---${fm.rest}`
    if (next !== text) writeRetry(a.file, next)
  }
  infoCache.clear()
}

let catalogCache = { t: 0, list: [] }
/** Every skill an agent could load: installed plugins, your folders, personal ones. */
function skillCatalog() {
  if (Date.now() - catalogCache.t < 15_000) return catalogCache.list
  const list = []
  const add = (name, source, file) => {
    const text = (() => { try { return fs.readFileSync(file, 'utf8') } catch { return '' } })()
    if (!text || !SKILL_NAME.test(name)) return
    list.push({ name, source, desc: String(frontmatter(file).description ?? '').slice(0, 220), tokens: Math.round(text.length / 4) })
  }
  const cache = path.join(os.homedir(), '.claude', 'plugins', 'cache')
  for (const market of dirsOf(cache)) {
    for (const plugin of dirsOf(path.join(cache, market))) {
      const ver = dirsOf(path.join(cache, market, plugin)).sort().pop()
      if (!ver) continue
      const skills = path.join(cache, market, plugin, ver, 'skills')
      for (const sk of dirsOf(skills)) add(`${plugin}:${sk}`, plugin, path.join(skills, sk, 'SKILL.md'))
    }
  }
  for (const dir of studio.agentDirs ?? []) for (const sub of ['skills', path.join('.claude', 'skills')]) for (const sk of dirsOf(path.join(dir, sub))) add(sk, path.basename(dir), path.join(dir, sub, sk, 'SKILL.md'))
  for (const dir of [path.join(os.homedir(), '.claude', 'skills'), ...(projectCwd ? [path.join(projectCwd, '.claude', 'skills')] : [])]) for (const sk of dirsOf(dir)) add(sk, 'personal', path.join(dir, sk, 'SKILL.md'))
  const seen = new Set()
  catalogCache = { t: Date.now(), list: list.filter(c => !seen.has(c.name) && seen.add(c.name)).sort((a, b) => a.name.localeCompare(b.name)) }
  return catalogCache.list
}

const agentNames = () => [...discoverAgents().keys()]
const editableAgentNames = () => [...discoverAgents()].filter(([, a]) => a.editable).map(([k]) => k)
const canEditAny = () => editableAgentNames().length > 0

function applyNow(m) {
  try { applyConfig() } catch (e) { return Promise.reject(Object.assign(new Error(String(e.message).slice(-400)), { code: e.code ?? 'apply' })) }
  return Promise.resolve(m)
}

function editSkills({ scope, agent, dept, add, adds, remove, model }) {
  const cfg = loadCfg()
  const m = cfg
  const known = editableAgentNames()
  if (!known.length) throw Object.assign(new Error('No agent folder you can edit.'), { code: 'no-edit' })
  if (scope === 'model') {
    // The pack's pick stays recorded as "recommended"; only what the user picks differently is written as an override.
    if (!known.includes(agent) || !MODEL_SET.has(model ?? '')) throw Object.assign(new Error('Bad model or agent.'), { code: 'bad' })
    if (!model || model === cfg.models.recommended[agent]) delete cfg.models.chosen[agent]
    else cfg.models.chosen[agent] = model
    saveCfg()
    return applyNow(skillManifest())
  }
  let targets // [{ key, list }]
  if (scope === 'global') targets = [{ key: null, list: m.global }]
  else if (scope === 'agent' && known.includes(agent)) targets = [{ key: agent, list: (m.agents[agent] ??= []) }]
  else if (scope === 'dept') {
    // a department is every agent the office puts in that room
    const members = (rooms().find(d => d.id === dept)?.agents ?? []).filter(a => known.includes(a))
    if (!members.length) throw Object.assign(new Error('Unknown department.'), { code: 'bad' })
    targets = members.map(key => ({ key, list: (m.agents[key] ??= []) }))
  } else throw Object.assign(new Error('Unknown agent.'), { code: 'bad' })

  const names = [...(add ? [add] : []), ...(Array.isArray(adds) ? adds : [])].slice(0, 60)
  const catalog = new Set(skillCatalog().map(c => c.name))
  for (const name of names) {
    // only skills that exist: the name ends up in a file's frontmatter
    if (!catalog.has(name)) throw Object.assign(new Error('Unknown skill.'), { code: 'bad' })
    for (const { key, list } of targets) if (!list.includes(name) && !(key && m.global.includes(name))) list.push(name)
  }
  if (remove) for (const { list } of targets) { const at = list.indexOf(remove); if (at >= 0) list.splice(at, 1) }
  for (const { key } of targets) if (key && !m.agents[key].length) delete m.agents[key]
  saveCfg()
  return applyNow(skillManifest())
}

// ---- editing rooms, agents and their role texts --------------------------------------

const COLOR = /^#[0-9a-fA-F]{6}$/
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/
const MODELS_OK = new Set(['opus', 'sonnet', 'haiku', 'inherit'])
const TOOLS_OK = ['Read', 'Glob', 'Grep', 'Write', 'Edit', 'Bash', 'WebSearch', 'WebFetch', 'Task', 'TodoWrite']
const RESERVED = new Set(['lobi', 'diger', 'lead'])
const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const fail = (msg, code = 'bad') => Object.assign(new Error(msg), { code })
const pretty = key => key.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ')

function pair(v, max, what) {
  const en = clean(v?.en, max), tr = clean(v?.tr, max)
  if (!en || !tr) throw fail(`${what}: both English and Turkish are required.`, 'both')
  return { en, tr }
}

/** Puts `key` into room `id` (or into none), taking it out of any room it was in. */
function place(key, id) {
  for (const r of studio.rooms) r.agents = r.agents.filter(a => a !== key)
  if (id) studio.rooms.find(r => r.id === id)?.agents.push(key)
}

async function studioOp(op, p) {
  studio.rooms ??= structuredClone(rooms()) // the first edit freezes the rooms as they look now
  const known = agentNames()
  if (op === 'room.save') {
    const name = pair(p.room?.name, 40, 'Title')
    if (!COLOR.test(String(p.room?.color))) throw fail('Bad color.')
    const agents = (Array.isArray(p.room?.agents) ? p.room.agents : []).filter(a => known.includes(a)).slice(0, 40)
    let room = studio.rooms.find(r => r.id === p.room?.id)
    if (!room) {
      let id = (name.en.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'room').slice(0, 30)
      while (RESERVED.has(id) || studio.rooms.some(r => r.id === id)) id += '-2'
      room = { id, name, color: p.room.color, agents: [] }
      studio.rooms.push(room)
    }
    room.name = name
    room.color = p.room.color.toLowerCase()
    for (const a of agents) place(a, room.id)
    room.agents = agents // the list sent is the room's whole crew
    for (const a of new Set(agents)) for (const other of studio.rooms) if (other.id !== room.id) other.agents = other.agents.filter(x => x !== a)
  } else if (op === 'folders.save') {
    const dirs = (Array.isArray(p.dirs) ? p.dirs : []).map(d => String(d).trim()).filter(Boolean).slice(0, 10)
    for (const d of dirs) {
      let ok = false
      try { ok = path.isAbsolute(d) && fs.statSync(d).isDirectory() } catch { /* not there */ }
      if (!ok) throw fail(`Not a folder: ${d}`, 'folder')
    }
    studio.agentDirs = [...new Set(dirs.map(d => path.resolve(d)))]
    agentCache.t = 0; catalogCache.t = 0
  } else if (op === 'setup.apply') {
    const want = new Set(Array.isArray(p.packs) ? p.packs.map(String) : [])
    studio.rooms = packsToRooms(detectPacks().filter(k => want.has(k.id)))
    studio.setupDone = true
    studio.seenPacks = detectPacks().map(k => k.id)
  } else if (op === 'setup.dismiss') {
    studio.setupDone = studio.setupDone ?? false
    studio.seenPacks = detectPacks().map(k => k.id)
  } else if (op === 'room.delete') {
    if (!studio.rooms.some(r => r.id === p.id)) throw fail('Unknown room.')
    studio.rooms = studio.rooms.filter(r => r.id !== p.id)
  } else if (op === 'role.save') {
    if (!known.includes(p.key)) throw fail('Unknown agent.')
    const role = pair(p.role, 400, 'Role')
    studio.roles.en[p.key] = role.en
    studio.roles.tr[p.key] = role.tr
    if (studio.created.includes(p.key) && discoverAgents().get(p.key)) setDescription(p.key, role.en) // an agent made here: Claude reads this to know when to use it
  } else if (op === 'agent.create') {
    const key = String(p.key ?? '')
    if (!SLUG.test(key) || key.length > 40 || RESERVED.has(key)) throw fail('The name must be lowercase letters, digits and dashes.', 'slug')
    if (known.includes(key)) throw fail('That agent already exists.', 'exists')
    const role = pair(p.role, 400, 'Role')
    const model = MODELS_OK.has(p.model) ? p.model : 'sonnet'
    const tools = TOOLS_OK.filter(t => (Array.isArray(p.tools) ? p.tools : []).includes(t))
    const dir = path.join(os.homedir(), '.claude', 'agents')
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, `${key}.md`)
    const head = ['---', `name: ${key}`, `description: ${JSON.stringify(role.en)}`, ...(tools.length ? [`tools: ${tools.join(', ')}`] : []), `model: ${model}`, '---', '']
    const body = `You are the ${pretty(key)} of an indie game studio.\n\n${role.en}\n\nStay inside your own area. Say what you did and what you did not check, and ask the user before deciding anything outside your role.\n`
    fs.writeFileSync(file, `${head.join('\n')}\n${body}`, { flag: 'wx' })
    studio.created.push(key)
    studio.roles.en[key] = role.en
    studio.roles.tr[key] = role.tr
    if (studio.rooms.some(r => r.id === p.room)) place(key, p.room)
    agentCache.t = 0
    try { applyConfig() } catch { /* the agent exists; shared skills follow on the next edit */ }
  } else throw fail('Unknown operation.')
  saveStudio()
  indexRooms()
  infoCache.clear()
  schedule()
}

function setDescription(key, text) {
  const file = discoverAgents().get(key).file
  const src = fs.readFileSync(file, 'utf8')
  fs.writeFileSync(file, src.replace(/^description:.*$/m, `description: ${JSON.stringify(text)}`))
}

// ---- stream + persistence -------------------------------------------------

const clients = new Map() // response -> the session it watches
let timer = null
let saveTimer = null

const findTranscript = sid => {
  const root = path.join(os.homedir(), '.claude', 'projects')
  for (const d of dirsOf(root)) { const f = path.join(root, d, `${sid}.jsonl`); if (fs.existsSync(f)) return f }
  return ''
}
const sum = t => t.in + t.out + t.cacheWrite + t.cacheRead
const alive = () => Object.entries(state.sessions).filter(([, o]) => !o.ended && Date.now() - o.last < ACTIVE_MS).sort((a, b) => b[1].last - a[1].last)

function snapshot(want) {
  const open = alive().filter(([, o]) => o.opened) // only the sessions /agentarium:open was run in; with none, every live one
  const list = open.length ? open : alive()
  const sid = list.some(([id]) => id === want) ? want : list[0]?.[0] ?? ''
  view(sid)
  const o = sid ? state.sessions[sid] : office({})
  const totals = zero()
  const lead = { ...o.lead, tokens: { ...o.tokens } }
  // Agents outside every room (built-in helpers like Explore) stay in the books but are not drawn.
  const agents = {}
  for (const key of new Set(rooms().flatMap(d => d.agents))) { const a = agentFor(o, key); a.dept = deptOf.get(key) ?? 'diger'; agents[key] = a }
  for (const a of [lead, ...Object.values(o.agents)]) for (const k of Object.keys(totals)) totals[k] += a.tokens[k]
  const sessions = list.map(([id, v]) => ({ id, cwd: v.cwd, last: v.last, title: v.title, tokens: sum(v.tokens), working: [v.lead, ...Object.values(v.agents)].filter(a => a.status === 'working').length }))
  return {
    now: Date.now(), day: state.day, roster: { ...roster, departments: rooms() }, roles: studio.roles, agentFiles: agentNames(), folders: studio.agentDirs ?? [], canEditStudio: true,
    setup: { packs: detectPacks().map(k => ({ id: k.id, name: k.name, count: k.agents.length })), news: detectPacks().filter(k => !(studio.seenPacks ?? []).includes(k.id)).map(k => k.id) },
    // shortcut: window is 200k unless the model name says 1m or usage already passed 200k; read the real size from the model when Claude Code exposes it
    ctx: { used: o.ctx ?? 0, max: (o.ctx ?? 0) > 200_000 || /1m/i.test(o.model) ? 1_000_000 : 200_000 },
    lead, sessions, session: sid, focus: state.focus ?? '', focusAt: state.focusAt ?? 0, agents, feed: o.feed, totals, cwd: o.cwd,
  }
}

function schedule() {
  if (!timer) timer = setTimeout(() => {
    timer = null
    for (const [c, sid] of clients) c.write(`data: ${JSON.stringify(snapshot(sid))}\n\n`)
  }, 120)
  if (!saveTimer) saveTimer = setTimeout(() => {
    saveTimer = null
    try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(STATE_FILE, JSON.stringify(state)) } catch { /* disk full etc.: the live view still works */ }
  }, 1500)
}

// ---- http ------------------------------------------------------------------

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' }
const HOST_OK = new RegExp(`^(127\\.0\\.0\\.1|localhost):${PORT}$`)

const server = http.createServer((req, res) => {
  // Host check: a web page on another site cannot reach this through DNS rebinding.
  if (!HOST_OK.test(req.headers.host ?? '')) { res.writeHead(403).end('forbidden'); return }
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`)

  if (req.method === 'POST' && url.pathname === '/event') {
    if (req.headers.origin) { res.writeHead(403).end(); return }
    let body = ''
    req.on('data', c => { body += c; if (body.length > 256_000) req.destroy() })
    req.on('end', () => {
      try { if (apply(JSON.parse(body))) schedule(); res.writeHead(204).end() }
      catch { res.writeHead(400).end() }
    })
    return
  }
  // Character packs live on the user's machine, outside the plugin: ~/.claude/agentarium/skins/*.js
  if (url.pathname === '/api/skins') {
    const files = fs.existsSync(SKINS_DIR) ? fs.readdirSync(SKINS_DIR).filter(f => /^[\w.-]+\.js$/.test(f)) : []
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(files))
    return
  }
  if (url.pathname.startsWith('/skins/') && /^\/skins\/[\w.-]+\.js$/.test(url.pathname)) {
    fs.readFile(path.join(SKINS_DIR, url.pathname.slice(7)), (err, data) => {
      if (err) { res.writeHead(404).end('not found'); return }
      res.writeHead(200, { 'content-type': TYPES['.js'], 'cache-control': 'no-cache' }).end(data)
    })
    return
  }
  if (url.pathname === '/api/ping') { res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}'); return }
  const asked = url.searchParams.get('s') ?? ''
  if (url.pathname === '/api/state') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(snapshot(asked))); return }
  if (url.pathname === '/api/stream') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' })
    res.write(`data: ${JSON.stringify(snapshot(asked))}\n\n`)
    clients.set(res, asked)
    req.on('close', () => clients.delete(res))
    return
  }
  if (url.pathname.startsWith('/api/agent/')) {
    const type = decodeURIComponent(url.pathname.slice('/api/agent/'.length))
    view(asked)
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(agentInfo(/^[a-z0-9-]{1,60}$/.test(type) ? type : 'lead', asked)))
    return
  }
  if (url.pathname === '/api/studio' && req.method === 'POST') {
    const origin = req.headers.origin ?? ''
    if (!/^application\/json/.test(req.headers['content-type'] ?? '') || !new RegExp(`^http://(127\\.0\\.0\\.1|localhost):${PORT}$`).test(origin)) { res.writeHead(403).end(); return }
    let body = ''
    req.on('data', c => { body += c; if (body.length > 20_000) req.destroy() })
    req.on('end', async () => {
      try {
        const { op, session, ...rest } = JSON.parse(body)
        view(String(session ?? ''))
        await studioOp(String(op), rest)
        res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}')
      } catch (e) {
        res.writeHead(409, { 'content-type': 'application/json' }).end(JSON.stringify({ error: e.message, code: e.code ?? 'bad' }))
      }
    })
    return
  }
  if (url.pathname === '/api/skills' && req.method === 'GET') {
    view(asked)
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ canEdit: canEditAny(), catalog: skillCatalog(), manifest: skillManifest() }))
    return
  }
  if (url.pathname === '/api/skills' && req.method === 'POST') {
    const origin = req.headers.origin ?? ''
    if (!/^application\/json/.test(req.headers['content-type'] ?? '') || !new RegExp(`^http://(127\\.0\\.0\\.1|localhost):${PORT}$`).test(origin)) { res.writeHead(403).end(); return }
    let body = ''
    req.on('data', c => { body += c; if (body.length > 12_000) req.destroy() })
    req.on('end', async () => {
      try {
        const { scope, agent, dept, add, adds, remove, model, session } = JSON.parse(body)
        view(String(session ?? ''))
        const ok = v => v === undefined || (typeof v === 'string' && SKILL_NAME.test(v))
        const okId = v => v === undefined || (typeof v === 'string' && /^[a-z0-9-]{1,60}$/.test(v))
        if (!ok(add) || !ok(remove) || !okId(agent) || !okId(dept) || (adds !== undefined && !(Array.isArray(adds) && adds.every(ok)))) { res.writeHead(400).end(JSON.stringify({ code: 'bad' })); return }
        const m = await editSkills({ scope, agent, dept, add, adds, remove, model })
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ manifest: m }))
      } catch (e) {
        res.writeHead(409, { 'content-type': 'application/json' }).end(JSON.stringify({ error: e.message, code: e.code }))
      }
    })
    return
  }
  const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1))
  const file = path.resolve(WEB, rel)
  if (!file.startsWith(WEB + path.sep)) { res.writeHead(403).end(); return }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end('not found'); return }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(data)
  })
})

server.on('error', e => {
  if (e.code === 'EADDRINUSE') process.exit(0) // another office already serves this port
  throw e
})
server.listen(PORT, '127.0.0.1', () => console.log(`Agentarium: http://127.0.0.1:${PORT}`))
