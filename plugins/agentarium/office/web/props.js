// Furniture and room dressing for the office. Everything is built from primitives and canvas textures.
import * as THREE from 'three'

export const tint = (hex, amount) => new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), amount)
export const shade = (hex, amount) => new THREE.Color(hex).lerp(new THREE.Color('#000000'), amount)
export const std = (color, rough = 0.75, metal = 0) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal })

export function box(w, h, d, mat, x = 0, y = 0, z = 0, cast = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
  m.position.set(x, y, z)
  m.castShadow = cast
  m.receiveShadow = true
  return m
}

function cyl(rt, rb, h, mat, x = 0, y = 0, z = 0, seg = 16) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat)
  m.position.set(x, y, z)
  m.castShadow = true
  m.receiveShadow = true
  return m
}

function tex(w, h, draw, repeat) {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat) }
  return t
}

const cache = new Map()
const once = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key) }

const woodTex = () => once('wood', () => tex(256, 256, (g, w, h) => {
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h)
  for (let i = 0; i < 8; i++) {
    const v = 232 + (Math.sin(i * 12.9898) * 43758 % 1 + 1) % 1 * 23
    g.fillStyle = `rgb(${v},${v - 6},${v - 16})`
    g.fillRect(0, i * 32, w, 31)
    g.fillStyle = 'rgba(0,0,0,0.12)'
    g.fillRect(0, i * 32 + 31, w, 1)
    const seam = (i * 97) % w
    g.fillRect(seam, i * 32, 1, 31)
  }
}, [3, 3]))

export function rugTexture(hex, aspect = 1) {
  const key = `rug${hex}${aspect.toFixed(2)}`
  return once(key, () => {
    const w = 512, h = Math.max(128, Math.round(512 / aspect))
    return tex(w, h, (g) => {
      const light = tint(hex, 0.8).getStyle(), mid = tint(hex, 0.45).getStyle(), deep = shade(hex, 0.05).getStyle()
      g.fillStyle = light; g.fillRect(0, 0, w, h)
      g.fillStyle = deep; g.fillRect(0, 0, w, 14); g.fillRect(0, h - 14, w, 14); g.fillRect(0, 0, 14, h); g.fillRect(w - 14, 0, 14, h)
      g.strokeStyle = mid; g.lineWidth = 5; g.strokeRect(26, 26, w - 52, h - 52)
      g.fillStyle = mid
      const step = 44
      for (let y = 56; y < h - 40; y += step) {
        for (let x = 56 + ((y / step) % 2 ? step / 2 : 0); x < w - 40; x += step) {
          g.beginPath(); g.moveTo(x, y - 10); g.lineTo(x + 10, y); g.lineTo(x, y + 10); g.lineTo(x - 10, y); g.fill()
        }
      }
    })
  })
}

export const floorMaterial = hex => new THREE.MeshStandardMaterial({ map: woodTex(), color: tint(hex, 0.62), roughness: 0.85 })

export function paperTexture(draw, w = 256, h = 160) { return tex(w, h, draw) }

// ---- the desk ----------------------------------------------------------------

