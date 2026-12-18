const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')

const cache = path.join(__dirname,'voice-cache')
const ref = process.env.TTS_REFERENCE || ''
const pending = new Map()
let queue = Promise.resolve()

function sentence({name,price}) {
  const yuan = Math.floor(price/100), jiao = Math.floor(price%100/10), fen = price%10
  return name+'，'+(yuan?yuan+'元':'')+(jiao?jiao+'角':'')+(fen?fen+'分':'')+'。'
}
function clip(item) {
  const text = sentence(item)
  const key = createHash('sha256').update('voice2-v1:'+text).digest('hex')
  const file = path.join(cache,key+'.wav')
  if(fs.existsSync(file)) return fs.promises.readFile(file)
  if(pending.has(key)) return pending.get(key)
  const job = queue.then(async()=>{
    for(let attempt=0;attempt<3;attempt++){
    const result = await fetch('http://127.0.0.1:9880/tts',{
      method:'POST', headers:{'Content-Type':'application/json'},
      signal:AbortSignal.timeout(45000),
      body: JSON.stringify({text:attempt||text.startsWith('酸辣牛肉面')?'您可以试试'+text:text,text_lang:'zh',ref_audio_path:ref,
        prompt_text:'欢迎收看小助理记录老师报改课宝的一天',prompt_lang:'zh',
        text_split_method:'cut1',batch_size:1,media_type:'wav',speed_factor:1.0,streaming_mode:false})
    })
    if(!result.ok) throw Error('语音生成失败')
    const wav=Buffer.from(await result.arrayBuffer())
    validate(wav)
    if(wav.length < wav.readUInt32LE(28)*1.05)continue
    fs.mkdirSync(cache,{recursive:true})
    fs.writeFileSync(file+'.tmp',wav)
    fs.renameSync(file+'.tmp',file)
    return wav
    }
    throw Error('语音过短')
  }).finally(()=>pending.delete(key))
  pending.set(key,job)
  queue=job.catch(()=>{})
  return job
}
function validate(wav){
  if(wav.length<1000 || wav.toString('ascii',0,4)!=='RIFF' ||
    wav.toString('ascii',36,40)!=='data'|| wav.readUInt16LE(20)!==1 ||
    wav.readUInt32LE(40)!==wav.length-44) throw Error('语音格式异常')
}
async function playlist(items){
  const parts=[]
  for(const item of items){
    const wav=await clip(item)
    validate(wav)
    if(!parts.length)parts.push(Buffer.from(wav.subarray(0,44)))
    else if(!wav.subarray(12,36).equals(parts[0].subarray(12,36)))throw Error('采样率不一致')
    parts.push(wav.subarray(44))
  }
  const out=Buffer.concat(parts)
  out.writeUInt32LE(out.length-8,4)
  out.writeUInt32LE(out.length-44,40)
  return out
}
module.exports={playlist}



