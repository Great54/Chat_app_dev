import { guidance, rehearsal, rehearse, distance, door } from './nightGuide';
import { ArrowUp, ArrowUpFromLine, Compass } from 'lucide-react';
import ArenaChat from './ArenaChat';
import { useAuth } from '../contexts/AuthContext';
import { fetchArenaInventory } from '../utils/arenaInventory';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { DoorOpen, Eye, Footprints, RotateCcw, RotateCw, X } from 'lucide-react';
import { accountServerConfigured, shelterRunConnection } from '../utils/accountApi';
import { CHARMS, companionPortrait, type CharmId } from '../utils/mysteryShop';
import ShelterArenaScene, { houses, type ArenaSnapshot } from './ShelterArenaScene';

const challenges: Record<string, [string, string]> = {
  shelter: ['Find shelter', 'Stand inside any house when the timer expires.'],
  'blue-door': ['Find the blue door', 'Enter the house marked with the blue door.'],
  upstairs: ['Go upstairs', 'Walk up the stairs on the left inside the marked house.'],
  key: ['Find the key', 'Collect the plaza key. Interact at the marked door to unlock it, then enter.'],
  hide: ['Hide from the Watcher', 'Crouch and interact beside the wardrobe inside a house.'],
  cross: ['Cross the street', 'Crouch across the road to avoid detection. Reach the south side.'],
  symbol: ['Find the marked room', 'Enter the house marked by the gold beacon.'],
  escape: ['Escape before lockdown', 'Get outside the marked building and clear its perimeter.'],
  still: ['Freeze on red', 'Stop moving for the last three seconds of the countdown.'],
  plaza: ['Reach the plaza', 'Stand within the circle in the central square.'],
};

function seconds(value: number) {
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}

function companionName(id: string) {
  return CHARMS[id as CharmId]?.name ?? 'Companion';
}