/** A desk seen from +z: the person sits behind it on -z; the monitor stands to the right, turned toward them. */
export function makeDesk(room) {
  const g = new THREE.Group()
  const wood = std('#d9b886', 0.6), leg = std('#9b7a52', 0.7), dark = std('#2a3340', 0.5, 0.2)
  g.add(box(1.6, 0.06, 0.82, wood, 0, 0.75, 0))
  g.add(box(0.06, 0.72, 0.74, leg, -0.72, 0.36, 0), box(0.06, 0.72, 0.74, leg, 0.72, 0.36, 0))
  g.add(box(1.4, 0.34, 0.04, leg, 0, 0.55, -0.34))

  const mon = new THREE.Group()
  mon.position.set(-0.52, 0.78, 0.02)
  mon.rotation.y = 2.55
  mon.add(box(0.3, 0.02, 0.2, dark, 0, 0.01, 0), box(0.07, 0.22, 0.05, dark, 0, 0.12, 0))
  mon.add(box(0.8, 0.5, 0.04, dark, 0, 0.44, 0))
  const mat = new THREE.MeshBasicMaterial({ map: codeTexture().clone(), color: '#1b2431' })
  mat.map.needsUpdate = true
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.42), mat)
  screen.position.set(0, 0.44, 0.022)
  mon.add(screen)
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), new THREE.MeshBasicMaterial({ color: '#475569' }))
  led.position.set(0, 0.2, -0.025)
  mon.add(led)
  g.add(mon)

  g.add(box(0.5, 0.02, 0.16, dark, -0.05, 0.79, -0.22))
  g.add(cyl(0.05, 0.045, 0.1, std('#ffffff', 0.4), 0.55, 0.84, 0.2, 12))
  g.add(box(0.24, 0.01, 0.32, std('#ffffff', 0.9), 0.48, 0.785, -0.05))
  const lamp = new THREE.Group()
  lamp.position.set(0.66, 0.78, -0.28)
  lamp.add(cyl(0.07, 0.08, 0.02, dark, 0, 0.01, 0), box(0.02, 0.3, 0.02, dark, 0, 0.17, 0))
  const shadeM = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.12, 14, 1, true), std(tint(room.color, 0.2), 0.6))
  shadeM.position.set(0, 0.36, 0.04); shadeM.rotation.x = 0.4; shadeM.material.side = THREE.DoubleSide
  lamp.add(shadeM)
  g.add(lamp)

  return { group: g, screenMat: mat, led: led.material }
}

let codeTex = null
function codeTexture() {
  return (codeTex ??= tex(128, 256, (g, w, h) => {
    g.fillStyle = '#10202e'; g.fillRect(0, 0, w, h)
    const colors = ['#7dd3fc', '#86efac', '#fde68a', '#f9a8d4', '#c4b5fd']
    let y = 6, n = 1
    while (y < h - 6) {
      n = (n * 16807) % 2147483647
      const indent = (n % 3) * 10
      g.fillStyle = colors[n % colors.length]
      g.fillRect(8 + indent, y, 18 + (n % 70), 4)
      y += 10
    }
  }, [1, 0.5]))
}

// ---- props -------------------------------------------------------------------

export function plant(kind = 0) {
  const g = new THREE.Group()
  g.add(cyl(0.22, 0.17, 0.34, std('#c2825a', 0.8), 0, 0.17, 0))
  if (kind === 0) {
    for (const [x, y, z, r] of [[0, 0.7, 0, 0.3], [0.14, 0.55, 0.1, 0.2], [-0.14, 0.6, -0.08, 0.22]]) {
      const l = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), std('#5aa468', 0.9))
      l.position.set(x, y, z); l.castShadow = true
      g.add(l)
    }
  } else {
    g.add(cyl(0.03, 0.04, 0.6, std('#8a6a42'), 0, 0.6, 0, 6))
    for (let i = 0; i < 3; i++) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.3 - i * 0.07, 0.4, 7), std(i % 2 ? '#4f9d5d' : '#5fb06c', 0.9))
      c.position.y = 0.75 + i * 0.28; c.castShadow = true
      g.add(c)
    }
  }
  return g
}

export function bookshelf(color) {
  const g = new THREE.Group()
  const wood = std('#b88957', 0.7)
  g.add(box(1.6, 1.3, 0.34, wood, 0, 0.65, 0))
  const inner = std('#8f6a42', 0.9)
  for (let r = 0; r < 3; r++) {
    g.add(box(1.5, 0.02, 0.3, wood, 0, 0.3 + r * 0.4, 0.02))
    let x = -0.7
    while (x < 0.65) {
      const w = 0.06 + ((x * 977) % 1 + 1) % 1 * 0.08
      const h = 0.22 + ((x * 331) % 1 + 1) % 1 * 0.12
      const hue = (r * 0.2 + x * 0.3 + 1) % 1
      g.add(box(w, h, 0.22, std(new THREE.Color().setHSL(hue, 0.5, 0.62), 0.8), x + w / 2, 0.14 + r * 0.4 + h / 2 + 0.02, 0.04, false))
      x += w + 0.012
    }
  }
  void inner; void color
  return g
}

