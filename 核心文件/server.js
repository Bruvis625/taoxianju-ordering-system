const http=require('node:http'),fs=require('node:fs'),os=require('node:os'),qr=require('qrcode')
const {DatabaseSync}=require('node:sqlite')
process.chdir(__dirname)
const db=new DatabaseSync(process.env.TEST_DB||'shop.sqlite'),port=Number(process.env.PORT||33217)
db.exec('CREATE TABLE IF NOT EXISTS menu(id INTEGER PRIMARY KEY,data TEXT); CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY,token TEXT UNIQUE,data TEXT,status INTEGER DEFAULT 0)')
const menu=()=>db.prepare('SELECT data FROM menu ORDER BY id').all().map(r=>JSON.parse(r.data))
function save(m){db.prepare('INSERT OR REPLACE INTO menu VALUES(?,?)').run(m.id,JSON.stringify(m))}
if(!menu().length) [
['鱼籽炸酱面',22,'鱼籽 · 肉酱 · 黄瓜丝','不辣'],
['红烧牛肉面',26,'慢炖牛腩 · 青菜 · 浓汤','微辣'],
['番茄鸡蛋面',16,'鲜番茄 · 炒鸡蛋 · 汤面','不辣'],
['红油拌面',15,'辣油 · 花生碎 · 葱花','香辣'],
['拍黄瓜',8,'蒜香 · 陈醋','不辣'],
['卤蛋',3,'酱香卤蛋一枚','不辣'],
['酱牛肉',18,'切片牛肉 · 香菜','不辣'],
['酸梅汤',6,'冰饮 · 酸甜','不辣'],
['豆浆',5,'温饮 · 微甜','不辣']
].forEach(([name,p,desc,taste],i)=>save({id:i+1,name,price:p*100,desc,taste,cat:i<4?'面食':i<7?'小菜':'饮品',sold:false,pic:i}))
db.exec('CREATE TABLE IF NOT EXISTS photos(hash TEXT PRIMARY KEY, jpg BLOB NOT NULL)')
if(db.prepare('PRAGMA user_version').get().user_version===0){
 db.exec('BEGIN IMMEDIATE')
 const existing=menu()
 let next=Math.max(...existing.map(m=>m.id))+1
 for(const [name,p,desc,taste,cat,pic] of require('./extras.json')){
  if(!existing.some(m=>m.name===name))save({id:next++,name,price:p*100,desc,taste,cat,pic,sold:false})
 }
 db.exec('PRAGMA user_version=1;COMMIT')
}
const check=(ok,msg='请检查填写内容')=>{if(!ok)throw Error(msg)}
function savePhoto(value){
 if(value===null)return null
 check(typeof value==='string' && value.startsWith('data:image/jpeg;base64,'),'请重新选择图片')
 const bytes=Buffer.from(value.slice(23),'base64')
 check(bytes.length>100 && bytes.length<=1500000 && bytes.readUInt16BE(0)===0xffd8 && bytes.readUInt16BE(bytes.length-2)===0xffd9,'图片格式或大小不正确')
 const hash=require('node:crypto').createHash('sha256').update(bytes).digest('hex')
 db.prepare('INSERT OR IGNORE INTO photos VALUES(?,?)').run(hash,bytes)
 return hash
}
function order(row){return row&&{...JSON.parse(row.data),id:row.id,status:row.status}}
const lookup=t=>order(db.prepare('SELECT * FROM orders WHERE token=?').get(t))
function create({token,items,mode,note,cutlery=true,fee}){
 check(/^[a-f0-9]{32}$/.test(token)&&typeof token==='string')
 if(lookup(token))return lookup(token)
 check(['堂食','打包'].includes(mode)&&typeof note==='string'&&note.length<=80&&Array.isArray(items)&&items.length&&items.length<=60)
 const list=menu(),ids=new Set()
 const packing=mode==='打包'?100:0
 check((fee??0)===packing,'打包费已更新，请刷新页面后再下单')
 check(typeof cutlery==='boolean')
 let total=packing
 const lines=items.map(({id,n,price,name})=>{
 const m=list.find(v=>v.id===id)
 check(m&&!m.sold,'菜品已售罄，请重新选菜')
 check(m.price===price&&name===m.name,'菜单有变化，请重新核对')
 check(Number.isInteger(n)&&n>0&&n<=99&&!ids.has(id))
 ids.add(id);total+=price*n
 return {id,n,price,name}
 })
 db.prepare('INSERT INTO orders(token,data) VALUES(?,?)').run(token,JSON.stringify({lines,total,packing,cutlery:packing?cutlery:null,mode,note,time:Date.now()}))
 return lookup(token)
}
function address(){
 const ips=Object.entries(os.networkInterfaces()).flatMap(([name,list])=>list.filter(a=>a.family==='IPv4'&&!a.internal&&!a.address.startsWith('169.254')).map(a=>({name,ip:a.address})))
 return 'http://'+(process.env.LAN_IP||ips.find(a=>/WLAN|Wi-Fi/i.test(a.name))?.ip||ips.find(a=>!/virtual|vEthernet/i.test(a.name))?.ip||'127.0.0.1')+':'+port+'/'
}
http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost'),path=url.pathname
 const local=req.socket.remoteAddress==='127.0.0.1'&&['localhost:'+port,'127.0.0.1:'+port].includes(req.headers.host)
 function send(data,type='application/json'){res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Cache-Control':type==='image/png'?'private,max-age=3600':'no-store'});res.end(type==='application/json'?JSON.stringify(data):data)}
 try{
 if(['/admin','/kitchen','/demo','/orders','/edit','/status'].includes(path))check(local,'请在开店电脑用 localhost 打开')
 if(['/','/admin','/kitchen','/demo','/scan'].includes(path))return send(fs.readFileSync('index.html'),'text/html')
 if(path==='/qr')return send(await qr.toString(address(),{type:'svg'}),'image/svg+xml')
 if(path==='/address')return send(address())
 if(path==='/menu')return send(menu())
 if(/^\/art\/(?:[0-9]|1[0-5])\.jpg$/.test(path)){
  res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'public,max-age=86400'})
  return res.end(fs.readFileSync('.'+path))
 }
 if(/^\/photos\/[a-f0-9]{64}$/.test(path)){
  const row=db.prepare('SELECT jpg FROM photos WHERE hash=?').get(path.slice(8))
  if(!row){res.writeHead(404);return res.end()}
  res.writeHead(200,{'Content-Type':'image/jpeg','X-Content-Type-Options':'nosniff','Cache-Control':'private,max-age=86400'})
  return res.end(row.jpg)
 }
 if(path==='/voice' && req.method==='GET'){
  const keys=url.searchParams.getAll('dish')
  check(keys.length>0&&keys.length<=12&&new Set(keys).size===keys.length)
  const resolveItems=()=>{
   const dishes=menu()
   return keys.map(key=>{
    const item=dishes.find(m=>!m.sold&&m.id+'-'+m.price===key)
    check(item,'菜单已更新')
    return item
   })
  }
  const items=resolveItems()
  const wav=await require('./voice').playlist(items)
  check(JSON.stringify(items)===JSON.stringify(resolveItems()),'菜单已更新')
  res.writeHead(200,{'Content-Type':'audio/wav','Content-Length':wav.length,'Cache-Control':'no-store'})
  return res.end(wav)
 }
 if(path==='/orders')return send(db.prepare('SELECT * FROM orders WHERE status<2 OR id IN (SELECT id FROM orders ORDER BY id DESC LIMIT 50) ORDER BY id DESC').all().map(order))
 if(path==='/receipt')return send(lookup(url.searchParams.get('t'))||null)
 check(req.method==='POST'&&req.headers['content-type']==='application/json'&&(!req.headers.origin||req.headers.origin==='http://'+req.headers.host))
 let raw='';req.setEncoding('utf8');for await(const part of req){raw+=part;check(raw.length<(path==='/edit'?2050000:30000),'内容过大')}
 const b=JSON.parse(raw)
 if(path==='/order')return send(create(b))
 if(path==='/status'){
 check([1,2].includes(b.status))
 db.prepare('UPDATE orders SET status=? WHERE id=? AND status=?').run(b.status,b.id,b.status-1)
 return send(true)}
 if(path==='/edit'){
 let {id,name,price,desc,taste,cat,sold}=b
 const list=menu(),old=list.find(v=>v.id===id)
 check(!id||old)
 check(typeof name==='string'&&name.trim()&&name.length<=20&&typeof desc==='string'&&desc.length<=40&&Number.isInteger(price)&&price>0&&price<=99999&&['不辣','微辣','香辣'].includes(taste)&&['面食','小菜','饮品'].includes(cat)&&typeof sold==='boolean')
 check(!/最正宗|第一|治疗|养胃|降压|补血|减肥/.test(name+desc),'请使用普通菜名和食材描述')
 check(!list.some(v=>v.name===name.trim()&&v.id!==id),'菜名已存在')
 const photo=b.upload===undefined?old?.photo:savePhoto(b.upload)
 save({id:id||list.length+1,name:name.trim(),price,desc,taste,cat,sold,pic:old?.pic??-1,photo})
 if(old?.photo&&old.photo!==photo&&!menu().some(m=>m.photo===old.photo))
  db.prepare('DELETE FROM photos WHERE hash=?').run(old.photo)
 return send(menu())}
 res.writeHead(404);res.end()
 }catch(e){res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({error:e.message}))}
}).listen(port,'0.0.0.0',()=>console.log('服务已就绪，请保留此窗口。点餐主页 http://127.0.0.1:'+port+'/', '手机扫码地址',address()))
