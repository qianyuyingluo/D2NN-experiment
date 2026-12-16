import React,{useState,useEffect} from 'react'
import {Route,TriangleAlert} from 'lucide-react'
import './optics.css'
import {RangeSlider} from './range-slider'

const maxDistance=25000
export const defaultOptics={blaze:0,lens:'none',wavelength:532,focal:500,gap:500,linked:true,post:null,freeZ:1000,wide:false,logScale:false,sideMm:null}
export function settings(o){
  const free=o.lens==='none'
  const gap=o.lens==='physical'?(o.linked?o.focal:o.gap):0
  const distance=Math.min(maxDistance-gap,free?o.freeZ:o.post??o.focal)
  const autoSide=o.sideMm==null
  // Match the original webpage. The propagation length includes the front gap.
  const sideMm=o.sideMm??(70+Math.max(0,gap+distance-3000)/50)
  return {lens:o.lens,wavelength:o.wavelength,focal:free?0:o.focal,
    gap,distance,blaze:o.blaze,logScale:o.logScale,autoSide,sideMm}
}
const blazeLabel=v=>v===2?'P2 双向':'P'+Math.abs(v)+(v>0?' 正向':' 反向')
export function viewHint(o,tab,n,fallback){
  if(o.blaze){
    if(tab===1)return '基础 DOE 单元 · 不含光栅与透镜'
    if(tab===2)return '已写入 '+blazeLabel(o.blaze)+' 光栅'+(o.lens==='digital'?'和数字透镜':o.lens==='physical'?' · 需外置实体透镜':'')
    return '含光栅 · 单个频谱周期，边缘会折返'
  }
  if(o.lens==='none')return fallback
  if(tab===1)return '基础 DOE 单元 · 不含透镜'
  if(tab===2)return o.lens==='digital'?'已写入数字透镜 · 请勿再加实体透镜':'仅含 DOE · 需外置实体透镜'
  const field=o.wavelength*o.focal/8000
  return '后焦面 · 视场边长 '+field.toFixed(2)+' mm'+(n?' · 级次间距 '+(1000*field/n).toFixed(1)+' µm':'')
}
function NumberField({label,id,value,min,max,unit,onChange}){
  const [draft,set]=useState(null)
  useEffect(()=>set(null),[value])
  return <label className="opt-val"><span>{label}</span><div>
    <input type="number" id={id} min={min} max={max} step="1" value={draft??value}
      onChange={e=>{
        const raw=e.target.value,x=Number(raw)
        if(raw!==''&&Number.isInteger(x)&&x>=min&&x<=max){set(null);onChange(x)}
        else set(raw)
      }}
      onKeyDown={e=>{if(e.key==='Enter'||e.key==='Escape')e.currentTarget.blur()}}
      onBlur={()=>set(null)}/><span>{unit}</span>
  </div></label>
}

