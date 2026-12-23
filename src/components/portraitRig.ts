import * as T from 'three';

import { designs, studioIds } from './companionDesigns';
export const studies = studioIds;
type Point = [number,number,number,number,number?];
const V=T.Vector3;
const cache=new Map<string,T.BufferGeometry>();
// Cross-sections are specified in bind space. Each profile has an independent UV island.
export function portraitRig(id:string){
 const mage=id==='miso-mage', royal=id==='princess', wyrm=id==='dragon', demon=id==='watcher';
 const design=designs[id],species=design?.[0];
 const quad=['steed','bison','turtle','rhino','hound','ram','pangolin'].includes(species);
 const swim=['ray','angler','whale'].includes(species);
 const bird=['owl','jay','crane','duck','rook','puffin','finch','wren','hawk'].includes(species);
 const flies=species==='moth'||bird,hop=['roo','frog','rabbit'].includes(species);
 const hy=quad?(species==='steed'?1.361:1.016):swim?1:1.395,hz=quad?.552:swim?.399:0;
 const detailsForPose=design&&/umbrella|flute|lute|wrench|lamp|sword|staff|bow/.test(design[3]);
 const root=new T.Bone(),bones=[root];
 function joint(x:number,y:number,z:number,parent=root){
  const b=new T.Bone(); b.position.set(x,y,z).sub(parent.getWorldPosition(new V()));parent.add(b);bones.push(b);return b;
 }
 const head=joint(0,design?hy:mage?1.15:wyrm?1.33:1.6,design?hz:wyrm?.48:0);
 const skirt=joint(0,1,0),tail=joint(0,.55,-.27),hair=joint(0,1.85,-.12,head);
 const limbs=[-1,1].map(s=>({s,arm:joint(s*(wyrm?.21:.23),quad||wyrm?.7:design?1:mage?.85:1.42,quad||wyrm?.36:0),leg:joint(s*.16,wyrm?.67:.56,quad||wyrm?-.35:0),wing:joint(s*.18,.94,-.12)}));
 const pos:number[]=[],colors:number[]=[],uv:number[]=[],indices:number[]=[],skin:number[]=[],weights:number[]=[];
 let geo=cache.get(id);
 const gold='#ffca62',ivory='#fff0ce',ink='#211325',fur='#efc495',purple='#50306e',jade='#118465',black='#291931',ruby='#fa2248';
 function surface(b:T.Bone,c:string,n:number,m:number,point:(u:number,v:number)=>T.Vector3,blend=0){
  if(geo)return;
  const offset=pos.length/3,col=new T.Color(c),bi=bones.indexOf(b),pi=Math.max(0,bones.indexOf(b.parent as T.Bone));
  for(let j=0;j<=m;j++)for(let i=0;i<=n;i++){
   const u=i/n,v=j/m,p=point(u,v),k=offset+j*(n+1)+i;
   pos.push(p.x,p.y,p.z);uv.push(u,v);
   const tint=.84+.16*v+.05*Math.sin(31*u+3*v);
   colors.push(col.r*tint,col.g*tint,col.b*tint);
   skin.push(bi,pi,0,0);const w=blend*v*v;weights.push(1-w,w,0,0);
   if(i&&j)indices.push(k-n-2,k-n-1,k,k-n-2,k,k-1);
  }
 }
 function form(b:T.Bone,c:string,path:Point[],flute=0,n=24,blend=0){
  surface(b,c,n,path.length-1,(u,v)=>{
   const [x,y,z,r,d=r]=path[Math.round(v*(path.length-1))],a=u*2*Math.PI,f=1+flute*Math.cos(12*a);
   return new V(x+r*f*Math.sin(a),y+flute*.25*Math.cos(12*a),z+d*f*Math.cos(a));
  },blend);
 }
 function line(b:T.Bone,c:string,...path:Point[]){
  if(geo)return;
  const curve=new T.CatmullRomCurve3(path.map(([x,y,z])=>new V(x,y,z))),m=path.length*2,frames=curve.computeFrenetFrames(m,false);
  surface(b,c,7,m,(u,v)=>{
   const t=v*(path.length-1),j=Math.min(path.length-2,Math.floor(t)),r=T.MathUtils.lerp(path[j][3],path[j+1][3],t-j),i=Math.round(v*m);
   return curve.getPointAt(v).addScaledVector(frames.normals[i],Math.cos(u*6.283)*r).addScaledVector(frames.binormals[i],Math.sin(u*6.283)*r);
  });
 }
 function jewel(b:T.Bone,c:string,x:number,y:number,z:number,r:number,h=r,d=r){
  form(b,c,Array.from({length:9},(_,i)=>{const a=i*Math.PI/8;return [x,y-h*Math.cos(a),z,r*Math.sin(a),d*Math.sin(a)] as Point}),0,12);
 }
 function trim(b:T.Bone,c:string,y:number,r:number,d:number,w=.012,f=0){
  form(b,c,[[0,y-w,0,r,d],[0,y,0,r+w,d+w],[0,y+w,0,r,d]],f,48);
 }
 if(!geo){
 if(design){
  const [kind,coat,cloth,details]=design;
  const has=(key:string)=>details.split(' ').includes(key);
  const is=(...keys:string[])=>keys.includes(kind);
  const cream='#ffedd4',metal='#bccce0',dark='#291f31',pink='#ef9998';
  const y=hy;
  const muzzle=is('steed','hound','rhino','pangolin')?.32:is('fox','cat','bear','mouse','ram','bison','otter','badger')?.14:0;
  const faceZ=hz+.321;
  const eyeY=y+(is('frog','gecko')?.166:.018);
  const thick=is('bear','bison','rhino','lamb','seal')?.395:.306;
  const torso=quad?coat:cloth;
  const at=(b:T.Bone,c:string,X:number,Y:number,Z:number,r:number,h=r,d=r)=>jewel(b,c,X,Y,Z,r,h,d);
  function hoop(b:T.Bone,c:string,X:number,Y:number,Z:number,r:number,w:number,flat=false){
   const p:Point[]=[];
   for(let j=0;j<=12;j++){const a=j*Math.PI/6;p.push([X+r*Math.cos(a),Y+(flat?0:r*Math.sin(a)),Z+(flat?r*Math.sin(a):0),w]);}
   line(b,c,...p);
  }
  function plume(b:T.Bone,c:string,X:number,Y:number,Z:number,dx:number,dy:number,dz:number,r:number){
   line(b,c,[X,Y,Z,r*.45],[X+dx*.55,Y+dy*.58,Z+dz*.6,r],[X+dx,Y+dy,Z+dz,.003]);
  }
  if(is('seal')){
   at(root,coat,0,.36,-.176,.367,.34,.563);
   for(const side of [-1,1])plume(tail,coat,0,.252,-.467,side*.32,-.093,-.443,.125);
  }
  if(quad){
   at(root,coat,0,.71,0,thick,.36,.596);
   line(root,coat,[0,.73,.32,.288],[0,y-.13,hz-.08,.215],[0,y,hz,.178]);
   if(has('mane'))for(let j=0;j<9;j++)plume(root,cloth,0,y+.18-j*.052,hz-.13,-.1,.02,-.37,.067);
   if(has('bubble'))hoop(head,cloth,0,y,hz,.445,.025);
   if(has('horn'))plume(head,cream,0,y+.03,faceZ,.01,.35,.14,.073);
   if(has('moss')||has('scales')||has('clouds'))for(let i=0;i<7;i++)for(let j=-2;j<=2;j++){
    const z=.39-i*.13,Y=.7+.34*Math.cos(j*.49)-Math.abs(z)*.21;
    if(has('clouds'))at(root,cloth,j*.123,Y+.08,z,.145,.138,.161);
    else plume(root,cloth,j*.117,Y+.067,z,j*.041,-.085,-.217,.102);
   }
   if(!is('turtle','rhino'))line(tail,has('mane')?cloth:coat,[0,.8,-.44,.085],[.12,.58,-.76,.104],[.19,.29,-.91,has('mane')?.135:.056],[.285,.21,-1.01,.003]);
  }else if(swim){
   at(root,coat,0,1,0,.47,is('ray')?.155:.426,.657);
   line(tail,coat,[0,1,-.37,.233],[0,1.06,-.83,.096],[0,1.29,-1.07,.038]);
   if(has('tusk'))plume(head,cloth,0,y+.207,hz+.244,0,.544,.43,.064);
   if(has('lure')){
    line(head,coat,[0,y+.26,hz,.031],[0,y+.76,hz+.17,.021],[0,y+.55,hz+.51,.023]);
    at(head,'#fff596',0,y+.51,hz+.51,.087);
   }
  }else{
   const width=is('mantis')?.146:thick;
   form(root,torso,[[0,.305,0,.105],[0,.41,0,width*.92,width*.91],[0,.65,0,width*1.12,width],[0,.958,0,width,width*.93],[0,1.128,0,width*.68],[0,1.19,0,.048]],.013);
   if(bird||is('moth','seal','roo','frog','gecko'))at(root,cream,0,.751,.135,width*.813,.381,.2);
   if(is('moth','tree','kelp','golem','mantis'))at(root,coat,0,.785,0,width,.42,width*.99);
   if(has('belt')||has('shorts')||has('suit')||has('overalls')){
    trim(root,dark,.594,width*1.111,width,.047);at(root,gold,0,.59,width+.029,.071,.061,.024);
    for(const s of [-1,1])line(root,cloth,[s*.16,1.04,.226,.043],[s*.133,.784,width,.045],[s*.14,.6,width,.034]);
   }
   if(has('coat')||has('jacket')||has('beard'))for(let j=0;j<4;j++)at(root,gold,0,.521+j*.135,width,.027);
   if(has('samurai'))for(let j=0;j<5;j++)trim(root,j%2?gold:dark,.442+j*.12,.361,.318,.019);
   if(has('mail')||has('sack')||has('tank')){
    const z=has('mail')?.32:-.327;
    at(root,has('tank')?metal:'#935335',.09,.704,z,.236,.227,.109);
    at(root,gold,.09,.731,z+Math.sign(z)*.109,.046);
    line(root,'#78432a',[-.234,1.063,.136,.032],[0,.842,.337,.037],[.186,.697,.339,.036]);
   }
   if(has('board'))at(root,'#b7ef42',0,.03,0,.564,.042,.21);
   if(has('curl')||is('fox','roo','mouse','otter')||has('stripes')){
    const r=has('curl')?.067:is('mouse')?.026:.135;
    line(tail,coat,[0,.49,-.19,r],[.472,.344,-.42,r],[.714,.694,-.38,r],[.549,.91,-.31,r*.84],[.462,.826,-.31,.014]);
    if(has('stripes'))for(let j=0;j<3;j++)at(tail,dark,.668-j*.065,.559-j*.075,-.399,.137,.053,.14);
   }
  }
  // Cheeks, brows and muzzle remain attached when the head turns.
  const depth=is('ray')?.185:.326;
  at(head,coat,0,y,hz,is('frog','gecko','mantis','ray')?.459:.373,is('ray')?.17:.342,depth);
  if(has('hood')||has('helmet')||has('samurai')||has('detective')){
   const c=has('helmet')?metal:cloth;
   form(head,c,[[0,y+.124,hz,.438,.401],[0,y+.207,hz,.39],[0,y+.38,hz,.284],[0,y+.437,hz,.064]],.017);
   if(has('hood'))hoop(head,c,0,y,hz+.126,.348,.064);
   if(has('detective'))at(head,c,0,y+.178,hz+.214,.356,.037,.28);
  }
  if(has('cap')){
   form(head,cloth,[[0,y+.202,hz,.361],[0,y+.31,hz,.317],[.096,y+.457,hz,.156],[.312,y+.39,hz,.051]]);
   at(head,cream,.316,y+.39,hz,.082);trim(head,cream,y+.203,.362,.362,.037);
  }
  if(has('beard')||has('ruff')||has('wool')||has('down'))for(let j=0;j<13;j++){
   const a=j*2*Math.PI/13;
   at(head,cream,.339*Math.sin(a),y-.231-(has('beard')?.176:0)*Math.cos(a),hz+.31*Math.cos(a),.12,has('beard')?.193:.123,.117);
  }
  if(has('leaf')){at(head,'#829343',0,y+.264,0,.579,.055,.488);plume(head,'#669c36',0,y+.27,0,.296,.243,0,.087)}
  if(has('halo')||has('orbit'))hoop(head,has('halo')?gold:cloth,0,y+.445,hz,.293,.02,true);
  if(has('crest')||has('curls')||has('sprout')||has('vines')||has('spines')||has('embers')){
   for(let j=-4;j<=4;j++){
    const a=j*.64;
    if(has('curls'))at(head,'#543028',.286*Math.sin(a),y+.292+.058*Math.cos(j*4),.242*Math.cos(a),.126);
    else plume(head,cloth,0,y+.256,hz,.45*Math.sin(a),.275+.102*Math.cos(a),.4*Math.cos(a),.076);
   }
  }
  if(has('visor')||has('bubble')){hoop(head,has('bubble')?'#a1e9fc':gold,0,y,hz+.125,.384,.032);if(has('visor'))at(head,dark,0,y,faceZ-.06,.296,.174,.084)}
  if(has('scarf')||has('cape')||has('train')||has('blades')){
   trim(head,cloth,y-.268,.338,.333,.051);
   for(let j=-2;j<=2;j++)plume(skirt,cloth,j*.118,y-.257,hz-.123,j*.054,has('scarf')?-.222:-.721,-.495,.094);
   at(head,gold,0,y-.262,hz+.365,.058);
  }
  if(bird)plume(head,is('rook','jay')?dark:'#ff9b25',0,y-.057,faceZ-.073,0,-.031,is('crane')?.474:.26,is('duck','puffin')?.117:.068);
  else if(muzzle){
   at(head,is('steed','rhino')?coat:cream,0,y-.1,faceZ-.061,.178,.133,muzzle);
   at(head,dark,0,y-.062,faceZ+muzzle-.067,.066,.041,.034);
  }else if(!is('ray','mantis'))line(head,dark,[-.094,y-.087,faceZ-.01,.008],[0,y-.13,faceZ-.012,.012],[.094,y-.087,faceZ-.01,.008]);
  if(has('blaze'))plume(head,cream,0,y+.266,faceZ-.131,0,-.31,.169,.043);
  if(has('teeth'))for(let j=-3;j<=3;j++)plume(head,cream,j*.042,y-.081,faceZ-.013,0,-.073,0,.016);
  for(const {s,arm,leg,wing} of limbs){
   const ex=s*(is('frog','gecko')?.246:.144),ez=hz+depth-.024;
   if(has('mask')||is('frog','gecko','owl','puffin'))at(head,has('mask')?dark:cream,ex,eyeY,ez-.04,.156,.136,.091);
   if(has('goggles')){hoop(head,gold,s*.151,y+.224,hz+.269,.118,.026);at(head,'#376383',s*.151,y+.224,hz+.263,.106,.106,.034)}
   at(head,has('visor')?gold:ink,ex,eyeY,ez+.044,.061,.078,.041);
   at(head,'#ffffff',ex-.016,eyeY+.033,ez+.078,.019);
   if(is('fox','cat','steed','rabbit','roo','hound','badger','mouse','bear','lamb','otter','bison','ram')&&!has('beard')){
    const long=is('rabbit','roo'),round=is('mouse','bear','otter','badger','lamb');
    if(round){at(head,coat,s*.307,y+.238,hz,.136,.132,.079);at(head,pink,s*.307,y+.24,hz+.065,.079,.076,.032)}
    else{const h=long?.516:.292;
     plume(head,coat,s*.191,y+.16,hz,s*.147,h,0,.095);
     plume(head,pink,s*.215,y+.184,hz+.073,s*.105,h*.76,0,.046);
    }
   }
   if(has('horns')||has('samurai')||has('spiral')){
    if(has('spiral'))hoop(head,'#a57397',s*.363,y+.078,hz,.197,.073);
    else line(head,has('samurai')?gold:cream,[s*.11,y+.25,hz+.245,.057],[s*.319,y+.334,hz+.207,.06],[s*.372,y+.537,hz+.143,.002]);
   }
   if(is('moth','mantis','lobster'))line(head,coat,[s*.114,y+.21,0,.024],[s*.29,y+.498,0,.017],[s*.479,y+.39,0,.013]);
   if(has('speckles')||has('flowers')||has('berries'))for(let j=0;j<3;j++)at(head,has('berries')?'#ee375d':cream,s*(.19+j*.043),y-.092+j*.026,hz+.248-j*.027,.024);
   if(swim){
    plume(wing,coat,s*.226,1,0,s*(is('ray')?.895:.47),is('ray')?.32:-.18,-.33,.116);
    plume(tail,coat,0,1.238,-1,s*.36,.15,-.12,.084);
    if(is('ray'))for(let j=0;j<7;j++)plume(wing,j===0?cloth:coat,s*.277,1,.322-j*.111,s*(.81-j*.1),.304-j*.044,-.656+j*.04,.091);
    continue;
   }
   if(!is('moth','seal')){
    const X=s*(quad?.206:.163);
    for(const b of quad?[leg,arm]:[leg]){
     const z=quad?(b===arm?.354:-.349):0;
     const r=bird?.044:quad?.086:.101;
     line(b,bird?'#ee9029':coat,[X,.66,z,r*1.27],[X,.32,z-.06,r],[X,.083,z+.039,r*.75]);
     at(b,has('boots')?dark:has('socks')?cream:bird?'#ee9029':coat,X,.087,z+.092,r*1.18,.085,.15);
    }
   }
   if(quad)continue;
   if(bird||is('moth')){
    for(let j=0;j<7;j++){
     const a=.87-j*.247;
     plume(wing,is('moth')?cloth:has('prism')?['#9c84e9','#81ddeb','#ffc65a'][j%3]:coat,s*.228,.846,0,s*(.761-.029*j)*Math.cos(a),.8*Math.sin(a),-.213,.105);
     if(has('spots')||has('veins')||has('petals'))at(wing,has('veins')?gold:cream,s*(.228+.511*Math.cos(a)),.846+.526*Math.sin(a),-.055,.046);
    }
    if(has('jets')){line(wing,metal,[s*.484,.96,.076,.081],[s*.484,.94,-.371,.115]);plume(wing,'#ff8238',s*.484,.94,-.37,0,0,-.321,.074)}
   }else{
    const paw=has('gloves')||has('cuffs')?.145:.086;
    line(arm,cloth,[s*.249,.994,0,.111],[s*.434,.72,.081,.09],[s*.454,.728,.316,.068]);
    at(arm,has('gloves')||has('cuffs')?cloth:coat,s*.454,.728,.339,paw);
    if(is('crab','lobster','mantis','kelp')){
     for(let j=0;j<3;j++)line(leg,coat,[s*.169,.527,-j*.072,.046],[s*(.481+j*.073),.419,-j*.083,.047],[s*(.566+j*.08),.117,-j*.152,.006]);
     for(const d of [-1,1])plume(arm,coat,s*.456,.758,.332,d*.123,.322,.092,.071);
    }
   }
   if(has('balls'))for(let j=0;j<2;j++)at(wing,j?gold:'#5498ff',s*(.69-j*.18),1.31+j*.418,0,.081);
   if(s===1&&(has('rune')||has('moon')||has('star')||has('brooch')))hoop(root,gold,0,.833,.339,.101,.017);
   if(s===-1&&has('shield')){at(arm,cloth,-.443,.715,.409,.231,.289,.067);hoop(arm,gold,-.443,.715,.457,.191,.022)}
   if(s!==1)continue;
   if(has('staff')||has('sword')||has('wrench')||has('umbrella')){
    line(arm,has('staff')?'#bc7b42':metal,[.451,has('staff')?.033:.518,.361,.028],[.458,.88,.361,.035],[.519,has('umbrella')?1.803:1.409,.363,has('sword')?.002:.029]);
    if(has('sword'))line(arm,gold,[.346,.863,.356,.027],[.582,.863,.357,.027]);
    if(has('wrench'))for(const d of [-1,1])plume(arm,metal,.517,1.342,.36,d*.1,.157,0,.035);
    if(has('umbrella'))form(arm,cloth,[[.516,1.702,.36,.544],[.516,1.89,.36,.373],[.516,1.979,.36,.005]],.08,48);
   }
   if(has('lamp')||has('lens')){
    hoop(arm,has('lens')?gold:dark,.517,.953,.413,.144,.024);
    at(arm,has('lens')?'#85c8dc':'#ffda62',.517,.953,.412,.119,.123,has('lens')?.019:.108);
   }
   if(has('bow')){line(arm,'#8b5327',[.481,.281,.411,.012],[.712,.765,.446,.031],[.481,1.264,.411,.012]);line(arm,cream,[.481,.281,.411,.005],[.481,1.264,.411,.005])}
   if(has('flute')||has('lute')){
    line(arm,'#dca048',[-.375,.621,.413,.042],[.55,1.069,.411,.043]);
    if(has('lute')){at(arm,'#a45931',-.192,.704,.416,.179,.192,.079);at(arm,dark,-.162,.731,.491,.061)}
    else for(let j=0;j<6;j++)at(arm,dark,j*.085,.802+j*.041,.454,.012);
   }
   if(has('fan'))for(let j=0;j<9;j++)plume(wing,j%2?gold:cloth,.482,.929,.134,.377*Math.sin(j*.235-.94),.377*Math.cos(j*.235-.94),0,.044);
   if(has('fish')){at(arm,'#ff7423',.451,.729,.43,.178,.099,.065);plume(arm,cream,.571,.729,.43,.141,.095,0,.034)}
  }
 }else
 if(mage||royal){
  const skinTone=mage?fur:'#b86a48',eye=mage?1.39:1.83;
  if(mage){
   form(head,fur,[[0,1.08,0,.04],[0,1.13,0,.33,.26],[0,1.24,0,.46,.36],[0,1.4,0,.43,.38],[0,1.61,0,.34,.3],[0,1.7,0,0]]);
   form(head,'#ffdcad',[[0,1.58,0,.27],[0,1.6,0,.68],[0,1.66,0,.79]],.034,72);
   form(head,'#d64449',[[0,1.65,0,.79],[0,1.71,0,.8],[-.03,1.84,0,.65],[-.1,2.09,0,.43],[-.14,2.21,0,.28],[-.15,2.26,0,.12],[-.15,2.27,0,0]]);
   for(let i=0;i<13;i++){const a=i*2.4,r=i%2?.532:.69;jewel(head,ivory,r*Math.sin(a)-(i%2?.077:.02),i%2?1.977:1.79,r*Math.cos(a),.084,.047,.081)}
   line(tail,fur,[0,.25,-.19,.09],[-.54,.24,-.38,.125],[-.76,.54,-.31,.14],[-.66,.74,-.28,.11],[-.56,.72,-.26,.015]);
   jewel(root,fur,0,.49,0,.36,.49,.32);
   form(skirt,purple,[[0,.13,0,.67,.51],[0,.24,0,.57,.46],[0,.81,0,.41,.35],[0,1.05,0,.32,.26],[0,1.13,0,.24]],.045,60,.9);
   trim(skirt,gold,.15,.66,.51,.019,.045);trim(root,gold,.94,.382,.336,.02);
   jewel(root,gold,0,.94,.36,.108,.111,.044);
   for(let i=0;i<17;i++)jewel(skirt,gold,.56*Math.sin(i*.37),.32+.05*Math.sin(i*4),.46*Math.cos(i*.37),.022);
  }else{
   form(head,skinTone,[[0,1.61,.053,.045],[0,1.68,.02,.144,.15],[0,1.79,0,.205,.19],[0,1.94,0,.204,.19],[0,2.05,0,.12],[0,2.08,0,0]]);
   for(let i=0;i<36;i++){const a=i*2.4,r=.18+.045*Math.sin(i);jewel(hair,i%3?'#361e22':'#522c27',r*Math.sin(a),1.96+.12*Math.cos(i*.8)+.075*Math.cos(a),r*Math.cos(a)-.09,.084,.114,.08)}
   for(let i=-4;i<=4;i++)line(head,gold,[i*.041,1.977,.183-Math.abs(i)*.014,.023],[i*.045,2.13-Math.abs(i)*.026,.184-Math.abs(i)*.014,.003]);
   jewel(head,'#e265cb',0,2.026,.204,.026,.042,.018);
   form(root,'#7c346c',[[0,.9,0,.24],[0,1.11,0,.136],[0,1.36,0,.231,.185],[0,1.45,0,.19,.13],[0,1.48,0,.077]]);
   line(root,skinTone,[0,1.43,0,.09],[0,1.66,0,.079]);
   for(let i=0;i<4;i++){
    const y=.105+i*.172,r=.795-i*.079;
    form(skirt,['#d699da','#b778cd','#904c9b','#602657'][i],[[0,y,0,r,r*.84],[0,y+.064,0,r*.96,r*.8],[0,(1.12+y)/2,0,r*.64,r*.59],[0,1.12,0,.15]],.072,72,.95);
    trim(skirt,gold,y+.012,r,r*.84,.012,.072);
   }
   trim(root,gold,1.1,.16,.16,.014);
   line(head,'#942641',[-.053,1.716,.184,.002],[0,1.702,.192,.014],[.053,1.716,.184,.002]);
   jewel(head,skinTone,0,1.768,.191,.024,.032,.026);
  }
  for(const {s,arm,leg} of limbs){
   const x=s*(mage?.172:.082),z=mage?.346:.174,r=mage?.081:.032;
   jewel(head,ivory,x,eye,z,r*1.27,r*1.06,r*.55);jewel(head,ink,x,eye,z+r*.39,r,r,r*.5);
   jewel(head,'#ffffff',x-r*.26,eye+r*.32,z+r*.87,r*.23);
   line(head,ink,[x-r,eye+r,z,.002],[x,eye+r*1.36,z+.01,r*.155],[x+r,eye+r,z,.002]);
   if(mage){
    jewel(head,ivory,s*.077,1.285,.368,.096,.069,.042);
    jewel(head,'#c87475',0,1.32,.412,.037,.026,.022);
    line(arm,purple,[s*.28,.88,0,.151],[s*.45,.65,.1,.134],[s*.49,.75,.326,.107]);
    jewel(arm,fur,s*.49,.75,.352,.093);
    if(s===1){
     line(arm,'#955433',[.47,.06,.4,.036],[.49,.81,.39,.046],[.58,1.25,.4,.034],[.72,1.39,.4,.04],[.62,1.54,.4,.043],[.49,1.41,.4,.036],[.58,1.3,.4,.01]);
     jewel(arm,'#ffdc55',.604,1.418,.405,.091);
    }
   }else{
    jewel(head,gold,s*.201,1.725,0,.023,.061,.026);
    line(arm,skinTone,[s*.21,1.41,0,.063],[s*.394,1.17,.026,.053],[s*.56,1.09,.18,.032],[s*.612,1.055,.213,.038],[s*.664,1.057,.228,.004]);
    jewel(arm,'#d089cb',s*.244,1.405,0,.116,.107,.115);
    line(root,gold,[s*.165,1.399,.124,.012],[s*.064,1.301,.172,.009],[0,1.112,.158,.011]);
    line(hair,'#452425',[s*.167,1.956,-.052,.047],[s*.248,1.825,-.03,.035],[s*.233,1.666,-.037,.027],[s*.273,1.609,.006,.002]);
   }
   jewel(leg,skinTone,s*.156,.08,.137,.112,.08,.148);
  }
 }else{
  const hide=wyrm?jade:black,accent=wyrm?ivory:'#ba4972';
  if(wyrm){
   line(root,jade,[0,.63,-.63,.15],[0,.68,-.27,.32],[0,.702,.185,.33],[0,.92,.41,.25],[0,1.35,.477,.146],[0,1.5,.54,.17]);
   line(tail,jade,[0,.64,-.48,.183],[.22,.32,-.96,.127],[.69,.246,-1.04,.094],[.84,.49,-.82,.053],[.71,.59,-.68,.002]);
   for(let i=0;i<9;i++)jewel(root,'#d8cb85',0,.66+i*.086,.506+i*.018,.179-i*.009,.091,.093);
   form(head,jade,[[0,1.39,.637,.095,.28],[0,1.46,.686,.168,.39],[0,1.54,.66,.218,.399],[0,1.627,.536,.229,.24],[0,1.711,.496,.126,.13],[0,1.74,.5,0]]);
   line(head,ink,[-.117,1.476,.92,.009],[0,1.477,1.071,.012],[.117,1.476,.92,.009]);
   for(let i=0;i<8;i++)line(root,'#539f67',[0,1.41-i*.091,.36-i*.083,.084],[0,1.59-i*.085,.13-i*.085,.001]);
  }else{
   form(root,black,[[0,.19,0,.43,.32],[0,.85,0,.221],[0,1.12,0,.19],[0,1.45,0,.406,.245],[0,1.56,0,.14],[0,1.7,0,.11]],.115,48);
   form(head,'#643751',[[0,1.53,.097,.022],[0,1.68,0,.169,.196],[0,1.818,0,.208,.209],[0,1.976,-.04,.149],[0,2,-.04,0]]);
   for(let i=-4;i<=4;i++)line(head,ivory,[i*.025,1.704,.207-Math.abs(i)*.009,.014],[i*.022,1.644+.009*Math.cos(i*3),.21-Math.abs(i)*.01,.001]);
   for(let i=0;i<6;i++)line(root,i%2?'#71314a':ruby,[-.27+i*.018,1.46-i*.083,.135,.018],[0,1.346-i*.08,.263-i*.009,.032],[.27-i*.018,1.46-i*.083,.135,.018]);
  }
  for(const {s,leg,arm,wing} of limbs){
   const y=wyrm?1.604:1.805,z=wyrm?.746:.199;
   line(head,wyrm?gold:'#ff223c',[s*.033,y-.023,z,.008],[s*.102,y,z-.014,.035],[s*.175,y+.044,z-.05,.002]);
   line(head,hide,[s*.014,y+.012,z+.009,.021],[s*.122,y+.066,z-.029,.046],[s*.259,y+.105,z-.154,.004]);
   line(head,wyrm?'#eccc85':'#61284d',[s*.141,y+.031,z-.241,.093],[s*.326,y+.145,z-.37,.077],[s*.396,y+.297,z-.421,.043],[s*.331,y+.405,z-.296,.002]);
   if(wyrm){
    const rib=(u:number,v:number)=>{
     const x=.17+u*1.04,top=2.09-.79*u,base=.85+.22*Math.sin(u*Math.PI);
     return new V(s*(x+.09*(1-v)*u),base+(top-base)*v,-.18-.33*u-.065*Math.sin(v*Math.PI));
    };
    for(let j=0;j<=4;j++){
     if(j<4)surface(wing,j%2?'#328e64':'#57ae70',8,9,(u,v)=>{
      const p=rib((j+u)/4,v);p.y+=.12*Math.sin(u*Math.PI)*(1-v);return p;
     });
     const a=j/4,top=rib(a,1),base=rib(a,0);
     line(wing,'#165941',[s*.17,.82,-.18,.045],[top.x,top.y,top.z,.028],[base.x,base.y,base.z,.005]);
    }
    line(arm,hide,[s*.2,.722,.3,.129],[s*.329,.391,.229,.094],[s*.336,.1,.526,.066]);
   }else{
    line(arm,hide,[s*.293,1.441,0,.139],[s*.53,1.051,-.046,.084],[s*.591,.747,.174,.093],[s*.615,.65,.212,.069]);
    for(let i=-1;i<=1;i++)line(arm,ivory,[s*(.608+i*.043),.684,.21,.024],[s*(.643+i*.06),.567,.26,.017],[s*(.606+i*.052),.53,.344,.002]);
    for(let i=0;i<5;i++)line(arm,'#70385c',[s*.345,1.459,-.075,.067],[s*(.48+i*.083),1.79-i*.083,-.21,.001]);
   }
   line(leg,hide,[s*.166,.704,-.31,.174],[s*.336,.417,-.259,.123],[s*.32,.241,-.447,.073],[s*.341,.09,-.297,.082]);
   for(const foot of wyrm?[arm,leg]:[leg])for(let i=-1;i<=1;i++){
    const z0=foot===arm?.526:-.297;
    line(foot,accent,[s*.34,.088,z0,.044],[s*.34+i*.067,.081,z0+.102,.033],[s*.34+i*.078,.018,z0+.173,.003]);
   }
  }
 }
 geo=new T.BufferGeometry();
 for(const [key,data,size] of [['position',pos,3],['color',colors,3],['uv',uv,2],['skinWeight',weights,4]] as const)geo.setAttribute(key,new T.Float32BufferAttribute(data,size));
 geo.setAttribute('skinIndex',new T.Uint16BufferAttribute(skin,4));geo.setIndex(indices);geo.computeVertexNormals();cache.set(id,geo);
 }
 const object=new T.Group(),mesh=new T.SkinnedMesh(geo.clone(),new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.64}));

 mesh.add(root);mesh.bind(new T.Skeleton(bones));if(demon)for(const {leg} of limbs)leg.position.z+=.3;mesh.castShadow=true;mesh.frustumCulled=false;object.add(mesh);
 let phase=0,fall=0;
 function move(t:number,dt:number,speed=0,jump=0,alive=true,look=0,stairs=false,win=false){
  const run=Math.min(1,speed/3);phase+=dt*(stairs?9:11);
  fall+=((alive?0:1)-fall)*Math.min(1,dt*6);
  root.rotation.x=-fall*1.45+run*.089;root.position.y=.018*Math.sin(t*2.5)+run*Math.abs(Math.sin(phase))*.072+fall*.22;
  head.rotation.set(.047*Math.sin(t*2)-jump*.07,look+.095*Math.sin(t*1.4),mage?.085:0);
  tail.rotation.y=.41*Math.sin(t*3);hair.rotation.x=.052*Math.sin(t*3)+run*.16;skirt.rotation.y=.083*Math.sin(phase)*run+(win?.15*Math.sin(t*4):0);
  if(design){
   if(swim||species==='moth')root.position.y+=.069*Math.sin(t*3.5);
   if(hop)root.position.y+=run*.185*Math.abs(Math.sin(phase));
   if(win)root.position.y+=.115*Math.abs(Math.sin(t*4));
   if(swim)root.rotation.y=.17*Math.sin(t*4);
   if(quad&&win)root.rotation.x-=.19*Math.abs(Math.sin(t*3));
   if(win&&species==='crane')root.rotation.y=t*2;
   if(!win&&species==='crane')root.rotation.y=0;
  }
  for(const {s,arm,leg,wing} of limbs){
   leg.rotation.x=s*Math.sin(phase)*run*.59+jump*.18;arm.rotation.x=-s*Math.sin(phase)*run*.44;
   if(hop)leg.rotation.x*=s;
   if(design&&!quad)arm.rotation.x*=.6;
   arm.rotation.z=s*(.04*Math.sin(t*2)+(win&&!wyrm&&!quad?(mage?1:1.59)+.17*Math.sin(t*5):0));
   if(design&&win)arm.rotation.z*=.56;
   if(quad)arm.rotation.z=0;
   if(design&&win&&detailsForPose)arm.rotation.z*=.24;
   wing.rotation.z=s*(.14+.31*run+(win?.26:0))*Math.sin(t*(win?6:3));
   if(flies||swim)wing.rotation.z=s*(.16+.24*run+(win?.31:0))*Math.sin(t*(swim?3:species==='moth'?10:6));
  }
 }
 return {object,move};
}
