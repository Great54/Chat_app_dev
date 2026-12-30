export const RACE_METRES=7000
export type Driver = {name:string; model:number; x:number; speed:number; d:number; fuel:number; boost:boolean;pickup?:number;place?:number;retired?:boolean;steer?:number;brake?:number;drift?:boolean;lateral?:number;thrust?:number;impact?:number;gas?:boolean}
export type Controls={lane:number;steer:number;gas:boolean;brake:boolean;hand:boolean;nitro:boolean;pause:boolean}
export const neutral=():Controls=>({lane:0,steer:0,gas:false,brake:false,hand:false,nitro:false,pause:false})
export const clamp=(x:number,a=-1,b=1)=>Math.min(b,Math.max(a,x))
export const spacing=(count:number)=>420-18*(count-2)
export const pickupX=(n:number)=>((n*5+1)%3-1)*2.65
export const obstacle=(n:number)=>((n+Math.floor(n/3))%3-1)*2.6
export const halfWidth=(d:number)=>6.6+1.75*Math.sin(d/94)+.6*Math.sin(d/37)
export const slope=(d:number)=>.14*Math.cos(d/76)+.065*Math.cos(d/33)
export const rough=(d:number)=>d%730>380&&d%730<480
export const rpm=(speed:number)=>Math.round(1100+Math.min(1,speed/12)*3400+Math.min(1,(speed%13)/13)*4400)
// Two 25 ms substeps per authoritative tick, matching routes/canyon.py.
export function advance(s:Driver,c:Controls,paceBot=false){
  const old=s.d,w=halfWidth(old),outside=Math.max(0,Math.abs(s.x)-w)
  const grip=outside>3?.43:outside?.58:rough(old)?.77:1
  s.drift=c.hand&&s.speed>12
  s.boost=!paceBot&&c.nitro&&s.fuel>0&&!c.brake
  if(s.boost)s.fuel--
  s.steer=(s.steer??0)+(c.steer-(s.steer??0))*.44
  s.brake=clamp((s.brake??0)+(c.brake?.19:-.32),0,1)
  s.gas=c.gas
  s.thrust=(s.thrust??0)+(+s.boost-(s.thrust??0))*.26
  for(let i=0;i<2;i++){
    const v=s.speed,side=s.steer*(.6+.4*Math.abs(s.steer))*Math.min(1,v/9)*(14-v*.053)
    const vy=s.lateral??0,rate=s.drift?.085:vy*side<0?.32:.235
    s.lateral=vy+(side*(s.drift?1.32:1)-vy)*rate*grip
    s.x=clamp(s.x+s.lateral*.025,-w-6,w+6)
    const drive=c.gas?(paceBot?9:15):Math.abs(c.steer)>.05?5.8:2.4
    const drag=.003*v*v+1+(1-grip)*(outside?(outside>3?.78:.59)*v:.22*v)
    const acceleration=drive+16*s.thrust-drag-slope(old)*9.81-30*s.brake-8*Number(s.drift)
    s.speed=clamp(v+acceleration*.025,0,paceBot?45:99)
    s.d+=(s.speed+v)*.0125
  }
  const n=Math.floor(s.d/183)
  if(n>0&&old<n*183&&Math.abs(s.x-obstacle(n))<1.85){s.speed*=.81;s.impact=n}
}
