import {accountServerConfigured, serverRequest} from '../utils/accountApi';
import {createId} from '../utils/createId';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Coins, Dices, Trophy, X } from 'lucide-react';
import confetti from 'canvas-confetti';
import DuelAvatar, { type DuelPlayer } from './DuelAvatar';
import DuelChat from './DuelChat';
import DuelPlayingCard, { DuelCardBack } from './DuelPlayingCard';
import DiceSpotlight, { DICE_ROLL_MS } from './DiceSpotlight';
import { useAuth } from '../contexts/AuthContext';
import { playMessageSound, playWinSound } from '../utils/sound';

export type ArenaGame = 'higher_card' | 'dice_roll';
export type ArenaOutcome = 'player' | 'guest' | 'draw';
type Phase = 'waiting' | 'lobby' | 'countdown' | 'ready' | 'player' | 'handoff' | 'guest' | 'reveal' | 'result';

interface GamePanelProps {
  initialGame: ArenaGame;
  onClose: () => void;
  friendOpponent?: DuelPlayer | null;
  fixedEntry?: number;
  tableCode?: string;
  tournamentTitle?: string;
  onTournamentResult?: (outcome: ArenaOutcome, first: number, second: number) => void;
}

const GAMES = {
  higher_card: { name: 'Higher Card Duel', label: 'Higher Card', rule: 'Pick one face-down card. Highest to lowest: A, K, Q, J, 10, 9, 8, 7, 6, 5, 4, 3, 2. Suits have equal value.', icon: '🂠' },
  dice_roll: { name: 'Dice Arena', label: 'Dice Roll', rule: 'Each player rolls two dice. The higher total wins.', icon: '🎲' },
} as const;
const ENTRY_OPTIONS = [0, 10, 20, 50];
const HAND_SIZE = 13;

function dealCards() {
  const deck = Array.from({ length: 52 }, (_, index) => index);
  for (let index = 0; index < HAND_SIZE * 2; index += 1) {
    const next = index + Math.floor(Math.random() * (deck.length - index));
    [deck[index], deck[next]] = [deck[next], deck[index]];
  }
  return deck.slice(0, HAND_SIZE * 2);
}

function rollDice() {
  return Array.from({ length: 2 }, () => 1 + Math.floor(Math.random() * 6));
}

function score(game: ArenaGame, choice: number[]) {
  return game === 'higher_card' ? (choice[0] % 13) + 2 : choice.reduce((total, value) => total + value, 0);
}

