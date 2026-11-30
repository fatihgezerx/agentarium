// Agentarium server: local only (127.0.0.1), no dependencies.
// Receives Claude Code hook events at POST /event, serves the 3D office and a live state stream.
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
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
let projectCwd = '' // the followed session's folder: its own agents (.claude/agents) join the office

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

function freshState() {
  const agents = {}
  for (const d of rooms()) for (const a of d.agents) agents[a] = freshAgent(a)
  return { day: today(), lead: { ...freshAgent('lead'), dept: 'lobi' }, agents, feed: [], runs: [], cwd: '', model: '', bound: '', sessions: {}, officeRuns: { tokens: zero() } }
}

let state = freshState()
try {
  const saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
  if (saved.day === today()) state = { ...state, ...saved, agents: { ...state.agents, ...saved.agents } }
  // A restart cannot know who still works: show everyone resting until events say otherwise.
  for (const a of [state.lead, ...Object.values(state.agents)]) { a.status = 'idle'; a.running = 0 }
  for (const r of state.runs ?? []) if (r.status === 'running') { r.status = 'error'; r.text = ''; r.code = 'restarted' }
} catch { /* first run */ }
state.sessions ??= {}; state.officeRuns ??= { tokens: zero() }; state.bound ??= ''
projectCwd = state.cwd || ''

const pending = [] // Agent tool calls waiting for their SubagentStart: { type, task }
const instances = new Map() // agent_id -> type
const offsets = new Map() // transcript path -> { pos, seen:Set }

function rollDay() {
  if (state.day !== today()) { const bound = state.bound; state = freshState(); state.bound = bound } // the followed session carries over midnight
}

function agentFor(type) {
  const key = base(type)
  return (state.agents[key] ??= freshAgent(key))
}

