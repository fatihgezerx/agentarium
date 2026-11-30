import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { layout, buildWorld, prettyName } from './scene.js'
import { buildSea } from './sea.js'
import { skins, skinList } from './people.js'
import { t, getLang, setLang, locale, applyStatic, roleText, skillText, toolText } from './i18n.js'
import { TR_ROLES } from './i18n-tr.js'

const $ = id => document.getElementById(id)
const canvas = $('stage')
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.05
renderer.setPixelRatio(Math.min(2, devicePixelRatio))
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFSoftShadowMap
renderer.shadowMap.autoUpdate = false // refreshed every third frame: the shadow pass is the costly part
let frameNo = 0

const scene = new THREE.Scene()
scene.add(new THREE.HemisphereLight('#d6f4ff', '#9fc7b0', 1.25))
const sun = new THREE.DirectionalLight('#fff4dc', 2.0)
sun.position.set(22, 34, 16)
sun.castShadow = true
sun.shadow.mapSize.set(2048, 2048)
Object.assign(sun.shadow.camera, { left: -48, right: 48, top: 48, bottom: -48, near: 1, far: 110 })
sun.shadow.bias = -0.0004
sun.shadow.normalBias = 0.03
scene.add(sun)

const camera = new THREE.PerspectiveCamera(34, 1, 0.5, 500)
const controls = new OrbitControls(camera, canvas)
controls.enableDamping = true
controls.maxPolarAngle = 1.32
controls.minDistance = 4
controls.maxDistance = 130
controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }

let snap = null
let world = null
let sea = null
let builtKeys = ''
let selected = null
const focus = { target: null, pos: null, until: 0 }
// Touching the camera ends any fly-to at once: a fly-to that never quite arrives kept pulling the view back.
controls.addEventListener('start', () => { focus.target = focus.pos = null })
const flyCamera = (target, pos) => { focus.target = target; focus.pos = pos; focus.until = performance.now() + 1800 }
const home = { target: null, pos: null }
const tags = new Map()
const rows = new Map()
const infoCache = new Map()

// ---- format ----------------------------------------------------------------

const fmt = n => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n)))
const total = t => t.in + t.out + t.cacheWrite + t.cacheRead
const usd = n => `~$${n.toFixed(n < 1 ? 3 : 2)}`
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

