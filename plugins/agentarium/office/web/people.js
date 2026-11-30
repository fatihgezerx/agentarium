// Characters at their desks. A "skin" builds the body; this file adds the chair, the glow ring, the
// sleepy z's and the typing/napping pose that every skin shares. The built-in skin is a chubby penguin.
// More skins (any .js file in ~/.claude/agentarium/skins/) register themselves with registerSkin().
import * as THREE from 'three'
import { box, std, tint } from './props.js'

export { THREE, box, std }

function hash(s) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

let zzzTex = null
function zzz() {
  if (zzzTex) return zzzTex
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')
  g.fillStyle = '#5b6b82'
  g.font = '800 54px system-ui, sans-serif'
  g.textAlign = 'center'; g.textBaseline = 'middle'
  g.fillText('z', 32, 36)
  zzzTex = new THREE.CanvasTexture(c)
  zzzTex.colorSpace = THREE.SRGBColorSpace

  return zzzTex
}

// ---- helpers for skins ----------------------------------------------------------------------------

const sphereCache = new Map()
const sphere = r => {
  if (!sphereCache.has(r)) {
    const g = new THREE.SphereGeometry(r, 16, 12)
    g.userData.keep = true // shared by every character and every rebuild
    sphereCache.set(r, g)
  }
  return sphereCache.get(r)
}

/** A shaded ellipsoid: radius, material, position, then x/y/z stretch. */
export const ball = (r, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => {
  const m = new THREE.Mesh(sphere(r), mat)
  m.position.set(x, y, z)
  m.scale.set(sx, sy, sz)
  m.castShadow = true
  m.receiveShadow = true
  return m
}

/** A box with rounded edges and corners. */
export function rbox(w, h, d, r, mat, x = 0, y = 0, z = 0) {
  const g = new THREE.BoxGeometry(w, h, d, 10, 10, 10)
  const p = g.attributes.position
  const v = new THREE.Vector3()
  const inner = new THREE.Vector3(w / 2 - r, h / 2 - r, d / 2 - r)
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const c = v.clone().clamp(inner.clone().negate(), inner)
    const dir = v.sub(c)
    if (dir.lengthSq() > 0) dir.setLength(r)
    p.setXYZ(i, c.x + dir.x, c.y + dir.y, c.z + dir.z)
  }
  g.computeVertexNormals()
  const m = new THREE.Mesh(g, mat)
  m.position.set(x, y, z)
  m.castShadow = true
  m.receiveShadow = true
  return m
}

/** A rod between two points (limbs, antennae, stalks). */
export function limb(r, len, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), mat)
  m.position.set(x, y, z)
  m.castShadow = true
  return m
}

const matCache = new Map()
/** A soft, slightly sheeny material, shared by every character (never disposed on rebuild). */
export function cmat(hex, rough = 0.55, sheen = 0.6) {
  const k = hex + rough + sheen
  if (!matCache.has(k)) {
    const m = new THREE.MeshPhysicalMaterial({ color: hex, roughness: rough, sheen, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.5 })
    m.userData.keep = true
    matCache.set(k, m)
  }
  return matCache.get(k)
}
/** A flat, unlit material (eye shine, drawn details). */
export function flat(hex, opts = {}) {
  const k = 'flat' + hex + JSON.stringify(opts)
  if (!matCache.has(k)) {
    const m = new THREE.MeshBasicMaterial({ color: hex, ...opts })
    m.userData.keep = true
    matCache.set(k, m)
  }
  return matCache.get(k)
}

/** A shoulder + elbow pair that hangs from `parent` and is moved by the shared typing pose. */
export function arm(parent, side, upper, lower, x, y, z = 0, elbowY = -0.28) {
  const shoulder = new THREE.Group()
  shoulder.position.set(side * x, y, z)
  shoulder.add(upper)
  const elbow = new THREE.Group()
  elbow.position.y = elbowY
  elbow.add(lower)
  shoulder.add(elbow)
  parent.add(shoulder)
  return { shoulder, elbow, side }
}

// ---- skins ----------------------------------------------------------------------------------------

