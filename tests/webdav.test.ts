import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {Store} from '../server/core/store.ts'
import {saveWebdav,webdavSettings,testWebdav,backupWebdav,runScheduledWebdav} from '../server/core/webdav.ts'

test('WebDAV 配置隐藏密码，测试连接并上传可恢复的完整备份',async()=>{
 const uploads:{url:string;body:string}[]=[],methods:string[]=[]
 let status=0
 const server=createServer(async(req,res)=>{
  methods.push(req.method||'')
  assert.equal(req.headers.authorization,'Basic '+Buffer.from('dav-user:app-password').toString('base64'))
  if(status){res.writeHead(status,{Location:'http://example.invalid/'});res.end();return}
  if(req.method==='MKCOL'){res.writeHead(201);res.end();return}
  if(req.method==='PROPFIND'){assert.equal(req.headers.depth,'0');res.writeHead(207,{'Content-Type':'application/xml'});res.end('<d:multistatus xmlns:d="DAV:"/>');return}
  const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk))
  assert.equal(req.headers['if-none-match'],'*')
  uploads.push({url:req.url!,body:Buffer.concat(chunks).toString()});res.writeHead(201);res.end()
 })
 server.listen(0,'127.0.0.1');await once(server,'listening')
 const store=new Store(':memory:')
 try{
  const admin=store.setup('admin','password-long-123');store.saveProfile(admin,{nickname:'管理员'})
  const address=server.address() as {port:number},url=`http://127.0.0.1:${address.port}/dav/backups`
  const saved=saveWebdav(store,{url,username:'dav-user',password:'app-password'})
  assert.equal(saved.url,url+'/');assert.equal(saved.hasPassword,true);assert.ok(!('password' in saved))
  saveWebdav(store,{url,username:'dav-user',password:''});assert.equal(webdavSettings(store).hasPassword,true)
  await testWebdav(store)
  const first=await backupWebdav(store),second=await backupWebdav(store)
  assert.notEqual(first.filename,second.filename);assert.equal(uploads.length,2)
  assert.equal(uploads[0]!.url,'/dav/backups/qiye-backups/'+first.filename)
  const backup=JSON.parse(uploads[0]!.body)
  assert.equal(backup.format,'qiye-backup-v1');assert.equal(backup.tables.users[0].nickname,'管理员')
  assert.ok(Array.isArray(backup.tables.settings));assert.ok(!('webdav_config' in backup.tables));assert.ok(!uploads[0]!.body.includes('app-password'))
  status=401;await assert.rejects(testWebdav(store),/认证失败/)
  status=404;await assert.rejects(backupWebdav(store),/目标路径不可用/)
  status=302;const count=methods.length;await assert.rejects(testWebdav(store),/发生跳转/);assert.equal(methods.length,count+1)
  assert.throws(()=>saveWebdav(store,{url:'file:///tmp/',username:'dav-user',password:'secret'}))
 }finally{store.db.close();server.closeAllConnections();await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()))}
})