const agentOf = key => (key === 'lead' ? snap.lead : snap.agents[key])
const nameOf = key => (key === 'lead' ? snap.roster.lead.name : prettyName(key))
const roomLabel = (id, d) => (id === 'lobi' ? t().rooms.lobi : d?.name?.[getLang()] ?? d?.name?.en ?? '')
const deptName = id => roomLabel(id, snap.roster.departments.find(d => d.id === id))
const deptColor = id => snap.roster.departments.find(d => d.id === id)?.color ?? '#f97316'
/** An agent's role in one language: what the user wrote, else our table, else the agent file. */
const roleIn = (lang, key, fb) => snap.roles?.[lang]?.[key] ?? (lang === 'tr' ? TR_ROLES[key] : undefined) ?? fb
const modelLabel = m => ({ opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku', inherit: t().modelInherit, 'session model': t().modelInherit }[m] ?? m)
const errText = (code, fallback) => ({ auth: t().authErr, 'no-cwd': t().noCwd, 'too-many': t().tooMany, restarted: t().restarted }[code]
  ?? (/authenticat|oauth/i.test(fallback ?? '') ? t().authErr : fallback)) // runs saved before error codes existed

// ---- characters: any packs in ~/.claude/agentarium/skins ---------------------

async function loadSkinPack() {
  const files = await fetch('/api/skins').then(r => r.json()).catch(() => [])
  for (const f of files) await import(`/skins/${f}`).catch(e => console.warn('character pack', f, e))
}
const skinPrefs = () => { try { return JSON.parse(saved('agentarium.skins') || '{}') } catch { return {} } }
const setSkinPrefs = p => store('agentarium.skins', JSON.stringify(p))
const autoSkin = key => skinList().find(s => s.defaultFor === (key === 'lead' ? 'ceo' : 'agent'))?.id ?? ''
const skinFor = key => {
  const p = skinPrefs()
  const id = p.agents?.[key] ?? (key === 'lead' ? p.ceo : p.all)
  return skins.has(id) ? id : autoSkin(key)
}
const skinName = s => s.name[getLang()] ?? s.name.en
const skinOptions = cur => `<option value="">${esc(t().skinAuto)}</option>` + skinList().map(s => `<option value="${esc(s.id)}"${s.id === cur ? ' selected' : ''}>${esc(skinName(s))}</option>`).join('')
function renderSkinSelects() {
  const p = skinPrefs()
  $('skin-ceo').innerHTML = skinOptions(p.ceo)
  $('skin-all').innerHTML = skinOptions(p.all)
}
$('skin-ceo').onchange = e => { setSkinPrefs({ ...skinPrefs(), ceo: e.target.value || undefined, agents: { ...skinPrefs().agents, lead: undefined } }); ensureWorld(); refreshLook() }
$('skin-all').onchange = e => { // one choice for everybody: single picks are cleared, the CEO keeps their own
  const lead = skinPrefs().agents?.lead
  setSkinPrefs({ ...skinPrefs(), all: e.target.value || undefined, agents: lead ? { lead } : undefined })
  ensureWorld(); refreshLook()
}
function refreshLook() { if ($('d-skin') && selected) $('d-skin').innerHTML = skinOptions(skinPrefs().agents?.[selected] ?? '') }

// ---- world -----------------------------------------------------------------

function ensureWorld() {
  const keys = JSON.stringify([snap.roster.departments.map(d => [d.id, d.color, d.name, d.agents]), skinPrefs(), skinList().map(s => s.id)]) // rooms, titles, colours, crews and characters
  if (world && keys === builtKeys) return
  builtKeys = keys
  const first = !world
  world?.dispose()
  sea?.dispose()
  tags.forEach(t => t.remove()); tags.clear()
  rows.forEach(r => r.remove()); rows.clear()
  const lay = layout(snap.roster.departments, roomLabel)
  world = buildWorld(scene, lay, skinFor)
  sea = buildSea(scene, lay.size)
  for (const key of Object.keys(world.people)) {
    const el = document.createElement('div')
    el.className = 'tag'
    $('tags').append(el)
    tags.set(key, el)
  }
  buildList()
  if (first) fitCamera(lay) // later rebuilds (a new agent type shows up) must not move the camera you placed
}

function fitCamera(lay) {
  const r = Math.hypot(lay.size.w, lay.size.d) / 2
  const dist = r * 2.75 // far enough to see the whole tank
  controls.target.set(0, 0, 0)
  camera.position.set(dist * 0.55, dist * 0.78, dist * 0.7)
  controls.update()
  home.target = controls.target.clone()
  home.pos = camera.position.clone()
}

/** Back to the overview of the whole office. */
function goHome() {
  if (!home.pos) return
  flyCamera(home.target.clone(), home.pos.clone())
}

// ---- list ------------------------------------------------------------------

function buildList() {
  const host = $('list')
  host.textContent = ''
  const groups = new Map()
  for (const p of Object.values(world.people)) {
    const id = p.seat.room.id
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id).push(p.key)
  }
  for (const id of ['lobi', ...snap.roster.departments.map(d => d.id)]) {
    const keys = groups.get(id)
    if (!keys) continue
    const h = document.createElement('div')
    h.className = 'dept'
    h.style.color = deptColor(id)
    h.textContent = deptName(id)
    host.append(h)
    for (const key of keys) {
      const row = document.createElement('div')
      row.className = 'row'
      row.innerHTML = '<i></i><span></span><em></em>'
      row.querySelector('span').textContent = nameOf(key)
      row.onclick = () => select(key, true)
      host.append(row)
      rows.set(key, row)
    }
  }
}

// ---- selection: camera in front of the dog, caption, detail card ---------------

function showMeme(key) {
  const a = agentOf(key)
  const c = t().captions
  const pool = key === 'lead' ? c.lead : a.status === 'working' ? c.work : c.idle
  const el = $('meme')
  el.textContent = pool[Math.floor(Math.random() * pool.length)]
  el.hidden = false
  el.classList.remove('show')
  void el.offsetWidth // restart the animation
  el.classList.add('show')
}

let view = 'list'
function setView(next) {
  if (next !== view) closePicker() // a picker belongs to the view that opened it
  view = next
  $('side').dataset.view = next
}

function select(key, flyTo) {
  const changed = key !== selected
  if (changed) closePicker() // the skill picker belongs to one agent
  selected = key
  setView(key ? 'detail' : 'list')
  if (!key) { $('meme').hidden = true; focus.target = focus.pos = null; return }
  if (flyTo) {
    const p = world.people[key]
    // The dog faces (sin .55, cos .55): stand in front of it, a little above, and look at its face.
    const f = new THREE.Vector3(Math.sin(0.55), 0, Math.cos(0.55))
    const face = new THREE.Vector3(p.seat.x, 1.15, p.seat.z - 0.62)
    flyCamera(face, face.clone().addScaledVector(f, 5.6).add(new THREE.Vector3(0, 1.5, 0)))
  }
  if (changed || flyTo) showMeme(key)
  if (changed) buildDetail(key)
}

function info(key) {
  if (!infoCache.has(key) || key === 'lead') {
    infoCache.set(key, fetch(`/api/agent/${encodeURIComponent(key)}`).then(r => r.json()).catch(() => ({ skills: [], tools: [], model: '?', description: '' })))
  }
  return infoCache.get(key)
}

function buildDetail(key) {
  const a = agentOf(key)
  const color = key === 'lead' ? '#f97316' : deptColor(a.dept)
  const initials = nameOf(key).split(' ').map(w => w[0]).slice(0, 2).join('')
  $('detail').innerHTML = `
    <div class="d-head"><button class="back" id="d-back" title="${esc(t().back)}">←</button>
      <div class="avatar" style="background:${color}">${esc(initials)}</div>
      <div><small>${esc(key === 'lead' ? t().leadTitle : deptName(a.dept))}</small><h2>${esc(nameOf(key))}</h2></div></div>
    <div class="card"><small>${esc(t().today)}</small><div class="big"><b id="d-tok">0</b> <span>${esc(t().token)}</span></div>
      <div class="mut" id="d-break"></div></div>
    <span class="status" id="d-status"></span>
    <dl><dt>${esc(t().role)}</dt><dd id="d-desc">…</dd><dt>${esc(t().model)}</dt><dd id="d-model">…</dd><dt>${esc(t().skinLook)}</dt><dd><select id="d-skin" class="inp"></select></dd></dl>
    <h4>${esc(t().skills)}</h4><div class="chips" id="d-skills"><span class="mut">…</span></div><div id="d-skillnote"></div>
    <h4>${esc(t().tools)}</h4><div class="chips" id="d-tools"></div>
    <h4>${esc(t().giveTask)}</h4>
    <form id="d-form"><textarea id="d-text" rows="2" maxlength="4000" placeholder="${esc(t().taskPh(nameOf(key)))}"></textarea><button class="go" id="d-go">${esc(t().send)}</button></form>
    <div class="err" id="d-err"></div>
    <h4>${esc(t().recent)}</h4><div id="d-runs"></div>`
  $('d-skin').innerHTML = skinOptions(skinPrefs().agents?.[key] ?? '')
  $('d-skin').onchange = e => {
    const p = skinPrefs()
    const agents = { ...p.agents, [key]: e.target.value || undefined }
    setSkinPrefs({ ...p, agents })
    ensureWorld()
  }
  $('d-back').onclick = () => { select(null); goHome() }
  $('d-form').onsubmit = async e => {
    e.preventDefault()
    const text = $('d-text').value.trim()
    if (!text) return
    $('d-err').textContent = ''
    $('d-go').disabled = true
    const ok = await sendTask(key, text, msg => { $('d-err').textContent = msg })
    $('d-go').disabled = false
    if (ok) $('d-text').value = ''
  }
  info(key).then(i => {
    if (selected !== key) return
    renderRole(key, i)
    renderModel(key, i)
    renderSkills(key, i)
    $('d-tools').innerHTML = i.tools.length ? i.tools.map(tool => `<span class="chip" data-name="${esc(tool)}" data-tip="${esc(toolText(tool))}">${esc(tool)}</span>`).join('') : '<span class="mut">—</span>'
  })
  updateDetail()
}

// ---- skills: add, remove, pick -------------------------------------------------------------------

let skillData = null
async function loadSkills(force) {
  if (!skillData || force) skillData = await fetch('/api/skills').then(r => r.json()).catch(() => ({ canEdit: false, catalog: [], manifest: { global: [], agents: {} } }))
  return skillData
}

async function editSkill(body) {
  const r = await fetch('/api/skills', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(errText(j.code, j.error) || t().skillErr)
  skillData.manifest = j.manifest
}

function chipHtml(name, desc, kind) {
  const rm = kind === 'own' ? `<button class="x" data-rm="${esc(name)}" title="${esc(t().removeSkill)}">×</button>` : ''
  const badge = kind === 'global' ? `<i>${esc(t().allBadge)}</i>` : ''
  return `<span class="chip${kind === 'global' ? ' global' : ''}" data-name="${esc(name)}" data-tip="${esc(skillText(name, desc))}">${esc(name)}${badge}${rm}</span>`
}

async function renderSkills(key, i) {
  const data = await loadSkills()
  const host = $('d-skills')
  if (selected !== key || !host) return
  const chips = i.skills.map(s => chipHtml(s.name, s.desc, s.isGlobal ? 'global' : 'own'))
  const add = data.canEdit && i.editable && key !== 'lead' ? `<button class="chip add" id="d-addskill">+ ${esc(t().addSkill)}</button>` : ''
  host.innerHTML = chips.length || add ? chips.join('') + add : `<span class="mut">${esc(t().noSkills)}</span>`
  if (!chips.length && add) host.insertAdjacentHTML('afterbegin', `<span class="mut">${esc(t().noSkills)}</span>`)
  if (key !== 'lead' && !i.editable) $('d-skillnote').textContent = t().readOnlyAgent
}

function renderSessions() {
  const sel = $('session-sel')
  if (!snap || !sel || document.activeElement === sel) return
  const folder = c => (c ? c.split(/[\\/]/).filter(Boolean).pop() : '?')
  const time = ms => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
  sel.innerHTML = snap.sessions.map(x => `<option value="${esc(x.id)}">${esc(folder(x.cwd))} · ${time(x.last)} · ${fmt(x.tokens)}</option>`).join('')
  sel.value = snap.bound
}
$('session-sel').onchange = async e => {
  await fetch('/api/bind', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session: e.target.value }) })
}

