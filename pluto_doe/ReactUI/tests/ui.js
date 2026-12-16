(async()=>{
  const $=s=>document.querySelector(s), pause=ms=>new Promise(r=>setTimeout(r,ms))
  async function wait(pred,why){
    for(let i=0;i<240;i++){if(pred())return;await pause(45)}
    throw Error(why||String(pred))
  }
  async function click(sel){
    await wait(() => $(sel)&&!$(sel).disabled,sel)
    $(sel).click()
    await pause(55)
  }
  async function set(sel,v){
    const el=$(sel)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,v)
    el.dispatchEvent(new Event('change',{bubbles:true}))
    await pause(65)
    await wait(()=>!$('#generate').disabled && $(sel).value===String(v),sel)
  }
  const ready=()=>wait(()=>$('#output')?.naturalWidth&&!$('#save').disabled&&!$('.update-label'))
  async function snap(name){
    window.testStage=name
    await wait(()=>window.testStage==='running')
    for(const el of [document.documentElement,$('.app'),$('main'),$('aside'),$('footer'),$('.parameters'),$('.optical')]){
      if(el.scrollWidth>el.clientWidth+2||el.scrollHeight>el.clientHeight+2)throw Error('overflow '+[el.tagName,el.className,el.scrollWidth,el.clientWidth,el.scrollHeight,el.clientHeight].join(' '))
    }
    if($('.thumb').clientHeight<50)throw Error('thumbnail too small')
  }
  async function bundle(){
    await ready()
    await click('.bundle')
    await wait(()=>$('.notice')?.innerText.includes('已导出'))
    await click('.notice button:last-child')
  }
  async function sample(i){
    await click('.samples>button')
    await click('.dropdown button:nth-child('+i+')')
    await ready()
  }
  try{
    await ready()
    const checkSel='.success-mark input:checked:disabled'
    await wait(()=>$(checkSel))
    if(!$('#import svg')||!$('#invert[role="switch"]'))throw Error('Missing library controls')
    let transitions=0
    document.addEventListener('transitionstart',e=>{
      if(e.target.closest('.success-mark')&&e.propertyName==='opacity'&&e.pseudoElement==='::after')transitions++
    })
    await pause(300)
    await snap('default')
    await click('#save')
    await wait(()=>$('.notice')?.innerText.includes('已保存'))
    await bundle()
    const checkSide=(cm,auto)=>{
      if(+$('#screen-size').value!==cm||$('#auto-size').getAttribute('aria-pressed')!==String(auto))
        throw Error('wrong screen size '+$('#screen-size').value+' wanted '+cm)
    }
    checkSide(7,true)
    await click('#range-limit')
    await set('#screen-range',25000);await ready();checkSide(51,true);await bundle()
    await set('#screen-size',100);await ready();checkSide(100,false);await bundle()
    await set('#screen-z',11210);await ready();checkSide(100,false)
    await click('#auto-size');await ready();checkSide(23.4,true)
    await set('#screen-z',1000);await ready();checkSide(7,true)
    await click('#mode-physical');await ready()
    if(!$('.distance').innerText.includes('1000'))throw Error('physical distance')
    await snap('physical')
    const focusSrc=$('#output').src
    await set('#screen-size',1);await ready();checkSide(1,false);await bundle()
    await set('#screen-size',100);await ready();checkSide(100,false);await bundle()
    await set('#screen-size',3.3);await ready();checkSide(3.3,false)
    await click('#range-limit')
    if(+$('#screen-range').max!==24500||+$('#screen-z').max!==24500)throw Error('25 m cap')
    await set('#screen-range',24500);await ready()
    if(!$('.distance').innerText.includes('25000'))throw Error('physical limit')
    checkSide(3.3,false)
    await click('#refocus');await ready();checkSide(3.3,false)
    await click('#auto-size');await ready();checkSide(7,true)
    if($('#output').src!==focusSrc)throw Error('automatic size reset')
    const screen=$('#screen'),matrix=screen.getScreenCTM()
    const pointer=(type,dx)=>screen.dispatchEvent(new PointerEvent(type,{bubbles:true,button:0,pointerId:17,clientX:matrix.e+dx,clientY:matrix.f}))
    let freshFrames=0
    const countFrame=()=>freshFrames++
    const output=$('#output')
    output.addEventListener('load',countFrame)
    const start=performance.now()
    pointer('pointerdown',0)
    for(let i=1;i<=48;i++){pointer('pointermove',-80*i/48);await pause(16)}
    pointer('pointerup',-80);pointer('lostpointercapture',-80)
    await ready()
    const elapsed=performance.now()-start
    output.removeEventListener('load',countFrame)
    window.speed={freshFrames,ms:Math.round(elapsed)}
    if(freshFrames<2)throw Error('no live updates')
    if(+$('#screen-z').value>=500||$('#output').src===focusSrc)throw Error('drag failed')
    await set('#screen-z',400);await ready();await snap('defocus');await bundle()
    await set('#screen-range',600);await ready()
    if(!$('.defocus').innerText.includes('焦后'))throw Error('defocus readout')
    await bundle()
    await click('#refocus');await ready()
    if($('#output').src!==focusSrc)throw Error('refocus failed')
    await bundle()
    await click('#linked');await set('#gap',350);await ready()
    if(!$('.distance').innerText.includes('850'))throw Error('physical gap')
    await bundle()
    await click('#mode-digital');await ready()
    await set('#focal-range',100);await wait(()=>$('.warning'));await ready()
    for(const id of ['screen-range','screen-size','focal-range']){
      const s=getComputedStyle($('#'+id))
      if(!s.backgroundImage.includes('linear-gradient')||s.height!=='6px')throw Error('slider style '+id)
    }
    for(const f of [230,300,510,655,768,880]){
      const slider=$('#focal-range')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(slider,f)
      slider.dispatchEvent(new Event('input',{bubbles:true}))
      await pause(15)
      if(!$('#output'))throw Error('blank frame while dragging')
      if($('.update-label')&&!$('#save').disabled)throw Error('stale phase enabled')
    }
    await ready()
    if(!$('.distance').innerText.includes('880'))throw Error('slider stale')
    await set('#focal',750);await ready()
    if(!$('.distance').innerText.includes('750')||$('.warning'))throw Error('digital distance')
    await snap('digital');await bundle()
    await set('#screen-z',400);await ready();await bundle()
    const linear=$('#output').src
    await click('.scale-button');await ready()
    if($('#output').src===linear)throw Error('log display')
    await click('.scale-button');await ready()
    await click('#range-limit');await set('#screen-z',25000);await ready()
    if(!$('.distance').innerText.includes('25000'))throw Error('range')
    checkSide(51,true)
    await click('#refocus');await ready()
    await click('#mode-none');await ready();await bundle()
    await sample(3);await wait(()=>$(checkSel)&&transitions>0,'completion animation')
    const before=transitions
    let launched=false
    document.addEventListener('animationstart',e=>{if(e.animationName.includes('takeOff'))launched=true})
    await click('#generate')
    await wait(()=>$(checkSel)&&transitions>before,'completion replay')
    await wait(()=>launched&&$('#generate').dataset.flight==='success','plane animation')
    await bundle()
    await click('nav button:nth-child(2)')
    await click('.zoom button:nth-child(3)')
    await wait(()=>$('.percent').innerText==='125%')
    await click('nav button:nth-child(3)')
    await wait(()=>$('#output').naturalWidth===1920)
    await snap('small')
    await click('#mode-physical');await ready();await snap('tight')
    await click('#mode-none');await ready()
    await click('.tabs .icon');await wait(()=>$('.expanded'))
    await click('.tabs .icon')
    await set('#levels',32);await set('#period',200)
    await sample(1);await bundle()
    await click('.parameters .text')
    await click('#import')
    await wait(()=>$('.file strong').innerText==='大图 测试.png')
    if(!$('#save').disabled||$('#output')||$('.success-mark'))throw Error('stale output')
    await click('#generate');await bundle()
    await set('#period',128);await click('.invert-field label span')
    await wait(()=>$('#invert').checked&&!$('#generate').disabled)
    await wait(()=>getComputedStyle($('#invert+span')).backgroundColor==='rgb(66, 150, 244)','switch color')
    await set('#seed',1001);await click('#generate');await bundle()
    await set('#seed',4294967296);await click('#generate')
    await wait(()=>$('.notice.error')?.innerText.includes('4294967295'))
    if($('.success-mark'))throw Error('successful mark on error')
    await click('.parameters .text')
    const b=Uint8Array.from(atob($('.thumb img').src.split(',')[1]),c=>c.charCodeAt(0))
    const dt=new DataTransfer()
    dt.items.add(new File([b],'拖放.png',{type:'image/png'}))
    $('.app').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true}))
    await wait(()=>$('.file strong').innerText==='拖放.png')
    await click('#generate');await ready()
    await set('#period',200);await set('#levels',32)
    await click('#mode-digital')
    await set('#wave',633);await click('#generate');await bundle()
    await click('nav button:first-child');await ready()
    for(const v of [4,-4,2,8,-8,16,-16,32,-32,0]){
      await set('#blaze',v);await ready();await bundle()
    }
    await click('#mode-physical');await ready();await set('#blaze',4);await ready();await bundle()
    await click('#mode-none');await ready();await bundle()
    await set('#blaze',32);await ready();await bundle()
    await click('.help');await wait(()=>$('dialog[open]'))
    window.testStage='done'
  }catch(e){window.testStage='error '+e.message+' '+e.stack}
})()
