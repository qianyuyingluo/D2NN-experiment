import React,{useState,useRef,useEffect,useLayoutEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowUpFromLine, ChevronDown, Layers, Scan, SlidersHorizontal, Shuffle, ImageIcon, CircleHelp,
  CircleCheck, SquareDashed, Aperture, Monitor, Grid2X2, Maximize2, Minimize2, Minus, Plus,
  ScanLine, FolderOpen, FolderOutput, X, TriangleAlert, LoaderCircle, RotateCcw, Check, Keyboard} from 'lucide-react'
import {DownloadButton} from './DownloadButton'
import {GradientCheckbox} from './gradient-checkbox'
import {Switch} from './switch'
import {AddFileButton} from './add-file-button'
import './style.css'
import {SendButton} from './SendButton'
import {Optics,settings,defaultOptics,viewHint} from './Optics'

const samples={rings:'四圆环',ring:'单环',portrait:'人物线稿',line:'竖线',spiral:'螺旋线',arrow:'箭头'}
const tabs=[
  ['screen','光屏光强',Aperture,'角谱传播'],
  ['unit','相位单元',Grid2X2,'单个周期的相位编码，灰度范围 0–255'],
  ['full','整屏相位',Monitor,'居中平铺至 PLUTO 原生尺寸，保存时不缩放'],
  ['preview','傅里叶',ScanLine,'单周期傅里叶预览，未指定传播距离']
]
const api=window.chrome?.webview
let serial=0
const pending=new Map()
api?.addEventListener('message',({data})=>{
  const p=pending.get(data.id)
  if(!p)return
  pending.delete(data.id)
  if(data.error)p.reject(Error(data.error))
  else p.resolve(data.value)
})
function request(op,body={}){
  if(!api)return Promise.reject(Error('请用项目中的 PLUTO_React.exe 打开桌面界面。'))
  const id=++serial
  return new Promise((resolve,reject)=>{
    pending.set(id,{resolve,reject})
    api.postMessage({op,id,...body})
  })
}
function fileData(file){
  if(file.size>64*1024*1024)throw Error('大于 64 MB 的文件请使用右上角的导入按钮。')
  return new Promise((resolve,reject)=>{
    const r=new FileReader()
    r.onload=()=>resolve(r.result.split(',')[1])
    r.onerror=()=>reject(Error('文件读取失败，请重新选择图片。'))
    r.readAsDataURL(file)
  })
}
function SuccessMark(){
  const [checked,setChecked]=useState(false)
  useLayoutEffect(()=>{
    // Paint the empty ring once so the original checkbox transitions run on completion.
    let frame=requestAnimationFrame(()=>{
      frame=requestAnimationFrame(()=>setChecked(true))
    })
    return ()=>cancelAnimationFrame(frame)
  },[])
  return <div className="success-mark" aria-hidden="true">
    <GradientCheckbox checked={checked} disabled aria-label="生成成功"/>
  </div>
}
function Choice({label,value,onChange,items,id}){
  return <label className="field"><span>{label}</span><div className="control">
    <select id={id} value={value} onChange={e=>onChange(+e.target.value)}>
      {items.map(([k,v])=><option value={k} key={k}>{v}</option>)}
    </select><ChevronDown size={16}/>
  </div></label>
}
function Viewer({src,tab,n,loading,updating,frame,logScale,setLog}){
  const area=useRef(), drag=useRef()
  const [pose,move]=useState({z:1,x:0,y:0})
  const [grabbing,setGrab]=useState(false)
  const reset=()=>move({z:1,x:0,y:0})
  function limit({x,y,z}){
    const a=area.current.getBoundingClientRect(), ratio=tab===2?16/9:1
    const w=Math.min(a.width,a.height*ratio)
    const dx=Math.max(0,(w*z-a.width)/2),dy=Math.max(0,(w*z/ratio-a.height)/2)
    return {z,x:Math.min(dx,Math.max(-dx,x)),y:Math.min(dy,Math.max(-dy,y))}
  }
  useLayoutEffect(()=>{
    const ro=new ResizeObserver(()=>move(p=>limit(p)))
    ro.observe(area.current)
    return ()=>ro.disconnect()
  },[tab])
  useLayoutEffect(reset,[tab,tab===0?!!src:src])
  function scale(r,x=0,y=0){
    if(!src)return
    move(p=>{
      const z=Math.min(16,Math.max(1,p.z*r))
      return limit({z,x:x+(p.x-x)*z/p.z,y:y+(p.y-y)*z/p.z})
    })
  }
  function wheel(e){
    const r=area.current.getBoundingClientRect()
    scale(e.deltaY<0?1.2:1/1.2,e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2)
  }
  return <div className="canvas">
    <div className="area" ref={area} style={{cursor:pose.z>1?(grabbing?'grabbing':'grab'):'default'}}
      onWheel={wheel} onDoubleClick={reset}
      onPointerDown={e=>{
        if(pose.z<=1)return
        area.current.setPointerCapture(e.pointerId)
        drag.current={x:e.clientX-pose.x,y:e.clientY-pose.y};setGrab(true)
      }}
      onPointerMove={e=>{const d=drag.current;if(d)move(limit({z:pose.z,x:e.clientX-d.x,y:e.clientY-d.y}))}}
      onLostPointerCapture={()=>{drag.current=null;setGrab(false)}}>
      {src?<img id="output" alt={tabs[tab][1]} draggable="false" src={src}
        style={{transform:'translate('+pose.x+'px,'+pose.y+'px) scale('+pose.z+')',imageRendering:pose.z>1.1 && tab!==0?'pixelated':'auto'}}/>:
        <div className="blank">{loading?<LoaderCircle className="spin" size={27}/>:<ScanLine size={36}/>}
        {loading?'正在计算相位…':tab===0&&frame?.error?frame.error:'点击「生成相位」查看结果'}</div>}
    </div>
    <span className="size">{tab===0?(frame?.url?'ASM · '+frame.mm+' mm':'ASM'):tab===2?'1920 × 1080 px':n?n+' × '+n+' px':'—'}</span>
    {tab===0&&<button className="scale-button" title="切换线性或对数显示，不改变导出光强" onClick={()=>setLog(!logScale)}>{logScale?'对数':'线性'}</button>}
    {updating&&<span className="update-label"><LoaderCircle size={14} className="spin"/>更新中</span>}
    <div className="zoom">
      <button title="缩小" onClick={()=>scale(1/1.25)} disabled={!src||pose.z<=1}><Minus/></button>
      <button title="恢复到适应窗口" className="percent" onClick={reset}>{Math.round(100*pose.z)}%</button>
      <button title="放大" onClick={()=>scale(1.25)} disabled={!src||pose.z>=16}><Plus/></button>
      <i/><button title="适应窗口" onClick={reset}><Scan/></button>
    </div>
  </div>
}
function Help({close}){
  const dialog=useRef()
  useEffect(()=>{dialog.current.showModal()},[])
  return <dialog ref={dialog} onCancel={close} onClick={e=>{if(e.target===dialog.current)close()}}>
    <section><div className="row"><h2>使用说明</h2><button className="icon" aria-label="关闭" onClick={close}><X/></button></div>
    <p><strong>导入目标图</strong>支持 PNG、JPEG、BMP、TIFF 和 GIF 首帧。透明处按黑色处理，白底黑图可以反相。已有的 SLM 相位图请直接显示，重复生成会把相位纹路当成目标。</p>
    <p><strong>计算参数</strong>自动周期取不小于目标长边 1.2 倍的最小 2 的幂。输入长边最多 400 px，手动指定更小周期时会等比例缩小。种子相同可以复算相同结果。</p>
    <p><strong>移动光屏</strong>沿光轴拖动紫框光屏，或用滑条、数字框调整距离。聚焦光屏后按左右键微调 1 mm，按住 Shift 微调 10 mm。“扩至 25 m”将总屏距量程增至 25 m。“回焦面”让光屏重新跟随焦距。</p>
    <p><strong>光屏边长</strong>拖动滑条设置 1–100 cm 的正方形光屏，步长 0.1 cm。手动边长保持不变，点“自动”恢复随距离调整。每次导出都以当前光屏尺寸取样。超出角谱计算窗口的部分补黑，不代表该处实测光强为零。</p>
    <p><strong>透镜与光路</strong>实体透镜模式不写入透镜相位。前距为 SLM 到透镜的距离，总屏距为前距加镜后距。数字透镜把负二次相位写入整屏，光屏距离从 SLM 起算。</p>
    <p><strong>闪耀光栅</strong>水平叠加在整屏相位上，单元仍为基础 DOE。P4、P8、P16、P32 可选正反方向，周期越长，主像偏移越小。P2 是二值光栅，正负一级位于采样边界，光屏可能只显示部分图像。傅里叶页仅显示一个频谱周期。保存后不要重复加光栅。</p>
    <p><strong>预览与输出</strong>光屏光强按角谱法传播，每帧按峰值归一化。切换对数可看暗部。视场会随传播距离扩大。傅里叶页是原有的远场或焦面参考。导出全部包含线性光屏图和当前距离，保存相位只输出 1920 × 1080 相位图。</p>
    <p><strong>模型限制</strong>按均匀平面波、8 µm 点采样、理想薄透镜及正相位灰度计算。有限窗口可能截光，短焦或大偏轴时可能混叠。实际成像还受照明与 LUT 影响。</p>
    <div className="keys"><Keyboard size={18}/> Ctrl + O 导入　 Ctrl + Enter 生成　 Ctrl + S 保存</div>
    </section>
  </dialog>
}
function App(){
  const [input,setInput]=useState(null),[out,setOut]=useState(null),[busy,setBusy]=useState('')
  const [period,setPeriod]=useState(0),[levels,setLevels]=useState(128),[seed,setSeed]=useState('42'),[invert,setInvert]=useState(false)
  const [tab,setTab]=useState(0),[large,setLarge]=useState(false),[menu,setMenu]=useState(false),[help,setHelp]=useState(false)
  const [notice,notify]=useState(null),[drop,setDrop]=useState(false)
  const lock=useRef(false),list=useRef()
  const [opt,setOpt]=useState(defaultOptics)
  const [flight,setFlight]=useState(null),[flightId,setFlightId]=useState(0)
  const optical=settings(opt),optKey=JSON.stringify(optical)
  const baseKey=JSON.stringify([optical.lens,optical.wavelength,optical.focal,optical.gap,optical.blaze])
  const pendingLens=!!out&&out.optKey!==optKey
  const current=pendingLens?null:out
  useEffect(()=>{
    if(!pendingLens||busy)return
    // One computation in flight. When it returns, only the latest settings are used.
    act('optics',async()=>{
      try{
        const res=await request(out.baseKey===baseKey?'screen':'optics',{version:input.version,...optical})
        setOut({...out,...res,baseKey,optKey})
      }catch(e){setOut(null);throw e}
    })
  },[pendingLens,optKey,busy,out])
  useEffect(()=>{
    if(!flight)return
    if(!out&&busy!=='run'){setFlight(null);return}
    const timer=setTimeout(()=>setFlight(null),2000)
    return ()=>clearTimeout(timer)
  },[flight,out?.runId,busy==='run'])
  async function act(mode,task){
    if(lock.current)return
    lock.current=true;setBusy(mode);notify(null);setMenu(false)
    try{await task()}catch(e){notify({error:true,text:e.message})}
    finally{lock.current=false;setBusy('')}
  }
  async function generate(img,manual=false){
    if(!img)return
    if(!/^\d{1,10}$/.test(seed)||Number(seed)>4294967295)throw Error('随机种子应为 0 到 4294967295 的整数。')
    setOut(null);setBusy('run')
    if(manual){setFlightId(id=>id+1);setFlight('running')}
    try{
      const res=await request('run',{version:img.version,levels,seed,...optical})
      setOut({...res,runId:serial,optKey,baseKey})
      if(manual)setFlight('success')
    }catch(e){setFlight(null);throw e}
  }
  function load(op,opts={}){
    return act(op,async()=>{
      const edit=op==='prepare'
      const p=opts.period??period,inv=edit?(opts.invert??invert):false
      const body={period:p,invert:inv,sample:opts.sample||'rings'}
      if(op==='drop'){body.name=opts.file.name;body.file=await fileData(opts.file)}
      const img=await request(op,body)
      if(!img)return
      if(edit)img.sample=input.sample
      setPeriod(p);setInvert(inv);setInput(img);setOut(null)
      if(!edit){setTab(0);setLarge(false)}
      if(img.sample&&!edit)await generate(img)
    })
  }
  const run=()=>act('run',()=>generate(input,true))
  const save=op=>current && act(op,async()=>{
    const res=await request(op,{version:input.version})
    if(res)notify({text:op==='save'?'已保存整屏相位':current.frame.url?'已导出 6 个文件':'已导出 5 个文件，缺少光屏图',path:res.path})
  })
  function invalidate(fn,value){setOut(null);notify(null);fn(value)}
  useEffect(()=>{load('init')},[])
  useEffect(()=>{
    function key(e){
      if(help)return
      if(e.key==='Escape'){setMenu(false);setLarge(false);notify(null)}
      if(!e.ctrlKey)return
      const k=e.key.toLowerCase()
      if(['s','o','enter'].includes(k))e.preventDefault()
      if(k==='s')save('save')
      if(k==='o')load('open')
      if(k==='enter'&&input)run()
    }
    const dismiss=e=>{if(!list.current?.contains(e.target))setMenu(false)}
    window.addEventListener('keydown',key);document.addEventListener('pointerdown',dismiss)
    return ()=>{window.removeEventListener('keydown',key);document.removeEventListener('pointerdown',dismiss)}
  })
  useEffect(()=>{
    if(notice&&!notice.error){const id=setTimeout(()=>notify(null),6500);return()=>clearTimeout(id)}
  },[notice])
  const resized=input&&(input.width!==input.originalWidth||input.height!==input.originalHeight)
  const generating=busy==='run'
  return <div className={'app'+(large?' expanded':'')}
    onDragOver={e=>{e.preventDefault();if(!busy)setDrop(true)}} onDragLeave={e=>{if(!e.relatedTarget)setDrop(false)}}
    onDrop={e=>{e.preventDefault();setDrop(false);const files=e.dataTransfer.files;if(files.length===1)load('drop',{file:files[0]});else notify({error:true,text:'一次请拖入一张目标图片。'})}}>
    <header>
      <div className="brand"><span className="symbol"><i/></span>相位生成器</div>
      <div className="device">PLUTO <span>1920 × 1080</span></div>
      <div className="spacer"/>
      <button className="icon help" title="使用说明与快捷键" aria-label="使用说明" onClick={()=>setHelp(true)}><CircleHelp/></button>
      <div ref={list} className="samples">
        <button className="secondary" disabled={!!busy} onClick={()=>setMenu(!menu)} aria-expanded={menu}><Layers/>载入示例<ChevronDown size={15}/></button>
        {menu&&<div className="dropdown">{Object.entries(samples).map(([id,name])=>
          <button key={id} onClick={()=>load('sample',{sample:id})}>{name}{input?.sample&&input.name===id+'.png'&&<Check size={16}/>}</button>)}</div>}
      </div>
      <AddFileButton id="import" title="导入图片  Ctrl + O" disabled={!!busy} onClick={()=>load('open')}/>
    </header>
    <main>
      <aside>
        <section className="card target">
          <div className="row"><h2><ImageIcon/>目标图像</h2>
            <div className="invert-field"><label htmlFor="invert">反相</label>
              <Switch id="invert" aria-label="反相" checked={invert} disabled={!input||!!busy} onChange={e=>load('prepare',{invert:e.target.checked})}/>
            </div>
          </div>
          <button className="thumb" title="点击选择图片，也可拖入一张目标图" disabled={!!busy} onClick={()=>load('open')}>
            {input&&<img alt="处理后的目标" src={input.src}/>}
            <span><ArrowUpFromLine/>点击或拖入图片</span>
          </button>
          <div className="file"><strong title={input?.name}>{input?.sample?samples[input.name.split('.')[0]]+' · 示例':input?.name||'等待导入'}</strong>
            {input&&<span title="实际参与计算的目标尺寸">{resized&&'缩至 '}{input.width} × {input.height} px</span>}
          </div>
        </section>
        <section className="card parameters">
          <div className="row"><h2><SlidersHorizontal/>生成参数</h2>
            <button className="text" disabled={!!busy||!input} onClick={()=>{setLevels(128);setSeed('42');load('prepare',{period:0,invert:false})}}><RotateCcw/>重置</button></div>
          <fieldset disabled={!!busy||!input}>
            <Choice id="period" label="平铺周期" value={period} onChange={v=>load('prepare',{period:v})}
              items={[[0,'自动'+(!period&&input?'  ·  '+input.n+' px':'')],...[128,200,256,512].map(x=>[x,x+' × '+x+' px'])]}/>
            <Choice id="levels" label="相位量化" value={levels} onChange={v=>invalidate(setLevels,v)} items={[32,128,256].map(x=>[x,x+' 级'])}/>
            <div className="field"><label htmlFor="seed">随机种子</label><div className="seed">
              <input id="seed" type="text" inputMode="numeric" maxLength="10" value={seed} onChange={e=>{if(/^\d*$/.test(e.target.value))invalidate(setSeed,e.target.value)}}/>
              <button title="随机生成种子" aria-label="随机生成种子" onClick={()=>invalidate(setSeed,String(crypto.getRandomValues(new Uint32Array(1))[0]))}><Shuffle/></button>
            </div></div>
          </fieldset>
          <div className="algo">IFTA <i/> 30 轮迭代 <i/> sinc 孔径补偿</div>
          <SendButton key={flightId} id="generate" data-flight={flight||undefined} disabled={!input||!!busy} title="生成相位  Ctrl + Enter" onClick={run}/>
        </section>
      </aside>
      <div className="right-pane">
      <Optics config={opt} change={setOpt} disabled={!!busy&&busy!=='optics'} image={out?.frame?.url} showScreen={()=>setTab(0)}/>
      <section className="card workspace">
        <div className="tabs"><nav>{tabs.map(([key,title,Icon],i)=><button key={key} className={tab===i?'selected':''}
         aria-pressed={tab===i} onClick={()=>setTab(i)}><Icon/>{title}</button>)}</nav>
         <button className="icon" title={large?'退出放大 (Esc)':'放大预览区'} onClick={()=>setLarge(!large)}>{large?<Minimize2/>:<Maximize2/>}</button>
        </div>
        <Viewer src={tab===0?out?.frame?.url:out?.[tabs[tab][0]]} tab={tab} n={tab===3?out?.fourierGrid??input?.n:input?.n} loading={generating} updating={pendingLens}
          frame={out?.frame} logScale={opt.logScale} setLog={logScale=>setOpt(p=>({...p,logScale}))}/>
        <div className="hint"><span>{tab===0?(out?.frame?.url?'角谱法 · '+(out.frame.width/10).toFixed(1)+' cm 光屏 · '+out.frame.gpu+' ms'+(opt.blaze===2?' · P2 双级预览受采样限制':'')+(out.frame.width>out.frame.span?' · 中央 '+(out.frame.span/10).toFixed(2)+' cm 外补黑':''):'拖动光屏查看不同位置的光强'):viewHint(opt,tab,input?.n,tabs[tab][3])}</span><span>{tab===0?'逐帧归一化':'滚轮缩放 · 拖动平移'}</span></div>
        <footer>
          <div className="status" role="status">
            {out?<SuccessMark key={out.runId}/>:generating?<LoaderCircle className="spin"/>:<SquareDashed/>}
            <div><div className={out?'done':''}>{out?'已生成':generating?'计算中':'等待生成'}{out&&<time title="基础 DOE 计算耗时">{out.ms} ms</time>}</div>
            <small>{input?input.n+' px 周期  ·  '+levels+' 级':'导入目标强度图'}</small></div>
          </div>
          <div className="spacer"/>
          <button className="secondary bundle" disabled={!current||!!busy} onClick={()=>save('export')}><FolderOutput/>导出全部</button>
          <DownloadButton id="save" disabled={!current||!!busy} title="保存 1920 × 1080 相位图  Ctrl + S" onClick={()=>save('save')}/>
        </footer>
      </section>
      </div>
    </main>
    {notice&&<div role="alert" className={'notice'+(notice.error?' error':'')}>{notice.error?<TriangleAlert/>:<CircleCheck/>}
      <span title={notice.path}>{notice.text}</span>{notice.path&&<button onClick={()=>act('folder',()=>request('folder'))}><FolderOpen/>打开位置</button>}
      <button aria-label="关闭提示" onClick={()=>notify(null)}><X/></button></div>}
    {drop&&<div className="drop"><ArrowUpFromLine size={40}/>松开以导入目标图</div>}
    {help&&<Help close={()=>setHelp(false)}/>}
  </div>
}
createRoot(document.getElementById('root')).render(<App/>)