function renderSettingsSkills() {
  renderSkinSelects()
  renderFolders()
  renderPacks()
  renderSessions()
  renderGlobalSkills()
  renderDeptSkills()
  renderRoomList()
}

function renderGlobalSkills() {
  const host = $('g-skills')
  if (!skillData) return
  const names = skillData.manifest.global ?? []
  const meta = n => skillData.catalog.find(c => c.name === n)?.desc ?? ''
  host.innerHTML = names.map(n => chipHtml(n, meta(n), 'own')).join('') + (skillData.canEdit ? `<button class="chip add" id="g-add">+ ${esc(t().addSkill)}</button>` : '')
}

function renderDeptSkills() {
  const host = $('dept-skills')
  if (!skillData || !snap) return
  const m = skillData.manifest
  const meta = n => skillData.catalog.find(c => c.name === n)?.desc ?? ''
  host.innerHTML = snap.roster.departments.map(d => {
    const lists = d.agents.map(a => m.agents[a] ?? [])
    const shared = lists.length ? lists.reduce((x, y) => x.filter(n => y.includes(n))) : []
    const chips = shared.filter(n => !(m.global ?? []).includes(n)).map(n => chipHtml(n, meta(n), 'own')).join('')
    return `<div class="drow" data-dept-row="${esc(d.id)}"><b style="color:${esc(d.color)}">${esc(deptName(d.id))}</b><div class="chips">${chips}${skillData.canEdit ? `<button class="chip add" data-dept-add="${esc(d.id)}">+</button>` : ''}</div></div>`
  }).join('')
}

const picker = $('picker')
let picked = null // { ctx, targets, target, source }

function targetsFor(ctx) {
  const out = []
  if (ctx.agent) out.push({ label: t().targetAgent(nameOf(ctx.agent)), body: { scope: 'agent', agent: ctx.agent } })
  const dept = ctx.dept ?? (ctx.agent ? snap.agents[ctx.agent]?.dept : null)
  if (dept && snap.roster.departments.some(d => d.id === dept)) out.push({ label: t().targetDept(deptName(dept)), body: { scope: 'dept', dept } })
  out.push({ label: t().targetAll, body: { scope: 'global' } })
  return out
}

/** Skills a target already has: nothing to offer twice. */
function haveFor(body) {
  const m = skillData.manifest
  const mine = body.scope === 'agent' ? m.agents[body.agent] ?? []
    : body.scope === 'dept' ? (snap.roster.departments.find(d => d.id === body.dept)?.agents ?? []).map(a => m.agents[a] ?? []).reduce((x, y) => x.filter(n => y.includes(n)))
    : []
  return new Set([...(m.global ?? []), ...mine])
}

const fmtTok = n => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))

