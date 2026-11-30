// The 3D office: layout, rooms, and the people at their desks.
import * as THREE from 'three'
import { box, std, tint, makeDesk, plant, themeProp, bookshelf, window3, picture, sofa, coffeeTable, floorMaterial, rugTexture, slab, shadowBlob, glassWall, curtain, floatingShelf, floorLamp, wallClock, coffeeStation, printer, pouf, waterCooler, runner } from './props.js'
import { makePerson } from './people.js'

export const PITCH = 2.4
const PAD = 0.9
const GAP = 2.0
const WALL_H = 2.0
const COLUMNS = 3

export const prettyName = key => key.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ')

/** Rooms of the building: one per configured room, the lobby in the middle, sizes from agent counts. */
export function layout(depts, roomLabel) {
  const rooms = new Map()
  const cells = depts.map(d => ({ id: d.id, name: roomLabel(d.id, d), color: d.color, keys: [...d.agents] }))
  const lobby = { id: 'lobi', name: roomLabel('lobi'), color: '#f97316', keys: ['lead'], fixed: 2 }
  cells.splice(Math.min(4, cells.length), 0, lobby) // the lobby takes the centre of the first three rows
  for (const r of cells) rooms.set(r.id, r)

  for (const r of rooms.values()) {
    r.cols = r.fixed ?? Math.max(1, Math.ceil(Math.sqrt(r.keys.length)))
    r.rows = r.fixed ?? Math.max(1, Math.ceil(r.keys.length / r.cols))
    r.W = r.cols * PITCH + PAD * 2
    r.D = r.rows * PITCH + PAD * 2
  }
  const grid = []
  for (let i = 0; i < cells.length; i += COLUMNS) grid.push(cells.slice(i, i + COLUMNS))
  const colW = Array(COLUMNS).fill(0)
  const rowD = grid.map(row => Math.max(...row.map(r => r.D)))
  grid.forEach(row => row.forEach((r, c) => { colW[c] = Math.max(colW[c], r.W) }))
  const colStart = colW.map((_, c) => colW.slice(0, c).reduce((x, w) => x + w + GAP, 0))
  const rowStart = []
  let z = 0
  grid.forEach((row, ri) => {
    rowStart.push(z)
    row.forEach((r, c) => { r.W = colW[c]; r.D = rowD[ri]; r.x0 = colStart[c]; r.z0 = z })
    z += rowD[ri] + GAP
  })
  const list = [...rooms.values()]
  const maxX = Math.max(...list.map(r => r.x0 + r.W))
  const maxZ = Math.max(...list.map(r => r.z0 + r.D))
  for (const r of list) { r.x0 -= maxX / 2; r.z0 -= maxZ / 2 }
  // Hallways sit in the gaps between rooms; every room opens onto the one in front of it.
  const corridors = {
    xs: colW.slice(0, -1).map((w, c) => colStart[c] + w + GAP / 2 - maxX / 2),
    zs: rowStart.slice(0, -1).map((zz, ri) => zz + rowD[ri] + GAP / 2 - maxZ / 2),
  }

  const seats = {}
  for (const r of list) {
    r.keys.forEach((key, i) => {
      if (r.fixed) { seats[key] = { key, room: r, x: r.x0 + r.W / 2, z: r.z0 + r.D / 2 + 0.2 }; return }
      const c = (i % r.cols) + 0.5
      const row = Math.floor(i / r.cols) + 0.5
      seats[key] = { key, room: r, x: r.x0 + (r.W - r.cols * PITCH) / 2 + c * PITCH, z: r.z0 + (r.D - r.rows * PITCH) / 2 + row * PITCH }
    })
  }
  return { rooms: list, seats, corridors, size: { w: maxX, d: maxZ } }
}

