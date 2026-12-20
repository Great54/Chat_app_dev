import {useState,useEffect,useRef} from 'react';
import {MessageCircle,Send,Minus,X} from 'lucide-react';

type Line={seq:number;uid:string|null;text:string;at:number;spectators:boolean};
type Profiles=Record<string,{name:string;photo?:string}>;
export type Feed={chat?:Line[];profiles?:Profiles;notice?:string};
const phrases=['Follow me!','Run!','Help!','Monster nearby!','Go upstairs!','Stay together!','Where are you?','Found the safe zone!','Good game!'];

export default function ArenaChat({packet,send,userId,spectator,stop,notify}:{
  packet:Feed;send:(s:string)=>void;userId:string;spectator:boolean;stop:()=>void;notify:()=>void
}){
  const [mode,setMode]=useState('mini'),[draft,write]=useState(''),[count,unread]=useState(0);
  const [lines,setLines]=useState<Line[]>([]),[muted,mute]=useState<string[]>([]);
  const profiles=useRef<Profiles>({}),input=useRef<HTMLInputElement>(null),log=useRef<HTMLDivElement>(null);
  const follow=useRef(true),last=useRef(0);
  const [notice,status]=useState('');
  const [bottom,inset]=useState(0);
  useEffect(()=>{
    const vv=window.visualViewport;
    const resize=()=>inset(vv?Math.max(0,innerHeight-vv.height-vv.offsetTop):0);
    vv?.addEventListener('resize',resize);
    return ()=>vv?.removeEventListener('resize',resize);
  },[]);
  useEffect(()=>{
    if(packet.notice)status(packet.notice);
    Object.assign(profiles.current,packet.profiles);
    const batch=packet.chat?.filter(l=>l.seq>last.current);
    if(!batch?.length)return;
    last.current=batch[batch.length-1].seq;
    setLines(old=>old.concat(batch).slice(-80));
    const incoming=batch.filter(l=>l.uid && l.uid!==userId);
    if(incoming.length){
      if(mode!=='open')unread(n=>n+incoming.length);
      notify();
    }
  },[packet.chat,packet.notice]);
  useEffect(()=>{
    if(!notice)return;
    const id=setTimeout(()=>status(''),3500);
    return ()=>clearTimeout(id);
  },[notice]);
  useEffect(()=>{
    if(log.current && follow.current)log.current.scrollTop=log.current.scrollHeight;
  },[lines,mode]);
  function expand(){
    follow.current=true;setMode('open');unread(0);
  }
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(e.isComposing)return;
      if(e.key==='Escape' && mode==='open'){e.preventDefault();setMode('mini');}
      if(e.key==='Enter' && e.target!==input.current && !(e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible'))){
        e.preventDefault();expand();requestAnimationFrame(()=>input.current?.focus());
      }
    };
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  },[mode]);
  function toggle(id:string){
    const off=muted.includes(id);
    send((off?'unmute:':'mute:')+id);
    mute(off?muted.filter(m=>m!==id):[...muted,id]);
  }
  return <aside className={'arena-chat '+mode} style={bottom && mode==='open'?{bottom:bottom+6,top:'auto',maxHeight:'42dvh'}:{}}>
    {mode!=='open'?<button aria-label="Open match chat" onClick={expand}><MessageCircle size={17}/>{mode==='mini'&&'Chat'} {count||''}</button>:<>
      <div className="flex items-center gap-2"><b className="mr-auto">{spectator?'Spectators':'Match chat'}</b>
        <button aria-label="Minimize chat" onClick={()=>setMode('mini')}><Minus size={15}/></button>
        <button aria-label="Hide chat" onClick={()=>setMode('hidden-chat')}><X size={15}/></button></div>
      <div ref={log} role="log" onScroll={e=>{const el=e.currentTarget;follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<28}}>
        {lines.map(l=>{
          const id=l.uid,p=id?profiles.current[id]:null;
          const photo=p?.photo?.startsWith('/api/')?(import.meta.env.VITE_AUTH_API_URL||'')+p.photo:p?.photo;
          return <div key={l.seq} className={id?'':'announcement'}>
            <time>{new Date(l.at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</time>
            {id && p && <details><summary>{photo?<img src={photo} alt="" referrerPolicy="no-referrer"/>:'●'} @{p.name}</summary>
              {id!==userId && <><button onClick={()=>toggle(id)}>{muted.includes(id)?'Unmute':'Mute'}</button>
              <button onClick={()=>send('report:'+l.seq)}>Report</button></>}</details>}
            {l.spectators?'◉ ':''}{id && muted.includes(id)?'Muted':l.text}
          </div>
        })}
      </div>
      {notice&&<span role="status">{notice}</span>}
      <div className="flex gap-1 overflow-x-auto">{phrases.map(s=><button key={s} onClick={()=>send('chat:'+s)}>{s}</button>)}</div>
      <form onSubmit={e=>{e.preventDefault();if(draft.trim()){send('chat:'+draft);write('');follow.current=true;}}}>
        <input ref={input} onFocus={stop} maxLength={200} value={draft} placeholder={spectator?'Spectators only':'Message everyone'} onChange={e=>write(e.target.value)}/>
        <button aria-label="Send message"><Send size={15}/></button>
      </form>
    </>}
  </aside>
}
