// Starts the office server if it is not running, then prints its address.
import http from 'node:http'
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.STUDIO_OFFICE_PORT) || JSON.parse(fs.readFileSync(path.join(HERE, 'roster.json'), 'utf8')).port

const up = () => new Promise(resolve => {
  const req = http.get({ host: '127.0.0.1', port: PORT, path: '/api/ping', timeout: 600 }, res => { res.resume(); resolve(res.statusCode === 200) })
  req.on('error', () => resolve(false))
  req.on('timeout', () => { req.destroy(); resolve(false) })
})

if (!(await up())) {
  spawn(process.execPath, [path.join(HERE, 'server.mjs')], { detached: true, stdio: 'ignore', windowsHide: true }).unref()
  for (let i = 0; i < 20 && !(await up()); i++) await new Promise(r => setTimeout(r, 250))
}
// Opening the office from a session makes that session the one it follows.
const session = process.env.CLAUDE_CODE_SESSION_ID
if (session && (await up())) {
  await new Promise(resolve => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path: '/event', method: 'POST', headers: { 'content-type': 'application/json' }, timeout: 800 }, res => { res.resume(); resolve() })
    req.on('error', resolve)
    req.end(JSON.stringify({ hook_event_name: 'OfficeBind', session_id: session, cwd: process.cwd() }))
  })
}
console.log((await up()) ? `Agentarium: http://127.0.0.1:${PORT}/${session ? `?s=${encodeURIComponent(session)}` : ''}` : 'Agentarium failed to start')