export function whiteboard(room) {
  const g = new THREE.Group()
  g.add(box(1.7, 1.0, 0.05, std('#8a97a8', 0.4, 0.3), 0, 1.1, 0))
  const t = tex(256, 148, (c, w, h) => {
    c.fillStyle = '#fbfdff'; c.fillRect(0, 0, w, h)
    const cols = ['#fde68a', '#fca5a5', '#a7f3d0', '#bfdbfe']
    for (let i = 0; i < 8; i++) { c.fillStyle = cols[i % 4]; c.fillRect(14 + (i % 4) * 58, 14 + (i >> 2) * 56, 44, 40) }
    c.strokeStyle = room.color; c.lineWidth = 3; c.beginPath(); c.moveTo(14, 126); c.lineTo(240, 126); c.stroke()
  })
  const p = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.92), new THREE.MeshBasicMaterial({ map: t }))
  p.position.set(0, 1.1, 0.03)
  g.add(p)
  return g
}

export function serverRack() {
  const g = new THREE.Group()
  g.add(box(0.7, 1.5, 0.6, std('#2f3846', 0.4, 0.4), 0, 0.75, 0))
  for (let i = 0; i < 8; i++) {
    g.add(box(0.6, 0.1, 0.02, std('#1b2230'), 0, 0.2 + i * 0.17, 0.31, false))
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 6), new THREE.MeshBasicMaterial({ color: i % 3 ? '#4ade80' : '#facc15' }))
    led.position.set(0.24, 0.2 + i * 0.17, 0.325)
    g.add(led)
  }
  return g
}

export function easel() {
  const g = new THREE.Group()
  const wood = std('#b88957')
  for (const x of [-0.3, 0.3]) { const l = box(0.04, 1.5, 0.04, wood, x, 0.75, -0.1); l.rotation.z = x * 0.2; g.add(l) }
  g.add(box(0.5, 0.04, 0.04, wood, 0, 0.5, 0.08))
  const canvasM = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.55), new THREE.MeshBasicMaterial({ map: tex(70, 55, (c, w, h) => {
    c.fillStyle = '#f8e7c6'; c.fillRect(0, 0, w, h)
    c.fillStyle = '#ef6f6c'; c.beginPath(); c.arc(24, 28, 14, 0, 7); c.fill()
    c.fillStyle = '#4c8bf5'; c.fillRect(38, 14, 22, 30)
  }) }))
  canvasM.position.set(0, 1.0, 0.1)
  g.add(canvasM)
  return g
}

export function speakers() {
  const g = new THREE.Group()
  for (const x of [-0.35, 0.35]) {
    g.add(box(0.4, 0.8, 0.4, std('#2b2f3a', 0.5), x, 0.4, 0))
    for (const [y, r] of [[0.55, 0.11], [0.25, 0.14]]) {
      const c = new THREE.Mesh(new THREE.CircleGeometry(r, 18), new THREE.MeshBasicMaterial({ color: '#0f172a' }))
      c.position.set(x, y, 0.205)
      g.add(c)
    }
  }
  return g
}

export function trophyCase() {
  const g = new THREE.Group()
  g.add(box(1.1, 1.4, 0.4, std('#8a6a42', 0.6), 0, 0.7, 0))
  g.add(box(1.0, 1.3, 0.02, new THREE.MeshStandardMaterial({ color: '#cfe8ff', transparent: true, opacity: 0.35, roughness: 0.1 }), 0, 0.7, 0.2, false))
  for (const x of [-0.3, 0, 0.3]) {
    g.add(cyl(0.07, 0.05, 0.2, std('#f2c14e', 0.3, 0.8), x, 0.55 + (x ? 0 : 0.2), 0, 10))
    g.add(cyl(0.12, 0.12, 0.04, std('#a8782d', 0.5), x, 0.43 + (x ? 0 : 0.2), 0, 10))
  }
  return g
}

