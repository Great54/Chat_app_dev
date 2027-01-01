import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../contexts/AuthContext';
import { Fingerprint, MessagesSquare, Send, X } from 'lucide-react';
import { accountServerConfigured, serverRequest, roomImage } from '../utils/accountApi';
import './oddSignal.css';

type Seat = {id:string; name:string; photo?:string};
type Round = {
  rev:number; flipped:string[]; code:string; me:string; fee:number; private:boolean; players:Seat[];
  phase:'lobby'|'reveal'|'turn'|'chat'|'vote'|'result';
  role:string; remaining:number; turn:number; voted:boolean; votesCast:number;
  messages:{at?:number;uid:string; text:string; kind:string}[];
  word:string; spy:string; payouts:Record<string,number>; counts:Record<string,number>; verdict:string;
};
const colors = ['#72f5d2','#ffbe75','#b7a1ff','#ff90b3','#80d4ff','#ffef80','#bbef84','#ff996f'];

function Portrait({seat, mine}:{seat?:Seat; mine:boolean}) {
  const {user} = useAuth();
  const photo = (mine ? user.photoUrl || seat?.photo : seat?.photo)?.replace(/^\/public\//,'/');
  const src = roomImage(photo) || (photo?.startsWith('/') || photo?.startsWith('data:image/') ? photo : undefined);
  const [failed,setFailed] = useState('');
  return src && src!==failed
    ? <img src={src} alt="" onError={()=>setFailed(src)} />
    : <span>{seat?.name?.slice(0,1).toUpperCase() || '?'}</span>;
}

function Logo() {
  return <img src="/games/odd-signal.svg" className="odd-logo" alt="" />;
}

function Table({room,active,flip,busy,preview}:{room:Round;active?:string;flip:()=>Promise<boolean>;busy:boolean;preview:boolean}) {
  const [shown,show] = useState(false);
  const count = room.players.length;
  const seats = preview || room.phase==='lobby' ? Math.max(4,count) : count;
  const dealt = room.phase!=='lobby';
  const done = room.phase==='result';
  useEffect(()=>{
    if(!shown) return;
    const hide=()=>show(false);
    const timer=window.setTimeout(hide,5000);
    document.addEventListener('visibilitychange',hide);
    return ()=>{window.clearTimeout(timer);document.removeEventListener('visibilitychange',hide)};
  },[shown]);
  return <section className="signal-felt" aria-label="Round table">
    <div className="signal-center">
      {done ? <strong>{room.word}</strong> : !dealt ? <><Logo/><strong>{count} / 8</strong><small>Waiting for host</small></> :
        <><button className="signal-card" aria-label={shown?'Hide my card':'Flip my card'} disabled={busy}
          onClick={async()=>{if(shown)show(false);else if(room.role || await flip())show(true)}}>
          <span className={shown?'turned':''}>
            <b><Fingerprint size={29}/> {room.role?'Peek again':'Flip card'}</b>
            <b>{shown && room.role}</b>
          </span>
        </button><small>{room.flipped.length} / {count} flipped</small></>}
    </div>
    {Array.from({length:seats},(_,i)=>{
      const p=room.players[i];
      const angle=2*Math.PI*i/seats;
      const flipped=p && room.flipped.includes(p.id);
      const color=colors[i];
      return <div key={p?.id || 'empty'+i} className={'signal-seat '+(p?.id===active && p?'speaking':'')}
        style={{left:(50+38*Math.sin(angle))+'%',top:(50+38*Math.cos(angle))+'%',color}}>
        {p ? <>
          <div className="signal-avatar">
            <Portrait seat={p} mine={p.id===room.me}/>
            {dealt && <span className={flipped?'signal-tile seen':'signal-tile'}><i>?</i><i>✓</i></span>}
          </div>
          <strong title={p.name}>{p.id===room.me?'You':p.name}</strong>
          <small>{done?(p.id===room.spy?'Spy':'Crew'):!dealt?(i===0?'Host':'Seated'):flipped?'Flipped':'Waiting'}</small>
        </>:<span className="empty-seat">Open</span>}
      </div>
    })}
  </section>
}

export default function OddSignal() {
  const [open,setOpen] = useState(false);
  const [room,setRoom] = useState<Round|null>(null);
  const [fee,setFee] = useState(0);
  const [code,setCode] = useState('');
  const [text,setText] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [seconds,setSeconds] = useState(0);
  const preview = !accountServerConfigured;
  const version = useRef(0);
  const loading = useRef(false);
  const messages = useRef<HTMLDivElement>(null);
  const deadline = useRef(0);
  const dialog = useRef<HTMLDialogElement>(null);

  async function sync(body?:{action:string;[key:string]:unknown}, wait=false):Promise<boolean> {
    if (!accountServerConfigured || (loading.current && !body)) return false;
    const id = ++version.current;
    loading.current = true;
    if (body) {setBusy(true);setError('')}
    try {
      const path = wait && room ? 'odd-signal?code='+room.code+'&after='+room.rev : 'odd-signal';
      const next = await serverRequest<Round|null>(path,body);
      if (id !== version.current) return false;
      setRoom(next);
      deadline.current = Date.now() + (next?.remaining || 0)*1000;
      setSeconds(Math.ceil(next?.remaining || 0));
      if (body && body.action!=='flip') setText('');
      setError(previous=>body || previous==='Reconnecting…' ? '' : previous);
      return true;
    } catch (e) {
      if (id === version.current) setError(body && e instanceof Error ? e.message : 'Reconnecting…');
      return false;
    } finally {
      if (id === version.current) { loading.current=false;setBusy(false) }
    }
  }
  useEffect(()=>{
    if (!open) return;
    const el = dialog.current!;
    el.showModal();
    void sync();
    const timer = window.setInterval(()=>setSeconds(Math.max(0,Math.ceil((deadline.current-Date.now())/1000))),250);
    return ()=>{el.close();clearInterval(timer);};
  },[open]);
  useEffect(()=>{
    if (!open || !room || preview || room.phase==='result') return;
    const timer = window.setInterval(()=>void sync(undefined,true),350);
    return ()=>clearInterval(timer);
  },[open,room?.phase,room?.code,room?.rev]);
  useEffect(()=>{
    if (messages.current) messages.current.scrollTop=messages.current.scrollHeight;
  },[room?.messages.length,open]);

  const players = room?.players || [];
  const count = players.length;
  const phase = room?.phase;
  const turn = room?.turn ?? -1;
  const speaker = players[Math.floor((turn+1)/2)%count];
  const canSpeak = phase==='turn' && speaker?.id===room?.me;
  const name = (id:string)=>players.find(p=>p.id===id)?.name || '';
  const act = (action:string, extra:object={})=>void sync({action,code:room?.code || code.trim(),fee:room?.fee ?? fee,...extra});
  const duration = phase==='lobby'?300:phase==='reveal'?25:phase==='turn'?20:phase==='chat'?45:30;
  const pool = (room?.fee || 0)*count;

  return <>
    <article className="flex shrink-0 basis-[min(83%,19rem)] snap-start flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#101927] sm:basis-[44%] lg:basis-[calc((100%-1.5rem)/3)]">
      <div className="odd-cover"><Logo/> ODD SIGNAL</div>
      <div className="flex flex-1 flex-col gap-2 p-3">
        <h3 className="font-black text-white">Odd Signal</h3>
        <p className="text-xs text-indigo-100">One spy. One secret location. Ask questions, bluff your way through and vote together.</p>
        <p className="text-xs font-bold text-teal-200">3–8 players · Free or 10–100 coins</p>
        <button className="mt-auto rounded-xl bg-teal-200 p-2.5 text-sm font-bold text-slate-950" onClick={()=>setOpen(true)}>{room?'Resume round':'Play Odd Signal'}</button>
      </div>
    </article>
    {open && createPortal(<dialog ref={dialog} className="odd" onCancel={()=>setOpen(false)} aria-label="Odd Signal">
      <header><Logo/><span className="odd-title">ODD <em>SIGNAL</em></span>
        {room && !preview && phase!=='result' && <span className="odd-clock" style={{background:'conic-gradient(#69f5da '+Math.min(100,seconds*100/duration)+'%,#383654 0)'}}><b>{seconds}s</b></span>}
        <button aria-label="Close Odd Signal" onClick={()=>setOpen(false)}><X/></button>
      </header>
      {error && <p role="alert">{error} <button onClick={()=>{setError('');void sync()}}>Refresh</button></p>}
      {!room ? <>
        <h2>Can you spot the spy?</h2>
        <p>Everyone except the spy gets the same location. Ask the next player a question without naming the place. Answer in turn, discuss, then vote in secret.</p>
        <div className="odd-panel">
          <label>Entry per player
            <select value={fee} onChange={e=>setFee(Number(e.target.value))}>
              {Array.from({length:11},(_,i)=><option key={i} value={10*i}>{i?10*i+' coins':'Free'}</option>)}
            </select>
          </label>
          <p>{fee?'Pool for 3–8 players · '+3*fee+'–'+8*fee+' coins. Entry is charged when the host starts.':'No coins required.'} Winners earn 10 points each.</p>
          <p>Catch the spy and the other players split the pool. Leftover coins go to randomly selected winners. Accuse the wrong player and the spy takes it all. A tie or a turnout of 50% or less refunds everyone.</p>
        </div>
        {accountServerConfigured ? <>
          <button className="primary" disabled={busy} onClick={()=>act('find')}>Find a public table</button>
          <button disabled={busy} onClick={()=>act('host')}>Host a private table</button>
          <div className="odd-line"><input aria-label="Invite code" placeholder="Invite code" maxLength={8} value={code} onChange={e=>setCode(e.target.value.toUpperCase())}/>
            <button disabled={busy || code.length!==8} onClick={()=>act('join')}>Join</button></div>
        </> : <p>Local preview · Multiplayer needs the account server. Try the table and chat below.</p>}
        {preview && <button className="primary" onClick={()=>setRoom({
          code:'practice',me:'you',players:[{id:'you',name:'You'}],phase:'reveal',rev:0,fee:0,private:true,
          turn:-1,flipped:[],messages:[],remaining:0,voted:false,votesCast:0,role:'',word:'',spy:'',counts:{},payouts:{},verdict:''
        })}>Preview round table</button>}
      </> : <>
        {preview ? <p>Practice table · Only you can see these messages.</p> : <p>{room.private?'Private':'Public'} · {count}/8 players · {room.fee?room.fee+' coins each · '+pool+' total':'Free entry'}</p>}
        <Table key={room.code} room={room} preview={preview} busy={busy} active={phase==='turn'?speaker.id:undefined}
          flip={async()=>{
            if(preview){setRoom({...room,flipped:[room.me],role:'Library'});return true}
            return sync({action:'flip',code:room.code});
          }}/>
        {phase==='lobby' && <>
          <h2>Invite code · {room.code}</h2>
          <p>Share this code and entry amount. The first player starts with 3–8 people. Entry is charged when the host starts. The timer shows when an unused table expires. Closing this window keeps your seat.</p>
        </>}
        {phase==='result' ? <div className="odd-panel" role="status">
          <h2>{room.verdict}</h2>
          <p>{name(room.spy)} was the spy. The location was {room.word}.</p>
          <strong>{room.verdict==='Draw'?'Round drawn · entries returned':room.me in room.payouts?'You won · +10 points':'Better luck next round!'}</strong>
          <p>Your payout · {room.payouts[room.me] || 0} coins · Entry {room.fee}</p>
        </div> : null}
        {phase==='turn' && <h2>{speaker.id===room.me?'Your turn':speaker.name}{turn%2?' · Answer the question':' · Ask '+players[(turn/2+1)%count].name+' a question'}</h2>}
        {!preview && phase==='reveal' && <p>Check your card privately. The questions start when the timer ends.</p>}
        {phase==='chat' && <h2>Open discussion</h2>}
        <section className="signal-board">
          <h3><MessagesSquare size={18}/> Table chat <small>{preview?'Practice':phase==='vote'||phase==='result'?'Read only':error==='Reconnecting…'?'Reconnecting':'Live'}</small></h3>
          <div className="odd-log" ref={messages} role="log" aria-live="polite">
            {!room.messages.length && <p>Say hello to the table. Keep your card secret.</p>}
            {room.messages.map((m,i)=>{
              const n=players.findIndex(p=>p.id===m.uid);
              const mine=m.uid===room.me;
              const color=colors[n] || '#c4c8ed';
              return <div key={i} className={'signal-post'+(mine?' mine':'')}>
                <div className="signal-avatar" style={{color}}><Portrait seat={players[n]} mine={mine}/></div>
                <div className="signal-bubble">
                  <div><b style={{color}}>{mine?'You':name(m.uid)||'Left table'}</b>
                    {m.kind!=='chat' && <span>{m.kind}</span>}
                    {m.at && <time>{new Date(m.at).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}</time>}
                  </div>
                  <p dir="auto">{m.text}</p>
                </div>
              </div>
            })}
          </div>
          {phase!=='vote' && phase!=='result' && <form onSubmit={e=>{
            e.preventDefault();
            if(!text.trim()||busy)return;
            if(preview){
              setRoom({...room,messages:[...room.messages,{uid:room.me,at:Date.now(),text:text.trim(),kind:'chat'}]});
              setText('');
            }else act('chat',{text});
          }}>
            <div className="odd-line">
              <input aria-label="Table message" placeholder="Message the table…" maxLength={180} value={text} onChange={e=>setText(e.target.value)}/>
              <button aria-label="Send to chat" disabled={busy||!text.trim()} className="primary"><Send size={18}/></button>
            </div>
            {canSpeak && <button type="button" className="primary" disabled={busy||!text.trim()} onClick={()=>act('say',{text,turn})}>
              {turn%2?'Submit answer':'Ask question'} · End turn
            </button>}
          </form>}
        </section>
        {phase==='vote' && <h2>{room.voted?'Vote locked':'Tap the suspected spy'} · {room.votesCast}/{count}</h2>}
        {preview && <button onClick={()=>{setRoom(null);setText('')}}>Leave practice</button>}
        {(phase==='vote'||phase==='result') && <div className="odd-grid">{players.map((p,i)=>{
          const badge=<><b style={{color:colors[i]}}>#{i+1}</b> {p.name}{p.id===room.me?' (You)':''}
            {phase==='result' && <small>{room.counts[p.id] || 0} votes · {room.payouts[p.id] || 0} coins</small>}</>;
          return phase==='vote' && !room.voted && p.id!==room.me ?
            <button key={p.id} disabled={busy} onClick={()=>act('vote',{target:p.id})}>{badge}</button> :
            <div className="odd-panel" key={p.id}>{badge}</div>
        })}</div>}
        {phase==='lobby' && (players[0].id===room.me ?
          <button className="primary" disabled={busy||count<3} onClick={()=>act('start')}>{count<3?'Waiting for '+(3-count)+' more':'Start round · '+pool+' coins'}</button> :
          <p>Waiting for {players[0].name} to start.</p>)}
        {(phase==='lobby'||phase==='result') && <button disabled={busy} onClick={()=>act('leave')}>{phase==='lobby'?'Leave table':'Back to tables'}</button>}
      </>}
    </dialog>,document.body)}
  </>
}
