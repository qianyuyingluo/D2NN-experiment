import {createServer} from 'vite'
import {spawn, execFileSync} from 'node:child_process'
import {copyFileSync, existsSync, mkdirSync, statSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'

// Use the same native bridge as the packaged app, without touching app/ or dist/.
const out='.dev'
const exe=join(out,'PLUTO_Dev.exe')
const smoke=process.argv.includes('--smoke')
const run=(cmd,args)=>execFileSync(cmd,args,{stdio:'inherit',windowsHide:true})
mkdirSync(out,{recursive:true})
for(const part of ['Core','WinForms','Loader']){
  const dll=part==='Loader'?'WebView2Loader.dll':'Microsoft.Web.WebView2.'+part+'.dll'
  const sdk=part==='Loader'?'runtimes/win-x64/native':'lib/net462'
  const src=existsSync('app/'+dll)?'app/'+dll:'vendor/webview/'+sdk+'/'+dll
  if(!existsSync(src))throw Error('缺少 WebView2 SDK，请先通过 build.ps1 完成首次桌面构建。')
  copyFileSync(src,join(out,dll))
}
for(const [dll,src,libs] of [
  ['PlutoCore','../UI/Core.cpp',['-lgdiplus','-lcomdlg32']],
  ['LensCore','native/Lens.cpp',['-lgdiplus','-lcomdlg32']],
  ['Angular','native/Angular.cpp',['-ld3d11','-ld3dcompiler']]
]){
  const dest=join(out,dll+'.dll')
  const deps=src.includes('Angular')?[src]:[src,'../compute_doe.cpp']
  if(!existsSync(dest)||deps.some(f=>statSync(f).mtimeMs>statSync(dest).mtimeMs)){
    console.log('Building '+dll+' ...')
    run('g++',['-std=c++17','-O3','-static','-shared','-s',src,'-o',dest,...libs])
  }
}
const fx=join(process.env.windir,'Microsoft.NET/Framework64/v4.0.30319')
run(join(fx,'csc.exe'),['/nologo','/target:winexe','/platform:x64','/codepage:65001','/define:DEV',
  '/out:'+exe,'/win32icon:'+join('..','UI','App.ico'),
  ...['System.Web.Extensions','System.Drawing','System.Windows.Forms','System.Xaml'].map(n=>'/r:'+n+'.dll'),
  ...['WindowsBase','PresentationCore'].map(n=>'/r:'+join(fx,'WPF',n+'.dll')),
  ...['Core','WinForms'].map(n=>'/r:'+join(out,'Microsoft.Web.WebView2.'+n+'.dll')),
  ...['rings','ring','portrait','line','spiral','arrow'].map(n=>'/resource:'+join('..','targets',n+'.png')+','+n),
  join('native','Host.cs')])

const base='/'+randomUUID()+'/'
let rendered=false,child
const server=await createServer({
  base,server:{host:'127.0.0.1',open:false,watch:{ignored:['**/.dev/**','**/check/**']}},
  plugins:smoke?[{
    name:'pluto-check-frame',
    transformIndexHtml(){
      return [{tag:'script',attrs:{type:'module'},children:`
        const timer=setInterval(()=>{
          if(document.querySelector('#output')?.naturalWidth===512 &&
             document.querySelector('#save:enabled') && document.querySelector('#blaze')){
            clearInterval(timer)
            fetch('${base}ready',{method:'POST'})
          }
        },100)`}]
    },
    configureServer(s){
      s.middlewares.use((req,res,next)=>{
        if(req.url!==base+'ready'||req.method!=='POST')return next()
        rendered=true
        res.end('OK')
        child.kill()
      })
    }
  }]:[]
})
const stop=()=>child?.kill()
let timeout
try{
  await server.listen()
  const url=server.resolvedUrls.local[0]
  console.log('PLUTO 开发窗口启动中，关闭窗口或按 Ctrl+C 退出。')
  child=spawn(exe,[],{env:{...process.env,PLUTO_DEV_URL:url},windowsHide:smoke})
  process.once('SIGINT',stop)
  process.once('SIGTERM',stop)
  if(smoke)timeout=setTimeout(stop,30000)
  const [code]=await once(child,'exit')
  if(smoke&&!rendered)throw Error('未收到 512 × 512 角谱预览。')
  if(smoke)console.log('OK: React + WebView2 + C++ + 512 x 512 screen')
  else if(!child.killed)process.exitCode=code??1
}finally{
  clearTimeout(timeout)
  await server.close()
}
