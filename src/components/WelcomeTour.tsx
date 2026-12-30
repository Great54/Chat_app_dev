import {useLayoutEffect, useRef, useState} from 'react'
import {ArrowLeft, ArrowRight} from 'lucide-react'
import type {TabType} from './TabBar'
import './welcomeTour.css'

type Step = [TabType,string,string,string]
const steps: Step[] = [
  ['rooms','','Your 2-minute tour','Hi, I’m Princess! Tap the glowing controls or Next to explore GenC Vibez with me. No coins spent, no rooms joined.'],
  ['rooms','[data-destination="rooms"]','Start in Rooms','Come here to meet people. Quick Join picks a room for you, or you can browse by interest.'],
  ['rooms','[data-guide="countries"]','Find a country room','Choose Countries for India, Indonesia, the Philippines or Pakistan. Use the search bar to find a room by name or tag.'],
  ['rooms','[title="Bookmark Room"]','Save a favorite','Tap the star on a room card. Find your saved rooms under Liked. Tap the star again to remove one.'],
  ['rooms','[aria-label="Peek Inside"]','Look inside first','Peek shows who’s in a room before you join. Choose Enter when you’re ready.'],
  ['rooms','[aria-label="Enter Room"]','Chat or post on the Board','After you enter, use Chat for live messages. Switch to Board for posts and comments. The back arrow returns you to Rooms.'],
  ['rooms','.app-header__action--notifications','Check notifications','The bell shows new activity. Check Friends for requests, tap Mark all read to clear the badge, or use Back to return.'],
  ['rooms','.app-header__action--messages','Send a private message','The envelope opens your inbox. Select a conversation to read and reply privately.'],
  ['rooms','.app-header__action--sound','Control sound effects','Tap the speaker to mute sounds. Tap again to bring them back.'],
  ['shop','[data-destination="shop"]','Visit the Shop','Your coin balance is at the top of the Curio Vault. Scroll down for daily spins, mystery boxes and your collection.'],
  ['shop','[aria-label="Spin the lucky wheel"]','Try the daily spin','Tap the wheel for a free chance to win coins. Check here to see when your next spin is available.'],
  ['shop','[aria-label^="View rewards for"]','Peek inside a chest','Swipe through the mystery boxes. View rewards shows the possible companions and items for each chest.'],
  ['shop','[aria-label^="Open "][aria-label$=" coins"]','Check the cost before opening','The button shows the coin cost. Opening a chest spends those coins and adds a random reward to your collection.'],
  ['gaming','[data-destination="gaming"]','Pick a game','Swipe through the game cards for Canyon GP, Higher Card and Dice. Read the rules and check the entry fee before playing.'],
  ['gaming','[data-guide="garage"]','Race in Canyon GP','Enter the garage, choose a car and try Play against bots for free. Collect blue bottles to refill nitro.'],
  ['gaming','[data-guide="host"]','Host a private match','Choose New Match, pick a game and set the entry fee. Share the invite with your friends.'],
  ['gaming','[data-guide="join"]','Join a friend','Choose Join with code and enter the code your friend sent you. Check the match details before joining.'],
  ['leaderboard','[data-guide="points"]','Climb the Leaderboard','Host-run tournaments award 30 points for first, 20 for second and 10 for third. Search the board by player name.'],
  ['leaderboard','[data-guide="spent"]','Compare coin spending','Coins Spent ranks players by the coins they’ve used. Switch back to Points Leaderboard for tournament results.'],
  ['profile','[data-destination="profile"]','Make your profile yours','Tap Profile to see your photo, cover and bio. View Profile shows how you appear to other members.'],
  ['profile','[data-guide="edit"]','Introduce yourself','Choose Edit Profile to update your display name and bio, then Save Changes. Use Change Photo to pick a new picture.'],
  ['profile','[aria-label="Profile companion"] button','Feature a companion','Manage collection opens your companions. Pick one to feature on your profile and pair it with an item you own.'],
  ['profile','[data-guide="posts"]','Find your posts','My Board Posts brings together posts you’ve made in rooms and on your profile.'],
  ['profile','[data-guide="friends"]','Build your crew','Open Friends & Crew to add a friend by username, review requests or search your friends.'],
  ['profile','[data-guide="blocked"]','Manage blocked accounts','Open Blocked to see who you’ve blocked and unblock someone if you choose.'],
  ['profile','[data-guide="charms"]','Meet your companions','Choose Companions to see who you’ve collected. New companions from chests appear here.'],
  ['profile','[data-guide="items"]','Explore your items','Open Items to browse the decorative rewards you own. You can equip them on your companions.'],
  ['profile','[data-guide="transactions"]','Track your coins','Coin History shows where you earned and spent coins. That’s the tour! Let’s head back to Rooms.'],
]