function drawPicker() {
  const items = skillData.catalog.filter(c => !haveFor(picked.target.body).has(c.name))
  const q = $('picker-q').value.trim().toLowerCase()
  // plugin filter chips: every source with its skill count, biggest first
  const counts = new Map()
  for (const c of items) counts.set(c.source, (counts.get(c.source) ?? 0) + 1)
  if (picked.source && !counts.has(picked.source)) picked.source = ''
  const chips = [['', t().allSources, items.length], ...[...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => [k, k, n])]
  $('picker-sources').innerHTML = chips.map(([k, label, n]) => `<button class="src${picked.source === k ? ' on' : ''}" data-src="${esc(k)}">${esc(label)}<small>${n}</small></button>`).join('')
  const hits = items.filter(c => (!picked.source || c.source === picked.source) && (!q || c.name.toLowerCase().includes(q) || c.desc.toLowerCase().includes(q)))
  $('picker-list').innerHTML = hits.slice(0, 80).map(c => `<button class="pick" data-add="${esc(c.name)}"><span class="ph"><b>${esc(c.name)}</b><em class="${c.tokens > 2500 ? 'heavy' : ''}">${c.tokens > 2500 ? esc(t().heavy) + ' · ' : ''}${esc(t().approxTok(c.tokens))}</em></span><small>${esc(skillText(c.name, c.desc).slice(0, 110))}</small></button>`).join('')
    || `<div class="mut" style="padding:10px">${esc(t().noMatch)}</div>`
  const all = $('picker-all')
  // with a plugin picked, one click hands over everything it has
  all.hidden = !(picked.source && hits.length > 1)
  all.textContent = t().addAll(hits.length, t().approxTok(hits.reduce((n, c) => n + c.tokens, 0)).replace(/^~/, '~'))
  all.dataset.names = JSON.stringify(hits.map(c => c.name).slice(0, 60))
}

let pickerKey = ''
function closePicker() { picker.hidden = true; pickerKey = '' }

function openPicker(anchor, ctx, panel) {
  const key = anchor.id || `dept:${anchor.dataset.deptAdd}`
  if (!picker.hidden && pickerKey === key) { closePicker(); return } // the same + again closes it
  pickerKey = key
  const targets = targetsFor(ctx)
  const first = ctx.agent ? 0 : ctx.dept ? 0 : targets.length - 1
  picked = { ctx, targets, target: targets[first], source: '' }
  $('picker-target').innerHTML = targets.map((tg, i) => `<option value="${i}">${esc(tg.label)}</option>`).join('')
  $('picker-target').value = String(first)
  $('picker-target').onchange = e => { picked.target = targets[Number(e.target.value)]; drawPicker() }
  $('picker-q').placeholder = t().searchSkill
  $('picker-q').value = ''
  $('picker-q').oninput = drawPicker
  drawPicker()
  picker.hidden = false
  const r = anchor.getBoundingClientRect()
  const left = (panel ?? anchor).getBoundingClientRect().left - picker.offsetWidth - 12
  picker.style.left = `${Math.max(8, left)}px`
  picker.style.top = `${Math.min(innerHeight - picker.offsetHeight - 8, Math.max(8, r.top - 20))}px`
  $('picker-q').focus()
}

async function commitAdd(extra) {
  try {
    await editSkill({ ...picked.target.body, ...extra })
    afterSkillChange(picked.target.body)
    drawPicker() // what was just added drops out of the list; the picker stays open for more
  } catch (err) { flashSkill(err.message); drawPicker() }
}

picker.addEventListener('click', e => {
  e.stopPropagation() // the list redraws under the click; the outside-click closer must not see a detached target
  const src = e.target.closest?.('[data-src]')
  if (src) { picked.source = src.dataset.src; drawPicker(); return }
  const one = e.target.closest?.('[data-add]')
  if (one) { commitAdd({ add: one.dataset.add }); return }
  if (e.target.closest?.('#picker-all')) commitAdd({ adds: JSON.parse($('picker-all').dataset.names) })
})

function flashSkill(msg) { const n = $('d-skillnote'); if (n) n.textContent = msg }

function afterSkillChange() {
  infoCache.clear() // an edit can reach one agent, a department or everyone
  renderSettingsSkills()
  if (selected) info(selected).then(i => renderSkills(selected, i))
  flashSkill(t().skillsNote)
}

addEventListener('click', async e => {
  const inPicker = !!e.target.closest?.('#picker')
  const add = e.target.closest?.('#d-addskill, #g-add, [data-dept-add]')
  if (!inPicker && !add) closePicker()
  if (add) {
    e.stopImmediatePropagation() // the other window click listener would close what this opens
    await loadSkills()
    if (add.id === 'g-add') openPicker(add, {}, $('side'))
    else if (add.dataset.deptAdd) openPicker(add, { dept: add.dataset.deptAdd }, $('side'))
    else openPicker(add, { agent: selected }, $('side'))
    return
  }
  const rm = e.target.closest?.('[data-rm]')
  if (!rm) return
  const row = rm.closest('[data-dept-row]')
  const body = rm.closest('#g-skills') ? { scope: 'global', remove: rm.dataset.rm }
    : row ? { scope: 'dept', dept: row.dataset.deptRow, remove: rm.dataset.rm }
    : { scope: 'agent', agent: selected, remove: rm.dataset.rm }
  try { await editSkill(body); afterSkillChange() } catch (err) { flashSkill(err.message) }
})

addEventListener('keydown', e => { if (e.key === 'Escape' && !picker.hidden) { closePicker(); e.stopPropagation() } }, true)

const MODEL_CHOICES = ['opus', 'sonnet', 'haiku', 'inherit']

/** The studio's pick is marked "recommended"; the select only changes anything when the user picks differently. */
async function renderModel(key, i) {
  const host = $('d-model')
  const data = await loadSkills()
  if (selected !== key || !host) return
  if (key === 'lead' || !data.canEdit || !i.editable) { host.textContent = modelLabel(i.model); return }
  host.innerHTML = `<select id="d-model-sel" class="inp">${MODEL_CHOICES.map(m => `<option value="${m}">${esc(modelLabel(m))}${m === i.recommended ? ` · ${esc(t().recommended)}` : ''}</option>`).join('')}</select>`
  $('d-model-sel').value = MODEL_CHOICES.includes(i.model) ? i.model : 'sonnet'
  $('d-model-sel').onchange = async e => {
    try { await editSkill({ scope: 'model', agent: key, model: e.target.value }); flashSkill(t().modelSaved); infoCache.delete(key) }
    catch (err) { flashSkill(err.message) }
  }
}