export const skins = new Map()
/** skin = { id, name: {en, tr}, defaultFor?: 'ceo' | 'agent', scale?, build(ctx) -> { torso, head, arms, eyeOpen, eyeShut, extra? } } */
export const registerSkin = skin => { skins.set(skin.id, skin) }
export const skinList = () => [...skins.values()]

const shared = {}
const penguin = {
  id: 'penguin',
  name: { en: 'Penguin', tr: 'Penguen' },
  build({ root }) {
    const soft = cmat
    const dark = soft('#2a3145'), white = soft('#fbfbf8', 0.7), orange = soft('#ffa53a', 0.5)
    const eyeM = (shared.eyeM ??= flatStd('#10131c', 0.15)), iris = (shared.iris ??= flatStd('#4a2a22', 0.2))
    const shineM = flat('#ffffff'), blushM = flat('#ff9db1', { transparent: true, opacity: 0.65, depthWrite: false })

    // feet stick out front, tail behind
    for (const s of [-1, 1]) root.add(ball(0.12, orange, s * 0.15, 0.5, -0.32, 1.15, 0.32, 1.7))
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.22, 10), dark)
    tail.rotation.x = Math.PI / 2 + 0.4
    tail.position.set(0, 0.56, 0.34)
    tail.castShadow = true
    root.add(tail)

    // body: one big round blob, a large white belly in front
    const torso = new THREE.Group()
    torso.position.set(0, 0.5, 0)
    torso.add(ball(0.34, dark, 0, 0.3, 0.02, 1.02, 1.08, 0.96))
    torso.add(ball(0.3, white, 0, 0.27, -0.12, 0.92, 1.12, 0.7))

    const head = new THREE.Group()
    head.position.set(0, 0.6, 0)
    head.add(ball(0.31, dark, 0, 0.2, 0, 1.18, 0.96, 1)) // wide head, merged into the body
    for (const s of [-1, 1]) head.add(ball(0.16, white, s * 0.11, 0.13, -0.18, 1, 0.95, 0.66)) // white cheeks
    head.add(ball(0.12, white, 0, 0.08, -0.22, 1.5, 0.8, 0.66))
    head.add(ball(0.06, orange, 0, 0.115, -0.335, 1.5, 0.7, 1), ball(0.045, orange, 0, 0.085, -0.325, 1.4, 0.55, 0.9)) // flat beak
    for (const s of [-1, 1]) {
      const blush = new THREE.Mesh(new THREE.CircleGeometry(0.05, 18), blushM)
      blush.position.set(s * 0.215, 0.075, -0.24)
      blush.rotation.y = s * -0.6
      head.add(blush)
    }
    const eyeOpen = new THREE.Group(), eyeShut = new THREE.Group()
    for (const s of [-1, 1]) {
      const x = s * 0.115
      eyeOpen.add(ball(0.075, iris, x, 0.2, -0.265, 1, 1.12, 0.55))
      eyeOpen.add(ball(0.045, eyeM, x, 0.2, -0.292, 1, 1.1, 0.5))
      const shine = ball(0.022, shineM, x - s * 0.02, 0.232, -0.315)
      const shine2 = ball(0.011, shineM, x + s * 0.025, 0.17, -0.318)
      shine.castShadow = shine2.castShadow = false
      eyeOpen.add(shine, shine2)
      const lid = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 6, 14, Math.PI), eyeM)
      lid.position.set(x, 0.19, -0.29)
      lid.rotation.z = Math.PI
      eyeShut.add(lid)
    }
    head.add(eyeOpen, eyeShut)
    for (let i = 0; i < 3; i++) { // little feather tuft
      const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.14, 8), dark)
      tuft.position.set((i - 1) * 0.05, 0.5, -0.03)
      tuft.rotation.z = (i - 1) * -0.4
      head.add(tuft)
    }
    torso.add(head)

    const flipper = side => arm(torso, side,
      new THREE.Group().add(ball(0.1, dark, side * 0.04, -0.15, 0, 0.55, 1.75, 0.9), ball(0.07, white, side * -0.002, -0.17, -0.025, 0.4, 1.5, 0.5)),
      ball(0.05, dark, 0, -0.02, 0, 0.9, 1.3, 0.8), 0.33, 0.5, -0.04)
    const arms = [-1, 1].map(flipper)
    root.add(torso)
    return { torso, head, arms, eyeOpen, eyeShut }
  },
}
function flatStd(hex, rough) {
  const m = new THREE.MeshStandardMaterial({ color: hex, roughness: rough })
  m.userData.keep = true
  return m
}
registerSkin(penguin)

