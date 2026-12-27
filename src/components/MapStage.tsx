import {useState,useRef,useEffect,useLayoutEffect,useCallback} from 'react'
import {LocateFixed, Plus, Minus, Route, Orbit, Layers, X, Crosshair, Maximize, Minimize,Footprints} from 'lucide-react'
import {BaseMap} from './BaseMap'
import {Face} from './Avatar'
import type {Candidate,Member,Plan,Point} from '../types'
import {preset} from '../data/demo'

type View={center:Point;scale:number}
interface Props {
  plan:Plan
  selected:number
  sdk:any
  pick?:Member
  cancel:()=>void
  onPoint:(pt:Point)=>void
  onDetails:()=>void
  full:boolean
  expand:()=>void
  iteration:number
  city:string
}

const bound=(x:number,min:number,max:number)=>Math.max(min,Math.min(max,x))
function project(pt:Point,v:View,w:number,h:number):Point {
  return [w/2+(pt[0]-v.center[0])*v.scale,h/2-(pt[1]-v.center[1])*v.scale/.848]
}
function unproject(x:number,y:number,v:View,w:number,h:number):Point{
  return [v.center[0]+(x-w/2)/v.scale,v.center[1]-(y-h/2)*.848/v.scale]
}

// Keep the geographic point fixed. Only move its callout if it would cover
// the destination, another label or the controls along the viewport edge.
function layoutLabels(pts:Point[],center:Point,w:number,h:number,avail:number,mobile:boolean){
  const used:Point[]=[]
  const edge=(w-avail)/2
  return pts.map(([x,y])=>{
    if(x<edge-24||x>w-edge+24||y<0||y>h)return [x,y] as Point
    let chosen:Point=[x,y],best=Infinity
    for(const r of [0,55,80,110,145,180]){
      for(let i=0;i<12;i++){
        const a=bound(x+Math.sin(i*Math.PI/6)*r,edge+61,w-edge-61)
        const b=bound(y-Math.cos(i*Math.PI/6)*r,120,h-(mobile?90:127))
        const collision=used.some(([u,v])=>Math.abs(u-a)<115&&Math.abs(v-b)<72)
        const nearHub=Math.abs(a-center[0])<(mobile?86:112)&&b>center[1]-(mobile?55:88)&&b<center[1]+113
        const cost=Math.hypot(a-x,b-y)+(collision?2000:0)+(nearHub?2100:0)
        if(cost<best){chosen=[a,b];best=cost}
      }
    }
    used.push(chosen)
    return chosen
  })
}

function HubPin({c,onDetails}:{c:Candidate;onDetails:()=>void}){
  return <button onClick={onDetails} className="pin" title="查看通勤明细">
    <i className="radar"/><i className="ripples"/><i className="ripples delayed"/>
    <svg className="pinArt" viewBox="0 0 88 100" fill="none">
      <defs>
        <linearGradient id="gloss" x1=".15" y1="0" x2=".8" y2="1"><stop stopColor="#a381ff"/><stop offset=".44" stopColor="#7346FC"/><stop offset="1" stopColor="#4922DA"/></linearGradient>
      </defs>
      <path d="M44 96C39 96 6 65 6 41A38 38 0 1 1 82 41C82 65 49 96 44 96Z" fill="url(#gloss)" stroke="#fff" strokeWidth="4"/>
      <path d="M15 40Q17 18 38 13" stroke="#fff" opacity=".32" strokeWidth="4" strokeLinecap="round"/>
      <path d="M32 32v7m23-7v7M30 51q14 16 28 0" stroke="#fff" strokeWidth="6" strokeLinecap="round"/>
    </svg>
    <strong>{c.name}</strong>
  </button>
}

