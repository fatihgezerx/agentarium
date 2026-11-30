// The aquarium around the office: glass tank, water, seabed with seaweed and coral, fish, bubbles and light rays.
import * as THREE from 'three'

const WATER_H = 9
const rand = seed => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646 // small seeded generator: the same sea every time

const mat = (color, rough = 0.7) => new THREE.MeshStandardMaterial({ color, roughness: rough })
const shared = new Map()
const colorMat = c => { if (!shared.has(c)) shared.set(c, mat(c)); return shared.get(c) }

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

export function sandTexture() {
  return canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#ecdcae'; g.fillRect(0, 0, w, h)
    for (let y = 0; y < h; y += 14) {
      g.strokeStyle = 'rgba(190,160,100,0.28)'; g.lineWidth = 3
      g.beginPath()
      for (let x = 0; x <= w; x += 8) g.lineTo(x, y + Math.sin(x * 0.05 + y) * 3)
      g.stroke()
    }
    const r = rand(7)
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(150,120,70,${0.12 + r() * 0.15})`; g.fillRect(r() * w, r() * h, 2, 2) }
  })
}

function bubbleTexture() {
  return canvasTexture(64, 64, (g, w) => {
    const gr = g.createRadialGradient(w * 0.38, w * 0.35, 2, w / 2, w / 2, w / 2)
    gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.55, 'rgba(190,240,255,0.18)'); gr.addColorStop(0.9, 'rgba(255,255,255,0.65)'); gr.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = gr; g.fillRect(0, 0, w, w)
  })
}

// ---- things that live in the sea ---------------------------------------------------

function seaweed(rnd, color) {
  const g = new THREE.Group()
  const blades = 3 + Math.floor(rnd() * 3)
  const swayers = []
  for (let b = 0; b < blades; b++) {
    let parent = new THREE.Group()
    parent.position.set((rnd() - 0.5) * 0.6, 0, (rnd() - 0.5) * 0.6)
    g.add(parent)
    const root = parent
    const height = 0.55 + rnd() * 0.45
    for (let i = 0; i < 5; i++) {
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.07 * (1 - i * 0.14), 0.085 * (1 - i * 0.12), height, 6), colorMat(color))
      seg.position.y = height / 2
      seg.castShadow = true
      const joint = new THREE.Group()
      joint.add(seg)
      parent.add(joint)
      const next = new THREE.Group()
      next.position.y = height
      joint.add(next)
      swayers.push({ node: joint, phase: rnd() * 6, k: 0.07 + i * 0.015 })
      parent = next
    }
    void root
  }
  g.userData.sway = swayers
  return g
}

function coral(rnd) {
  const g = new THREE.Group()
  const palette = ['#ff7a8a', '#ff9f5a', '#c77dff', '#ffd166', '#f94f9a']
  const c = palette[Math.floor(rnd() * palette.length)]
  const n = 5 + Math.floor(rnd() * 4)
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rnd()
    const len = 0.5 + rnd() * 0.6
    const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.11, len, 7), colorMat(c))
    branch.position.set(Math.cos(a) * 0.18, len / 2, Math.sin(a) * 0.18)
    branch.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5)
    branch.castShadow = true
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), colorMat(c))
    tip.position.y = len / 2
    branch.add(tip)
    g.add(branch)
  }
  return g
}

function rock(rnd) {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.35 + rnd() * 0.45, 0), mat(['#8c9aa6', '#7a8b96', '#a39b8b'][Math.floor(rnd() * 3)], 0.95))
  m.scale.set(1.2, 0.7 + rnd() * 0.4, 1)
  m.rotation.set(rnd(), rnd() * 6, rnd())
  m.position.y = 0.15
  m.castShadow = true
  m.receiveShadow = true
  return m
}

function shell(rnd) {
  const g = new THREE.Group()
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat(['#ffd6e0', '#ffe8b8', '#e8d4ff'][Math.floor(rnd() * 3)], 0.4))
  m.scale.set(1.2, 0.7, 1)
  m.castShadow = true
  g.add(m)
  return g
}

function fishMesh(color) {
  const g = new THREE.Group()
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 10), colorMat(color))
  body.scale.set(1.5, 0.82, 0.55)
  const pivot = new THREE.Group()
  pivot.position.x = -0.38
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.45, 4), colorMat(color))
  tail.rotation.z = Math.PI / 2
  tail.position.x = -0.2
  tail.scale.set(1, 1, 0.35)
  pivot.add(tail)
  const fin = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.3, 4), colorMat(color))
  fin.position.set(0, 0.26, 0)
  fin.scale.set(1, 1, 0.3)
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), colorMat('#101820'))
    eye.position.set(0.28, 0.07, s * 0.14)
    g.add(eye)
  }
  g.add(body, pivot, fin)
  g.userData.tail = pivot
  return g
}

const FISH_COLORS = ['#ff8a3d', '#ffd23f', '#4cc9f0', '#f72585', '#9d4edd', '#80ed99', '#ff6b6b', '#fff3b0']

/** Builds the sea around a building `size.w` by `size.d`. `update(t, dt)` moves it; `dispose()` frees it. */
export function buildSea(scene, size) {
  const group = new THREE.Group()
  const tw = size.w + 7, td = size.d + 7
  const rnd = rand(1234)

  // ---- tank: water, glass, frame ----
  const water = new THREE.Mesh(new THREE.BoxGeometry(tw - 0.2, WATER_H, td - 0.2), new THREE.MeshBasicMaterial({ color: '#2fb4d8', transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide }))
  water.position.y = WATER_H / 2 - 0.2
  water.renderOrder = 8
  group.add(water)

  const glassMat = new THREE.MeshPhysicalMaterial({ color: '#cdeefa', transparent: true, opacity: 0.1, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide })
  const frameMat = mat('#3fa9c9', 0.45)
  const bars = []
  const bar = (w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), frameMat); m.position.set(x, y, z); m.castShadow = true; group.add(m); bars.push(m) }
  const top = WATER_H - 0.2
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) bar(0.16, WATER_H + 0.2, 0.16, sx * tw / 2, WATER_H / 2 - 0.2, sz * td / 2) // corner posts
  for (const sz of [-1, 1]) bar(tw + 0.16, 0.14, 0.16, 0, top, sz * td / 2)
  for (const sx of [-1, 1]) bar(0.16, 0.14, td + 0.16, sx * tw / 2, top, 0)
  for (const [w, d, x, z] of [[tw, 0.05, 0, td / 2], [tw, 0.05, 0, -td / 2], [0.05, td, tw / 2, 0], [0.05, td, -tw / 2, 0]]) {
    const pane = new THREE.Mesh(new THREE.BoxGeometry(w, WATER_H, d), glassMat)
    pane.position.set(x, WATER_H / 2 - 0.2, z)
    pane.renderOrder = 9
    group.add(pane)
  }

  // water surface, gently moving
  const surfGeo = new THREE.PlaneGeometry(tw, td, 40, 40)
  surfGeo.rotateX(-Math.PI / 2)
  const surf = new THREE.Mesh(surfGeo, new THREE.MeshBasicMaterial({ color: '#c8f4ff', transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }))
  surf.position.y = top
  surf.renderOrder = 9
  group.add(surf)
  const base = surfGeo.attributes.position.array.slice()

  // ---- seabed decor around and between the rooms ----
  const decor = new THREE.Group()
  group.add(decor)
  const swayers = []
  const onSand = (obj, x, z, s = 1) => { obj.position.set(x, 0, z); obj.scale.setScalar(s); obj.rotation.y = rnd() * 6; decor.add(obj); return obj }
  const margin = 3.4
  for (let i = 0; i < 46; i++) {
    // a band around the building, outside its footprint
    const side = Math.floor(rnd() * 4)
    const along = (rnd() - 0.5) * 2
    const out = size.w / 2 + 0.6 + rnd() * margin
    const outZ = size.d / 2 + 0.6 + rnd() * margin
    const [x, z] = side === 0 ? [along * (size.w / 2 + margin), -outZ] : side === 1 ? [along * (size.w / 2 + margin), outZ] : side === 2 ? [-out, along * (size.d / 2 + margin)] : [out, along * (size.d / 2 + margin)]
    if (Math.abs(x) > tw / 2 - 0.6 || Math.abs(z) > td / 2 - 0.6) continue
    const roll = rnd()
    const obj = roll < 0.4 ? seaweed(rnd, ['#2f9e5b', '#3dbd6a', '#1f8a4c'][Math.floor(rnd() * 3)]) : roll < 0.65 ? coral(rnd) : roll < 0.85 ? rock(rnd) : shell(rnd)
    onSand(obj, x, z, 0.9 + rnd() * 0.8)
    if (obj.userData.sway) swayers.push(...obj.userData.sway)
  }

  // ---- fish ----
  const schools = [
    { cx: 0, cz: 0, rx: size.w * 0.62, rz: size.d * 0.62, y: 5.2, speed: 0.12, dir: 1, n: 6 },
    { cx: 0, cz: 0, rx: size.w * 0.55, rz: size.d * 0.7, y: 6.6, speed: 0.09, dir: -1, n: 5 },
    { cx: -size.w * 0.1, cz: size.d * 0.05, rx: size.w * 0.7, rz: size.d * 0.5, y: 3.6, speed: 0.15, dir: 1, n: 4 },
    { cx: size.w * 0.1, cz: 0, rx: size.w * 0.45, rz: size.d * 0.45, y: 7.4, speed: 0.1, dir: -1, n: 5 },
  ].map((s, si) => ({ ...s, phase: si * 1.7, fish: Array.from({ length: s.n }, (_, i) => { const f = fishMesh(FISH_COLORS[(si * 3 + i) % FISH_COLORS.length]); f.scale.setScalar(0.7 + rnd() * 0.5); group.add(f); return f }) }))

  // ---- bubbles ----
  const BUBBLES = 220
  const bpos = new Float32Array(BUBBLES * 3)
  const bmeta = Array.from({ length: BUBBLES }, () => ({ x: (rnd() - 0.5) * (tw - 2), z: (rnd() - 0.5) * (td - 2), speed: 0.5 + rnd() * 0.9, phase: rnd() * 6 }))
  bmeta.forEach((m, i) => { bpos[i * 3] = m.x; bpos[i * 3 + 1] = rnd() * top; bpos[i * 3 + 2] = m.z })
  const bgeo = new THREE.BufferGeometry()
  bgeo.setAttribute('position', new THREE.BufferAttribute(bpos, 3))
  const bubbles = new THREE.Points(bgeo, new THREE.PointsMaterial({ map: bubbleTexture(), size: 0.3, transparent: true, depthWrite: false, opacity: 0.85 }))
  bubbles.frustumCulled = false
  bubbles.renderOrder = 10
  group.add(bubbles)

  // ---- light rays from the surface ----
  const rays = Array.from({ length: 7 }, () => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.4 + rnd() * 1.6, WATER_H + 2), new THREE.MeshBasicMaterial({ color: '#f0fdff', transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }))
    m.position.set((rnd() - 0.5) * tw * 0.9, WATER_H / 2, (rnd() - 0.5) * td * 0.9)
    m.rotation.set(0, rnd() * 3, 0.28 * (rnd() < 0.5 ? -1 : 1))
    m.renderOrder = 7
    group.add(m)
    return { m, phase: rnd() * 6 }
  })

  scene.add(group)

  return {
    group,
    update(t, dt) {
      for (const s of swayers) s.node.rotation.z = Math.sin(t * 1.1 + s.phase) * s.k
      for (const s of schools) s.fish.forEach((f, i) => {
        const a = s.phase + t * s.speed * s.dir + i * 0.42
        const x = s.cx + s.rx * Math.cos(a), z = s.cz + s.rz * Math.sin(a)
        f.position.set(x, s.y + Math.sin(t * 0.8 + i + s.phase) * 0.45, z)
        f.rotation.y = Math.atan2(-s.rz * Math.cos(a) * s.dir, -s.rx * Math.sin(a) * s.dir)
        f.userData.tail.rotation.y = Math.sin(t * 7 + i * 1.3) * 0.5
      })
      const p = bgeo.attributes.position.array
      bmeta.forEach((m, i) => {
        p[i * 3 + 1] += m.speed * dt
        if (p[i * 3 + 1] > top) p[i * 3 + 1] = 0
        p[i * 3] = m.x + Math.sin(t * 1.3 + m.phase) * 0.18
        p[i * 3 + 2] = m.z + Math.cos(t * 1.1 + m.phase) * 0.18
      })
      bgeo.attributes.position.needsUpdate = true
      for (const r of rays) r.m.material.opacity = 0.035 + (Math.sin(t * 0.5 + r.phase) + 1) * 0.02
      const sp = surfGeo.attributes.position.array
      for (let i = 0; i < sp.length; i += 3) sp[i + 1] = Math.sin(base[i] * 0.45 + t * 1.2) * 0.07 + Math.cos(base[i + 2] * 0.5 + t * 0.9) * 0.07
      surfGeo.attributes.position.needsUpdate = true
    },
    dispose() {
      scene.remove(group)
      group.traverse(o => {
        o.geometry?.dispose()
        const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : []
        for (const m of ms) if (!shared.has(m.color?.getStyle?.()) && !Object.values(Object.fromEntries(shared)).includes(m)) { m.map?.dispose?.(); m.dispose() }
      })
    },
  }
}