export default function GamePanel({ initialGame, onClose, friendOpponent, fixedEntry, tableCode, tournamentTitle, onTournamentResult }: GamePanelProps) {
  const { user, addCoins } = useAuth();
  const [game, setGame] = useState(initialGame);
  const [phase, setPhase] = useState<Phase>('lobby');
  const [count, setCount] = useState(3);
  const [entry, setEntry] = useState(fixedEntry ?? 0);
  const [entryLocked, setEntryLocked] = useState(fixedEntry !== undefined);
  const [guestSeat, setGuestSeat] = useState(2);
  const [matched,setMatched] = useState('');
  const ticket = useRef('');
  const paired = Boolean(tableCode || entry);
  useEffect(()=>()=> {
    const id=ticket.current;
    ticket.current='';
    if(id) void serverRequest('duels/'+id,undefined,undefined,'DELETE').catch(()=>{});
  },[]);
  const [cards, setCards] = useState<number[]>([]);
  const [first, setFirst] = useState<number[]>([]);
  const [second, setSecond] = useState<number[]>([]);
  const [reward, setReward] = useState(0);
  const [error, setError] = useState('');
  const settled = useRef(false);
  const nextReaction = useRef(0);
  const [reaction, setReaction] = useState<{ id: number; emoji: string; sender: DuelPlayer }>();
  const description = GAMES[game];
  const guest = matched || (guestSeat === 2 && friendOpponent?.name) || (paired ? "Opponent" : "Guest");
  const player = { name: user.displayName, photoUrl: user.photoUrl };
  const opponent = { name: guest, photoUrl: guestSeat === 2 ? friendOpponent?.photoUrl : undefined };
  const firstScore = first.length ? score(game, first) : 0;
  const secondScore = second.length ? score(game, second) : 0;
  const outcome = firstScore === secondScore ? 'draw' : firstScore > secondScore ? 'player' : 'guest';

  function start() {
    if (entry > user.coins) {
      setPhase('lobby');
      setError('You don’t have enough coins for this round.');
      return;
    }
    setMatched('');
    setError('');
    setCount(3);
    setFirst([]);
    setSecond([]);
    setReward(0);
    setCards(game === 'higher_card' ? (accountServerConfigured ? Array.from({length:26},(_,i)=>i) : dealCards()) : []);
    settled.current = false;
    playMessageSound();
    setPhase('countdown');
  }

  const reveal = useCallback(async (playerChoice: number[], guestChoice: number[]) => {
    if (settled.current) return;
    settled.current=true;
    if(accountServerConfigured){
      const id=createId();
      ticket.current=id;
      setPhase('waiting');
      try{
        while(ticket.current===id){
          const result=await serverRequest<{waiting?:boolean; first:number[];second:number[];delta:number;opponent:string}>('duels',{
            requestId:id,game,entry,code:tableCode||'',choice:playerChoice[0]??0,
            guestChoice:paired?undefined:(guestChoice[0]??0)%13
          });
          if(ticket.current!==id)return;
          if(result.waiting){
            await new Promise(resolve=>window.setTimeout(resolve,1800));
            continue;
          }
          ticket.current='';
          setMatched(result.opponent);
          setReward(result.delta===0?entry:entry*2);
          if(result.delta)addCoins(result.delta,description.name,result.delta>0?'game_win':'game_bet');
          setFirst(result.first);setSecond(result.second);
          setPhase('reveal');
          return;
        }
      }catch(err){
        if(ticket.current!==id)return;
        ticket.current='';
        void serverRequest('duels/'+id,undefined,undefined,'DELETE').catch(()=>{});
        setError(err instanceof Error?err.message:'Check your game history.');
        setPhase('lobby');
      }
      return;
    }
    setFirst(playerChoice);setSecond(guestChoice);setPhase('reveal');
  }, [addCoins,description,entry,game,paired,tableCode]);

  useEffect(() => {
    if (phase === 'countdown') {
      const timer = window.setTimeout(() => {
        if (count > 1) setCount(count - 1);
        else setPhase('ready');
      }, 1000);
      return () => window.clearTimeout(timer);
    }
    if (phase === 'ready' || phase === 'reveal') {
      const delay = phase === 'ready' ? 750 : game === 'dice_roll' ? DICE_ROLL_MS : 1200;
      const timer = window.setTimeout(() => {
        if (phase === 'ready') {
          if (game === 'dice_roll') accountServerConfigured ? reveal([],[]) : reveal(rollDice(), rollDice());
          else setPhase('player');
          return;
        }
        setPhase('result');
        if (outcome === 'player') {
          playWinSound();
          if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) confetti({ particleCount: 65, spread: 60 });
        }
      }, delay);
      return () => window.clearTimeout(timer);
    }
  }, [count, game, outcome, phase, reveal]);

  function lockChoice(card: number) {
    if (phase !== 'player' && phase !== 'guest') return;
    const choice = [card];
    if (paired) { void reveal(choice,[]); return; }
    if (phase === 'player') {
      setFirst(choice);
      setPhase('handoff');
    } else {
      reveal(first, choice);
    }
  }

  const title = tournamentTitle || description.name;
  const reusable = phase === 'lobby' || phase === 'result';

  function configureNextRound(newOpponent: boolean) {
    if (newOpponent) {
      setGuestSeat((seat) => seat + 1);

    }
    setReaction(undefined);
    setEntry(fixedEntry??0);
    setEntryLocked(fixedEntry!==undefined);
    setError('');
    setPhase('lobby');
  }

  function handleClose() {
    if (tournamentTitle && phase === 'result' && outcome !== 'draw') {
      onTournamentResult?.(outcome, firstScore, secondScore);
    }
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-[#050310]/85 p-3 backdrop-blur-md sm:p-5">
      <section role="dialog" aria-modal="true" aria-label={title} className={`w-full overflow-hidden rounded-3xl border text-white ${game === 'higher_card' ? 'max-w-5xl border-emerald-200/25 bg-[#091916] shadow-[0_0_75px_#20b98135]' : 'max-w-xl border-violet-300/25 bg-[#120d25] shadow-[0_0_75px_#713cdd55]'}`}>
        <header className={`flex items-center justify-between gap-3 border-b border-white/10 bg-gradient-to-r p-5 ${game === 'higher_card' ? 'from-[#0c3327] via-[#123d31] to-[#091916]' : 'from-indigo-950 via-violet-950 to-fuchsia-950'}`}>
          <div>
            <p className="flex items-center gap-1.5 text-xs font-semibold text-violet-200"><Dices size={15} aria-hidden="true" /> Local two-player arena</p>
            <h2 className={`mt-1 ${game === 'higher_card' ? 'duel-display-font text-3xl font-black text-[#fff3cd] sm:text-4xl' : 'text-xl font-black sm:text-2xl'}`}>{title}</h2>
          </div>
          <button type="button" onClick={handleClose} disabled={phase === 'reveal'} aria-label="Close arena" className="rounded-lg p-2 text-violet-200 hover:bg-white/10 disabled:opacity-40"><X size={20} /></button>
        </header>
        {!tournamentTitle && (
          <nav aria-label="Arena games" className="grid grid-cols-2 gap-2 border-b border-white/10 p-3">
            {(Object.keys(GAMES) as ArenaGame[]).map((id) => (
              <button type="button" key={id} aria-pressed={game === id} disabled={!reusable||Boolean(tableCode)}
                onClick={() => { setGame(id); setError(''); setPhase('lobby'); }}
                className={`rounded-xl px-2 py-2 text-xs font-bold disabled:opacity-60 ${id === game ? 'bg-violet-600 text-white' : 'bg-white/5 text-violet-200'}`}>
                {GAMES[id].label}
              </button>
            ))}
          </nav>
        )}
        <div className={`grid items-start gap-4 p-4 sm:p-5 ${game === 'higher_card' ? 'lg:grid-cols-[minmax(0,1fr)_17rem]' : ''}`}>
          <div className="min-w-0 space-y-4">
            {game === 'higher_card' ? (
              <div className="duel-seats flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2 font-semibold text-emerald-50">
                  <DuelAvatar player={player} className="h-11 w-11 text-xs" /><span className="truncate">You</span>
                </span>
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-amber-200/45 bg-amber-100/10 font-serif text-sm font-bold text-amber-100">VS</span>
                <span className="flex min-w-0 items-center gap-2 font-semibold text-emerald-50">
                  <span className="truncate">{guest}</span><DuelAvatar player={opponent} className="h-11 w-11 text-xs" />
                </span>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3 text-sm font-semibold text-violet-100">
                <span>You</span><span className="rounded-full border border-fuchsia-300/25 px-3 py-1 text-xs text-fuchsia-200">VS</span><span>{guest}</span>
              </div>
            )}
            <div className={`grid min-h-52 gap-4 place-items-center rounded-2xl border p-4 text-center ${game === 'higher_card' ? 'duel-felt relative border-emerald-100/30' : 'border-violet-300/20 bg-[radial-gradient(ellipse_at_center,#342165,#120a25_75%)]'}`}>
              {game === 'higher_card' && reaction && (
                <div key={reaction.id} className="duel-reaction-popup" aria-hidden="true">
                  <DuelAvatar player={reaction.sender} className="h-8 w-8 text-[10px]" />
                  <span className="text-2xl">{reaction.emoji}</span>
                </div>
              )}
              {phase==='waiting' && <p role="status">{paired?'Waiting for the other player…':'Saving your round…'}</p>}
              {phase === 'lobby' && (
                <div className="space-y-3">
                  <div aria-hidden="true" className="text-5xl">{description.icon}</div>
                  <p className="text-sm text-violet-100">{description.rule}</p>
                  <p className="text-xs text-violet-200">{game === 'dice_roll' ? 'Watch each die land in the spotlight. Both totals appear after the last roll.' : paired?'Choose a card on your own device.':'Pass the device after each turn.'}</p>
                  {!tournamentTitle && <fieldset className="flex flex-wrap justify-center gap-2">
                    <legend className="mb-2 text-xs font-semibold text-violet-200">Coin entry per player</legend>
                    {(entryLocked ? [entry] : accountServerConfigured ? ENTRY_OPTIONS : [0]).map((amount) => <button type="button" key={amount} disabled={entryLocked} aria-pressed={entry === amount} onClick={() => setEntry(amount)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold ${entry === amount ? 'bg-amber-200 text-amber-950' : 'bg-white/10 text-white'}`}>{amount ? `Play with ${amount} coins` : 'Play free'}</button>)}
                    <p className="basis-full text-xs text-violet-100">
                      {entry ? `${entry} + ${entry} = ${entry + entry} coins to the winner` : 'No entry fee'}
                    </p>
                    <p className="basis-full text-xs text-violet-200">{paired?'Both players must start. Fees settle only when both choices are in.':'Free shared-device practice'}</p>
                  </fieldset>}
                </div>
              )}
              {(phase === 'countdown' || phase === 'ready') && (
                <div role="status" className="space-y-2">
                  <p className="text-sm font-semibold text-violet-200">{phase === 'countdown' ? 'Game starts in' : game === 'dice_roll' ? 'The dice roll one at a time' : 'Your turn is first'}</p>
                  <p key={phase === 'ready' ? 'ready' : count} className="text-5xl font-black text-amber-200 motion-safe:animate-fadeIn">{phase === 'ready' ? 'Ready!' : count}</p>
                </div>
              )}
              {(phase === 'player' || phase === 'guest') && (
                <div className="w-full space-y-3">
                  <h3 className="duel-display-font text-2xl font-bold text-amber-50">{phase === 'player' ? 'Your turn' : `${guest}’s turn`}</h3>
                  <p className="text-xs font-medium text-emerald-100">Pick 1 of 13 cards</p>
                  <div role="group" aria-label="Face-down cards" className="mx-auto grid max-w-lg grid-cols-5 justify-center gap-2 sm:grid-cols-7">
                    {cards.slice(phase === 'player' ? 0 : HAND_SIZE, phase === 'player' ? HAND_SIZE : HAND_SIZE * 2).map((card, index) => (
                      <button key={card} type="button" aria-label={`Pick card ${index + 1}`} onClick={() => lockChoice(card)}
                        className="duel-card-choice aspect-[5/7] w-full rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">
                        <DuelCardBack />
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {phase === 'handoff' && (
                <div className="space-y-3">
                  <p className="font-black text-emerald-200">Your choice is locked</p>
                  <p className="text-sm text-violet-100">Pass the device to {guest}.</p>
                  <button type="button" onClick={() => setPhase('guest')} className="rounded-xl bg-violet-200 px-4 py-2 text-sm font-bold text-violet-950">{guest} is ready</button>
                </div>
              )}
              {game === 'dice_roll' && (phase === 'reveal' || phase === 'result') && (
                <DiceSpotlight first={first} second={second} opponent={guest} rolling={phase === 'reveal'} />
              )}
              {game === 'higher_card' && (phase === 'reveal' || phase === 'result') && (
                <div className="w-full space-y-3">
                  <div className="mx-auto grid max-w-xs grid-cols-2 gap-4">
                    {[{ name: 'You', card: first[0] }, { name: guest, card: second[0] }].map(({ name, card }, index) => (
                      <div key={index} className="grid justify-items-center gap-2 rounded-xl border border-emerald-100/20 bg-black/20 p-3">
                        <p className="text-xs font-semibold text-emerald-50">{name}</p>
                        <DuelPlayingCard value={card} revealing={phase === 'reveal'} />
                      </div>
                    ))}
                  </div>
                  {phase === 'reveal' && <p role="status" className="text-sm font-bold text-emerald-100">Both choices locked. Revealing…</p>}
                </div>
              )}
              {phase === 'result' && <div className="w-full space-y-4 motion-safe:animate-fadeIn" role="status">
                <h3 className="flex items-center justify-center gap-2 text-lg font-black text-amber-200">
                  <Trophy size={18} aria-hidden="true" /> {outcome === 'draw' ? 'Draw' : outcome === 'player' ? 'You win!' : `${guest} wins!`}
                </h3>
                {reward > 0 && <p className="flex items-center justify-center gap-1.5 text-sm font-bold text-amber-200"><Coins size={15} aria-hidden="true" />{outcome === 'draw' ? `${reward} coins returned to each player` : outcome === 'guest' ? `${guest} takes ${reward} coins` : `+${reward} coins`}</p>}
              </div>}
            </div>
            {error && <p role="alert" className="text-sm text-rose-200">{error}</p>}
            {phase === 'result' && !tournamentTitle ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <button type="button" onClick={() => configureNextRound(false)}
                  className="rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-700 px-4 py-3 text-sm font-black text-white hover:brightness-110">
                  {tableCode?'Play again at this table':'Play again'}
                </button>
                <button type="button" onClick={() => tableCode ? handleClose() : configureNextRound(true)}
                  className="rounded-xl border border-violet-300/40 bg-violet-300/10 px-4 py-3 text-sm font-black text-violet-100 hover:bg-violet-300/20">
                  {tableCode?"Leave table":"New game"}
                </button>
              </div>
            ) : reusable && (
              <button type="button" onClick={phase === 'result' && outcome !== 'draw' ? handleClose : start}
                className="w-full rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-700 px-4 py-3 text-sm font-black text-white hover:brightness-110">
                {phase === 'lobby' ? (game === 'dice_roll' ? 'Play Dice' : 'Start round') : outcome === 'draw' ? 'Replay final' : 'Return to bracket'}
              </button>
            )}
          </div>
          {game === 'higher_card' && !paired && <DuelChat key={guestSeat} player={player} opponent={opponent}
            onReaction={(emoji, sender) => setReaction({ id: nextReaction.current++, emoji, sender })} />}
        </div>
      </section>
    </div>
  );
}