function Path({start,end,color,index,actual}:{start:Point;end:Point;color:string;index:number;actual?:Point[]}){
  const [x,y]=start,dx=end[0]-x,dy=end[1]-y
  const control=0.26*(dx*dy<0?-1:1)
  const d=actual?.length?'M'+actual.join(' L'):'M'+start+' Q'+(x+dx*.5-dy*control)+' '+(y+dy*.5+dx*control)+' '+end
  return <g fill="none" strokeLinecap="round" strokeLinejoin="round" style={{'--i':index} as React.CSSProperties}>
    <path d={d} stroke="white" strokeWidth="8" opacity=".97" />
    <path d={d} stroke={color} strokeWidth="4.8" className="trace" pathLength={1}/>
    <path d={d} stroke="#fff" opacity=".9" strokeWidth="2.8" strokeDasharray="5 26" className="flow"/>
  </g>
}
function Bubble({member:m,minutes,compact=false}:{member:Member;minutes:number;compact?:boolean}){
  return <span className={'bubble '+(compact?'compact':'')} style={{'--who':m.color} as React.CSSProperties}>
    <span className="marker"><Face emoji={m.emoji}/></span>
    <span className="mapTag"><b>{m.origin.name}</b><em/>{minutes} 分钟</span>
  </span>
}
function LiveMap({p,c,register}:{p:Props;c:Candidate;register:(v:any)=>void}){
  const ref=useRef<HTMLDivElement>(null)
  const mapRef=useRef<any>()
  const A=p.sdk
  const actions=useRef(p)
  actions.current=p
  useEffect(()=>{
    const map=new A.Map(ref.current,{viewMode:'2D',zoom:12,center:c.point,resizeEnable:true,showIndoorMap:false,mapStyle:'amap://styles/whitesmoke'})
    mapRef.current=map
    register(map)
    map.on('click',(e:any)=>{if(actions.current.pick) actions.current.onPoint([e.lnglat.getLng(),e.lnglat.getLat()])})
    return ()=>{register(null);map.destroy()}
  },[A,register])
  useEffect(()=>{
    const map=mapRef.current
    if(!p.plan.live){
      map.setCity(p.city)
      return
    }
    const overlays:any[]=[]
    const circle=new A.Circle({center:c.point,radius:800,strokeColor:'#7243FC',strokeWeight:2,fillColor:'#794BFF',fillOpacity:.13,strokeStyle:'dashed',bubble:true})
    overlays.push(circle)
    const pin = document.createElement('button')
    pin.className='livePin'
    pin.textContent=c.name
    pin.onclick=()=>actions.current.onDetails()
    overlays.push(new A.Marker({position:c.point,anchor:'bottom-center',content:pin,zIndex:200}))
    p.plan.members.forEach((m,i)=>{
      const r=c.routes[i]
      const el=document.createElement('button')
      el.className='liveOrigin'
      el.style.borderColor=m.color
      el.textContent=m.emoji+' '+m.origin.name+' · '+r.minutes+' 分钟'
      el.onclick=()=>actions.current.onDetails()
      const path=r.path?.length && r.path.length>1?r.path:[m.origin.point,c.point]
      overlays.push(new A.Marker({position:m.origin.point,anchor:'bottom-center',content:el}),
        new A.Polyline({path,strokeColor:m.color,strokeWeight:6,strokeOpacity:.94,isOutline:true,outlineColor:'#fff',showDir:true,lineJoin:'round',bubble:true}))
    })
    map.add(overlays)
    map.setZoomAndCenter(13,c.point,false,500)
    const resize=()=>{
      const side=actions.current.full||window.innerWidth<=960?44:Math.min(420,window.innerWidth*.29)
      map.setFitView(overlays,false,[85,side,135,side],16)
    }
    const timer=window.setTimeout(resize,510)
    map.wwgFit=resize
    window.addEventListener('resize',resize)
    return ()=>{window.clearTimeout(timer);window.removeEventListener('resize',resize);map.remove(overlays)}
  },[c,p.plan,p.full,A,p.city])
  return <div className="absolute inset-0" ref={ref}/>
}