test('自动备份每N天固定北京时间01:00执行，去重、补备份和重试',async()=>{
 const store=new Store(':memory:');let count=0
 const upload=async()=>{count++;return {ok:true,filename:'scheduled.json'}}
 const input={url:'https://dav.example.com/backups/',username:'user',password:'password',autoEnabled:true,backupDays:3}
 try{
  const saved=saveWebdav(store,input),first=saved.firstBackupAt
  assert.equal(new Date(first+8*3600000).toISOString().slice(11,16),'01:00')
  await runScheduledWebdav(store,first-1,upload);assert.equal(count,0)
  await Promise.all([runScheduledWebdav(store,first,upload),runScheduledWebdav(store,first,upload)])
  assert.equal(count,1)
  assert.equal(saveWebdav(store,{...input,password:''}).firstBackupAt,first)
  await runScheduledWebdav(store,first+86400000,upload);assert.equal(count,1)
  await runScheduledWebdav(store,first+3*86400000-1,upload);assert.equal(count,1)
  await runScheduledWebdav(store,first+3*86400000,upload);assert.equal(count,2)
  await runScheduledWebdav(store,first+12*86400000+3600000,upload);assert.equal(count,3)
  await runScheduledWebdav(store,first+12*86400000+7200000,upload);assert.equal(count,3)
  const due=first+15*86400000
  const failing=async()=>{count++;throw new Error('secret')}
  await runScheduledWebdav(store,due,failing);assert.equal(count,4)
  await runScheduledWebdav(store,due+60000,failing);assert.equal(count,4)
  await runScheduledWebdav(store,due+5*60000,failing);assert.equal(count,5)
  await runScheduledWebdav(store,due+10*60000,failing);assert.equal(count,6)
  await runScheduledWebdav(store,due+15*60000,failing);assert.equal(count,6)
  assert.ok(!webdavSettings(store).lastAutoBackup?.error.includes('secret'))
  saveWebdav(store,{...input,autoEnabled:false})
  await runScheduledWebdav(store,first+18*86400000,upload);assert.equal(count,6)
  for(const backupDays of [0,-1,1.5,366,'1'])assert.throws(()=>saveWebdav(store,{...input,backupDays}))
  const daily=saveWebdav(store,{...input,backupDays:1})
  await runScheduledWebdav(store,daily.firstBackupAt+86400000,upload)
  assert.equal(count,7)
 }finally{store.db.close()}
})
test('旧每日和小时间隔配置兼容为按天备份',()=>{
 const store=new Store(':memory:')
 try{
  store.run('INSERT INTO webdav_config VALUES(1,?)',JSON.stringify({autoMode:'interval',intervalValue:36,intervalUnit:'hours',autoTime:'18:00'}))
  assert.equal(webdavSettings(store).backupDays,2)
  assert.equal((webdavSettings(store) as any).autoTime,undefined)
  store.run('UPDATE webdav_config SET data=?',JSON.stringify({autoMode:'daily',autoTime:'03:00'}))
  assert.equal(webdavSettings(store).backupDays,1)
 }finally{store.db.close()}
})

test('服务器地址与目录分开组合，创建多级目录，保留服务器基础路径',async()=>{
 const store=new Store(':memory:'),original=globalThis.fetch,calls:{url:string;method:string}[]=[]
 let exists=false
 globalThis.fetch=(async(url,options)=>{calls.push({url:String(url),method:String(options?.method)});return new Response(null,{status:options?.method==='MKCOL'?(exists?405:201):201})}) as typeof fetch
 try{
  const input={url:'https://dav.example.com/dav/',directory:' /备份/qiye/ ',username:'user',password:'password'}
  const saved=saveWebdav(store,input);assert.equal(saved.url,input.url);assert.equal(saved.directory,'备份/qiye')
  const result=await backupWebdav(store)
  assert.deepEqual(calls.map(x=>x.method),['MKCOL','MKCOL','PUT'])
  const base='https://dav.example.com/dav/'+encodeURIComponent('备份')+'/'
  assert.equal(calls[0]!.url,base);assert.equal(calls[1]!.url,base+'qiye/');assert.equal(calls[2]!.url,base+'qiye/'+result.filename)
  exists=true;await backupWebdav(store)
  assert.equal(calls[5]!.method,'PUT')
  assert.equal(saveWebdav(store,{...input,password:'',directory:undefined}).directory,'备份/qiye')
  for(const directory of ['../outside','https://elsewhere.example/path','folder/%2e%2e','folder?x=1'])assert.throws(()=>saveWebdav(store,{...input,directory}))
  calls.length=0;saveWebdav(store,{...input,directory:''});await backupWebdav(store)
  assert.equal(calls.length,2);assert.equal(calls[0]!.url,input.url+'qiye-backups/');assert.ok(calls[1]!.url.startsWith(input.url+'qiye-backups/qiye-backup-'))
  for(const directory of ['', '  ', '///'])assert.equal(saveWebdav(store,{...input,directory}).directory,'qiye-backups')
  store.run('UPDATE webdav_config SET data=?',JSON.stringify({...input,directory:''}))
  assert.equal(webdavSettings(store).directory,'qiye-backups')
 }finally{globalThis.fetch=original;store.db.close()}
})