function renderRole(key, i) {
  const host = $('d-desc')
  host.textContent = roleIn(getLang(), key, roleText(key, i.description)) || '—'
  if (key === 'lead' || !snap.canEditStudio) return
  const b = document.createElement('button')
  b.className = 'editrole'; b.textContent = '✎'; b.title = t().editRole
  b.onclick = () => editRole(key, i)
  host.append(b)
}

function editRole(key, i) {
  const en = roleIn('en', key, i.description), tr = roleIn('tr', key, '')
  $('d-desc').innerHTML = `<textarea id="re-en" class="inp" rows="3" placeholder="${esc(t().roleEn)}">${esc(en)}</textarea><textarea id="re-tr" class="inp" rows="3" placeholder="${esc(t().roleTr)}" style="margin-top:6px">${esc(tr)}</textarea><div class="row2"><button class="go" id="re-save">${esc(t().save)}</button></div><div class="err" id="re-err"></div>`
  $('re-save').onclick = async () => {
    try { await studioOp({ op: 'role.save', key, role: { en: $('re-en').value, tr: $('re-tr').value } }); infoCache.delete(key); renderRole(key, await info(key)) }
    catch (e) { $('re-err').textContent = e.message }
  }
}

function updateDetail() {
  if (!selected || !$('d-tok')) return
  const a = agentOf(selected)
  const tk = a.tokens
  const w = a.status === 'working'
  $('d-tok').textContent = fmt(total(tk))
  $('d-break').textContent = `${t().inT} ${fmt(tk.in)} · ${t().outT} ${fmt(tk.out)} · ${t().cacheT} ${fmt(tk.cacheWrite)} / ${fmt(tk.cacheRead)} · ${usd(tk.usd)}`
  $('d-status').textContent = w ? t().stWork : t().stAwake
  $('d-status').className = `status${w ? ' work' : ' awake'}`
  const runs = snap.runs.filter(r => r.agent === selected).slice(0, 4)
  const html = runs.map(r => `<div class="run"><span class="st ${r.status}">${{ running: t().runRunning, done: t().runDone, error: t().runError }[r.status]}</span> · ${esc(r.task)}${r.text || r.code ? `<pre>${esc(errText(r.code, r.text))}</pre>` : ''}</div>`).join('') || `<span class="mut">${esc(t().none)}</span>`
  if ($('d-runs').dataset.h !== html) { $('d-runs').innerHTML = html; $('d-runs').dataset.h = html }
}

// ---- tasks and the Lead prompt bar ----------------------------------------------

async function sendTask(agent, text, onError) {
  try {
    const body = { agent, text, model: $('ask-model').value, effort: $('ask-effort').value, permission: $('ask-perm').value }
    const r = await fetch('/api/task', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    if (!r.ok) { const j = await r.json().catch(() => ({}))
      onError(errText(j.code, j.error) || t().httpErr(r.status)); return false }
    return true
  } catch { onError(t().noServer); return false }
}

let replyRun = null
const phIndex = Math.floor(Math.random() * 3)
const store = (k, v) => { try { v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v) } catch { /* storage blocked */ } }
const saved = k => { try { return localStorage.getItem(k) ?? '' } catch { return '' } }
function showReply(text) { $('reply-body').textContent = text; $('reply').hidden = false }

$('ask').onsubmit = async e => {
  e.preventDefault()
  const input = $('ask-input')
  const text = input.value.trim()
  if (!text) return
  const ok = await sendTask('lead', text, msg => showReply(msg))
  if (ok) { input.value = ''; replyRun = 'wait' }
}
$('reply-x').onclick = () => { $('reply').hidden = true; replyRun = null }

function renderReply() {
  const last = snap.runs.find(r => r.agent === 'lead')
  if (!last || replyRun === null) return
  if (last.status === 'running') { showReply(t().leadBusy); replyRun = 'wait'; return }
  if (replyRun !== last.id) { replyRun = last.id; showReply(last.status === 'error' ? errText(last.code, last.text) : last.text || t().emptyReply) }
}

// ---- model and effort for tasks sent from here -----------------------------------

function fillSelects() {
  const tx = t()
  const model = $('ask-model'), effort = $('ask-effort'), perm = $('ask-perm')
  const mv = model.value || saved('agentarium.model'), ev = effort.value || saved('agentarium.effort'), pv = perm.value || saved('agentarium.perm')
  model.innerHTML = [['', tx.modelDefault], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']].map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')
  effort.innerHTML = [['', tx.effortDefault], ...Object.entries(tx.efforts)].map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')
  perm.innerHTML = [['', tx.permDefault], ...Object.entries(tx.perms)].map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')
  model.value = mv
  effort.value = ev
  perm.value = pv
}
$('ask-model').onchange = e => store('agentarium.model', e.target.value)
$('ask-effort').onchange = e => store('agentarium.effort', e.target.value)
$('ask-perm').onchange = e => store('agentarium.perm', e.target.value)

// ---- panels ----------------------------------------------------------------

