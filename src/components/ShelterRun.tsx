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

  const [turn, setTurn] = useState(0);
  const [zoom, setZoom] = useState(7.2);
  const [difficulty,setDifficulty] = useState('normal');
  const [pitch,setPitch] = useState(.32);
  const [sensitivity,setSensitivity] = useState(1);
  const [align,setAlign] = useState(true);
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
  const [sound, setSound] = useState(true);
  const [spectator, setSpectator] = useState(0);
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
  soundState.current = { snapshot, userId };
  const currentRound = snapshot?.round;
  const phase = snapshot?.phase;
  const self = snapshot?.players.find(player => player.id === userId);
  const eliminated = self?.alive === false;
  const alive = snapshot?.players.filter(player => player.alive) ?? [];
  const subject = eliminated ? alive[spectator % Math.max(1, alive.length)]?.id : userId;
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
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(message);
  }

  useEffect(() => {
    if (!attempt || !companion) return;
    const config = shelterRunConnection();
    if (!config) return;
    const active = new WebSocket(config.url);
    socket.current = active;
    active.onopen = () => active.send(JSON.stringify({ token: config.token, companion, mode, difficulty }));
    active.onmessage = event => setSnapshot(JSON.parse(event.data) as ArenaSnapshot);
    active.onclose = event => setError(event.reason || (event.code === 1008
      ? 'The server rejected this session. Sign in again to join.'
      : 'Connection lost. Reconnect within 25 seconds to return to a live match.'));
    const stop = () => {
      keys.current.clear(); setBehind(false); heading.current=null;
      thumb.current = { x: 0, y: 0 };
      setStick({ x: 0, y: 0 });
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLButtonElement && event.code === 'Space') return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) event.preventDefault();
      keys.current.add(event.code);
      if (event.repeat) return;
      if (event.code === 'Space') send('jump');
      if (event.code === 'KeyE') send('interact');
      if (event.code === 'KeyC') setCrouch(value => !value);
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
      active.onclose = null;
      active.close();
      if (socket.current === active) socket.current = null;
      window.clearInterval(input);
      stop();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', stop);
      document.removeEventListener('visibilitychange', stop);
    };
  }, [attempt, companion, mode]);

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
      volume.gain.setValueAtTime(.08 / Math.max(1, watcherDistance / 5), now);
      volume.gain.exponentialRampToValueAtTime(.001, now + .48);
      tone.connect(volume).connect(panner).connect(ctx.destination);
      tone.start(now);
      tone.stop(now + .5);
    };
    pulse();
    if (phase === 'finished') return;
    const timer = window.setInterval(pulse, phase === 'chase' ? 475 : 1600);
    return () => window.clearInterval(timer);
  }, [phase, currentRound, sound]);

  useEffect(()=>{
    if (mode==='bots' && snapshot && snapshot.phase!=='finished') send(settings ? 'pause' : 'resume');
  },[settings,mode,phase]);
  const playing = phase === 'round' || phase === 'chase';
  const watched = snapshot?.players.find(player=>player.id===subject);
  const target = snapshot && houses[snapshot.target];
  const destination = snapshot && watched && target && (
    snapshot.challenge === 'still' ? null :
    snapshot.challenge === 'shelter' || snapshot.challenge === 'hide' ?
      houses.map(h=>({x:h.x,z:h.z+4})).sort((a,b)=>Math.hypot(a.x-watched.x,a.z-watched.z)-Math.hypot(b.x-watched.x,b.z-watched.z))[0] :
    snapshot.challenge==='upstairs' && Math.abs(target.x-watched.x)<4 && Math.abs(target.z-watched.z)<4?
      {x:target.x-2.3,z:target.z+(Math.abs(watched.x-target.x+2.3)<.72?-1:2.5)} :
    snapshot.challenge === 'plaza' || (snapshot.challenge === 'key' && !watched.key) ? {x:0,z:0} :
    snapshot.challenge === 'cross' ? {x:watched.x,z:7} :
    snapshot.challenge === 'escape' ? {x:0,z:0} :
    {x:target.x,z:target.z+4});
  const nearby = self && houses.find(h=>Math.hypot(self.x-h.x,self.z-h.z-4)<1.7);
  const interaction = self?.hidden ? 'Leave hiding' : nearby ? 'Door' :
    snapshot?.challenge==='key' && !self?.key ? 'Pick up' : crouch ? 'Hide' : 'Interact';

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
      gain.gain.setValueAtTime(volume,now);
      gain.gain.exponentialRampToValueAtTime(.0001,now+duration);
      oscillator.connect(gain).connect(ctx.destination);
      oscillator.start(now);
      oscillator.stop(now+duration);
    }
    const doors=snapshot.doors.join();
    if (previous.doors && previous.doors!==doors) note(310,55,.32,.12);
    if (Math.hypot(watched.x-previous.x,watched.z-previous.z)>.08 && !watched.jump && now>previous.step) {
      note(115,36,.11,.07);
      previous.step=now+(sprint ? .22 : .34);
    }
    const distance=Math.hypot(watched.x-snapshot.monster.x,watched.z-snapshot.monster.z);
    if (distance<9 && now>previous.growl) {
      note(77,26,.65,.18/(1+distance));
      previous.growl=now+.75;
    }
    if (snapshot.remaining!==previous.remaining && snapshot.remaining!==null) {
      if (snapshot.remaining<=5) note(740,590,.18,.06);
      if (snapshot.remaining%2===0) note([110,130.81,103.83,98][snapshot.remaining/2%4],82,2,.024);
    }
    Object.assign(previous,{x:watched.x,z:watched.z,doors,remaining:snapshot.remaining});
  },[snapshot,watched,playing,sound,sprint]);

  function join() {
    if (!connection || !companion || inventoryError) return;
    if (sound && typeof AudioContext !== 'undefined') {
      audio.current ??= new AudioContext();
      void audio.current.resume();
    }
    setError('');
    setSnapshot(null);
    setAttempt(value => value + 1);
  }

  function leaveMatch() {
    send('leave');
    setAttempt(0);
    setSnapshot(null);
    setError('');
    setCrouch(false);
    setSprint(false);
    setCamera(0); setBehind(false); heading.current=null;
    setSettings(false);
    setSpectator(0);
  }

  function placeStick(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left - bounds.width / 2) / (bounds.width / 2);
    const y = (event.clientY - bounds.top - bounds.height / 2) / (bounds.height / 2);
    const radius = Math.max(1, Math.hypot(x, y));
    const position = { x: x / radius, y: y / radius };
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
      {attempt > 0 && <span className="text-xs text-indigo-200">{mode==='bots' ? 'Practice paused.' : 'Live rounds keep running while settings are open.'}</span>}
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
        <div className="flex flex-wrap gap-2">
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
        {phase === 'lobby' ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/10 p-3">
          <div><strong>{mode === 'bots' ? 'You + 9 bots' : `${snapshot.players.length}/40 players`}</strong>
            <p className="text-sm text-indigo-200">{snapshot.remaining == null ? 'Waiting for 10 ready players' : `Starting in ${seconds(snapshot.remaining)}`}</p>
          </div>
          <button type="button" onClick={() => send('ready')} aria-pressed={self?.ready} className="rounded-xl bg-indigo-300 px-3 py-2 font-bold text-slate-950">{self?.ready ? 'Ready' : 'Set ready'}</button>
        </div> : phase === 'finished' ? <div className="night-results rounded-xl bg-violet-950 p-4">
          <h3 className="text-xl font-extrabold">{self?.alive?'🏆 You survived! · ':''}{alive.length ? (alive.length === 1 ? `${alive[0].name} wins` : `${alive.length} survivors`) : 'The Watcher won'}</h3>
          <p className="text-sm text-violet-200">{seconds(snapshot.elapsed)} · {snapshot.players.length} participants</p>
          {alive[0] && <img src={companionPortrait(alive[0].companion as CharmId) ?? companionPortrait('dragon')} alt={companionName(alive[0].companion)} className="mt-2 size-20 object-contain" />}
          {self && <p>#{ranking.indexOf(self)+1} · {seconds(self.survived ?? snapshot.elapsed)} survived · {self.completed} tasks</p>}
          <ol className="mt-2 max-h-44 list-decimal space-y-1 overflow-y-auto pl-5 text-sm">
            {ranking.map(player => <li key={player.id}>{player.name} · {companionName(player.companion)} · {seconds(player.survived ?? snapshot.elapsed)} · {player.completed} completed</li>)}
          </ol>
        </div> : <div className={`night-objective flex items-center justify-between gap-2 rounded-xl p-3 ${phase === 'chase' || (snapshot.remaining ?? 9) <= 5 ? 'bg-rose-950 ring-1 ring-rose-500' : 'bg-white/10'}`}>
          <div><strong>Round {snapshot.round + 1} · {phase === 'chase' ? 'Watcher sweep' : title}</strong>
            <p className="text-sm text-indigo-100">{eliminated ? `Eliminated · ${challenges[self.failed ?? '']?.[0] ?? self.failed ?? 'Spectating'}`
              : phase === 'chase' ? self?.safe ? 'Protected this round.' : 'The Watcher is hunting. Keep moving.' : rule}</p>
          </div>
          <div className="text-right"><p className="text-xl font-black tabular-nums">{seconds(snapshot.remaining ?? 0)}</p>
            <p className="text-xs text-indigo-200">{alive.length}/{snapshot.players.length} survivors</p>
          </div>
        </div>}
        {phase==='lobby' && snapshot.remaining!=null && snapshot.remaining<=3 &&
          <strong className="night-count" key={snapshot.remaining}>{snapshot.remaining||'Go!'}</strong>}
        {eliminated && playing && <strong className="night-out" key={self?.id}>Eliminated · Spectating</strong>}
        {phase !== 'finished' && <ShelterArenaScene snapshot={snapshot} subject={subject} angle={camera+(behind?Math.PI:0)} pitch={pitch} quality={quality} zoom={zoom}
          onRotate={(dx,dy)=>{rotate(dx*sensitivity);setPitch(v=>Math.max(-.35,Math.min(1.15,v+dy*sensitivity)))}} onZoom={adjustZoom} />}
        {playing && watched && <aside className="night-map" aria-label="Arena map">
          <strong style={{left:50+watched.x*2+'%',top:50+watched.z*2+'%',transform:'rotate('+(-camera-(behind?Math.PI:0))+'rad)',color:'white',zIndex:2}}>▲</strong>
          {houses.map(h=><i key={h.name} style={{background:snapshot.challenge==="shelter"||snapshot.target===houses.indexOf(h)&&["key","symbol","upstairs","blue-door"].includes(snapshot.challenge)?"#178e83":undefined,left:50+h.x*2+'%',top:50+h.z*2+'%'}} />)}
          {snapshot.players.filter(p=>p.alive).map(p=><b key={p.id} style={{left:50+p.x*2+'%',top:50+p.z*2+'%',background:p.id===subject?'white':'#5eead4'}} />)}
          <b style={{left:50+snapshot.monster.x*2+'%',top:50+snapshot.monster.z*2+'%',background:'#ff4562'}} />
          {destination && <>
            <em style={{left:50+destination.x*2+'%',top:50+destination.z*2+'%'}}>◆</em>
            <span style={{transform:`rotate(${Math.atan2(destination.x-watched.x,watched.z-destination.z)+camera+(behind?Math.PI:0)}rad)`}}>↑</span>
          </>}
        </aside>}
        {phase === 'lobby' && <ul aria-label="Waiting players" className="grid max-h-32 grid-cols-2 gap-1 overflow-y-auto sm:grid-cols-4">
          {snapshot.players.map(player => <li key={player.id} className="flex items-center gap-2 rounded-lg bg-white/5 p-1.5 text-xs">
            <img src={companionPortrait(player.companion as CharmId)} alt="" className="size-8 object-contain" />
            <span className="min-w-0 truncate">{player.name}<span className="block text-indigo-200">{!player.connected ? 'Reconnecting' : player.ready ? 'Ready' : 'Waiting'}</span></span>
          </li>)}
        </ul>}
        {phase !== 'lobby' && phase !== 'finished' && (eliminated ?
          <button type="button" onClick={() => setSpectator(index => index + 1)} disabled={alive.length < 2}
            className="night-spectate flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-sm"><Eye size={16} /> Spectate {alive.length ? alive[spectator % alive.length].name : ''} · Next camera</button>
          : <div className="night-controls">
            <div aria-label="Movement joystick" className="relative size-20 touch-none rounded-full border border-indigo-300/40 bg-black/25"
              onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); placeStick(event); }}
              onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) placeStick(event); }}
              onPointerUp={clearStick} onPointerCancel={clearStick} onLostPointerCapture={clearStick}>
              <span className="pointer-events-none absolute left-1/2 top-1/2 size-8 -translate-1/2 rounded-full bg-indigo-200"
                style={{ marginLeft: stick.x * 21, marginTop: stick.y * 21 }} />
            </div>
            <div className="flex max-w-[58vw] flex-wrap justify-end gap-1.5 text-xs font-bold">
              <button type="button" aria-label="Hold to look behind" onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);setBehind(true)}} onLostPointerCapture={()=>setBehind(false)}><Eye size={17}/></button>
              <button type="button" aria-label="Zoom in" onClick={()=>adjustZoom(-1.5)}>＋</button>
              <button type="button" aria-label="Zoom out" onClick={()=>adjustZoom(1.5)}>−</button>
              <button type="button" aria-label="Rotate camera left" onClick={() => rotate(Math.PI / 4)} className="rounded-lg bg-white/10 p-2"><RotateCcw size={16} /></button>
              <button type="button" aria-label="Rotate camera right" onClick={() => rotate(-Math.PI / 4)} className="rounded-lg bg-white/10 p-2"><RotateCw size={16} /></button>
              <button type="button" onClick={() => setSprint(value => !value)} aria-pressed={sprint} className="flex items-center gap-1 rounded-lg bg-white/10 p-2 aria-pressed:bg-indigo-700"><Footprints size={15} /> Sprint</button>
              <button type="button" onClick={() => setCrouch(value => !value)} aria-pressed={crouch} className="rounded-lg bg-white/10 p-2 aria-pressed:bg-indigo-700">Crouch</button>
              <button type="button" onClick={() => send('jump')} className="rounded-lg bg-white/10 p-2">Jump</button>
              <button type="button" onClick={() => send('interact')} className="flex items-center gap-1 rounded-lg bg-indigo-700 p-2"><DoorOpen size={15} /> {interaction}</button>
            </div>
            <div className="w-full text-xs text-indigo-100">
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
