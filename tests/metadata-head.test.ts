import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {readMetadataHead} from '../server/core/metadata-head.ts'
import {parseHTML} from 'linkedom'
test('大网页只读取头部，跨数据块提取名称描述图标',async()=>{const stream=Readable.from([Buffer.from('<html><head><title>网站名称</title><meta name="description" content="网站描述"><link rel="icon" href="/new.ico"></he'),Buffer.from('ad><body>'+ 'x'.repeat(2*1024*1024))]);const html=await readMetadataHead(stream);const {document}=parseHTML(html);assert.equal(document.querySelector('title')?.textContent,'网站名称');assert.equal(document.querySelector('meta')?.getAttribute('content'),'网站描述');assert.equal(document.querySelector('link')?.getAttribute('href'),'/new.ico');assert(!html.includes('<body>'));assert(stream.destroyed)})
test('无头部结束标签时达到上限仍返回已读取的信息',async()=>{const html=await readMetadataHead(Readable.from([Buffer.from('<head><title>网站</title>'+ 'x'.repeat(2048))]),128);assert(html.includes('<title>网站</title>'));assert(Buffer.byteLength(html)<=128)})
test('body标签和正常结束均可完成读取，空内容及网络异常仍报错',async()=>{assert.equal(await readMetadataHead(Readable.from(['<title>A</title><body class="main">正文'])),'<title>A</title>');assert.equal(await readMetadataHead(Readable.from(['<title>A</title>'])),'<title>A</title>');await assert.rejects(readMetadataHead(Readable.from([])),/内容为空/);const stream=new Readable({read(){this.destroy(new Error('断开'))}});await assert.rejects(readMetadataHead(stream),/断开/)})
