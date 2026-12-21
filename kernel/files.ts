import fs from 'node:fs'
import path from 'node:path'
import {lookup} from 'mime-types'
import {home,directory,safe,Store,fail} from './storage.js'
export const files=directory(safe(home,'files'))
const trash=new Store('trash'),uploads=new Store('uploads')
function info(p:string){
 const s=fs.statSync(p),name=path.basename(p)
 return {id:String(s.ino),revision:s.mtimeMs+'-'+s.size,mime:lookup(p)||'application/octet-stream',name,path:'/'+path.relative(files,p).split(path.sep).join('/'),is_dir:s.isDirectory(),size:s.size,mtime:s.mtimeMs,ctime:s.birthtimeMs,ext:path.extname(name).slice(1)}
}
function walk(p:string,deep=false):ReturnType<typeof info>[]{
 return fs.readdirSync(p).flatMap(name=>{
 const f=path.join(p,name)
 if(fs.lstatSync(f).isSymbolicLink())return []
 const e=info(f);return deep&&e.is_dir?[e,...walk(f,true)]:[e]
 })
}
export function fileOp(op:string,b:any,raw=Buffer.alloc(0),method='GET'):any{
 if(op==='uploads'){
 const id=crypto.randomUUID();uploads.put(id,b);return {id,url:'/api/desktop/fs/uploads/'+id}
 }
 if(op.startsWith('uploads/')){
 const [,id,commit]=op.split('/'),u=uploads.get(id)
 if(!u||!id)fail(404,'Unknown upload')
 const tmp=safe(directory(safe(home,'uploads')),id)
 if(!commit){fs.writeFileSync(tmp,raw);return {ok:true}}
 const bytes=fs.readFileSync(tmp)
 if(bytes.length!==u.size)fail(409,'Incomplete upload')
 const result=fileOp('write',u,bytes);fs.unlinkSync(tmp);uploads.del(id);return result
 }
 if(op==='trash'||op==='trash/restore'){
 const items=trash.all().filter(v=>!b.id||v.id===b.id)
 if(method==='GET'&&op==='trash')return {items}
 for(const item of items){
 const f=safe(home,'trash/'+item.id)
 if(op==='trash/restore'){
 const dest=safe(files,item.path);if(fs.existsSync(dest))fail(409,'Already exists')
 directory(path.dirname(dest));fs.renameSync(f,dest);trash.del(item.id);return info(dest)}
 fs.rmSync(f,{recursive:true});trash.del(item.id)
 }
 return {ok:true}
 }
 const name=b.path??b.from??(op==='stat'&&b.id?walk(files,true).find(e=>e.id===b.id)?.path:undefined)
 if(!name&&!['list','search'].includes(op))fail(404,'File not found')
 let p=safe(files,name||'/')
 if(op==='list')return {path:info(p).path,items:walk(p)}
 if(op==='search'){const items=walk(p,true).filter(e=>e.name.toLowerCase().includes(String(b.query||'').toLowerCase()));return {items,total:items.length,cursor:null}}
 if(op==='stat')return info(p)
 if(p===files)fail(400,'Root is protected')
 if(b.expectedId&&info(p).id!==b.expectedId)fail(409,'File replaced')
 switch(op){
 case 'read':return {...info(p),bytes:fs.readFileSync(p)}
 case 'mkdir':directory(p);break
 case 'write':case 'rename':case 'copy':{
 let dest=op==='write'?p:safe(files,b.to)
 if(dest===files)fail(403,'Root is protected')
 if(b.baseRevision&&info(p).revision!==b.baseRevision)fail(409,'Revision changed')
 if(String(b.dedupeName)==='true'){
 const {dir,name,ext}=path.parse(dest);for(let i=2;fs.existsSync(dest);i++)dest=path.join(dir,name+' ('+i+')'+ext)
 }else if(fs.existsSync(dest)&&String(b.overwrite??(op==='write'))!=='true')fail(409,'Already exists')
 directory(path.dirname(dest))
 if(op==='write')fs.writeFileSync(dest,b.content??raw)
 else if(op==='copy')fs.cpSync(p,dest,{recursive:true,filter:(src,dst)=>{safe(files,path.relative(files,dst).split(path.sep).join('/'));return !fs.lstatSync(src).isSymbolicLink()}})
 else fs.renameSync(p,dest)
 p=dest;break}
 case 'delete':{
 const item=info(p)
 if(item.is_dir&&!+b.recursive&&fs.readdirSync(p).length)fail(409,'Directory not empty')
 fs.renameSync(p,safe(directory(safe(home,'trash')),item.id))
 trash.put(item.id,{...item,deleted_at:Date.now()});return {ok:true}}
 default:fail(404,'Unknown file operation')
 }
 return info(p)
}