function signTexture(text, color) {
  const c = document.createElement('canvas')
  c.width = 512; c.height = 112
  const g = c.getContext('2d')
  g.fillStyle = '#fffdf8'
  g.beginPath(); g.roundRect(4, 6, 504, 100, 22); g.fill()
  g.lineWidth = 6; g.strokeStyle = color; g.stroke()
  g.fillStyle = color
  g.font = '800 58px system-ui, "Segoe UI", sans-serif'
  g.textAlign = 'center'; g.textBaseline = 'middle'
  g.fillText(text.toUpperCase(), 256, 60)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

/** The lobby's wall screen: totals of the studio, redrawn when numbers change. */
function makeScreen() {
  const c = document.createElement('canvas')
  c.width = 512; c.height = 256
  const g = c.getContext('2d')
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  let lastKey = ''
  const draw = d => {
    const key = JSON.stringify(d)
    if (key === lastKey) return
    lastKey = key
    g.fillStyle = '#0f1b2b'; g.fillRect(0, 0, 512, 256)
    g.fillStyle = '#7dd3fc'; g.font = '700 22px system-ui'; g.textAlign = 'left'
    g.fillText(d.labels.title, 24, 40)
    const cell = (x, label, value, color) => {
      g.fillStyle = color; g.font = '800 64px system-ui'; g.fillText(value, x, 128)
      g.fillStyle = '#94a3b8'; g.font = '600 20px system-ui'; g.fillText(label, x, 160)
    }
    cell(24, d.labels.working, String(d.working), '#4ade80')
    cell(190, d.labels.sleeping, String(d.sleeping), '#cbd5e1')
    cell(340, d.labels.tokens, d.tokens, '#fbbf24')
    g.fillStyle = '#64748b'; g.font = '600 20px system-ui'
    g.fillText(`${d.labels.cost} ${d.cost}`, 24, 220)
    tex.needsUpdate = true
  }
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 1.5), new THREE.MeshBasicMaterial({ map: tex }))
  const frame = box(3.14, 1.64, 0.06, std('#1f2937', 0.4, 0.3), 0, 0, -0.04)
  const g2 = new THREE.Group()
  g2.add(frame, plane)

  return { group: g2, draw }
}

const place = (obj, x, y, z, ry = 0) => { obj.position.set(x, y, z); obj.rotation.y = ry; return obj }