function renderPanels() {
  let working = 0
  for (const [key, row] of rows) {
    const a = agentOf(key)
    const w = a.status === 'working'
    if (w) working++
    row.classList.toggle('work', w)
    row.querySelector('em').textContent = total(a.tokens) ? fmt(total(a.tokens)) : ''
  }
  const sum = snap.totals
  const sleeping = rows.size - working
  $('p-work').textContent = t().working(working)
  $('p-tokens').textContent = `${fmt(total(sum))} ${t().tokens}`
  $('p-cost').textContent = usd(sum.usd)
  world.screen.draw({ working, sleeping, tokens: fmt(total(sum)), cost: usd(sum.usd), labels: t().screen })
  $('hello').innerHTML = `<small>${new Date().toLocaleDateString(locale(), { day: 'numeric', month: 'long', weekday: 'long' })}</small>
    <h1>${esc(t().hi)}</h1>
    <p>${snap.roster.departments.some(d => d.agents.length) ? t().hello(working, sleeping, fmt(total(sum)), usd(sum.usd)) : esc(t().emptyHint)}</p>`
  if (snap.setup.news.length) {
    $('hello').insertAdjacentHTML('beforeend', `<div class="banner">${esc(t().setupBanner(snap.setup.news.length))}<div class="row2"><button class="go" id="setup-open">${esc(t().setupOpen)}</button><button class="ghost" id="setup-skip">${esc(t().setupSkip)}</button></div></div>`)
  }
  $('ask-input').placeholder = snap.canRun ? t().askPhs[phIndex] : t().askNoCwd
  if (view === 'settings') { renderRoomList(); renderDeptSkills(); renderSessions(); renderPacks(); renderFolders() }
  updateDetail()
  renderReply()
}

// ---- data ------------------------------------------------------------------

function onSnap(s) {
  snap = s
  ensureWorld()
  renderPanels()
}

function connect() {
  const es = new EventSource('/api/stream')
  es.onopen = () => { $('p-conn').textContent = t().live; $('p-conn').className = 'pill conn ok' }
  es.onmessage = e => onSnap(JSON.parse(e.data))
  es.onerror = () => { $('p-conn').textContent = t().offline; $('p-conn').className = 'pill conn bad' }
}

// ---- hover cards for skills and tools -----------------------------------------------

const tip = $('tip')
for (const host of [$('detail'), $('settings')]) host.addEventListener('mouseover', e => {
  const chip = e.target.closest?.('.chip[data-tip]')
  if (!chip || !chip.dataset.tip) return
  tip.innerHTML = `<b>${esc(chip.dataset.name)}</b><span>${esc(chip.dataset.tip)}</span>`
  tip.hidden = false
  const r = chip.getBoundingClientRect()
  const h = tip.offsetHeight
  // to the left of the side panel, level with the chip, so it never covers the other chips
  const left = $('side').getBoundingClientRect().left - tip.offsetWidth - 12
  tip.style.left = `${Math.max(8, left)}px`
  tip.style.top = `${Math.min(innerHeight - h - 8, Math.max(8, r.top - 4))}px`
  requestAnimationFrame(() => tip.classList.add('on'))
})
for (const host of [$('detail'), $('settings')]) host.addEventListener('mouseout', e => {
  if (!e.target.closest?.('.chip[data-tip]')) return
  tip.classList.remove('on')
  tip.hidden = true
})

// ---- picking and the hand cursor ---------------------------------------------------

const ray = new THREE.Raycaster()
const mouse = new THREE.Vector2()
let down = null
let hoverQueued = false

function pick(x, y) {
  if (!world) return null
  mouse.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1)
  ray.setFromCamera(mouse, camera)
  return ray.intersectObjects(Object.values(world.people).map(p => p.proxy), false)[0]?.object.userData.key ?? null
}

canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY] })
canvas.addEventListener('pointerup', e => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) { down = null; return }
  down = null
  const key = pick(e.clientX, e.clientY)
  if (key) select(key, true)
  else if (selected) select(null)
})
canvas.addEventListener('pointermove', e => {
  if (hoverQueued || e.buttons) return
  hoverQueued = true
  const { clientX, clientY } = e
  requestAnimationFrame(() => {
    hoverQueued = false
    canvas.style.cursor = pick(clientX, clientY) ? 'pointer' : 'default'
  })
})
addEventListener('keydown', e => { if (e.key === 'Escape' && document.activeElement === document.body) { if (view === 'settings') leaveSettings(); else if (selected) { select(null); goHome() } } })

// ---- rooms, agents and role texts: editing -----------------------------------------------