export default function ShelterRun({ userId, onClose, onOpenCollection }: {
  userId: string; onClose: () => void; onOpenCollection?: () => void;
}) {
  const { user } = useAuth();
  const [remoteCompanions, setRemoteCompanions] = useState<CharmId[]>();
  const [inventoryError, setInventoryError] = useState('');
  const [inventoryRevision, setInventoryRevision] = useState(0);
  const [selection, setCompanion] = useState<CharmId>();
  const companions = (accountServerConfigured ? remoteCompanions : user.collection?.charms) ?? [];
  const companion = selection && companions.includes(selection) ? selection : companions[0];

  const [practice, setPractice] = useState(false);
  const [turn, setTurn] = useState(0);
  const [zoom, setZoom] = useState(7.2);
  const [difficulty,setDifficulty] = useState('normal');
  const [pitch,setPitch] = useState(.46);
  const [sensitivity,setSensitivity] = useState(1);
  const [align,setAlign] = useState(false);
  const [behind,setBehind] = useState(false);
  const manual = useRef(0);
  const heading = useRef<number | null>(null);
  const rotate = (delta:number) => {
    manual.current = performance.now();
    heading.current = null;
    setCamera(value=>value+delta);
  };
  const adjustZoom = (delta:number) => setZoom(value=>Math.min(12,Math.max(1.2,value+delta)));
  const [camera, setCamera] = useState(0);
  const [snapshot, setSnapshot] = useState<ArenaSnapshot | null>(null);
  const [mode, setMode] = useState<"live" | "bots">("live");
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const [crouch, setCrouch] = useState(false);
  const [sprint, setSprint] = useState(false);
  const [settings, setSettings] = useState(false);
  const [quality, setQuality] = useState<'standard' | 'low' | 'high'>('standard');
  const [mix,setMix]=useState({music:.65,effects:.8,ambience:.45,chat:.35});
  const [fx,setFx]=useState(()=>{
    const enabled=!window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return {shake:enabled,flashes:enabled,particles:enabled};
  });
  const [sound, setSound] = useState(true);
  const [spotlight,showWinner]=useState(0);
  const [spectator, setSpectator] = useState<string>();
  const [stick, setStick] = useState({ x: 0, y: 0 });
  const dialog = useRef<HTMLDialogElement>(null);
  const keys = useRef(new Set<string>());
  const socket = useRef<WebSocket | null>(null);
  const thumb = useRef({ x: 0, y: 0 });
  const controls = useRef({ crouch, sprint, camera, align });
  controls.current = { crouch, sprint, camera, align };
  const audio = useRef<AudioContext | null>(null);
  const connection = shelterRunConnection();
  const soundState = useRef({ snapshot, userId });

  const currentRound = snapshot?.round;
  const phase = snapshot?.phase;
  const self = snapshot?.players.find(player => player.id === userId);
  const eliminated = self?.alive === false;
  const alive = snapshot?.players.filter(player => player.alive) ?? [];
  const winner=alive[spotlight%Math.max(1,alive.length)];
  useEffect(()=>{
    if(phase!=='finished' || alive.length<2) return;
    const timer=window.setInterval(()=>showWinner(i=>(i+1)%alive.length),5000);
    return ()=>window.clearInterval(timer);
  },[phase,alive.length]);
  const [spectating,setSpectating]=useState(false);
  useEffect(()=>{
    if(!eliminated){setSpectating(false);return;}
    const transition=window.setTimeout(()=>setSpectating(true),700);
    return ()=>window.clearTimeout(transition);
  },[eliminated]);
  const watchedIndex=Math.max(0,alive.findIndex(player=>player.id===spectator));
  const subject = eliminated && spectating ? alive[watchedIndex]?.id : userId;
  soundState.current = {snapshot,userId:subject??userId};
  const [title, rule] = challenges[snapshot?.challenge ?? 'shelter'];
  const ranking = snapshot ? [...snapshot.players].sort((a, b) => Number(b.alive) - Number(a.alive)
    || (b.survived ?? snapshot.elapsed) - (a.survived ?? snapshot.elapsed) || b.completed - a.completed) : [];

  useEffect(() => {
    const box = dialog.current;
    box?.showModal();
    return () => {
      box?.close();
      if (audio.current) void audio.current.close();
    };
  }, []);

  useEffect(() => {
    if (!connection) return;
    let disposed = false;
    setInventoryError('');
    fetchArenaInventory().then(inventory => {
      if (!disposed) setRemoteCompanions(inventory.charms.filter(id => Object.prototype.hasOwnProperty.call(CHARMS, id)));
    }).catch(error => {
      if (!disposed) setInventoryError(error instanceof Error ? error.message : 'Could not load your companions.');
    });
    return () => { disposed = true; };
  }, [userId, inventoryRevision, Boolean(connection)]);

  function send(message: string) {
    if (practice) {
      setSnapshot(s => s?.id==='walk' ? rehearse(s,message) : s);
      return;
    }
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(message);
  }

  useEffect(() => {
    if (!attempt || !companion || practice) return;
    const config = shelterRunConnection();
    if (!config) return;
    const active = new WebSocket(config.url);
    socket.current = active;
    active.onopen = () => active.send(JSON.stringify({ token: config.token, companion, mode, difficulty }));
    // Rendering can skip a frame during WebGL startup. Preserve chat deltas.
    let feed:NonNullable<ArenaSnapshot['chat']>=[];
    let profiles:NonNullable<ArenaSnapshot['profiles']>={};
    active.onmessage = event => {
      const next=JSON.parse(event.data) as ArenaSnapshot;
      if(next.chat?.length)feed=feed.concat(next.chat).slice(-80);
      if(next.profiles)profiles={...profiles,...next.profiles};
      setSnapshot({...next,chat:feed,profiles});
    };
    active.onclose = event => setError(event.reason || (event.code === 1008
      ? 'The server rejected this session. Sign in again to join.'
      : 'Connection lost. Reconnect within 25 seconds to return to a live match.'));
    return () => {
      active.onmessage=null;
      active.onclose=null;
      active.close();
      if (socket.current===active) socket.current=null;
    };
  }, [attempt, companion, mode, practice]);

  useEffect(() => {
    if (!attempt || settings) return;
    const stop = () => {
      keys.current.clear(); setBehind(false); heading.current=null;
      thumb.current = { x: 0, y: 0 };
      setStick({ x: 0, y: 0 });
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.key==="Enter") return;
      if (event.target instanceof HTMLButtonElement && event.code === 'Space' && event.target.matches(':focus-visible')) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) event.preventDefault();
      keys.current.add(event.code);
      if (event.repeat) return;
      if (event.code === 'Space') send('jump');
      if (event.code === 'KeyE') send('interact');
      if (event.code === 'KeyC') { setSprint(false); setCrouch(value => !value); }
      if (event.code === 'KeyB') setBehind(true);
      if (event.code === 'KeyQ') rotate(Math.PI / 4);
      if (event.code === 'KeyR') rotate(-Math.PI / 4);
    };
    const onKeyUp = (event: KeyboardEvent) => { keys.current.delete(event.code); if(event.code==='KeyB') setBehind(false); };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', stop);
    document.addEventListener('visibilitychange', stop);
    const input = window.setInterval(() => {
      if(document.activeElement instanceof HTMLInputElement){
        send('0000');
        return;
      }
      const held = keys.current;
      const direction = (a: string, b: string) => Number(held.has(a) || held.has(b));
      const x = direction('KeyD', 'ArrowRight') - direction('KeyA', 'ArrowLeft') + thumb.current.x;
      const z = direction('KeyS', 'ArrowDown') - direction('KeyW', 'ArrowUp') + thumb.current.y;
      const facing = controls.current.camera;
      const encode = (axis: number) => axis < -.25 ? '-' : axis > .25 ? '+' : '0';
      const moveX = x * Math.cos(facing) + z * Math.sin(facing);
      const moveZ = z * Math.cos(facing) - x * Math.sin(facing);
      // Recenter after a strafe ends. Feeding steering back into a held
      // lateral input would make the player run in circles.
      if (Math.hypot(x,z)>.25) {
        heading.current = Math.atan2(-moveX,-moveZ);
      } else if (controls.current.align && heading.current!==null && performance.now()-manual.current>900) {
        const diff=heading.current-facing;
        const turn=Math.atan2(Math.sin(diff),Math.cos(diff));
        if(Math.abs(turn)<.01) heading.current=null;
        else setCamera(v=>v+turn*.19);
      }
      send(encode(moveX) + encode(moveZ) + Number(controls.current.sprint || held.has('ShiftLeft') || held.has('ShiftRight')) + Number(controls.current.crouch));
    }, 75);
    return () => {
      send('0000');
      window.clearInterval(input);
      stop();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', stop);
      document.removeEventListener('visibilitychange', stop);
    };
  }, [attempt, practice, settings]);

  useEffect(() => {
    const ctx = audio.current;
    if (!sound || !ctx || !phase || phase === 'lobby') return;
    let beat = 0;
    const pulse = () => {
      const tone = ctx.createOscillator();
      const volume = ctx.createGain();
      const panner = ctx.createStereoPanner();
      const now = ctx.currentTime;
      const packet = soundState.current.snapshot;
      const listener = packet?.players.find(player => player.id === soundState.current.userId);
      const watcherDistance = packet && listener ? Math.hypot(packet.monster.x - listener.x, packet.monster.z - listener.z) : 24;
      const urgent = phase === 'chase';
      if (packet && listener) {
        const angle = controls.current.camera;
        const relativeX = (packet.monster.x - listener.x) * Math.cos(angle) - (packet.monster.z - listener.z) * Math.sin(angle);
        panner.pan.value = Math.min(1, Math.max(-1, relativeX / 10));
      }
      tone.type = urgent ? 'triangle' : 'sine';
      tone.frequency.setValueAtTime(beat++ === 0 ? 208 : urgent ? [70,88,105,83,70,88,66,55][beat%8] : 48, now);
      tone.frequency.exponentialRampToValueAtTime(urgent ? 39 : 34, now + .42);
      volume.gain.setValueAtTime(.08*mix.music / Math.max(1, watcherDistance / 5), now);
      volume.gain.exponentialRampToValueAtTime(.001, now + .48);
      tone.connect(volume).connect(panner).connect(ctx.destination);
      tone.start(now);
      tone.stop(now + .5);
    };
    pulse();
    if (phase === 'finished') return;
    const timer = window.setInterval(pulse, phase === 'chase' ? 475 : 1600);
    return () => window.clearInterval(timer);
  }, [phase, currentRound, sound,mix.music]);

  useEffect(()=>{
    if (mode==='bots' && snapshot && snapshot.phase!=='finished') send(settings ? 'pause' : 'resume');
  },[settings,mode,phase]);
  const playing = phase === 'round' || phase === 'chase';
  const watched = snapshot?.players.find(player=>player.id===subject);
  const guide = snapshot && watched ? guidance(snapshot,watched) : {label:'',path:[]};
  const next = guide.path[0];
  const bearing = watched && next ? Math.atan2(next.x-watched.x,watched.z-next.z) : 0;
  const screenAngle = bearing + camera + (behind ? Math.PI : 0);
  const nearby = self ? houses.findIndex(h=>distance(self,door(h))<=1.65 && distance(self,door(h))>.65) : -1;
  const interaction = self?.hidden ? 'Unhide' : nearby>=0 ? snapshot?.doors[nearby] ? 'Close' : 'Open' :
    guide.label==='Pick up key' ? 'Pick up' : crouch ? 'Hide' : 'Use';
  function centerView() {
    heading.current=null;
    setBehind(false);
    setPitch(.46);
    setZoom(7.2);
    setCamera(v=>v+Math.atan2(Math.sin(-bearing-v),Math.cos(-bearing-v)));
  }

  const lastSound = useRef({ x:0, z:0, doors:'', remaining:-1, step:0, growl:0 });
  useEffect(()=>{
    const ctx=audio.current;
    if (!ctx || !sound || !watched || !snapshot || !playing) return;
    const previous=lastSound.current;
    const now=ctx.currentTime;
    function note(frequency:number, end:number, duration:number, volume:number) {
      if (!ctx) return;
      const oscillator=ctx.createOscillator();
      const gain=ctx.createGain();
      oscillator.type='triangle';
      oscillator.frequency.setValueAtTime(frequency,now);
      oscillator.frequency.exponentialRampToValueAtTime(end,now+duration);
      gain.gain.setValueAtTime(volume*mix.effects,now);
      gain.gain.exponentialRampToValueAtTime(.0001,now+duration);
      const pan=ctx.createStereoPanner();
      if(frequency===77 && watched && snapshot){
        const angle=controls.current.camera;
        pan.pan.value=Math.tanh(((snapshot.monster.x-watched.x)*Math.cos(angle)-(snapshot.monster.z-watched.z)*Math.sin(angle))/4);
      }
      oscillator.connect(gain).connect(pan).connect(ctx.destination);
      oscillator.start(now);
      oscillator.stop(now+duration);
    }
    const doors=snapshot.doors.join();
    if (previous.doors && previous.doors!==doors) note(310,55,.32,.12);
    if (Math.hypot(watched.x-previous.x,watched.z-previous.z)>.08 && !watched.jump && now>previous.step) {
      const wood=houses.some(h=>Math.abs(watched.x-h.x)<4 && Math.abs(watched.z-h.z)<4);
      const grass=Math.min(Math.abs(watched.x),Math.abs(watched.z))>3.2;
      note(wood?190:grass?82:125,wood?74:grass?31:50,wood?.15:.09,.07);
      previous.step=now+(sprint ? .22 : .34);
    }
    const distance=Math.hypot(watched.x-snapshot.monster.x,watched.z-snapshot.monster.z);
    if (phase==="chase" && distance<9 && now>previous.growl) {
      note(77,26,.65,.18/(1+distance));
      note(60,29,.19,.12/(1+distance));
      previous.growl=now+.75;
    }
    if (snapshot.remaining!==previous.remaining && snapshot.remaining!==null) {
      if (snapshot.remaining<=5) note(740,590,.18,.06);
      if (snapshot.remaining%2===0 && mix.music) note([110,130.81,103.83,98][snapshot.remaining/2%4],82,2,.024*mix.music);
    }
    Object.assign(previous,{x:watched.x,z:watched.z,doors,remaining:snapshot.remaining});
  },[snapshot,watched,playing,sound,sprint]);

  const danger=watched && phase==='chase' && snapshot ? Math.max(0,1-Math.hypot(watched.x-snapshot.monster.x,watched.z-snapshot.monster.z)/11):0;
  const cue=useRef({safe:false,dead:false,beat:0,thunder:-1});
  useEffect(()=>{
    const ctx=audio.current;
    if(!ctx || !sound || !snapshot)return;
    const c=cue.current;
    if(self?.safe && !c.safe)chime(ctx,660,mix.effects);
    if(eliminated && !c.dead)chime(ctx,96,mix.effects,1.2);
    c.safe=!!self?.safe;c.dead=eliminated;
    if(danger && ctx.currentTime>c.beat){
      chime(ctx,66,mix.effects*danger,.23);
      chime(ctx,53,mix.effects*danger,.21,.15);
      c.beat=ctx.currentTime+1.1-.68*danger;
    }
    if(snapshot.weather==='storm' && snapshot.elapsed%17===8 && c.thunder!==snapshot.elapsed){
      c.thunder=snapshot.elapsed;chime(ctx,47,mix.ambience,2);
    }
  },[snapshot,sound]);
  useEffect(()=>{
    const ctx=audio.current;
    if(!ctx || !sound || !phase)return;
    if(phase==='finished'){
      if(winner)[392,494,587,784,988].forEach((n,i)=>chime(ctx,n,mix.music,.8,i*.18));
      return;
    }
    const rain=snapshot?.weather==='rain'||snapshot?.weather==='storm';
    const buffer=ctx.createBuffer(1,ctx.sampleRate*3,ctx.sampleRate);
    const samples=buffer.getChannelData(0);
    for(let i=0;i<samples.length;i++)samples[i]=(Math.random()*2-1)*(.8+.2*Math.sin(i*2*Math.PI/samples.length));
    const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
    source.buffer=buffer;source.loop=true;filter.frequency.value=rain?2800:340;
    gain.gain.value=mix.ambience*.085;
    source.connect(filter).connect(gain).connect(ctx.destination);source.start();
    return ()=>source.stop();
  },[sound,phase,snapshot?.weather,mix.ambience]);
  function join() {
    if (!connection || !companion || inventoryError) return;
    if (typeof AudioContext !== 'undefined') {
      audio.current ??= new AudioContext();
      void audio.current.resume();
    }
    setError('');
    setSnapshot(null);
    setAttempt(value => value + 1);
  }

  function leaveMatch() {
    send('leave');
    setPractice(false);
    setAttempt(0);
    setSnapshot(null);
    setError('');
    setCrouch(false);
    setSprint(false);
    setCamera(0); setBehind(false); heading.current=null;
    setSettings(false);
    setSpectating(false); setSpectator(undefined); showWinner(0);
  }

  function placeStick(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left - bounds.width / 2) / (bounds.width / 2);
    const y = (event.clientY - bounds.top - bounds.height / 2) / (bounds.height / 2);
    const angle = Math.round(Math.atan2(y,x)*4/Math.PI)*Math.PI/4;
    const position = Math.hypot(x,y)<.17 ? {x:0,y:0} : { x: Math.cos(angle), y: Math.sin(angle) };
    thumb.current = position;
    setStick(position);
  }

  const clearStick = () => { thumb.current = { x: 0, y: 0 }; setStick(thumb.current); };

  return <dialog ref={dialog} aria-labelledby="nightfall-title"
    onCancel={event => { event.preventDefault(); leaveMatch(); onClose(); }}
    className={`nightfall-screen ${playing ? 'in-round' : ''} bg-[#101322] text-white backdrop:bg-black/85`}>
    <header className="flex items-center justify-between gap-3">
      <h2 id="nightfall-title" className="text-xl font-black tracking-wide sm:text-2xl">Nightfall Arena</h2>
      <div className="flex gap-1">
        <button type="button" onClick={() => setSettings(value => !value)} aria-expanded={settings}
          className="rounded-xl px-3 py-2 text-sm font-bold hover:bg-white/10">{settings ? 'Resume' : 'Settings'}</button>
        <button type="button" onClick={() => { leaveMatch(); onClose(); }} aria-label="Close Nightfall Arena" className="rounded-xl bg-white/10 p-2"><X size={20} /></button>
      </div>
    </header>
    {settings && <div className="night-settings relative z-30 mt-2 flex flex-wrap items-center gap-4 rounded-xl bg-slate-800 p-3 text-sm">
      <label>Drag sensitivity <input type="range" min=".3" max="2" step=".1" value={sensitivity} onChange={e=>setSensitivity(+e.target.value)}/></label>
      <label>Distance <input type="range" min="1.2" max="12" step=".2" value={zoom} onChange={e=>setZoom(+e.target.value)}/></label>
      <label><input type="checkbox" checked={align} onChange={e=>{heading.current=null;setAlign(e.target.checked)}}/> Recenter after moving</label>
      <label className="flex items-center gap-2">Graphics
        <select value={quality} onChange={event => setQuality(event.target.value as 'standard' | 'low' | 'high')} className="rounded-md bg-slate-800 p-1">
          <option value="standard">Medium</option><option value="high">High</option><option value="low">Low</option>
        </select>
      </label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={sound} onChange={event => setSound(event.target.checked)} /> Arena audio</label>
      {Object.entries(mix).map(([k,v])=><label key={k} className="capitalize">{k} <input type="range" min="0" max="1" step=".05" value={v} onChange={e=>setMix({...mix,[k]:+e.target.value})}/></label>)}
      {Object.entries(fx).map(([k,v])=><label key={k}><input type="checkbox" checked={v} onChange={()=>setFx({...fx,[k]:!v})}/> {k==='shake'?'Camera shake':k==='flashes'?'Flashing lights':'Intense effects'}</label>)}
      {attempt > 0 && <span className="text-xs text-indigo-200">{practice || mode==='bots' ? 'Practice paused.' : 'Live rounds keep running while settings are open.'}</span>}
    </div>}
    {!attempt ? <div className="mt-4 grid gap-4 sm:grid-cols-[1fr_16rem]">
      <div className="space-y-3">
        <p className="text-sm text-slate-200">Follow each round’s challenge and stay out of the Watcher’s reach. Free entry for 10–40 players.</p>
        {companion && <label className="block text-sm font-bold">Playable companion
          <select value={companion} onChange={event => setCompanion(event.target.value as CharmId)}
            className="mt-1 block w-full rounded-xl bg-[#252740] p-3">
            {companions.map(id => <option key={id} value={id}>{CHARMS[id].name}</option>)}
          </select>
        </label>}
        {inventoryError ? <p role="alert" className="text-sm text-rose-200">{inventoryError} <button type="button"
          onClick={() => setInventoryRevision(value => value + 1)} className="underline">Retry</button></p>
          : connection && !remoteCompanions ? <p role="status" className="text-sm">Loading your companions…</p>
          : !companion && <p className="text-sm text-indigo-100">You need to collect a companion before entering Nightfall Arena.</p>}
        <p className="text-sm text-teal-100">Slide the arrow pad or use WASD to move. Drag the scene to look around. Tap the gold arrow to face your next turn.</p>
        <div className="flex flex-wrap gap-2">
          {!accountServerConfigured && <button type="button" className="rounded-xl bg-amber-200 px-4 py-2.5 font-bold text-slate-950"
            onClick={()=>{setPractice(true);setSnapshot(rehearsal(userId,companion ?? 'horse'));setAttempt(1)}}>Try controls</button>}
          <button type="button" disabled={!connection || !companion || !!inventoryError} onClick={() => { setMode("live"); join(); }}
            className="rounded-xl bg-violet-300 px-4 py-2.5 font-bold text-slate-950 disabled:opacity-40">Join Live Match</button>
          <select aria-label="Bot difficulty" className="rounded-xl bg-slate-800 px-3" value={difficulty} onChange={e=>setDifficulty(e.target.value)}>
            <option value="easy">Easy</option><option value="normal">Normal</option><option value="hard">Hard</option>
          </select>
          <button type="button" disabled={!connection || !companion || !!inventoryError}
            onClick={() => { setMode("bots"); join(); }}
            className="rounded-xl bg-teal-300 px-4 py-2.5 font-bold text-slate-950 disabled:opacity-40">Play with Bots</button>
          {onOpenCollection && <button type="button" onClick={onOpenCollection}
            className="rounded-xl bg-white/10 px-4 py-2.5 text-sm font-bold">View companion collection</button>}
        </div>
        {!connection && <p className="text-xs text-slate-300">{accountServerConfigured
          ? 'Your account session is unavailable. Sign out and sign back into GenC Vibez.'
          : 'Online matches are unavailable in the local preview.'}</p>}
      </div>
      {companion && <div className="space-y-2 text-center">
        <ShelterArenaScene preview={companion} angle={turn} quality={quality} />
        <button type="button" onClick={() => setTurn(value => value + Math.PI / 4)}
          className="rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold">Rotate companion</button>
      </div>}
    </div> : <div className="mt-3 space-y-3">
      {error ? <div role="alert" className="rounded-xl bg-rose-950 p-3">
        <p>{error}</p><button type="button" onClick={join} className="mt-2 rounded-lg bg-white/15 px-3 py-2">Reconnect</button>
      </div> : !snapshot ? <p role="status" className="rounded-xl bg-white/10 p-4">Connecting to the waiting lobby…</p> : <>
        {!practice && <ArenaChat key={snapshot.id} packet={snapshot} userId={userId} send={send} spectator={eliminated && phase!=='finished'}
          stop={()=>{keys.current.clear();clearStick();send('0000')}} notify={()=>{if(sound)chime(audio.current,780,mix.chat)}}/>}
        {phase === 'lobby' ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/10 p-3">
          <div><strong>{mode === 'bots' ? 'You + 9 bots' : `${snapshot.players.length}/40 players`}</strong>
            <p className="text-sm text-indigo-200">{snapshot.remaining == null ? 'Waiting for 10 ready players' : `Starting in ${seconds(snapshot.remaining)}`}</p>
          </div>
          <button type="button" onClick={() => send('ready')} aria-pressed={self?.ready} className="rounded-xl bg-indigo-300 px-3 py-2 font-bold text-slate-950">{self?.ready ? 'Ready' : 'Set ready'}</button>
        </div> : phase === 'finished' ? <div className="night-results">
          <section className="night-awards">
            <div className="night-laurel">✦　{alive.length>1?alive.length+' JOINT WINNERS':winner?'ARENA CHAMPION':'NO SURVIVORS'}　✦</div>
            <h3>{winner?.name??'The Watcher'}</h3>
            <p>{winner?companionName(winner.companion):'The village fell to darkness'}</p>
            <ShelterArenaScene podium preview={winner?winner.companion as CharmId:'watcher'} angle={0} quality={quality}/>
            {alive.length>1 && <div className="night-winners">{alive.map((p,i)=>
              <button key={p.id} aria-pressed={winner===p} onClick={()=>showWinner(i)}>
                <img alt="" src={companionPortrait(p.companion as CharmId)}/>{p.name}
              </button>)}</div>}
          </section>
          {self && <div className="night-stats">
            <div><b>{self.alive?'Winner':'#'+(ranking.indexOf(self)+1)}</b>Your result</div>
            <div><b>{seconds(self.survived??snapshot.elapsed)}</b>Survived</div>
            <div><b>{self.completed}</b>Tasks cleared</div>
          </div>}
          <details><summary>Match standings · {snapshot.players.length} players · {seconds(snapshot.elapsed)}</summary>
            <ol>{ranking.map((player,i)=><li key={player.id}>
              <strong>{player.alive?'♛':'#'+(i+1)}</strong>
              <img alt="" src={companionPortrait(player.companion as CharmId)}/>
              <span>{player.name}{player.id===userId?' (you)':''}</span>
              <small>{player.completed} tasks · {seconds(player.survived??snapshot.elapsed)}</small>
            </li>)}</ol>
          </details>
        </div> : <div className={`night-objective flex items-center justify-between gap-2 rounded-xl p-3 ${phase === 'chase' || (snapshot.remaining ?? 9) <= 5 ? 'bg-rose-950 ring-1 ring-rose-500' : 'bg-white/10'}`}>
          <div><strong>{practice ? 'Practice' : 'Round '+(snapshot.round+1)} · {phase === 'chase' ? 'The hunt is on' : title}</strong>
            <p className="text-sm text-indigo-100">{eliminated ? `Eliminated · ${challenges[self.failed ?? '']?.[0] ?? self.failed ?? 'Spectating'}`
              : phase === 'chase' ? self?.safe ? 'Protected this round.' : snapshot.monster.strike && snapshot.monster.target===userId ? 'Caught by the Watcher!' : 'Task missed. The Watcher is hunting.' : rule}</p>
          </div>
          <div className="text-right"><p className="text-xl font-black tabular-nums">{practice?'∞':phase==='chase'?'00:00':seconds(snapshot.remaining ?? 0)}</p>
            <p className="text-xs text-indigo-200">{practice?'Free walk':alive.length+'/'+snapshot.players.length+' survivors'}</p>
          </div>
        </div>}
        {phase==='lobby' && snapshot.remaining!=null && snapshot.remaining<=3 &&
          <strong className="night-count" key={snapshot.remaining}>{snapshot.remaining||'Go!'}</strong>}
        {eliminated && playing && <strong className="night-out" key={self?.id}>#{ranking.indexOf(self!)+1} · {seconds(self?.survived??0)} survived · {spectating?"Spectating":"Caught"}</strong>}
        {phase !== 'finished' && <ShelterArenaScene trail={guide.path} fx={fx} snapshot={snapshot} subject={subject} spectating={eliminated && spectating} angle={camera+(behind?Math.PI:0)} pitch={pitch} quality={quality} zoom={zoom}
          onRotate={(dx,dy)=>{rotate(dx*sensitivity);setPitch(v=>Math.max(-.35,Math.min(1.15,v+dy*sensitivity)))}} onZoom={adjustZoom} />}
        {danger>0 && fx.particles && <div className="absolute inset-0 pointer-events-none" style={{boxShadow:'inset 0 0 90px #ff2244',opacity:danger*.52}}/>}
        {playing && watched && <>
          <aside className="night-map" aria-label="Arena map">
            <svg viewBox="-23 -23 46 46" aria-hidden="true">
              <path stroke="#82909a" strokeWidth="4.6" d="M-21 0H21 M0 -21V21"/>
              <path stroke="#fff2b8" strokeWidth=".3" strokeDasharray="1 1" d="M-21 0H21 M0 -21V21"/>
              {houses.map((h,i)=><g key={h.name} transform={`translate(${h.x} ${h.z})`}>
                <rect x="-4" y="-4" width="8" height="8" rx=".6" fill={h.color} stroke="#efe6cd" strokeWidth=".35"/>
                <path d="M-4 0L0 -3.8L4 0V4H-4Z" fill="#19263877"/>
                <path d="M-1.4 4H1.4" stroke={snapshot.doors[i]?'#8fffd6':'#ff835c'} strokeWidth="1.2"/>
              </g>)}
              {next && <polyline points={[watched,...guide.path].map(p=>p.x+','+p.z).join(' ')} fill="none" stroke="#ffdb72" strokeWidth=".85" strokeDasharray="1.5 .8"/>}
              {guide.path.slice(-1).map(p=><circle key="goal" cx={p.x} cy={p.z} r="1.7" fill="#ffdb72"/>)}
              {snapshot.players.filter(p=>p.alive&&p.id!==subject).map(p=><circle key={p.id} cx={p.x} cy={p.z} r=".8" fill="#76f9e0"/>)}
              <circle cx={snapshot.monster.x} cy={snapshot.monster.z} r="1.3" fill="#ff4965"/>
              <path d="M0 -3L2 2L0 1.2L-2 2Z" fill="white" stroke="#10243c" strokeWidth=".45"
                transform={`translate(${watched.x} ${watched.z}) rotate(${-camera*180/Math.PI-(behind?180:0)})`}/>
            </svg>
          </aside>
          {!eliminated && guide.label && <button type="button" className="night-guide" onClick={centerView} aria-label="Face objective">
            {next ? <ArrowUp size={22} strokeWidth={3} style={{transform:'rotate('+screenAngle+'rad)'}}/> : <Compass size={18}/>}
            {nearby>=0 && !snapshot.doors[nearby] && next ? 'Open door' : guide.label}
          </button>}
        </>}
        {phase === 'lobby' && <ul aria-label="Waiting players" className="grid max-h-32 grid-cols-2 gap-1 overflow-y-auto sm:grid-cols-4">
          {snapshot.players.map(player => <li key={player.id} className="flex items-center gap-2 rounded-lg bg-white/5 p-1.5 text-xs">
            <img src={companionPortrait(player.companion as CharmId)} alt="" className="size-8 object-contain" />
            <span className="min-w-0 truncate">{player.name}<span className="block text-indigo-200">{!player.connected ? 'Reconnecting' : player.ready ? 'Ready' : 'Waiting'}</span></span>
          </li>)}
        </ul>}
        {phase !== 'lobby' && phase !== 'finished' && (eliminated ?
          <button type="button" onClick={() => setSpectator(alive[(watchedIndex+1)%alive.length]?.id)} disabled={alive.length < 2}
            className="night-spectate flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-sm"><Eye size={16} /> Spectate {alive.length ? alive[watchedIndex].name : ''} · Next camera</button>
          : <div className="night-controls">
            <div aria-label="Movement joystick" className="night-pad"
              onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);placeStick(e)}}
              onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)) placeStick(e)}}
              onPointerUp={clearStick} onPointerCancel={clearStick} onLostPointerCapture={clearStick}>
              {Array.from({length:8},(_,i)=>{
                const a=i*Math.PI/4;
                return <ArrowUp key={i} size={19} strokeWidth={3} aria-hidden="true"
                  color={stick.x*Math.sin(a)-stick.y*Math.cos(a)>.95?'#ffda72':'#cde6ff'}
                  style={{left:50+Math.sin(a)*37+'%',top:50-Math.cos(a)*37+'%',transform:'rotate('+a+'rad)'}}/>;
              })}
              <i style={{left:50+stick.x*17+'%',top:50+stick.y*17+'%'}}/>
            </div>
            <div className="night-actions">
              <button type="button" onClick={()=>{setCrouch(false);setSprint(v=>!v)}} aria-pressed={sprint}><Footprints size={17}/>Sprint</button>
              <button type="button" onClick={()=>{setSprint(false);setCrouch(v=>!v)}} aria-pressed={crouch}>{crouch?'Stand':'Crouch'}</button>
              <button type="button" onClick={()=>send('jump')}><ArrowUpFromLine size={18}/>Jump</button>
              <button type="button" onClick={()=>send('interact')}><DoorOpen size={19}/>{interaction}</button>
            </div>
            <div className="night-camera">
              <button type="button" aria-label="Rotate camera left" onClick={()=>rotate(Math.PI/4)}><RotateCcw size={17}/></button>
              <button type="button" aria-label="Hold to look behind" onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);setBehind(true)}} onLostPointerCapture={()=>setBehind(false)}><Eye size={18}/></button>
              <button type="button" aria-label="Rotate camera right" onClick={()=>rotate(-Math.PI/4)}><RotateCw size={17}/></button>
            </div>
            <div className="night-vitals w-full text-xs text-indigo-100">
              <label className="flex items-center gap-2">Stamina <progress max={100} value={self?.stamina ?? 100} className="h-2 accent-indigo-300" /></label>
              <p className="mt-1 hidden md:block">WASD or arrows · Shift sprint · Space jump · C crouch · E interact · Q/R camera · Hold B to look back</p>
              {self?.key && <p>Key collected.</p>}
              {self?.spotted && <p className="text-rose-300">The Watcher spotted you crossing.</p>}
              {snapshot.target !== undefined && ['upstairs', 'key', 'blue-door', 'symbol'].includes(snapshot.challenge) && <p>Target: {houses[snapshot.target].name}</p>}
            </div>
          </div>)}
      </>}
      {phase === 'finished' && <button type="button" onClick={leaveMatch} className="mr-2 rounded-lg bg-indigo-300 px-3 py-2 text-sm font-bold text-slate-950">Play again</button>}
      <button type="button" onClick={() => { leaveMatch(); if (phase === 'finished') onClose(); }}
        className="rounded-lg px-3 py-2 text-sm font-semibold text-indigo-200 hover:bg-white/10">{phase === 'finished' ? 'Return to Gaming' : 'Leave match'}</button>
    </div>}
  </dialog>;
}

function chime(ctx:AudioContext|null,hz:number,level:number,duration=.28,delay=0){
  if(!ctx||!level)return;
  const tone=ctx.createOscillator(),gain=ctx.createGain(),t=ctx.currentTime+delay;
  tone.frequency.setValueAtTime(hz,t);
  tone.frequency.exponentialRampToValueAtTime(hz*(hz<100?.45:1.01),t+duration);
  gain.gain.setValueAtTime(.0001,t);
  gain.gain.linearRampToValueAtTime(.13*level,t+.018);
  gain.gain.exponentialRampToValueAtTime(.0001,t+duration);
  tone.connect(gain).connect(ctx.destination);tone.start(t);tone.stop(t+duration);
}
