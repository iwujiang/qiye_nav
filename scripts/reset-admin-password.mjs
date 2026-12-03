import { DatabaseSync } from 'node:sqlite'
import { randomBytes, scryptSync } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export function resetAdminPassword(db, username) {
 if(typeof username!=='string'||!username.trim())throw new Error('请指定管理员用户名')
 db.exec('BEGIN IMMEDIATE')
 try {
  const user=db.prepare('SELECT id,username,role,disabled FROM users WHERE username=? COLLATE NOCASE').get(username.trim())
  if(!user)throw new Error('账号不存在')
  if(user.role!=='admin')throw new Error('该账号不是管理员，未修改密码')
  const password=randomBytes(18).toString('base64url'),salt=randomBytes(16).toString('hex')
  const hash=salt+':'+scryptSync(password,salt,64).toString('hex')
  db.prepare('UPDATE users SET hash=?,must_change=1 WHERE id=?').run(hash,user.id)
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id)
  db.exec('COMMIT')
  return {username:user.username,password,disabled:!!user.disabled}
 }catch(error){db.exec('ROLLBACK');throw error}
}

export function main(args=process.argv.slice(2)) {
 const usage='用法: node scripts/reset-admin-password.mjs <管理员用户名> [--db <数据库路径>]'
 if(args.length===1&&['--help','-h'].includes(args[0])){console.log(usage);return}
 if(![1,3].includes(args.length)||args[0].startsWith('-')||(args.length===3&&(args[1]!=='--db'||!args[2])))throw new Error(usage)
 const dbPath=resolve(args[2]||process.env.QIYE_DB_PATH||'.data/qiye.sqlite')
 if(!existsSync(dbPath))throw new Error('数据库不存在：'+dbPath+'；请指定实际数据库路径，不会创建新数据库')
 const db=new DatabaseSync(dbPath)
 try {
  db.exec('PRAGMA busy_timeout=5000')
  const result=resetAdminPassword(db,args[0])
  console.log('数据库：'+dbPath+'\n管理员：'+result.username+'\n临时密码：'+result.password+'\n已有登录已失效。请用临时密码登录，并立即设置新密码。')
  if(result.disabled)console.log('此账号仍为禁用状态；密码重置不会解除禁用。')
 }finally{db.close()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){try{main()}catch(error){console.error('重置失败：'+error.message);process.exitCode=1}}