function Bench({o,image,range,setZ,disabled}){
  const real=o.lens==='physical',free=o.lens==='none'
  const start=real?Math.min(288,Math.max(162,63+520*o.gap/(range+o.gap))):63
  const left=start+47, right=608
  const position=z=>left+(right-left)*z/range
  const x=position(o.distance),focus=position(o.focal)
  const tint=o.wavelength>750?'#953665':o.wavelength>=610?'#dc4e3a':
    o.wavelength>=570?'#c28a0c':o.wavelength>=500?'#039e71':o.wavelength>=455?'#2676d8':'#6c4bde'
  const title='SLM 至光屏 '+(o.gap+o.distance)+' 毫米'
  const symbolScale=Math.max(.64,Math.min(1.12,1+Math.log10(o.sideMm/70)*.35))
  const drag=React.useRef(null)
  function localX(e){
    const svg=e.currentTarget.ownerSVGElement
    return new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse()).x
  }
  function down(e){
    if(disabled||e.button!==0)return
    e.preventDefault()
    e.currentTarget.focus()
    if(e.isTrusted)e.currentTarget.setPointerCapture(e.pointerId)
    drag.current={offset:localX(e)-x,id:e.pointerId}
  }
  function move(e){
    if(!drag.current||e.pointerId!==drag.current.id||disabled)return
    const mm=(localX(e)-drag.current.offset-left)/(right-left)*range
    setZ(Math.max(0,Math.min(range,Math.round(mm))))
  }
  const rays=free?[0]:[-1,0,1]
  return <div className="bench">
    <svg viewBox="0 0 660 100" aria-label={title} preserveAspectRatio="xMidYMid meet">
      <defs>
        <linearGradient id="glass"><stop stopColor="#91c8ff"/><stop offset=".5" stopColor="#f5ffff"/><stop offset="1" stopColor="#8ab6ef"/></linearGradient>
        <pattern id="ticks" width="13" height="5" patternUnits="userSpaceOnUse"><path d="M0 0V4" stroke="#aebbd2"/></pattern>
      </defs>
      <rect x="32" y="70" width="598" height="5" fill="url(#ticks)"/>
      <path d="M30 44H629" stroke="#8993a9" strokeDasharray="5 5"/>
      {!free&&<path d={'M'+focus+' 8V77'} stroke="#7464df" strokeDasharray="4 3" strokeWidth="2"/>}
      <g fill={tint} stroke={tint} strokeWidth="1.35">
        <path d="M10 44H62" strokeWidth="3"/><path d="M36 40L44 44 36 48Z"/>
        {rays.map(i=>{
          const y=44+10*i,shift=real?i*Math.min(9,10*o.gap/o.focal):0
          const t=free?0:Math.min(2,(x-start)/(focus-start))
          const mid=44+shift+(y-44-shift)*t
          const size=free?13+11*o.distance/range:13*(1-t)
          const a=start+' '+(31+shift),b=start+' '+(57+shift)
          const vertex=t>1?'L'+focus+' '+y:''
          return <path key={i} d={'M63 31L'+a+vertex+'L'+x+' '+(mid-size)+'V'+(mid+size)+vertex+'L'+b+'L63 57Z'}
             fillOpacity=".09" strokeOpacity={i===0?.9:.48}/>
        })}
      </g>
      <path d="M56 22L66 18V66L56 70Z" fill="#313955"/>
      <path d="M63 22V64" stroke={tint} strokeWidth="3"/>
      {real&&<path d={'M'+start+' 16q-17 28 0 56q17 -28 0 -56Z'} stroke="#4c77bc" fill="url(#glass)"/>}
      {!real&&!free&&<path d="M73 20Q87 44 73 68Z" fill="url(#glass)" stroke="#6250d8" strokeDasharray="3 2"/>}
      <g textAnchor="middle" fontSize="14" fill="#404969" fontWeight="600">
        <text x="61" y="92">{free||real?'SLM':'SLM + 透镜'}</text>
        {real&&<text x={start} y="92">透镜</text>}
        {real&&<text x={(63+start)/2} y="16">{o.gap} mm</text>}
        {!free&&Math.abs(x-focus)>68&&<text x={focus} y="92" fill="#6651cb">焦面</text>}
        <text x={(start+right)/2} y="14">{free?'自由空间':('f = '+o.focal+' mm')}</text>
      </g>
      <g id="screen" role="slider" aria-label="拖动光屏" aria-valuemin="0" aria-valuemax={range} aria-valuenow={o.distance}
        tabIndex={0} transform={'translate('+x+' 44)'} onPointerDown={down} onPointerMove={move}
        onLostPointerCapture={()=>{drag.current=null}} onPointerUp={()=>{drag.current=null}} onPointerCancel={()=>{drag.current=null}}
        onKeyDown={e=>{
          const step=e.shiftKey?10:1
          if(!disabled&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
            e.preventDefault()
            setZ(e.key==='Home'?0:e.key==='End'?range:Math.min(range,Math.max(0,o.distance+(e.key==='ArrowRight'?step:-step))))
          }
        }}>
        <title>左右拖动光屏，方向键微调 1 mm</title>
        <rect x="-42" y="-30" width="84" height="64" fill="transparent"/>
        <g transform={'scale('+symbolScale+')'}>
          <rect className="panel-outline" x="-26" y="-26" width="52" height="52" rx="5" fill="#090b15" stroke="#6655d8" strokeWidth="2.5"/>
          {image&&<image x="-24" y="-24" width="48" height="48" href={image}/>}
          <path d="M-32 -5l-5 5 5 5 M32 -5l5 5 -5 5" stroke="#6852d9" strokeWidth="3" fill="none"/>
        </g>
        <text x={Math.max(0,start+60-x)} y="48" fill="#5945c9" textAnchor="middle" fontSize="14" fontWeight="600">{!free&&o.distance===o.focal?'焦面光屏':'光屏'}</text>
      </g>
    </svg>
  </div>
}
export function Optics({config,change,disabled,image,showScreen}){
  const o=settings(config),free=o.lens==='none',real=o.lens==='physical'
  const update=values=>change(p=>{
    const next={...p,...values}
    // Extending the front path must not push the screen beyond the 25 m end stop.
    if(next.lens==='physical'&&next.post!=null)next.post=settings(next).distance
    return next
  })
  const maxZ=maxDistance-o.gap
  const near=free?3000:2*o.focal
  const wide=config.wide||o.distance>near
  const range=wide?maxZ:near
  function setZ(mm){
    showScreen()
    update({...(free?{freeZ:mm}:{post:mm===o.focal?null:mm}),wide:wide||mm>near})
  }
  const limit=Math.ceil(1918*64/config.wavelength)
  const risky=o.lens==='digital'&&o.focal<limit
  return <section className="card optical">
    <div className="opt-head">
      <h2><Route/>光路</h2>
      <div className="modes" role="group" aria-label="透镜模式">
        {[['none','无透镜'],['physical','实体透镜'],['digital','数字透镜']].map(([k,title])=>
          <button id={'mode-'+k} key={k} disabled={disabled} aria-pressed={config.lens===k} onClick={()=>{if(k!==o.lens)update({lens:k,post:null,wide:false})}}>{title}</button>)}
      </div>
      <span className="spacer"/>
      <span className="distance">总屏距 <b>{o.gap+o.distance}</b> mm</span>
    </div>
    <Bench o={o} image={image} range={range} setZ={setZ} disabled={disabled}/>
    <fieldset className="opt-controls screen-controls" disabled={disabled}>
      {free&&<NumberField id="wave" label="波长" value={o.wavelength} min={380} max={1100} unit="nm" onChange={wavelength=>update({wavelength})}/>}
      <NumberField id="screen-z" label={real?'镜后距':'屏距'} value={o.distance} min={0} max={maxZ} unit="mm" onChange={setZ}/>
      <RangeSlider id="screen-range" min="0" max={range} step="1" value={o.distance} aria-label="光屏位置" onChange={e=>setZ(+e.target.value)}/>
      {!free&&<span className="defocus">{o.distance===o.focal?'在焦面':(o.distance>o.focal?'焦后 ':'焦前 ')+Math.abs(o.distance-o.focal)+' mm'}</span>}
      <button id="range-limit" title={wide?'切回近距离量程':'将总屏距量程扩展到 25 m'} aria-pressed={wide} onClick={()=>{
        if(wide&&o.distance>near)setZ(near)
        update({wide:!wide})
      }}>{wide?(free?'切回 3 m':'切回 2 f'):'扩至 25 m'}</button>
      {!free&&<button id="refocus" onClick={()=>{update({post:null,wide:false});showScreen()}}>回焦面</button>}
    </fieldset>
    <fieldset className="opt-controls size-controls" disabled={disabled}>
      <label htmlFor="screen-size">光屏边长</label>
      <RangeSlider id="screen-size" aria-label="光屏边长" min="1" max="100" step="0.1" value={o.sideMm/10}
        aria-valuetext={(o.sideMm/10).toFixed(1)+' cm'}
        onChange={e=>{showScreen();update({sideMm:Math.round(+e.target.value*10)})}}/>
      <output htmlFor="screen-size">{(o.sideMm/10).toFixed(1)} cm</output>
      <button id="auto-size" aria-pressed={o.autoSide} title="恢复按总屏距自动调整边长"
        onClick={()=>{showScreen();update({sideMm:null})}}>自动</button>
      <label className="blaze-label" htmlFor="blaze">闪耀光栅</label>
      <select id="blaze" value={o.blaze} data-active={!!o.blaze}
        title="沿水平方向叠加，P 后的数字为每周期像素数。周期越长，偏移越小。"
        onChange={e=>update({blaze:Number(e.target.value)})}>
        <option value="0">关闭</option>
        {[2,4,-4,8,-8,16,-16,32,-32].map(v=><option key={v} value={v}>{blazeLabel(v)}</option>)}
      </select>
    </fieldset>
    {!free&&<fieldset className="opt-controls" disabled={disabled}>
      <NumberField id="wave" label="波长" value={o.wavelength} min={380} max={1100} unit="nm" onChange={wavelength=>update({wavelength})}/>
      <NumberField id="focal" label="焦距" value={o.focal} min={50} max={5000} unit="mm" onChange={focal=>update({focal})}/>
      <RangeSlider id="focal-range" aria-label="拖动调节焦距" min="50" max="5000" step="1" value={o.focal}
        onChange={e=>update({focal:+e.target.value})}/>
      {real?<><label className="link-gap"><input type="checkbox" id="linked" checked={config.linked} onChange={()=>update({linked:!config.linked,gap:o.gap})}/>前距 = f</label>
        {!config.linked&&<NumberField id="gap" label="前距" value={o.gap} min={1} max={5000} unit="mm" onChange={gap=>update({gap})}/>}</>:
        <span className={risky?'warning':'baked'} title="仅检查透镜自身的相邻像素相位差，不保证合成相位无混叠">
          {risky?<><TriangleAlert size={15}/>采样风险 · 建议 ≥ {limit} mm</>:'整屏叠加 · 8 µm'}</span>}
    </fieldset>}
  </section>
}