export function buildWorld(scene, lay, skinFor = () => 'penguin') {
  const group = new THREE.Group()
  const people = {}

  group.add(slab(lay.size.w + 7, lay.size.d + 7))
  group.add(shadowBlob(lay.size.w + 7, lay.size.d + 7))

  // one continuous hallway floor under everything; rooms sit on it
  const hall = new THREE.Mesh(new THREE.BoxGeometry(lay.size.w, 0.2, lay.size.d), floorMaterial('#d8c690'))
  hall.position.set(0, -0.11, 0)
  hall.receiveShadow = true
  group.add(hall)
  for (const z of lay.corridors.zs) group.add(place(runner(lay.size.w - 1, 'x'), 0, 0.015, z))
  for (const x of lay.corridors.xs) group.add(place(runner(lay.size.d - 1, 'z'), x, 0.015, 0))

  const screen = makeScreen()

  for (const r of lay.rooms) {
    const hash = [...r.id].reduce((h, c) => h * 31 + c.charCodeAt(0), 7)
    const floor = new THREE.Mesh(new THREE.BoxGeometry(r.W, 0.2, r.D), floorMaterial(r.color))
    floor.position.set(r.x0 + r.W / 2, -0.1, r.z0 + r.D / 2)
    floor.receiveShadow = true
    group.add(floor)
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(r.W - 1.7, r.D - 1.9), new THREE.MeshStandardMaterial({ map: rugTexture(r.color, (r.W - 1.7) / (r.D - 1.9)), roughness: 1 }))
    rug.rotation.x = -Math.PI / 2
    rug.position.set(r.x0 + r.W / 2, 0.012, r.z0 + r.D / 2 + 0.1)
    rug.receiveShadow = true
    group.add(rug)

    const wallMat = std(tint(r.color, 0.5), 0.9)
    const base = std(tint(r.color, 0.85), 0.7)
    group.add(box(r.W, WALL_H, 0.16, wallMat, r.x0 + r.W / 2, WALL_H / 2, r.z0))
    group.add(box(0.16, WALL_H, r.D, wallMat, r.x0, WALL_H / 2, r.z0 + r.D / 2))
    group.add(box(r.W, 0.14, 0.2, base, r.x0 + r.W / 2, 0.07, r.z0 + 0.02), box(0.2, 0.14, r.D, base, r.x0 + 0.02, 0.07, r.z0 + r.D / 2))
    group.add(box(r.W + 0.12, 0.1, 0.24, base, r.x0 + r.W / 2, WALL_H + 0.05, r.z0), box(0.24, 0.1, r.D + 0.12, base, r.x0, WALL_H + 0.05, r.z0 + r.D / 2))

    // glass toward the hallways: the front (with a door) and the right side
    group.add(place(glassWall(r.W, 'x', r.color, [r.W / 2 - 0.65, r.W / 2 + 0.65]), r.x0, 0, r.z0 + r.D))
    group.add(place(glassWall(r.D, 'z', r.color), r.x0 + r.W, 0, r.z0))
    group.add(place(box(1.1, 0.02, 0.6, std('#4b5563', 1), 0, 0, 0, false), r.x0 + r.W / 2, 0.02, r.z0 + r.D - 0.1))

    const sw = Math.min(r.W - 1.2, 3.4)
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(sw, sw * 112 / 512), new THREE.MeshBasicMaterial({ map: signTexture(r.name, r.color), transparent: true }))
    sign.position.set(r.x0 + r.W / 2, WALL_H - 0.4, r.z0 + 0.1)
    group.add(sign)

    if (r.id === 'lobi') {
      place(screen.group, r.x0 + r.W / 2, 1.05, r.z0 + 0.14)
      group.add(screen.group)
      group.add(place(sofa('#fb923c'), r.x0 + r.W - 1.5, 0, r.z0 + r.D - 0.9, Math.PI))
      group.add(place(coffeeTable(), r.x0 + r.W - 1.5, 0, r.z0 + r.D - 2.0))
      group.add(place(plant(1), r.x0 + 0.6, 0, r.z0 + 0.6))
      group.add(place(coffeeStation(), r.x0 + 0.5, 0, r.z0 + r.D - 1.2, Math.PI / 2))
    } else {
      const wx = r.W > 5.5 ? [0.28, 0.72] : [0.3]
      for (const f of wx) {
        const x = r.x0 + r.W * f
        group.add(place(window3(1.0, 0.7), x, 1.15, r.z0 + 0.1))
        group.add(place(curtain(r.color), x - 0.78, 0.4, r.z0 + 0.14))
        group.add(place(curtain(r.color), x + 0.5, 0.4, r.z0 + 0.14))
      }
      group.add(place(wallClock(), r.x0 + r.W - 0.7, 1.55, r.z0 + 0.12))
      group.add(place(picture(r.color), r.x0 + 0.1, 1.3, r.z0 + r.D * 0.4, Math.PI / 2))
      group.add(place(floatingShelf(r.color), r.x0 + 0.14, 1.6, r.z0 + r.D * 0.7, Math.PI / 2))
      group.add(place(themeProp(r.id, r), r.x0 + r.W - 1.0, 0, r.z0 + 0.42))
      if (r.id !== 'anlati' && r.id !== 'kalite') group.add(place(bookshelf(r.color), r.x0 + 0.4, 0, r.z0 + r.D * 0.5, Math.PI / 2))
      const extra = [coffeeStation, printer, () => pouf(r.color)][Math.abs(hash) % 3]()
      group.add(place(extra, r.x0 + 0.5, 0, r.z0 + r.D - 1.25, Math.PI / 2))
      group.add(place(plant(0), r.x0 + 0.62, 0, r.z0 + 0.62))
      group.add(place(floorLamp(), r.x0 + r.W - 0.5, 0, r.z0 + r.D - 0.6))
    }
  }

  for (const seat of Object.values(lay.seats)) {
    const color = seat.key === 'lead' ? '#f97316' : seat.room.color
    const desk = makeDesk(seat.room)
    const person = makePerson(seat.key, color, skinFor(seat.key))
    desk.group.add(person.root)
    desk.group.position.set(seat.x, 0, seat.z)
    group.add(desk.group)
    person.screenMat = desk.screenMat
    person.led = desk.led
    person.seat = seat
    person.head = new THREE.Vector3(seat.x, 1.85, seat.z - 0.62)
    people[seat.key] = person
  }

  scene.add(group)

  return {
    group, people, screen,
    dispose() {
      scene.remove(group)
      group.traverse(o => {
        if (o.geometry && !o.geometry.userData.keep) o.geometry.dispose()
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : []
        for (const m of mats) if (!m.userData.keep) m.dispose()
      })
    },
  }
}
