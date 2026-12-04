import { getHeader, getRequestWebStream, type H3Event } from 'h3'
import { REQUEST_MAX_BYTES } from '../../shared/limits.ts'
import { fail } from './errors.ts'
import { Worker } from 'node:worker_threads'

function parseJSON(text: string): Promise<unknown> {
  if (Buffer.byteLength(text) < 1024 * 1024) return Promise.resolve(JSON.parse(text))
  return new Promise((resolve, reject) => {
    const worker = new Worker(`const {parentPort}=require('node:worker_threads');parentPort.once('message',text=>{try{parentPort.postMessage({value:JSON.parse(text)})}catch{parentPort.postMessage({error:true})}})`, { eval: true, resourceLimits: { maxOldGenerationSizeMb: 512 } })
    const timer = setTimeout(() => { void worker.terminate(); reject(new Error('JSON 解析超时，请缩小文件后重试')) }, 30000)
    worker.once('message', result => { clearTimeout(timer); void worker.terminate(); result.error ? reject(new SyntaxError('JSON 无效')) : resolve(result.value) })
    worker.once('error', e => { clearTimeout(timer); reject(e) })
    worker.once('exit', code => { clearTimeout(timer); if (code !== 0) reject(new Error('JSON 解析失败，请检查文件大小和内容')) })
    worker.postMessage(text)
  })
}

export async function readLimitedBody(event: H3Event, limit = REQUEST_MAX_BYTES): Promise<Record<string, any>> {
  const declared = Number(getHeader(event, 'content-length') || 0)
  if (!Number.isFinite(declared) || declared < 0 || declared > limit) fail(413, '请求内容超过大小限制')
  const stream = getRequestWebStream(event)
  if (!stream) return {}
  const reader = stream.getReader(), chunks: Buffer[] = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      const chunk = Buffer.from(value)
      size += chunk.length
      if (size > limit) { await reader.cancel().catch(() => {}); fail(413, '请求内容超过大小限制') }
      chunks.push(chunk)
    }
  } finally { reader.releaseLock() }
  if (!size) return {}
  try {
    const body = await parseJSON(Buffer.concat(chunks).toString('utf8'))
    if (!body || Array.isArray(body) || typeof body !== 'object') fail(400, '请求内容须为 JSON 对象')
    return body
  } catch (e) { if (e instanceof SyntaxError) fail(400, '请求内容不是有效的 JSON'); throw e }
}