async function studioOp(body) {
  const r = await fetch('/api/studio', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error({ both: t().bothReq, slug: t().slugErr, exists: t().existsErr, folder: t().folderErr }[j.code] ?? errText(j.code, j.error) ?? t().createErr)
}

const SWATCHES = ['#a855f7', '#f59e0b', '#3b82f6', '#ec4899', '#14b8a6', '#ef4444', '#22c55e', '#6366f1', '#0ea5e9', '#84cc16', '#f97316', '#64748b']
const TOOL_LIST = ['Read', 'Glob', 'Grep', 'Write', 'Edit', 'Bash', 'WebSearch', 'WebFetch', 'Task', 'TodoWrite']

function renderRoomList() {
  const host = $('room-list')
  if (!snap) return
  host.innerHTML = snap.roster.departments.map(d => `<div class="rrow"><i style="background:${esc(d.color)}"></i><span>${esc(roomLabel(d.id, d))}</span><em>${esc(t().agentsN(d.agents.length))}</em>${snap.canEditStudio ? `<button data-room-edit="${esc(d.id)}" title="${esc(t().editRoom)}">✎</button>` : ''}</div>`).join('')
    + (snap.canEditStudio ? `<button class="chip add" id="room-new">+ ${esc(t().newRoom)}</button>` : '')
}

let draft = null // the room being edited
function openRoomEditor(id) {
  const d = id ? snap.roster.departments.find(r => r.id === id) : null
  draft = d ? { id: d.id, name: { ...d.name }, color: d.color, agents: [...d.agents] } : { id: null, name: { en: '', tr: '' }, color: SWATCHES[snap.roster.departments.length % SWATCHES.length], agents: [] }
  drawRoomEditor()
  setView('room')
}

function drawRoomEditor() {
  const roomOf = key => snap.roster.departments.find(r => r.agents.includes(key))
  const free = snap.agentFiles.filter(a => !draft.agents.includes(a)).sort()
  const opts = free.map(a => { const r = roomOf(a); return `<option value="${esc(a)}">${esc(prettyName(a))}${r && r.id !== draft.id ? ` — ${esc(t().inRoom(roomLabel(r.id, r)))}` : ''}</option>` }).join('')
  $('room').innerHTML = `
    <div class="d-head"><button class="back" id="re-back" title="${esc(t().back)}">←</button><h2>${esc(draft.id ? t().editRoom : t().newRoom)}</h2></div>
    <label class="field">${esc(t().titleEn)}</label><input class="inp" id="rm-en" maxlength="40" value="${esc(draft.name.en)}">
    <label class="field">${esc(t().titleTr)}</label><input class="inp" id="rm-tr" maxlength="40" value="${esc(draft.name.tr)}">
    <label class="field">${esc(t().colorT)}</label>
    <div class="swatches">${SWATCHES.map(c => `<button class="sw${c === draft.color ? ' on' : ''}" data-sw="${c}" style="background:${c}"></button>`).join('')}<input type="color" id="rm-color" value="${esc(draft.color)}"></div>
    <label class="field">${esc(t().crew)}</label>
    <div class="chips">${draft.agents.map(a => `<span class="chip">${esc(prettyName(a))}<button class="x" data-rm-agent="${esc(a)}">×</button></span>`).join('') || `<span class="mut">${esc(t().noAgentsYet)}</span>`}</div>
    <select id="rm-add" style="margin-top:8px"><option value="">${esc(t().addAgent)}</option>${opts}</select>
    <button class="chip add" id="rm-newagent" style="margin-top:8px">+ ${esc(t().createAgent)}</button>
    <div id="rm-agentform"></div>
    <div class="row2"><button class="go" id="rm-save">${esc(t().save)}</button>${draft.id ? `<button class="ghost warn" id="rm-del">${esc(t().delRoom)}</button>` : ''}</div>
    <div class="err" id="rm-err"></div>`
}

function readDraftFields() {
  if (!$('rm-en')) return
  draft.name = { en: $('rm-en').value, tr: $('rm-tr').value }
  draft.color = $('rm-color').value
}

function agentForm() {
  $('rm-agentform').innerHTML = `<div class="subform">
    <label class="field">${esc(t().agentKey)}</label><input class="inp" id="na-key" maxlength="40" placeholder="video-editor">
    <label class="field">${esc(t().roleEn)}</label><textarea id="na-en"></textarea>
    <label class="field">${esc(t().roleTr)}</label><textarea id="na-tr"></textarea>
    <label class="field">${esc(t().model)}</label><select id="na-model"><option value="sonnet">Sonnet</option><option value="opus">Opus</option><option value="haiku">Haiku</option><option value="inherit">${esc(t().modelInherit)}</option></select>
    <label class="field">${esc(t().toolsT)}</label>
    <div class="chips">${TOOL_LIST.map(x => `<label class="chip"><input type="checkbox" data-tool="${x}" ${['Read', 'Glob', 'Grep'].includes(x) ? 'checked' : ''}> ${x}</label>`).join('')}</div>
    <div class="row2"><button class="go" id="na-create">${esc(t().create)}</button></div><div class="err" id="na-err"></div></div>`
}

addEventListener('click', async e => {
  const el = e.target
  if (el.closest?.('#room-new')) { openRoomEditor(null); return }
  const edit = el.closest?.('[data-room-edit]')
  if (edit) { openRoomEditor(edit.dataset.roomEdit); return }
  if (!el.closest?.('#room')) return
  if (el.closest('#re-back')) { setView('settings'); return }
  const sw = el.closest('[data-sw]')
  if (sw) { readDraftFields(); draft.color = sw.dataset.sw; drawRoomEditor(); return }
  const rmAgent = el.closest('[data-rm-agent]')
  if (rmAgent) { readDraftFields(); draft.agents = draft.agents.filter(a => a !== rmAgent.dataset.rmAgent); drawRoomEditor(); return }
  if (el.closest('#rm-newagent')) { readDraftFields(); agentForm(); return }
  if (el.closest('#na-create')) {
    const key = $('na-key').value.trim()
    const tools = [...document.querySelectorAll('[data-tool]')].filter(c => c.checked).map(c => c.dataset.tool)
    try {
      await studioOp({ op: 'agent.create', key, role: { en: $('na-en').value, tr: $('na-tr').value }, model: $('na-model').value, tools })
      readDraftFields(); draft.agents.push(key); snap.agentFiles.push(key); drawRoomEditor()
    } catch (err) { $('na-err').textContent = err.message }
    return
  }
  if (el.closest('#rm-save')) {
    readDraftFields()
    try { await studioOp({ op: 'room.save', room: draft }); setView('settings') } catch (err) { $('rm-err').textContent = err.message }
    return
  }
  const del = el.closest('#rm-del')
  if (del) {
    if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = t().sure; return }
    try { await studioOp({ op: 'room.delete', id: draft.id }); setView('settings') } catch (err) { $('rm-err').textContent = err.message }
  }
})
document.addEventListener('change', e => {
  if (e.target.id === 'rm-color') { readDraftFields(); drawRoomEditor() }
  if (e.target.id === 'rm-add' && e.target.value) { readDraftFields(); draft.agents.push(e.target.value); drawRoomEditor() }
})

// ---- agent folders ---------------------------------------------------------------------

function renderFolders() {
  const host = $('folder-list')
  if (!snap || !host) return
  host.innerHTML = (snap.folders ?? []).map(f => `<div class="frow"><span title="${esc(f)}">${esc(f)}</span><button data-folder-rm="${esc(f)}">×</button></div>`).join('')
}
async function saveFolders(dirs) {
  $('folder-err').textContent = ''
  try { await studioOp({ op: 'folders.save', dirs }) } catch (e) { $('folder-err').textContent = e.message }
}
$('folder-add').onclick = async () => {
  const v = $('folder-in').value.trim()
  if (!v) return
  await saveFolders([...(snap.folders ?? []), v])
  if (!$('folder-err').textContent) $('folder-in').value = ''
}
document.addEventListener('click', e => {
  const rm = e.target.closest?.('[data-folder-rm]')
  if (rm) saveFolders((snap.folders ?? []).filter(f => f !== rm.dataset.folderRm))
})