export default function WelcomeTour({onNavigate,onClose}:{onNavigate:(tab:TabType)=>void;onClose:()=>void}){
  const [index,setIndex]=useState(0)
  const dialog=useRef<HTMLDialogElement>(null)
  const focus=useRef<HTMLButtonElement>(null)
  const card=useRef<HTMLDivElement>(null)
  const [tab,selector,title,copy]=steps[index]
  const last=index===steps.length-1
  function dismiss(){
    dialog.current?.close()
    onClose()
  }
  function advance(i:number){
    if(i===steps.length){dismiss();return}
    onNavigate(steps[i][0])
    setIndex(i)
  }
  useLayoutEffect(()=>{
    const el=dialog.current!
    el.showModal()
    return ()=>el.close()
  },[])
  useLayoutEffect(()=>{
    const panel=card.current!,ring=focus.current!
    const target=selector?document.querySelector<HTMLElement>(selector):null
    // Preview read-only tabs only. Never trigger joins, spending, or account actions.
    if(target?.matches('[data-guide="points"],[data-guide="spent"],[data-guide="friends"],[data-guide="blocked"],[data-guide="transactions"],[data-guide="posts"],[data-guide="items"],[data-guide="charms"]'))target.click()
    panel.scrollTop=0
    panel.focus({preventScroll:true})
    if(target&&!target.closest('nav,.app-header')){
      target.scrollIntoView({block:'center',inline:'center',behavior:'instant'})
      // Leave space for the guide on short phone screens.
      if(target.getBoundingClientRect().top>130)window.scrollBy({top:innerHeight*.21,behavior:'instant'})
    }
    function position(){
      const r=target?.getBoundingClientRect()
      ring.hidden=!r||!r.width||r.bottom<0||r.top>innerHeight
      const w=innerWidth,h=innerHeight
      let top=(h-panel.offsetHeight)/2
      if(r&&!ring.hidden){
        Object.assign(ring.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'})
        const below=h-r.bottom>r.top
        const space=(below?h-r.bottom:r.top)-36
        panel.style.maxHeight=Math.max(100,space)+'px'
        top=below?r.bottom+18:r.top-panel.offsetHeight-18
        panel.style.left=Math.max(10,Math.min(w-panel.offsetWidth-10,r.left+r.width/2-panel.offsetWidth/2))+'px'
      }else{
        panel.style.maxHeight='90dvh'
        panel.style.left=(w-panel.offsetWidth)/2+'px'
      }
      panel.style.top=Math.max(8,top)+'px'
    }
    position()
    const resize=new ResizeObserver(position)
    if(target)resize.observe(target)
    resize.observe(panel)
    window.addEventListener('resize',position)
    window.addEventListener('scroll',position,true)
    const timer=window.setTimeout(position,400)
    return ()=>{resize.disconnect();clearTimeout(timer);window.removeEventListener('resize',position);window.removeEventListener('scroll',position,true)}
  },[index,selector])
  return <dialog ref={dialog} className="welcome-guide" aria-labelledby="guide-heading" onCancel={dismiss}>
    <button type="button" ref={focus} className="guide-focus" aria-label={'Continue tour · '+title} onClick={()=>advance(index+1)}/>
    <div className="guide-card" ref={card} tabIndex={-1}>
      <div className="guide-meta">
        <div><small>{index?tab:'Welcome'} · {index+1} of {steps.length}</small></div>
        <button onClick={dismiss}>Skip tour</button>
      </div>
      <div className="guide-track"><div style={{width:(index+1)/steps.length*100+'%'}}/></div>
      <div className="guide-scene">
        <div className="guide-speech" aria-live="polite"><h2 id="guide-heading">{title}</h2><p>{copy}</p></div>
        <div className="guide-princess">
          <img src="/shop/princess-portrait.png" alt="Princess, your tour guide"/>
          <strong>Princess</strong>
        </div>
      </div>
      <div className="guide-actions">
        {index>0&&<button onClick={()=>advance(index-1)}><ArrowLeft size={17}/>Back</button>}
        <button onClick={()=>advance(index+1)}>{!index?'Start tour':last?'Finish tour':'Next'} <ArrowRight size={17}/></button>
      </div>
    </div>
  </dialog>
}