function feed(text, who) {
  state.feed.unshift({ t: Date.now(), who, text })
  state.feed.length = Math.min(state.feed.length, FEED_MAX)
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

/**
 * Hooks fire in every Claude session on this machine. The office follows one of them (the CEO) and the
 * tasks it started itself; every other session only keeps its own tally, so it can be picked later.
 */
function apply(e) {
  rollDay()
  const ev = e.hook_event_name
  const sid = String(e.session_id ?? '')
  if (ev === 'OfficeBind') { if (sid) state.bound = sid; return true }
  const run = e.office_run ? String(e.office_run) : '' // set by the office for `claude -p` runs it started
  const own = sid && !run ? (state.sessions[sid] ??= { cwd: '', last: 0, tokens: zero() }) : null
  if (own) {
    if (e.cwd) own.cwd = String(e.cwd)
    own.last = Date.now()
    if (!state.bound && (ev === 'UserPromptSubmit' || ev === 'SessionStart')) state.bound = sid
  }
  const ledger = run ? state.officeRuns : own
  if (ledger && e.transcript_path && ev !== 'SubagentStop' && ev !== 'SessionStart') (ev === 'Stop' || ev === 'SessionEnd' ? ingest : ingestSoon)(e.transcript_path, ledger)
  if (ev === 'SessionEnd' && sid === state.bound) state.bound = '' // the next session to speak takes over
  if (!run && sid !== state.bound) return !!own // someone else's session: tallied above, not drawn

  if (typeof e.cwd === 'string' && e.cwd) { if (e.cwd !== state.cwd) agentCache.t = 0; state.cwd = e.cwd; projectCwd = e.cwd }
  if (typeof e.model === 'string' && e.model) state.model = e.model
  const sub = e.agent_type ? agentFor(e.agent_type) : null
  switch (ev) {
    case 'SessionStart':
      rest(state.lead)
      feed('Oturum başladı', 'lead')
      break
    case 'UserPromptSubmit':
      work(state.lead, 'istek')
      feed('Yeni istek', 'lead')
      break
    case 'PreToolUse': {
      const tool = e.tool_name
      const label = `${tool} ${targetOf(e.tool_input)}`.trim()
      if ((tool === 'Task' || tool === 'Agent') && e.tool_input?.subagent_type) {
        pending.push({ type: base(e.tool_input.subagent_type), task: short(e.tool_input.description) })
        if (pending.length > 50) pending.shift()
      }
      if (sub) work(sub, label)
      else work(state.lead, label)
      break
    }
    case 'SubagentStart': {
      const type = base(e.agent_type)
      instances.set(e.agent_id, type)
      const a = agentFor(type)
      const at = pending.findIndex(p => p.type === type)
      const task = at >= 0 ? pending.splice(at, 1)[0].task : ''
      a.running++
      a.runs++
      a.task = task
      work(a, 'başladı')
      feed(task ? `Göreve başladı: ${task}` : 'Göreve başladı', type)
      break
    }
    case 'SubagentStop': {
      const type = instances.get(e.agent_id) ?? base(e.agent_type)
      instances.delete(e.agent_id)
      const a = agentFor(type)
      a.running = Math.max(0, a.running - 1)
      ingest(e.agent_transcript_path, a)
      if (a.running === 0) rest(a)
      feed('Görevi bitirdi', type)
      break
    }
    case 'Stop':
    case 'SessionEnd':
      rest(state.lead)
      if (ev === 'Stop') feed('Yanıt verdi', 'lead')
      break
    default:
      return false
  }
  return true
}

// Something that never reported back (crash, closed window) must not work forever.
setInterval(() => {
  let changed = false
  for (const a of [state.lead, ...Object.values(state.agents)]) {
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
function agentInfo(type) {
  if (infoCache.has(type)) return infoCache.get(type)
  let info
  if (type === 'lead') {
    info = { type, model: state.model || 'session model', tools: [], skills: [], description: 'The main Claude Code session: the one you talk to. It plans and hands work to the specialists.' }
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

// ---- tasks: a headless `claude -p` run in the project folder ---------------------

const MAX_RUNS = 3
let runCounter = Math.max(0, ...state.runs.map(r => r.id))

const MODELS = new Set(['', 'opus', 'sonnet', 'haiku'])
const EFFORTS = new Set(['', 'low', 'medium', 'high', 'xhigh', 'max'])
const PERMS = new Set(['', 'plan', 'auto', 'acceptEdits', 'bypassPermissions']) // headless runs cannot ask, so manual and dontAsk are left out

function startRun(agent, text, model = '', effort = '', permission = '') {
  if (!state.cwd) throw Object.assign(new Error('No project folder known yet.'), { code: 'no-cwd' })
  if (state.runs.filter(r => r.status === 'running').length >= MAX_RUNS) throw Object.assign(new Error('Too many tasks running.'), { code: 'too-many' })
  const key = base(agent)
  const prompt = key === 'lead'
    ? text
    : `Use the ${discoverAgents().get(key)?.plugin ? `${discoverAgents().get(key).plugin}:` : ''}${key} subagent to do the following task. Reply with a short summary of what was done.\n\n${text}`
  const quote = v => (process.platform === 'win32' ? JSON.stringify(v) : v)
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', PERMS.has(permission) && permission ? permission : roster.run?.permissionMode ?? 'acceptEdits']
  const pluginDir = discoverAgents().get(key)?.pluginDir
  if (pluginDir) args.push('--plugin-dir', quote(pluginDir)) // a plugin folder that is not installed still has to be loaded for the run
  if (MODELS.has(model) && model) args.push('--model', model) // allow-listed: these reach a command line
  if (EFFORTS.has(effort) && effort) args.push('--effort', effort)
  const env = { ...process.env }
  // The child is its own session: drop the variables that tie it to the one that started this server, keep the auth ones.
  for (const k of ['CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_PID']) delete env[k]
  const run = { id: ++runCounter, agent: key, task: short(text), status: 'running', text: '', t0: Date.now(), t1: 0 }
  state.runs.unshift(run)
  state.runs.length = Math.min(state.runs.length, 30)
  feed(`Task: ${run.task}`, key)
  // The prompt goes in on stdin, never into a command line.
  env.STUDIO_OFFICE_RUN = String(run.id)
  const child = spawn('claude', args, { cwd: state.cwd, env, shell: process.platform === 'win32', windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
  let buf = '', err = ''
  const finish = (status, out) => {
    if (run.status !== 'running') return
    const isAuth = /authenticat|oauth|log ?in/i.test(String(out))
    run.status = status; run.text = isAuth ? '' : String(out ?? '').slice(0, 4000); if (isAuth) run.code = 'auth'; run.t1 = Date.now(); schedule() }
  child.stdout.on('data', c => {
    buf += c
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1)
      try {
        const o = JSON.parse(line)
        if (o.type === 'result') finish(o.is_error ? 'error' : 'done', o.result)
      } catch { /* not a json line */ }
    }
  })
  child.stderr.on('data', c => { err = (err + c).slice(-600) })
  child.on('error', e => finish('error', `Could not start claude: ${e.message}`))
  child.on('close', code => finish(code === 0 ? 'done' : 'error', err || `claude exited with code ${code}`))
  child.stdin.on('error', () => {})
  child.stdin.end(prompt)
  schedule()
  return run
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

const clients = new Set()
let timer = null
let saveTimer = null

function snapshot() {
  const totals = zero()
  const lead = { ...state.lead, tokens: zero() }
  for (const src of [state.sessions[state.bound]?.tokens, state.officeRuns.tokens]) for (const k of Object.keys(lead.tokens)) lead.tokens[k] += src?.[k] ?? 0
  for (const a of [lead, ...Object.values(state.agents)]) for (const k of Object.keys(totals)) totals[k] += a.tokens[k]
  const sessions = Object.entries(state.sessions).map(([id, v]) => ({ id, cwd: v.cwd, last: v.last, tokens: v.tokens.in + v.tokens.out + v.tokens.cacheWrite + v.tokens.cacheRead })).sort((x, y) => y.last - x.last)
  // Agents outside every room (built-in helpers like Explore) stay in the books but are not drawn.
  const agents = {}
  for (const key of new Set(rooms().flatMap(d => d.agents))) { const a = agentFor(key); a.dept = deptOf.get(key) ?? 'diger'; agents[key] = a }
  return {
    now: Date.now(), day: state.day, roster: { ...roster, departments: rooms() }, roles: studio.roles, agentFiles: agentNames(), folders: studio.agentDirs ?? [], canEditStudio: true,
    setup: { packs: detectPacks().map(k => ({ id: k.id, name: k.name, count: k.agents.length })), news: detectPacks().filter(k => !(studio.seenPacks ?? []).includes(k.id)).map(k => k.id) },
    lead, sessions, bound: state.bound, agents, feed: state.feed, totals, runs: state.runs, cwd: state.cwd, canRun: !!state.cwd,
  }
}

function schedule() {
  if (!timer) timer = setTimeout(() => {
    timer = null
    const data = `data: ${JSON.stringify(snapshot())}\n\n`
    for (const c of clients) c.write(data)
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
  if (url.pathname === '/api/state') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(snapshot())); return }
  if (url.pathname === '/api/stream') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' })
    res.write(`data: ${JSON.stringify(snapshot())}\n\n`)
    clients.add(res)
    req.on('close', () => clients.delete(res))
    return
  }
  if (url.pathname.startsWith('/api/agent/')) {
    const type = decodeURIComponent(url.pathname.slice('/api/agent/'.length))
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(agentInfo(/^[a-z0-9-]{1,60}$/.test(type) ? type : 'lead')))
    return
  }
  if (url.pathname === '/api/studio' && req.method === 'POST') {
    const origin = req.headers.origin ?? ''
    if (!/^application\/json/.test(req.headers['content-type'] ?? '') || !new RegExp(`^http://(127\\.0\\.0\\.1|localhost):${PORT}$`).test(origin)) { res.writeHead(403).end(); return }
    let body = ''
    req.on('data', c => { body += c; if (body.length > 20_000) req.destroy() })
    req.on('end', async () => {
      try {
        const { op, ...rest } = JSON.parse(body)
        await studioOp(String(op), rest)
        res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}')
      } catch (e) {
        res.writeHead(409, { 'content-type': 'application/json' }).end(JSON.stringify({ error: e.message, code: e.code ?? 'bad' }))
      }
    })
    return
  }
  if (url.pathname === '/api/bind' && req.method === 'POST') {
    const origin = req.headers.origin ?? ''
    if (!/^application\/json/.test(req.headers['content-type'] ?? '') || !new RegExp(`^http://(127\\.0\\.0\\.1|localhost):${PORT}$`).test(origin)) { res.writeHead(403).end(); return }
    let body = ''
    req.on('data', c => { body += c; if (body.length > 2_000) req.destroy() })
    req.on('end', () => {
      try {
        const { session } = JSON.parse(body)
        if (typeof session !== 'string' || !state.sessions[session]) { res.writeHead(400).end(); return }
        state.bound = session
        schedule()
        res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}')
      } catch { res.writeHead(400).end() }
    })
    return
  }
  if (url.pathname === '/api/skills' && req.method === 'GET') {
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
        const { scope, agent, dept, add, adds, remove, model } = JSON.parse(body)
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
  if (req.method === 'POST' && url.pathname === '/api/task') {
    // Only the office page itself may start work: JSON content type forces a CORS preflight for other sites,
    // and the Origin must be this server.
    const origin = req.headers.origin ?? ''
    if (!/^application\/json/.test(req.headers['content-type'] ?? '') || !new RegExp(`^http://(127\\.0\\.0\\.1|localhost):${PORT}$`).test(origin)) { res.writeHead(403).end(); return }
    let body = ''
    req.on('data', c => { body += c; if (body.length > 20_000) req.destroy() })
    req.on('end', () => {
      try {
        const { agent, text, model = '', effort = '', permission = '' } = JSON.parse(body)
        const t = String(text ?? '').trim()
        if (!t || t.length > 4000 || !/^[a-z0-9-]{1,60}$/.test(String(agent))) { res.writeHead(400).end(JSON.stringify({ error: 'Empty or too long.' })); return }
        const run = startRun(agent, t, MODELS.has(model) ? model : '', EFFORTS.has(effort) ? effort : '', PERMS.has(permission) ? permission : '')
        res.writeHead(202, { 'content-type': 'application/json' }).end(JSON.stringify({ id: run.id }))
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