export function crates() {
  const g = new THREE.Group()
  g.add(box(0.7, 0.55, 0.7, std('#c9a26a', 0.8), 0, 0.275, 0), box(0.55, 0.45, 0.55, std('#d6b27c', 0.8), 0.05, 0.775, 0.02))
  const r = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.5, 12), std('#ef4444', 0.5))
  r.position.set(0.9, 0.35, 0); r.castShadow = true
  g.add(r)
  return g
}

export function window3(w = 1.1, h = 0.8) {
  const g = new THREE.Group()
  const frame = std('#fdfbf7', 0.6)
  g.add(box(w + 0.12, h + 0.12, 0.06, frame, 0, 0, 0))
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: '#cfe7fb' }))
  glass.position.z = 0.035
  g.add(glass)
  g.add(box(0.04, h, 0.02, frame, 0, 0, 0.04, false), box(w, 0.04, 0.02, frame, 0, 0, 0.04, false))
  g.add(box(w + 0.3, 0.05, 0.14, frame, 0, -h / 2 - 0.09, 0.06))
  return g
}

export function picture(color) {
  const g = new THREE.Group()
  g.add(box(0.55, 0.42, 0.04, std('#6b5033', 0.6), 0, 0, 0))
  const art = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.33), new THREE.MeshBasicMaterial({ map: tex(46, 33, (c, w, h) => {
    c.fillStyle = tint(color, 0.7).getStyle(); c.fillRect(0, 0, w, h)
    c.fillStyle = shade(color, 0.1).getStyle(); c.beginPath(); c.moveTo(0, h); c.lineTo(w * 0.4, h * 0.35); c.lineTo(w * 0.7, h); c.fill()
    c.fillStyle = '#fff6'; c.beginPath(); c.arc(w * 0.75, h * 0.3, 5, 0, 7); c.fill()
  }) }))
  art.position.z = 0.025
  g.add(art)
  return g
}

export function sofa(color) {
  const g = new THREE.Group()
  const m = std(color, 0.85)
  g.add(box(1.9, 0.35, 0.8, m, 0, 0.3, 0), box(1.9, 0.55, 0.18, m, 0, 0.62, -0.31))
  g.add(box(0.2, 0.5, 0.8, m, -0.95, 0.42, 0), box(0.2, 0.5, 0.8, m, 0.95, 0.42, 0))
  g.add(box(0.5, 0.18, 0.12, std(tint(color, 0.5), 0.9), -0.4, 0.55, -0.15, false))
  return g
}

export function coffeeTable() {
  const g = new THREE.Group()
  g.add(cyl(0.5, 0.5, 0.05, std('#d9b886', 0.5), 0, 0.42, 0, 24), cyl(0.05, 0.05, 0.4, std('#8a6a42'), 0, 0.2, 0, 8))
  g.add(cyl(0.05, 0.045, 0.09, std('#ffffff', 0.4), 0.15, 0.5, 0.05, 12))
  return g
}

/** The department's own corner: what the room does shows in what stands in it. */
export function themeProp(id, room) {
  switch (id) {
    case 'tasarim': return whiteboard(room)
    case 'yazilim': return serverRack()
    case 'sanat': return easel()
    case 'ses': return speakers()
    case 'yonetim': return trophyCase()
    case 'yayin': return crates()
    case 'anlati':
    case 'kalite':
    default: return bookshelf(room.color)
  }
}

export function slab(w, d) {
  const r = 2.6
  const shape = new THREE.Shape()
  shape.moveTo(-w / 2 + r, -d / 2)
  shape.lineTo(w / 2 - r, -d / 2); shape.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r)
  shape.lineTo(w / 2, d / 2 - r); shape.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2)
  shape.lineTo(-w / 2 + r, d / 2); shape.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r)
  shape.lineTo(-w / 2, -d / 2 + r); shape.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2)
  const depth = 0.9
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.12, bevelSegments: 2 })
  const m = new THREE.Mesh(geo, [std('#ecdcae', 0.98), std('#2a7f9e', 0.6)])
  m.rotation.x = -Math.PI / 2
  m.position.y = -0.2 - depth
  m.receiveShadow = true
  return m
}

