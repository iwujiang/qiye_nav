import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp, defineEventHandler, toWebHandler } from 'h3'
import { readLimitedBody } from '../server/core/request-body.ts'

const web = toWebHandler(createApp().use(defineEventHandler(async event => {
  try { return await readLimitedBody(event, 64) } catch (e: any) { event.node.res.statusCode = e.statusCode || 400; return { error: e.message } }
})))

test('无Content-Length或伪造较小长度时仍按实际字节拦截流式请求', async () => {
  for (const headers of [{}, { 'content-length': '1' }]) {
    const stream = new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('{"value":"')); controller.enqueue(new TextEncoder().encode('x'.repeat(80) + '"}')); controller.close() } })
    const response = await web(new Request('http://localhost/', { method: 'POST', body: stream, headers, duplex: 'half' } as RequestInit))
    assert.equal(response.status, 413)
  }
})
test('大小以UTF-8字节计，合法JSON成功，非法JSON和非对象拒绝', async () => {
  for (const [body, status] of [[JSON.stringify({ value: '中文' }), 200], [JSON.stringify({ value: '中'.repeat(30) }), 413], ['{bad', 400], ['[]', 400]] as const) {
    const response = await web(new Request('http://localhost/', { method: 'POST', body }))
    assert.equal(response.status, status)
  }
})

test('超过1MB的JSON在Worker中解析，正确返回内容且非法文件仍拒绝',async()=>{
 const large=toWebHandler(createApp().use(defineEventHandler(async event=>{
  try{const body=await readLimitedBody(event,2*1024*1024);return {length:body.value.length}}catch(e:any){event.node.res.statusCode=e.statusCode||400;return {error:e.message}}
 })))
 const value='x'.repeat(1100000)
 const good=await large(new Request('http://localhost/',{method:'POST',body:JSON.stringify({value})}))
 assert.equal(good.status,200);assert.equal((await good.json()).length,value.length)
 const bad=await large(new Request('http://localhost/',{method:'POST',body:'{"value":"'+value}))
 assert.equal(bad.status,400)
})
