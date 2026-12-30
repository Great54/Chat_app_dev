import type { ArenaSnapshot, ArenaPlayer } from './ShelterArenaScene';

export const houses = [
  { name: 'Fern Lodge', x: -11, z: -10, color: '#8b8a69' },
  { name: 'Ember House', x: 11, z: -10, color: '#aa785d' },
  { name: 'Moon Cabin', x: -11, z: 10, color: '#7986a4' },
  { name: 'Old Mill', x: 11, z: 10, color: '#807387' },
];

type Point = { x: number; z: number };
export const distance = (a: Point, b: Point) => Math.hypot(a.x-b.x, a.z-b.z);
const offset = (p: Point, x: number, z: number) => ({x:p.x+x, z:p.z+z});
export const door = (h: Point) => offset(h,0,4);

// Match the server's wall clearances. Closed doors remain route nodes so
// the guide can prompt the player to open one when they reach it.
const walls = houses.flatMap(h => [
  [-4,0,.35,8],[4,0,.35,8],[0,-4,8,.35],[-2.65,4,2.7,.35],[2.65,4,2.7,.35],
  [-2.9,-2.7,1.25,1.05],[2.6,-2.7,1.75,.95],
].map(([x,z,w,d]) => ({...offset(h,x,z), w:w/2+.23, d:d/2+.23})));
for (const x of [-20,20]) for (const z of [-17,-12,6,16,20]) walls.push({x,z,w:.405,d:.405});

export function clear(a: Point, b: Point) {
  return !walls.some(w => {
    let start = 0, end = 1;
    for (const axis of ['x','z'] as const) {
      const delta = b[axis]-a[axis], center = w[axis]-a[axis], size = axis==='x'?w.w:w.d;
      if (!delta) { if (Math.abs(center)>=size) return false; continue; }
      const lo = (center-size)/delta, hi = (center+size)/delta;
      start = Math.max(start, Math.min(lo,hi));
      end = Math.min(end, Math.max(lo,hi));
      if (start>=end) return false;
    }
    return true;
  });
}

const corners = houses.flatMap(h => [[-5,-5],[5,-5],[-5,5],[5,5],[0,5],[0,3],[-3,1],[3,1]]
  .map(([x,z])=>offset(h,x,z)));
const edges = corners.map(a => corners.map(b => clear(a,b) ? distance(a,b) : Infinity));

export function route(start: Point, end: Point): Point[] {
  if (clear(start,end)) return [end];
  const costs = corners.map(p => clear(start,p) ? distance(start,p) : Infinity);
  const parent = costs.map(()=>-1);
  const visited = new Set<number>();
  let best = Infinity, last = -1;
  while (true) {
    let current = -1;
    costs.forEach((cost,i) => {
      if (!visited.has(i) && cost < (current<0 ? best : costs[current])) current=i;
    });
    if (current<0) break;
    visited.add(current);
    const cost = costs[current]+distance(corners[current],end);
    if (cost<best && clear(corners[current],end)) { best=cost; last=current; }
    edges[current].forEach((length,i)=>{
      if (costs[current]+length<costs[i]) {
        costs[i]=costs[current]+length;
        parent[i]=current;
      }
    });
  }
  if (last<0) return [];
  const path = [end];
  for (let i=last;i>=0;i=parent[i]) path.unshift(corners[i]);
  return path;
}

export function guidance(s: ArenaSnapshot, p: ArenaPlayer) {
  const h = houses[s.target];
  const goal = (label:string, point?:Point) => ({label, path:point ? route(p,point) : []});
  if (s.phase!=='round' || !h) return goal('');
  if (p.floor===-1) return goal('Exit hatch',{x:p.x<0?-18:18,z:0});
  if (s.challenge==='still') return goal('Stand still');
  if (p.hidden) return goal('Hidden');
  if (s.challenge==='upstairs' && p.floor===s.target+1) return goal('Upstairs');
  if (p.floor && p.floor>0) {
    const stairs = houses[p.floor-1];
    return goal('Go downstairs',offset(stairs,-2.3,Math.abs(p.x-stairs.x+2.3)<.7?2.8:-1.3));
  }
  if (s.challenge==='cross') return p.spotted ? goal('Spotted') : p.z>=6 ? goal('Across') : goal('Crouch & cross',{x:0,z:6.5});
  if (s.challenge==='escape') return distance(p,h)>5.7 ? goal('Outside') : goal('Exit',offset(h,0,6.5));
  if (s.challenge==='key'&&!p.key) return distance(p,{x:0,z:0})<=2.5 ? goal('Pick up key') : goal('Plaza key',{x:0,z:0});
  if (s.challenge==='plaza') return distance(p,{x:0,z:0})<=3.6 ? goal('In plaza') : goal('Plaza',{x:0,z:0});
  const home = ['hide','shelter'].includes(s.challenge)
    ? houses.reduce((a,b)=>distance(p,a)<distance(p,b)?a:b) : h;
  if (s.challenge==='hide') {
    const wardrobe=offset(home,2.4,.6);
    return distance(p,wardrobe)<1.75 ? goal(p.crouch?'Hide now':'Crouch to hide') : goal('Wardrobe',wardrobe);
  }
  if (s.challenge==='upstairs' && Math.abs(p.x-h.x)<3.6 && Math.abs(p.z-h.z)<3.6)
    return goal('Stairs',offset(h,-2.3,Math.abs(p.x-h.x+2.3)<.7?-1.1:2.6));
  return distance(p,home)<=3.5 ? goal('Inside') : goal(home.name,home);
}

// Local-only control rehearsal. It never joins a match or awards progress.
export function rehearsal(id:string, companion:string):ArenaSnapshot {
  return {id:'walk', phase:'round', challenge:'blue-door', target:0, round:0, elapsed:0,
    doors:[false,true,true,true], remaining:null, monster:{x:18,z:-15},
    players:[{id,companion,name:'You',x:0,z:4,ready:true,connected:true,alive:true,stamina:100,
      jump:0,crouch:false,hidden:false,key:false,safe:false,spotted:false,completed:0,failed:null,survived:null}]};
}

export function rehearse(s:ArenaSnapshot, command:string):ArenaSnapshot {
  const p={...s.players[0]}, doors=[...s.doors];
  if (command==='interact') {
    const i=houses.findIndex(h=>distance(p,door(h))<=1.65 && distance(p,door(h))>.65);
    if (i>=0) doors[i]=!doors[i];
  } else if (command==='jump') {
    if (!p.jump) p.jump=.65;
  } else if (/^[+0-]{2}[01]{2}$/.test(command)) {
    p.jump=Math.max(0,p.jump-.075);
    p.crouch=command[3]==='1';
    const axis=(v:string)=>v==='+'?1:v==='-'?-1:0;
    const x=axis(command[0]), z=axis(command[1]);
    const running=command[2]==='1' && p.stamina>0 && !p.crouch && !!(x||z);
    const step=(p.crouch?.15:running?.48:.31)/Math.max(1,Math.hypot(x,z));
    p.stamina=Math.max(0,Math.min(100,p.stamina+(running?-1:.6)));
    for (const next of [{x:p.x+x*step},{z:p.z+z*step}]) {
      const q={...p,...next};
      if (Math.max(Math.abs(q.x),Math.abs(q.z))<=21 && clear(p,q) &&
        !houses.some((h,i)=>!doors[i]&&Math.abs(q.x-h.x)<1.5&&Math.abs(q.z-h.z-4)<.44)) Object.assign(p,q);
    }
  }
  return {...s,doors,players:[p]};
}