export function shadowBlob(w, d) {
  const t = tex(128, 128, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 4, s / 2, s / 2, s / 2)
    gr.addColorStop(0, 'rgba(30,40,60,0.38)'); gr.addColorStop(1, 'rgba(30,40,60,0)')
    g.fillStyle = gr; g.fillRect(0, 0, s, s)
  })
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.25, d * 1.25), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }))
  m.rotation.x = -Math.PI / 2
  m.position.y = -1.4
  return m
}

// ---- cozy extras and glass --------------------------------------------------

export const glassMat = new THREE.MeshPhysicalMaterial({ color: '#d9eefc', transparent: true, opacity: 0.17, roughness: 0.04, metalness: 0, side: THREE.DoubleSide, depthWrite: false })
glassMat.userData.keep = true // module-wide, reused by every rebuild
const frameMat = std('#fffaf0', 0.5)
frameMat.userData.keep = true

/** A glass wall of `len` along x or z, with a thin frame and mullions. `skip` leaves a door gap [from, to] (0..len). */
export function glassWall(len, axis, color, skip) {
  const g = new THREE.Group()
  const H = 1.95
  const spans = skip ? [[0, skip[0]], [skip[1], len]] : [[0, len]]
  const place = (m, s, y) => { // s: distance along the wall from its start
    axis === 'x' ? m.position.set(s, y, 0) : m.position.set(0, y, s)
    return m
  }
  const dims = (l, t, h) => (axis === 'x' ? [l, h, t] : [t, h, l])
  for (const [a, b] of spans) {
    if (b - a < 0.05) continue
    const pane = new THREE.Mesh(new THREE.BoxGeometry(...dims(b - a, 0.02, H - 0.2)), glassMat)
    place(pane, (a + b) / 2, H / 2 + 0.05)
    pane.renderOrder = 5
    g.add(pane)
    for (const y of [0.1, H]) g.add(place(box(...dims(b - a, 0.06, 0.07), frameMat, 0, 0, 0, false), (a + b) / 2, y))
    const n = Math.max(1, Math.round((b - a) / 1.3))
    for (let i = 0; i <= n; i++) g.add(place(box(...dims(0.06, 0.06, H), frameMat, 0, 0, 0, false), a + ((b - a) * i) / n, H / 2 + 0.05))
  }
  if (skip) {
    const c = std(color, 0.6)
    for (const s of skip) g.add(place(box(...dims(0.1, 0.1, H + 0.1), c, 0, 0, 0), s, H / 2 + 0.05))
    g.add(place(box(...dims(skip[1] - skip[0] + 0.1, 0.1, 0.1), c, 0, 0, 0), (skip[0] + skip[1]) / 2, H + 0.1))
  }
  return g
}

export function curtain(color, h = 1.4) {
  const g = new THREE.Group()
  const m = std(tint(color, 0.55), 0.95)
  for (let i = 0; i < 4; i++) g.add(box(0.07, h, 0.1, m, i * 0.07, 0, 0.02 * (i % 2)))
  g.children.forEach(c => { c.castShadow = false })
  return g
}

export function floatingShelf(color) {
  const g = new THREE.Group()
  g.add(box(1.0, 0.04, 0.22, std('#b88957', 0.7), 0, 0, 0))
  for (let i = 0; i < 5; i++) g.add(box(0.05, 0.2 + (i % 3) * 0.05, 0.14, std(new THREE.Color().setHSL((i * 0.19 + 0.05) % 1, 0.5, 0.62), 0.8), -0.4 + i * 0.07, 0.12 + (i % 3) * 0.025, 0, false))
  const pot = cyl(0.06, 0.05, 0.1, std('#c2825a'), 0.3, 0.07, 0, 10)
  const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.09, 1), std('#5aa468', 0.9))
  leaf.position.set(0.3, 0.2, 0)
  g.add(pot, leaf)
  void color
  return g
}