// ---- the person: chair + skin + shared pose ----------------------------------------------------------

export function makePerson(key, color, skinId = 'penguin') {
  const h = hash(key)
  const skin = skins.get(skinId) ?? penguin

  const root = new THREE.Group()
  root.position.set(0, 0, -0.62)
  root.rotation.y = Math.PI + 0.55 // faces the camera: it looks down the hallway from +x/+z
  root.scale.setScalar((1.04 + ((h >> 11) % 9) / 100) * (skin.scale ?? 1))

  // chair behind the character (+z local)
  const seatColor = std(tint(color, 0.2), 0.8)
  root.add(box(0.52, 0.07, 0.5, seatColor, 0, 0.44, 0.04))
  root.add(box(0.5, 0.5, 0.07, seatColor, 0, 0.72, 0.32))
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.4, 8), std('#394150', 0.5, 0.4))
  post.position.set(0, 0.22, 0.04)
  root.add(post)
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2
    const leg = box(0.3, 0.03, 0.045, std('#394150', 0.5, 0.4), Math.cos(a) * -0.15, 0.03, 0.04 + Math.sin(a) * 0.15)
    leg.rotation.y = a
    root.add(leg)
  }

  const { torso, head, arms, eyeOpen, eyeShut, extra } = skin.build({ root, color, h })

  const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.74, 44), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }))
  ring.rotation.x = -Math.PI / 2
  ring.position.set(0, 0.025, -0.2)
  root.add(ring)

  const zs = [0, 1, 2].map(() => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: zzz(), transparent: true, depthWrite: false }))
    root.add(s)
    return s
  })

  const proxy = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.7, 1.2), new THREE.MeshBasicMaterial({ visible: false }))
  proxy.position.set(0, 0.85, -0.15)
  proxy.userData.key = key
  root.add(proxy)

  const phase = (h % 628) / 100
  const person = {
    key, root, ring, proxy, w: 0, phase, skin: skin.id,
    pose(t, dt, goal) {
      person.w += (goal - person.w) * Math.min(1, dt * 4)
      const w = person.w
      const type = Math.sin(t * 14 + phase)
      torso.rotation.x = THREE.MathUtils.lerp(0.02, -0.16, w)
      head.rotation.x = THREE.MathUtils.lerp(-0.2 + Math.sin(t * 1.2 + phase) * 0.03, -0.06 + Math.sin(t * 2.3 + phase) * 0.05, w)
      head.rotation.z = THREE.MathUtils.lerp(0.18, Math.sin(t * 0.9 + phase) * 0.06, w)
      for (const { shoulder, elbow, side, reach = 1.2 } of arms) {
        shoulder.rotation.x = THREE.MathUtils.lerp(0.1, reach, w)
        shoulder.rotation.z = side * THREE.MathUtils.lerp(0.2, 0.05, w)
        elbow.rotation.x = type * (side > 0 ? 1 : -1) * 0.22 * w
      }
      root.position.y = Math.abs(Math.sin(t * 7 + phase)) * 0.015 * w
      torso.scale.set(1 + Math.sin(t * 1.6 + phase) * 0.012 * (1 - w), 1 + Math.sin(t * 1.6 + phase) * 0.016 * (1 - w), 1)
      const blink = w > 0.5 && Math.sin(t * 0.9 + phase * 3) > 0.985
      eyeOpen.visible = w > 0.5 && !blink
      eyeShut.visible = !eyeOpen.visible
      extra?.(t, w, eyeOpen.visible)
      ring.material.opacity = w * (0.5 + Math.sin(t * 4) * 0.2)
      zs.forEach((s, i) => {
        const k = (t * 0.45 + i / 3 + phase) % 1
        s.visible = w < 0.5
        s.position.set(0.15 + k * 0.3, 1.35 + k * 0.5, -0.12)
        s.material.opacity = Math.sin(k * Math.PI) * 0.95
        s.scale.setScalar(0.16 + k * 0.2)
      })
    },
  }

  return person
}
