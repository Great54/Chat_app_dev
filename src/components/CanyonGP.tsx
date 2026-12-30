import {useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {useAuth} from '../contexts/AuthContext'
import {accountServerConfigured,serverSocket} from '../utils/accountApi'
import {mountTrack} from './canyonScene'
import {RACE_METRES,Driver,Controls,neutral,advance,clamp,obstacle,pickupX,spacing,halfWidth,rough,slope,rpm} from './canyonPhysics'
import {paints} from './canyonVehicle'
import {bend} from './canyonTrack'
import {powertrain} from './canyonAudio'
import './canyon.css'

const names=['Viper 01','Manta RS','Sol GT','Nova X']
const fresh=(name:string,model:number,x=0):Driver=>({name,model,x,d:0,speed:0,fuel:100,boost:false})

type Pedal='brake'|'gas'|'hand'|'nitro'
const keys:Record<string,Pedal>={KeyW:'gas',ArrowUp:'gas',KeyS:'brake',ArrowDown:'brake',ShiftLeft:'hand',ShiftRight:'hand',Space:'nitro'}
const route=Array.from({length:251},(_,i)=>(i?'L':'M')+(32+bend(i*RACE_METRES/250)*.22)+' '+(148-i*.56)).join(' ')
function MapView({cars}:{cars:Driver[]}){
  return <svg className="map" viewBox="0 0 64 156" aria-label="Race map">
    <path d={route} stroke="#060c14" strokeWidth="8" fill="none"/>
    <path d={route} stroke="#a3b2bc" strokeWidth="3" fill="none"/>
    {cars.map((car,i)=>!car.retired&&<circle key={i} cx={32+bend(car.d)*.22} cy={148-car.d*140/RACE_METRES} r={i?2.7:4.7} stroke="#131c2a" fill={i?'#ff7950':'#cdff49'}/>).reverse()}
  </svg>
}

function separate(a:Driver,b:Driver,gap:number){
  if(Math.abs(a.d-b.d)>=6.4||Math.abs(a.x-b.x)>=3.2)return
  if(Math.abs(gap)>=6.399){
    const [lead,tail]=gap>0?[a,b]:[b,a]
    tail.d=lead.d-6.4
    tail.speed=Math.min(tail.speed,lead.speed*.96)
  }else{
    const [left,right]=a.x<b.x?[a,b]:[b,a]
    const mid=(left.x+right.x)/2
    left.x=mid-1.61;right.x=mid+1.61
  }
}

export default function CanyonGP({onClose}:{onClose:()=>void}){
  const {user,addCoins}=useAuth()
  const canvas=useRef<HTMLCanvasElement>(null)
  const [model,choose]=useState(0)
  const [fee,price]=useState(0),[code,invite]=useState('')
  const [phase,set]=useState<'garage'|'wait'|'run'|'end'>('garage')
  const [notice,tell]=useState(''),[count,clock]=useState(0)
  const [failed,fail]=useState(false)
  const [cars,show]=useState([fresh(user.username,0)])
  const socket=useRef<WebSocket|null>(null)
  const input=useRef<Controls>(neutral())
  const [loaded,ready]=useState(false)
  const [pause,freeze]=useState(false),[quality,detail]=useState(-1),[camera,view]=useState(0)
  const [practice,training]=useState(true)
  const [ticks,elapsed]=useState(0)
  const audio=useRef<ReturnType<typeof powertrain>>()
  const options=useRef({quality,camera,count,paused:pause})
  options.current={quality,camera,count,paused:pause}
  const wheel=useRef<SVGSVGElement>(null)
  const snapshots=useRef<{at:number;from:Driver[];to:Driver[]}>({at:0,from:cars,to:cars})
  const simulation=useRef<((now:number)=>void)|null>(null)
  // Keep one spare network tick so packet jitter doesn't restart the camera tween.
  const pending=useRef<Driver[][]>([])
  function snapshot(next:Driver[],tick:number,at?:number){
    const old=snapshots.current
    if(at!==undefined||tick===-60||next[0].place||old.to.length!==next.length){
      pending.current.length=0
      const reset=tick===-60||old.to.length!==next.length
      snapshots.current={from:reset?next:old.to,to:next,at:at??(performance.now()+(tick===-60?50:0))}
    }else{
      pending.current.push(next)
      if(pending.current.length>5)pending.current.shift()
    }
    if(tick%2===0||next[0].place||tick===1){show(next);elapsed(Math.max(0,tick))}
  }
  const [canStart,hostReady]=useState(false)
  const [pool,setPool]=useState(0)
  function turn(e:React.PointerEvent<HTMLButtonElement>){
    if(!e.currentTarget.hasPointerCapture(e.pointerId))return
    const rect=e.currentTarget.getBoundingClientRect()
    control({steer:clamp(((e.clientX-rect.left)/rect.width-.5)*2.45)})
  }
  const garage=phase==='garage'||phase==='wait'
  useEffect(()=>{
    if(garage){
      const next=[fresh(user.username,model)]
      snapshots.current={at:0,from:next,to:next};show(next)
    }
  },[model,garage,user.username])
  function stop(){
    pending.current.length=0
    simulation.current=null
    const ws=socket.current;socket.current=null;ws?.close()
    audio.current?.close();audio.current=undefined
  }
  useEffect(()=>{
    let track:ReturnType<typeof mountTrack>
    try{track=mountTrack(canvas.current!)}catch{fail(true);return}
    let id=0,closed=false,previous=0,angle=0
    const interpolated:Driver[]=[]
    const draw=(time:number)=>{
      const dt=Math.min(.1,(time-previous)/1000);previous=time
      if(!input.current.pause)simulation.current?.(time)
      const state=snapshots.current
      while(pending.current.length&&time>=state.at+50){
        state.from=state.to
        state.to=pending.current.shift()!
        state.at=Math.max(state.at+50,time-100)
      }
      const {at,from,to}=state
      const t=clamp((time-at)/50,0,1)
      interpolated.length=to.length
      for(let i=0;i<to.length;i++){
        const a=from[i],b=to[i],target=interpolated[i]??(interpolated[i]={...b})
        Object.assign(target,b,{place:b.place,retired:b.retired,pickup:b.pickup,thrust:b.thrust,drift:b.drift,brake:b.brake})
        target.x=a.x+(b.x-a.x)*t;target.d=a.d+(b.d-a.d)*t
        target.speed=a.speed+(b.speed-a.speed)*t
        target.lateral=(a.lateral??0)+((b.lateral??0)-(a.lateral??0))*t
        target.thrust=(a.thrust??0)+((b.thrust??0)-(a.thrust??0))*t
        target.steer=(a.steer??0)+((b.steer??0)-(a.steer??0))*t
      }
      angle+=(input.current.steer-angle)*(1-Math.exp(-dt*13))
      if(wheel.current)wheel.current.style.transform='rotate('+angle*102+'deg)'
      if(!input.current.pause)track.draw(interpolated,to.length===1,time,options.current)
      audio.current?.update(interpolated[0],input.current.pause||to.length===1||!!to[0].place)
      id=requestAnimationFrame(draw)
    }
    track.ready.then(()=>{
      if(closed)return
      ready(true);id=requestAnimationFrame(draw)
    }).catch(err=>{console.error(err);if(!closed)fail(true)})
    return ()=>{closed=true;cancelAnimationFrame(id);track.close();stop()}
  },[])
  function control(change:Partial<Controls>){
    Object.assign(input.current,change)
    const ws=socket.current
    if(ws?.readyState===1)ws.send(JSON.stringify(input.current))
  }
  function togglePause(){
    if(!practice)return
    const paused=!input.current.pause
    control({...neutral(),pause:paused});freeze(paused)
  }
  function pedal(key:Pedal){
    return {
      onPointerDown:(e:React.PointerEvent<HTMLButtonElement>)=>{
        e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);control({[key]:true})
      },
      onLostPointerCapture:()=>control({[key]:false}),
      onPointerCancel:()=>control({[key]:false})
    }
  }
  useEffect(()=>{
    if(phase!=='run')return
    const held=new Set<string>()
    function key(e:KeyboardEvent){
      if(e.repeat)return
      const down=e.type==='keydown'
      if(down&&e.code==='KeyP'){togglePause();return}
      if(down&&e.code==='KeyC'){view(c=>(c+1)%3);return}
      if(input.current.pause)return
      if(down)held.add(e.code);else held.delete(e.code)
      if(keys[e.code])control({[keys[e.code]]:down})
      else if(['KeyA','KeyD','ArrowLeft','ArrowRight'].includes(e.code))
        control({steer:Number(held.has('ArrowRight')||held.has('KeyD'))-Number(held.has('ArrowLeft')||held.has('KeyA'))})
      else return
      e.preventDefault()
    }
    const release=()=>{held.clear();control({...neutral(),pause:input.current.pause})}
    window.addEventListener('keydown',key);window.addEventListener('keyup',key);window.addEventListener('blur',release)
    return ()=>{window.removeEventListener('keydown',key);window.removeEventListener('keyup',key);window.removeEventListener('blur',release)}
  },[phase,practice])
  function finish(result:string){stop();tell(result);set('end')}
  function start(mode:string,retries=0){
    if(!loaded)return
    if(mode==='bot'&&socket.current)retries=5
    stop();setPool(0);hostReady(false);input.current=neutral()
    training(mode==='bot');freeze(false);elapsed(0);view(0)
    try{audio.current=powertrain()}catch{/* Audio is optional on older WebViews. */}
    if(mode==='bot'&&!accountServerConfigured){
      const a=fresh(user.username,model,-3.5),b=fresh('Pace bot',(model+1)%4,3.5)
      let ticks=-60,lane=.65
      set('run');snapshot([{...a},{...b}],-60);clock(3)
      let last=performance.now(),acc=0
      const bot={...neutral(),gas:true}
      function simulate(tickTime:number){
        clock(Math.ceil(Math.max(0,-ticks)/20))
        if(ticks++<0)return
        const gap=a.d-b.d,old=a.d
        advance(a,input.current)
        const n=Math.floor(b.d/183)+1
        if(n*183-b.d<62&&n%5!==0&&Math.abs(b.x-obstacle(n))<2)
          lane=obstacle(n)>0?-.72:.72
        if(gap>0&&gap<16&&Math.abs(a.x-b.x)<3.2)lane=a.x>0?-.95:.95
        bot.steer=clamp((lane*(halfWidth(b.d)-1.6)-b.x)*.48)
        advance(b,bot,true)
        separate(a,b,gap)
        const bottle=Math.floor((a.d-110)/spacing(2))
        if(bottle>=0&&bottle>(a.pickup??-1)&&old<110+bottle*spacing(2)&&Math.abs(a.x-pickupX(bottle))<1.65){
          a.pickup=bottle;a.fuel+=20
        }
        if(Math.max(a.d,b.d)>=RACE_METRES){
          a.place=a.d>=b.d?1:2;b.place=3-a.place;a.speed=b.speed=0;a.boost=b.boost=false
          finish(a.place===1?'Victory':'You finished last')
        }
        snapshot([{...a},{...b}],ticks,tickTime)
      }
      simulation.current=now=>{
        acc+=clamp(now-last,0,200);last=now
        while(acc>=50&&simulation.current){acc-=50;simulate(now-acc)}
      }
      return
    }
    const config=serverSocket('/ws/canyon')
    if(!config){stop();tell('Sign in on a connected server to race online.');return}
    const ws=new WebSocket(config.url);socket.current=ws
    set('wait');tell('Connecting…')

    ws.onopen=()=>ws.send(JSON.stringify({token:config.token,mode,model,fee:mode==='bot'?0:fee,code}))
    ws.onmessage=e=>{
      if(socket.current!==ws)return
      const data=JSON.parse(e.data)
      if(data.error==='Already racing.'&&retries>0){
        ws.onclose=null
        ws.close()
        setTimeout(()=>{if(socket.current===ws){socket.current=null;start(mode,retries-1)}},220)
        return
      }
      if(data.error){stop();set('garage');tell(data.error);return}
      if(data.waiting){
        hostReady(data.host&&data.drivers>=2)
        tell(data.waiting+' · '+data.drivers+'/13 · '+(fee?fee*data.drivers+' coins':'Free')+
          (data.seconds?' · Starts in '+data.seconds+'s':data.drivers<2?' · Waiting for another driver':' · Waiting for host'))
        return
      }
      const index=data.seat
      if(!data.cars)return
      if(data.countdown===60){
        setPool(data.pool)
        control(neutral())
        // The server only starts the countdown after both charges commit.
        if(data.pool) addCoins(-fee,'Canyon GP entry','game_bet')
      }
      snapshot([data.cars[index],...data.cars.filter((_:Driver,i:number)=>i!==index)],data.tick??0)
      clock(Math.ceil(data.countdown/20));set('run')
      if(data.winner!==null){
        const tie=data.winner===-1,win=data.winner===index
        if(data.pool&&(tie||win))addCoins(tie?fee:data.pool,'Canyon GP',tie?'game_refund':'game_win')
        finish(tie?(data.pool?'Draw · Entry refunded':'Draw'):(win?'Victory':'Place '+data.cars[index].place)+(data.pool&&win?' · +'+data.pool+' coins':''))
      }
    }
    ws.onclose=()=>{if(socket.current===ws)finish('Connection closed')}
  }
  const me=cars[0],rival=cars[1]
  const place=me.place??(1+cars.slice(1).filter(p=>!p.retired&&p.d>me.d).length)
  const gear=Math.min(7,1+Math.floor(me.speed/13))
  const raceTime=ticks/20
  const ranked=cars.filter(c=>c.place&&!c.retired)
  const last=ranked.length>1&&me.place===ranked.length&&!notice.startsWith('Draw')
  const opponentFinished=ranked.some(c=>c!==me&&c.d>=RACE_METRES)
  const garageButton=<button onClick={()=>{stop();tell('');set('garage')}}>Back to garage</button>
  return createPortal(<div className="canyon" role="dialog" aria-label="Canyon GP" aria-modal="true">
    <canvas ref={canvas} />
    <header><strong>CANYON <em>GP</em></strong><button onClick={()=>{stop();onClose()}}>{phase==='run'&&!me.place?'Forfeit':'Exit'} ×</button></header>
    {failed?<section>Unable to load Canyon GP. Check the connection and WebGL 2 support.</section>:phase==='garage'?<section>
      <small>01 / CHASSIS · {RACE_METRES/1000} KM RACE</small>
      <div>{names.map((name,i)=><button key={name} aria-pressed={model===i} style={{borderTop:'4px solid '+paints[i]}} onClick={()=>choose(i)}>{name}</button>)}</div>
      <div>
        <button disabled={!loaded} className="hot" onClick={()=>start('bot')}>{loaded?'Play against bots':'Loading track…'}</button></div>
      <div><select aria-label="Graphics quality" value={quality} onChange={e=>detail(+e.target.value)}>
        {['Adaptive','Low','Medium','High','Ultra'].map((q,i)=><option value={i-1} key={q}>{q} graphics</option>)}</select></div>
      <p>W / S accelerate and brake · A / D steer · Shift drifts · Space boosts · C camera · P pauses practice.</p>
      <p>Start with 5s of nitro. Collect blue bottles for +1s each. Hold the bottle or Space to boost. Steer to the edge to climb the slower mountainside.</p>
      <small>02 / ONLINE · {user.coins} COINS</small>
      <div><select value={fee} aria-label="Entry fee" onChange={e=>price(+e.target.value)}>{Array.from({length:11},(_,i)=><option key={i} value={i*10}>{i?i*10+' coins':'Free'}</option>)}</select>
      <button disabled={!loaded} onClick={()=>start('public')}>Find race</button><button disabled={!loaded} onClick={()=>start('host')}>Host private</button></div>
      <div><input aria-label="Private code" placeholder="Invite code" maxLength={8} value={code} onChange={e=>invite(e.target.value.trim().toUpperCase())}/><button disabled={!loaded||code.length!==8} onClick={()=>start('join')}>Join with code</button></div>
      <p>2–13 drivers · {fee ? 'Winner takes '+fee*2+'–'+fee*13+' coins.' : 'Free race, no coin prize.'} Match the host’s fee. Charged at countdown. Ties refund all. Leaving early forfeits entry.</p>
      <b role="status">{notice}</b>
    </section>:phase==='run'&&rival?<>

      <aside><b>{Math.round(me.speed*3.6)} <small>KM/H</small></b>
        <strong>{Math.max(0,(RACE_METRES-me.d)/1000).toFixed(2)} km left</strong>
        <span>G{gear} · {rpm(me.speed)} RPM</span>
        <span>{Math.floor(raceTime/60)}:{(raceTime%60).toFixed(1).padStart(4,'0')}</span>
        <meter className="tach" min="0" max="9000" value={rpm(me.speed)}/>
        <progress max={RACE_METRES} value={me.d}/>
      </aside>
      <MapView cars={cars}/>
      {!me.place&&<div className="tools">
        <button onClick={()=>view(c=>(c+1)%3)} aria-label="Change camera">{['Chase','Hood','Cockpit'][camera]}</button>
        {practice&&<button onClick={togglePause}>Pause</button>}
      </div>}
      {!me.place&&<div className="mirror" aria-label="Rear-view mirror"/>}
      <div className="telemetry">P{place} / {cars.length}
        {pool>0&&' · Pool '+pool}
        {me.drift?' · DRIFT':me.boost?' · BOOST':''}
        {!me.place&&' · '+rival.name+' '+Math.round(rival.d-me.d)+'m'}
        {me.place?' · Finished':Math.abs(me.x)>halfWidth(me.d)?' · Off road':rough(me.d)?' · Rough road':halfWidth(me.d)<5.3?' · Narrow':slope(me.d)>.13?' · Uphill':slope(me.d)<-.13?' · Downhill':''}</div>
      {me.pickup!==undefined&&me.d-110-me.pickup*spacing(cars.length)<85&&<b className="pickup">⚡ +1s</b>}
      {count>0&&<strong className="count">{count}</strong>}
      {pause&&<div className="pausePanel"><h2>Practice paused</h2>
        <button className="hot" onClick={togglePause}>Resume</button>
        <button onClick={()=>start('bot')}>Restart</button>
        <button onClick={()=>{stop();control(neutral());freeze(false);set('garage')}}>Garage</button></div>}
      {!me.place&&!pause&&<footer>
        <button aria-label="Steering wheel" className="wheel" onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);turn(e)}} onPointerMove={turn} onLostPointerCapture={()=>control({steer:0})}>
          <svg viewBox="0 0 120 120" ref={wheel}>
            <defs><linearGradient id="aluminium" x2=".9" y2=".8"><stop stopColor="#fdfdff"/><stop offset=".34" stopColor="#758499"/><stop offset=".59" stopColor="#dbe7ed"/><stop offset="1" stopColor="#243045"/></linearGradient></defs>
            <circle cx="60" cy="60" r="50" fill="#0d1424aa" stroke="url(#aluminium)" strokeWidth="15"/>
            <circle cx="60" cy="60" r="50" fill="none" stroke="#151b23" strokeWidth="12"/>
            <path d="M54 12H66M60 49V38" stroke="#ceff43" strokeWidth="10"/>
            <path d="M12 49L47 51H73L108 49V60L72 72L65 110H55L48 72L12 60Z" fill="url(#aluminium)"/>
            <circle cx="60" cy="60" r="20" fill="#111827" stroke="#394458" strokeWidth="4"/>
            <text x="60" y="65" textAnchor="middle" fill="#ceff43" fontSize="14" fontWeight="900">GP</text>
          </svg>
        </button>
        <div className="pedals">
          <button className="drift" aria-label="Handbrake" {...pedal('hand')}>DRIFT</button>
          <button className="stop" aria-label="Brake" {...pedal('brake')}>BRAKE</button>
          <button className="gas" aria-label="Accelerate" {...pedal('gas')}>GAS</button>
        </div>
        <button className="bottle" aria-label="Hold for nitro" {...pedal('nitro')}>
          <svg viewBox="0 0 72 110"><defs><linearGradient id="tank"><stop stopColor="#063fa7"/><stop offset=".42" stopColor="#40deff"/><stop offset="1" stopColor="#1645bd"/></linearGradient></defs>
          <path d="M25 4H47V12H41V24H31V12H25Z" fill="#ea5036" stroke="white" strokeWidth="2"/>
          <rect x="12" y="22" width="48" height="82" rx="15" fill="#10192c" stroke="#a9edff" strokeWidth="3"/>
          <clipPath id="tankBody"><rect x="14" y="24" width="44" height="78" rx="12"/></clipPath>
          <rect clipPath="url(#tankBody)" x="14" y={102-.78*Math.min(100,me.fuel)} width="44" height="78" fill="url(#tank)"/>
          <path d="M43 30L22 63H34L29 83L51 50H39Z" fill="#faff82" stroke="#102945" strokeWidth="2"/>
          <text x="36" y="95" textAnchor="middle" fontSize="11" fill="white">NITRO</text></svg>
          {(me.fuel/20).toFixed(1)}s
        </button>
      </footer>}
    </>:phase==='end'?<div className="raceResult" role="status">
      <div className="resultFlag">CANYON GP · {me.place?'RACE RESULTS':'RACE ENDED'}</div>
      <h2>{last?'You finished last':notice}</h2>
      {last&&<p>{opponentFinished?(cars.length===2?'Your opponent crossed the finish line first. ':'The other drivers finished ahead of you. '):''}Better luck next time!</p>}
      {me.place&&<div className="raceStats">
        <div>POSITION<strong>{me.place} / {cars.length}</strong></div>
        <div>DISTANCE<strong>{(Math.min(RACE_METRES,me.d)/1000).toFixed(2)} km</strong></div>
        <div>RACE TIME<strong>{Math.floor(raceTime/60)}:{(raceTime%60).toFixed(1).padStart(4,'0')}</strong></div>
      </div>}
      <div className="resultActions">{garageButton}{practice&&<button className="hot" onClick={()=>start('bot')}>Race again</button>}</div>
    </div>:<section><h2>{notice}</h2>
      {phase==='wait'&&canStart&&<button className="hot" onClick={()=>socket.current?.send(JSON.stringify({start:true}))}>Start race</button>}
      {garageButton}</section>}
  </div>,document.body)
}