export function MapStage(p:Props){
  const {plan,selected,pick}=p,c=plan.candidates[selected]
  const parent=useRef<HTMLDivElement>(null)
  const stage=useRef<HTMLDivElement>(null)
  const [size,setSize]=useState({w:0,h:0,avail:0})
  const {w,h,avail}=size
  const [geo,setGeo]=useState(false)
  const [view,setView]=useState<View>({center:c.point,scale:4000})
  const drag=useRef<{x:number;y:number;v:View;moved:boolean}>()
  const frame=useRef(0)
  const api=useRef<any>()
  const register=useCallback((map:any)=>{api.current=map},[])
  const isLive=!!p.sdk
  const mobile=w<=960
  const real=geo||!!pick
  const minScale=Math.max(2150,w/.585,h/.38)
  const clamp=(v:View):View=>{
    const scale=bound(v.scale,minScale,23000)
    const x=w/2/scale,y=h*.424/scale
    return {scale,center:[bound(v.center[0],118.505+x,119.105-x),bound(v.center[1],31.858+y,32.208-y)]}
  }
  useLayoutEffect(()=>{
    let ro=new ResizeObserver(()=>{
      setSize({w:parent.current!.clientWidth,h:parent.current!.clientHeight,avail:stage.current!.clientWidth})
    })
    ro.observe(parent.current!);ro.observe(stage.current!)
    return ()=>{ro.disconnect();cancelAnimationFrame(frame.current)}
  },[])
  const fit=():View=>{
    const points=plan.members.map(m=>m.origin.point).concat([c.point] as Point[])
    const x=points.map(v=>v[0]),y=points.map(v=>v[1])
    const lng=(Math.max(...x)+Math.min(...x))/2, lat=(Math.max(...y)+Math.min(...y))/2
    const free=mobile?h-94:h-148
    const scale=real?Math.min((avail-145)/(Math.max(...x)-Math.min(...x)),(free-96)*.848/(Math.max(...y)-Math.min(...y)),11000)
      :Math.min(6100,Math.max(avail*4.7,h*4.25))
    return clamp({center:real?[lng,lat-14/scale]:[c.point[0],c.point[1]-24/scale],scale})
  }
  const fly=(target:View)=>{
    cancelAnimationFrame(frame.current)
    if(matchMedia('(prefers-reduced-motion: reduce)').matches){setView(target);return}
    const start=performance.now()
    const step=(now:number)=>{
      const n=Math.min(1,(now-start)/450),t=1-(1-n)**3
      const mix=(a:number,b:number)=>a+(b-a)*t
      setView({scale:mix(view.scale,target.scale),center:[mix(view.center[0],target.center[0]),mix(view.center[1],target.center[1])]})
      if(n<1)frame.current=requestAnimationFrame(step)
    }
    frame.current=requestAnimationFrame(step)
  }
  useLayoutEffect(()=>{
    if(!w||isLive)return
    cancelAnimationFrame(frame.current)
    setView(fit())
  },[size,real,plan,isLive])
  useEffect(()=>{if(w&&!isLive)fly(fit())},[selected])
  useEffect(()=>{setGeo(!plan.members.every((m,i)=>m.origin.name===preset[i]?.origin.name))},[plan.members])
  const screen=(pt:Point)=>project(pt,view,w,h)
  const center=screen(c.point)
  const dx=Math.min(300,Math.max(75,avail*.29)),dy=Math.min(245,(h-(mobile?64:124))*.29)
  const diagram=[[1,-.96],[-.95,-.76],[-1,.78],[.88,.92],[0,-1.22],[0,1.23]]
  const coords=plan.members.map((m,i):Point=>{
    if(real)return screen(m.origin.point)
    const factor=view.scale/fit().scale
    return [center[0]+dx*diagram[i][0]*factor,center[1]+dy*diagram[i][1]*factor]
  })
  const labels=real?layoutLabels(coords,center,w,h,avail,mobile):coords
  const zoom=(by:number)=>isLive?api.current?.setZoom(api.current.getZoom()+Math.sign(by-1)):fly(clamp({...view,scale:view.scale*by}))
  return <div ref={parent} className={'mapStage '+(pick?'picking':'')}>
    <div className="activeMap" ref={stage}/>
    {isLive?<LiveMap p={p} c={c} register={register}/>:<>
      <BaseMap width={w} height={h} {...view}/>
      <div className="surface" onWheel={e=>zoom(e.deltaY<0?1.2:.83)} onDoubleClick={()=>zoom(1.4)}
        onPointerDown={e=>{cancelAnimationFrame(frame.current);drag.current={x:e.clientX,y:e.clientY,v:view,moved:false};e.currentTarget.setPointerCapture(e.pointerId)}}
        onPointerMove={e=>{
          const d=drag.current
          if(!d)return
          const x=d.x-e.clientX,y=d.y-e.clientY
          if(Math.abs(x)+Math.abs(y)>4)d.moved=true
          if(d.moved)setView(clamp({scale:d.v.scale,center:unproject(w/2+x,h/2+y,d.v,w,h)}))
        }}
        onPointerCancel={()=>drag.current=undefined}
        onPointerUp={e=>{
          const r=e.currentTarget.getBoundingClientRect()
          if(pick&&drag.current&&!drag.current.moved)p.onPoint(unproject(e.clientX-r.left,e.clientY-r.top,view,w,h))
          drag.current=undefined
        }}/>
      {!pick&&w>0&&<div key={c.name+plan.preference+plan.scene+p.iteration} className="pointer-events-none absolute inset-0">
        <svg width={w} height={h} className="routes">
          {coords.map((pt,i)=><Path key={plan.members[i].id} start={pt} end={center} color={plan.members[i].color} index={i} actual={real?c.routes[i].path?.map(screen):undefined}/>)}
          {real&&coords.map(([x,y],i)=><g key={i}>
            <path d={'M'+[x,y]+' L'+labels[i]} fill="none" stroke={plan.members[i].color} strokeWidth="2" strokeDasharray="4 3"/>
            <circle cx={x} cy={y} r={6} fill={plan.members[i].color} stroke="white" strokeWidth="2"/>
          </g>)}
        </svg>
        {labels.map(([left,top],i)=><button key={plan.members[i].id} style={{left,top}} onClick={p.onDetails} className="originPoint">
          <Bubble member={plan.members[i]} minutes={c.routes[i].minutes} compact={real}/>
        </button>)}
        <div style={{left:center[0],top:center[1]}} className="hub"><HubPin c={c} onDetails={p.onDetails}/></div>
      </div>}
      {!pick&&<div className="views mapFloat">
        <button aria-pressed={!geo} onClick={()=>setGeo(false)}><Orbit/>汇聚示意</button>
        <button aria-pressed={geo} onClick={()=>setGeo(true)}><Route/>通勤路径</button>
      </div>}
      <a className="attribution" target="_blank" rel="noreferrer" href="https://www.openstreetmap.org/copyright">演示地图 · © OpenStreetMap contributors</a>
    </>}
    {real&&!pick&&!isLive&&<span className="mapNote"><Footprints size={14}/>地铁站间连线 · 模拟通勤</span>}
    {pick&&<div className="pickTip mapFloat"><Crosshair size={18}/>点击地图设置{pick.name}的出发地<button title="取消选点" onClick={p.cancel}><X size={18}/></button></div>}
    <div className="tools">
      <button title={p.full?'返回面板':'全屏地图'} onClick={p.expand}>{p.full?<Minimize/>:<Maximize/>}</button>
      <button title="回到全局" onClick={()=>isLive?api.current?.wwgFit?.():fly(fit())}>{isLive?<Layers/>:<LocateFixed/>}</button>
      <div>
        <button title="放大" onClick={()=>zoom(1.32)}><Plus/></button>
        <button title="缩小" onClick={()=>zoom(.75)}><Minus/></button>
      </div>
    </div>
  </div>
}
