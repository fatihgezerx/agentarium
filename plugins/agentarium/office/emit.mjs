// Hook entry: forwards the hook's JSON to the local office. Never fails the hook, never prints.
// On SessionStart it also starts the server if none runs.
import http from 'node:http'
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.STUDIO_OFFICE_PORT) || JSON.parse(fs.readFileSync(path.join(HERE, 'roster.json'), 'utf8')).port

function post(body) {
  return new Promise(resolve => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path: '/event', method: 'POST', headers: { 'content-type': 'application/json' }, timeout: 800 }, res => { res.resume(); resolve(true) })
    req.on('error', () => resolve(false))
    req.on('timeout', () => { req.destroy(); resolve(false) })
    req.end(body)
  })
}

let input = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', c => { input += c })
process.stdin.on('end', async () => {
  try {
    // runs the office started itself say so, so they are counted as the CEO's work
    const body = process.env.STUDIO_OFFICE_RUN ? JSON.stringify({ ...JSON.parse(input), office_run: process.env.STUDIO_OFFICE_RUN }) : input
    const sent = await post(body)
    if (!sent && JSON.parse(input).hook_event_name === 'SessionStart') {
      spawn(process.execPath, [path.join(HERE, 'server.mjs')], { detached: true, stdio: 'ignore', windowsHide: true }).unref()
      await new Promise(r => setTimeout(r, 700))
      await post(body)
    }
  } catch { /* a dead office must not break a session */ }
  process.exit(0)
})