// ---- setup: which agent packs get rooms ------------------------------------------------

function renderPacks() {
  const host = $('pack-list')
  if (!snap || !host || host.contains(document.activeElement)) return
  const ticked = new Set([...host.querySelectorAll('input:checked')].map(i => i.value))
  const first = !host.children.length
  host.innerHTML = snap.setup.packs.map(p => `<label><input type="checkbox" value="${esc(p.id)}"${first || ticked.has(p.id) ? ' checked' : ''}>${esc(p.name[getLang()] ?? p.name.en)}${snap.setup.news.includes(p.id) ? ` <span class="badge">${esc(t().packNew)}</span>` : ''}<em>${esc(t().agentsN(p.count))}</em></label>`).join('')
}

$('setup-run').onclick = async () => {
  const packs = [...$('pack-list').querySelectorAll('input:checked')].map(i => i.value)
  try { await studioOp({ op: 'setup.apply', packs }); $('setup-run').textContent = t().setupDone; setTimeout(() => { $('setup-run').textContent = t().setupRun }, 2500) }
  catch (e) { $('setup-run').textContent = e.message }
}
document.addEventListener('click', async e => {
  if (e.target.closest?.('#setup-open')) { setView('settings'); await loadSkills(true); renderSettingsSkills(); $('setup-sec').scrollIntoView({ block: 'start' }) }
  if (e.target.closest?.('#setup-skip')) await studioOp({ op: 'setup.dismiss' }).catch(() => {})
})

// ---- settings: language --------------------------------------------------------

function applyLanguage() {
  applyStatic()
  fillSelects()
  renderSettingsSkills()
  for (const b of $('lang-seg').children) b.classList.toggle('on', b.dataset.lang === getLang())
  $('p-conn').textContent = t()[$('p-conn').classList.contains('ok') ? 'live' : snap ? 'offline' : 'connecting']
  if (!snap) return
  // Room signs are drawn into textures, so the building is rebuilt once with the new names.
  builtKeys = ''
  const keep = selected
  const view = { pos: camera.position.clone(), target: controls.target.clone() }
  selected = null
  ensureWorld()
  camera.position.copy(view.pos) // a rebuild must not throw the camera back to the overview
  controls.target.copy(view.target)
  renderPanels()
  if (keep) { selected = keep; setView('detail'); buildDetail(keep) }
}

const leaveSettings = () => { setView(selected ? 'detail' : 'list') }
$('gear').onclick = async e => {
  e.stopPropagation()
  if (view === 'settings') { leaveSettings(); return }
  setView('settings')
  await loadSkills(true)
  renderSettingsSkills()
}
$('s-back').onclick = leaveSettings
for (const b of $('lang-seg').children) b.onclick = () => { setLang(b.dataset.lang); applyLanguage() }
applyStatic()
fillSelects()
for (const b of $('lang-seg').children) b.classList.toggle('on', b.dataset.lang === getLang())
$('p-conn').textContent = t().connecting

// ---- loop ------------------------------------------------------------------

const v = new THREE.Vector3()
let last = performance.now()

function frame(now) {
  requestAnimationFrame(frame)
  if (document.hidden) { last = now; return }
  const dt = Math.min(0.05, (now - last) / 1000)
  last = now
  const sec = now / 1000 // not `t`: that is the translation function

  if (focus.target) {
    const k = Math.min(1, dt * 3.5)
    controls.target.lerp(focus.target, k)
    camera.position.lerp(focus.pos, k)
    if (now > focus.until || (controls.target.distanceTo(focus.target) < 0.05 && camera.position.distanceTo(focus.pos) < 0.1)) focus.target = focus.pos = null
  }
  controls.update()

  if (world && snap) {
    const far = camera.position.distanceTo(controls.target) > 45
    for (const [key, p] of Object.entries(world.people)) {
      const a = agentOf(key)
      if (!a) continue
      const work = a.status === 'working'
      const awake = work || key === selected // a clicked agent wakes up and waits for orders
      p.pose(sec, dt, awake ? 1 : 0)
      p.screenMat.color.setScalar(0.1 + p.w * 0.9)
      p.screenMat.map.offset.y -= dt * 0.35 * p.w
      p.led.color.set(work ? '#4ade80' : '#94a3b8')

      const tag = tags.get(key)
      v.copy(p.head).project(camera)
      tag.style.display = v.z > 1 ? 'none' : ''
      tag.style.transform = `translate(-50%, -100%) translate(${(v.x * 0.5 + 0.5) * innerWidth}px, ${(-v.y * 0.5 + 0.5) * innerHeight}px)`
      tag.classList.toggle('work', awake)
      tag.classList.toggle('sel', key === selected)
      const tok = total(a.tokens)
      const detail = far ? '' : work ? (a.tool || t().workingTag) : key === selected ? t().awakeTag : t().sleepingTag(tok ? fmt(tok) : '0')
      const html = `${esc(nameOf(key))}${detail ? `<small>${esc(detail)}</small>` : ''}`
      if (tag.dataset.h !== html) { tag.innerHTML = html; tag.dataset.h = html }
    }
  }
  if (frameNo++ % 3 === 0) renderer.shadowMap.needsUpdate = true
  sea?.update(sec, dt)
  renderer.render(scene, camera)
}

function resize() {
  renderer.setSize(innerWidth, innerHeight, false)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  // keep the building clear of the side panel
  if (innerWidth > 900) camera.setViewOffset(innerWidth, innerHeight, 30, 0, innerWidth, innerHeight)
  else camera.clearViewOffset()
}
addEventListener('resize', resize)
resize()
await loadSkinPack()
connect()
requestAnimationFrame(frame)