export function floorLamp() {
  const g = new THREE.Group()
  g.add(cyl(0.16, 0.18, 0.03, std('#394150', 0.5, 0.4), 0, 0.015, 0, 16), cyl(0.015, 0.015, 1.45, std('#394150', 0.5, 0.4), 0, 0.75, 0, 8))
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.24, 0.34, 18, 1, true), new THREE.MeshStandardMaterial({ color: '#ffe2b0', emissive: '#ffb860', emissiveIntensity: 0.9, roughness: 0.8, side: THREE.DoubleSide }))
  shade.position.y = 1.6
  g.add(shade)
  return g
}

export function wallClock() {
  const g = new THREE.Group()
  g.add(cyl(0.2, 0.2, 0.05, std('#fffdf8', 0.5), 0, 0, 0, 24))
  g.children[0].rotation.x = Math.PI / 2
  const h1 = box(0.02, 0.12, 0.01, std('#222'), 0, 0.05, 0.03, false), h2 = box(0.015, 0.16, 0.01, std('#222'), 0.05, 0.03, 0.03, false)
  h2.rotation.z = -1.0
  g.add(h1, h2)
  return g
}

export function coffeeStation() {
  const g = new THREE.Group()
  g.add(box(1.1, 0.06, 0.5, std('#d9b886', 0.6), 0, 0.85, 0))
  g.add(box(0.06, 0.82, 0.46, std('#9b7a52'), -0.5, 0.41, 0), box(0.06, 0.82, 0.46, std('#9b7a52'), 0.5, 0.41, 0))
  g.add(box(0.3, 0.36, 0.28, std('#3a4252', 0.4, 0.3), -0.25, 1.06, 0))
  g.add(box(0.2, 0.04, 0.2, std('#8c1d18', 0.5), -0.25, 1.26, 0))
  for (const x of [0.1, 0.25, 0.4]) g.add(cyl(0.04, 0.035, 0.08, std(x > 0.2 ? '#f97316' : '#ffffff', 0.4), x, 0.92, 0.04, 10))
  return g
}

export function printer() {
  const g = new THREE.Group()
  g.add(box(0.9, 0.8, 0.5, std('#a8754c', 0.7), 0, 0.4, 0))
  g.add(box(0.6, 0.3, 0.42, std('#e7e9ee', 0.5), 0, 0.95, 0), box(0.5, 0.02, 0.3, std('#ffffff', 0.9), 0, 1.12, 0.1, false))
  return g
}

export function pouf(color) {
  const g = new THREE.Group()
  g.add(cyl(0.3, 0.34, 0.4, std(tint(color, 0.1), 0.95), 0, 0.2, 0, 20))
  return g
}

export function bench(color) {
  const g = new THREE.Group()
  g.add(box(1.4, 0.08, 0.42, std('#c9a26a', 0.7), 0, 0.45, 0), box(0.08, 0.42, 0.38, std('#394150', 0.5), -0.6, 0.21, 0), box(0.08, 0.42, 0.38, std('#394150', 0.5), 0.6, 0.21, 0))
  g.add(box(0.4, 0.1, 0.3, std(tint(color, 0.2), 0.95), -0.3, 0.54, 0, false))
  return g
}

export function waterCooler() {
  const g = new THREE.Group()
  g.add(box(0.36, 0.9, 0.36, std('#e7edf5', 0.5), 0, 0.45, 0))
  const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.4, 16), new THREE.MeshStandardMaterial({ color: '#9fd3f5', transparent: true, opacity: 0.6, roughness: 0.1 }))
  bottle.position.y = 1.1
  g.add(bottle)
  return g
}

/** A thin light strip down a corridor, like a runner rug. */
export function runner(len, axis) {
  const t = tex(32, 128, (g, w, h) => {
    g.fillStyle = '#f3e7d2'; g.fillRect(0, 0, w, h)
    g.fillStyle = '#d9b88a'; g.fillRect(0, 0, 3, h); g.fillRect(w - 3, 0, 3, h)
    g.fillStyle = '#e8d3b0'; g.fillRect(8, 0, w - 16, h)
  }, [1, len / 2])
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.9, len), new THREE.MeshStandardMaterial({ map: t, roughness: 1 }))
  m.rotation.x = -Math.PI / 2
  m.rotation.z = axis === 'x' ? Math.PI / 2 : 0
  m.receiveShadow = true
  return m
}
