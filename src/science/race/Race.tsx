import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { ArrowLeft, ArrowRight, Bot, ChevronRight, Flag, Flame, Focus, Lightbulb, Map, Minus, Plus, RotateCcw,
  Shield, Snowflake, Trophy, Volume2, VolumeX, Wind, Zap } from 'lucide-react';
import { REWARD_POINTS } from '../../game/boardThemes';
import { soundEngine } from '../../lib/soundEngine';
import { triggerHapticImpact } from '../../native/mobileBridge';
import { SUMMIT, type Island } from '../ascent';
import type { Challenge } from './courses';
import { botAction, canArm, MAX_CHARGE, newRace, POWERS, puzzleAt, resolveRace, rival,
  type RaceAction, type RaceMove, type RaceState, type Seat, type Power } from './raceEngine';
import { OnlineRace } from './OnlineRace';
import { mountBoard, type BoardFrame } from './scene';
import './race.css';

export type RaceMode = 'pass' | 'bot' | 'online';
type Props = {
  island: Island; mode: RaceMode; muted: boolean; toggleMute: () => void; onLeave: () => void;
  reduced: boolean; grantPoints: (points: number, label: string) => void;
  snapshot: MutableRefObject<() => Record<string, unknown>>;
};
type MatchProps = Props & {
  state: RaceState; seat?: Seat; code?: string;
  submit: (action: RaceAction) => Promise<void>; restart?: () => void;
};
const TITLES = { physics: 'Sky Launcher', biology: 'Fern Hollow', chemistry: 'Crystal Lift', optics: 'Cloud Beacon' };
const PLAYER = ['Yellow', 'Red'];
const powers = ['gust', 'ice', 'shield'] as const;
const chemistryPowers = [...powers,'fire'] as const;
const icons = { gust: Wind, ice: Snowflake, shield: Shield, fire: Flame };
const choiceName = (q: Challenge, value: number) => q.choices?.[value] ?? `${value} ${q.unit}`;
function instrumentSetting(q:Challenge, value:number|null) {
  if (value===null) return .5;
  return q.preview?.[value] ?? (value-q.min!)/(q.max!-q.min!);
}

export default function Race(props: Props) {
  const { mode, island, snapshot } = props;
  const [match, setMatch] = useState(() => newRace(island));
  const [round, setRound] = useState(0);
  const submit = useCallback(async (action: RaceAction) => {
    setMatch(s => resolveRace(s, action));
  }, []);
  function restart() {
    setRound(r => r + 1);
    setMatch(newRace(island, (match.variant + 1) % 3));
  }
  useEffect(() => {
    if (mode === 'online') snapshot.current = () => ({ screen: 'science_race', mode, phase: 'room', island });
  }, [mode, island, snapshot]);
  return <div className="sa-root race-root" id="science-ascent">
    {mode === 'online' ?
      <OnlineRace island={island} onLeave={props.onLeave} renderMatch={(state, seat, send, code) =>
        <Match {...props} state={state} seat={seat} submit={send} code={code} />} /> :
      <Match key={round} {...props} state={match} submit={submit} restart={restart} />}
  </div>;
}

function Board({frame}: {frame: BoardFrame}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef(frame);
  live.current = frame;
  const [fallback, setFallback] = useState(false);
  const { state } = frame;
  useEffect(() => {
    const element = canvas.current!;
    let dispose: (() => void) | undefined;
    const start = requestAnimationFrame(() => {
      try { dispose = mountBoard(element, state.island, () => live.current); }
      catch { setFallback(true); }
    });
    return () => { cancelAnimationFrame(start); dispose?.(); };
  }, [state.island]);
  return fallback ? <div className="race-fallback">
    <p>3D unavailable · Compact course</p>
    {Array.from({length: SUMMIT+1}, (_, i) => SUMMIT-i).map(n =>
      <div key={n}>{n} · {n === SUMMIT ? 'Summit' : puzzleAt(state,0,n).title}
        {state.board.map((tier,i) => tier===n && <span key={i} className={'race-chip seat-'+i} />)}</div>)}
  </div> : <canvas className="race-canvas" ref={canvas}
    aria-label={`Floating 3D course. Yellow on tier ${state.board[0]}, Red on tier ${state.board[1]}. Drag the sky to rotate.`} />;
}

function Score({state,seat,mode,own}: {state:RaceState;seat:Seat;mode:RaceMode;own?:Seat}) {
  const active = state.turn===seat;
  return <div className={'race-score seat-'+seat} data-active={active}>
    <span className="race-avatar"><span className={'race-chip seat-'+seat}/>
      {state.burning[seat] && <Flame size={15} aria-label="On fire" />}</span>
    <div><strong>{mode==='bot' && seat===1 ? 'Bot' : PLAYER[seat]}{own===seat && ' · You'}</strong>
      <span className="race-charge" aria-label={state.energy[seat]+' energy'}>
        {Array.from({length:MAX_CHARGE},(_,i)=><i key={i} data-lit={i<state.energy[seat]} />)}
      </span>
    </div>
    <b>{state.board[seat]}<small>/{SUMMIT}</small></b>
    {state.frozen[seat] && <Snowflake size={16} aria-label="Frozen"/>}
    {state.shield[seat] && <Shield size={16} aria-label="Shielded"/>}
  </div>;
}

function feedback(state: RaceState, move: RaceMove) {
  const q = puzzleAt(state, move.actor, move.from[move.actor]);
  if (!move.correct) {
    return q.wrong?.[move.answer] ?? `${choiceName(q,move.answer)} was too ${move.answer < q.answer ? 'low' : 'high'}. ${q.hint}`;
  }
  return q.explanation;
}

function resultLine(move: RaceMove, state: RaceState) {
  if (move.thawed) return move.correct ? 'Correct · Ice melted' : 'Ice melted · Try again';
  if (!move.correct) return 'Missed · Stay put';
  if (move.blocked) return 'Climbed · Attack blocked';
  if (move.power === 'gust') return 'Climbed · Rival pushed back';
  if (move.power === 'ice') return 'Climbed · Rival frozen';
  if (move.power === 'shield') return 'Climbed · Shield up';
  if (state.burning[move.actor]) return 'On fire · Up two tiers';
  return 'Correct · Up one tier';
}

function Controls({ q, value, select }: { q: Challenge; value: number | null; select: (n: number) => void }) {
  if (q.choices) return <div role="group" aria-label={q.title} className="race-options">
    {q.choices.map((option,i) => <button type="button" key={option} aria-pressed={i===value}
      className="sa-btn" onClick={()=>select(i)}>{option}</button>)}
  </div>;
  const v = value ?? q.initial!;
  const step = q.step ?? 1;
  return <div className="race-setting">
    <button type="button" className="sa-btn" aria-label="Decrease setting" disabled={v<=q.min!}
      onClick={()=>select(v-step)}><Minus size={18}/></button>
    <input aria-label={q.title+' in '+q.unit} aria-valuetext={choiceName(q,v)} type="range"
      value={v} onChange={e=>select(e.target.valueAsNumber)} min={q.min} max={q.max} step={step}/>
    <button type="button" className="sa-btn" aria-label="Increase setting" disabled={v>=q.max!}
      onClick={()=>select(v+step)}><Plus size={18}/></button>
  </div>;
}

function Match({state, mode, seat, muted, toggleMute, onLeave, submit, restart, reduced, snapshot, grantPoints, code}: MatchProps) {
  const { island, turn, last, turnCount, winner } = state;
  const [reviewed, setReviewed] = useState(0);
  const [overview, setOverview] = useState(false);
  const [error, setError] = useState(false);
  const [hint, setHint] = useState(false);
  const [selection, setSelection] = useState<{value:number;at:number}>();
  const [armed, setArmed] = useState<{id:Power;at:number}>();
  const [waiting, setWaiting] = useState<number>();
  const [botMove, setBotMove] = useState<RaceAction | null>(null);
  const paid = useRef(turnCount);
  const origin = useRef(0);
  const lastHuman = useRef<RaceMove | null>(null);
  const panel = useRef<HTMLElement>(null);
  const won = winner!==null;
  const botTurn = mode==='bot' && turn===1 && !won;
  const otherDevice = mode==='online' && seat!==turn;
  const review = !!last && (turnCount > reviewed || won);
  const interactive = !won && !review && !otherDevice && !botTurn && waiting!==turnCount;
  const actor = review ? last.actor : turn;
  const tier = review ? last.from[actor] : state.board[actor];
  const q = puzzleAt(state,actor,tier);
  const chosen = selection?.at===turnCount ? selection.value : q.initial ?? null;
  const power = armed?.at===turnCount ? armed.id : null;
  const displayValue = review ? last.answer : chosen;
  const min = q.min ?? 0;
  const max = q.max ?? (q.choices!.length-1);
  const setting = instrumentSetting(q,displayValue);
  const label = mode==='bot' && actor===1 ? 'Bot' : PLAYER[actor];

  useEffect(()=>{
    if (!last || paid.current >= turnCount) return;
    paid.current=turnCount;
    if (mode==='bot' && last.actor===0) lastHuman.current=last;
    if (last.correct && (mode!=='bot'||last.actor===0) && (seat===undefined||last.actor===seat)) {
      grantPoints(won ? REWARD_POINTS.MATCH_WIN : REWARD_POINTS.CORRECT_ANSWER, won?'Summit':'Race');
    }
    soundEngine.play(won ? 'victory' : last.correct ? 'correct' : 'wrong');
    triggerHapticImpact(last.correct?'medium':'light');
    setHint(false);
    setError(false);
    setOverview(false);
  }, [last,turnCount,mode,seat,grantPoints,won]);

  useEffect(()=>{
    if (!botTurn) { setBotMove(null); return; }
    const action=botAction(state);
    const think=window.setTimeout(()=>setBotMove(action),reduced?260:1420);
    const play=window.setTimeout(()=>{void submit(action);},reduced?720:2600);
    return ()=>{clearTimeout(think);clearTimeout(play);};
  },[botTurn,state,reduced,submit]);

  useEffect(()=>{
    panel.current?.scrollTo(0,0);
    panel.current?.focus({preventScroll:true});
  },[turnCount,review]);

  useEffect(()=>{
    snapshot.current=()=>({
      screen:'science_race', mode, island, turn, turnCount, board:state.board, seat,
      phase:won?'finished':botTurn?'bot':review?'result':otherDevice?'watching':interactive?'playing':'sending',
      energy:state.energy, shield:state.shield, frozen:state.frozen, burning:state.burning, winner, variant:state.variant,
      tier, summit:SUMMIT, overview, power, last, hint:hint?q.hint:null,
      question:{title:q.title,prompt:q.prompt,evidence:q.evidence,choices:q.choices,value:displayValue,min,max,unit:q.unit},
    });
  });

  const select = (value:number) => {
    if (!interactive) return;
    setSelection({at:turnCount,value:Math.max(min,Math.min(max,value))});
  };
  const adjust = (fraction:number|null)=>{
    if (fraction===0) { origin.current=chosen??min; return; }
    select(fraction===null ? chosen===null||chosen>=max ? min : chosen+1 : Math.round(origin.current+fraction*(max-min)));
  };
  const send = async () => {
    if(!interactive || chosen===null) return;
    setWaiting(turnCount);
    setError(false);
    try { await submit({answer:chosen,power}); }
    catch { setWaiting(undefined); setError(true); }
  };
  const botAim = botTurn && botMove ? puzzleAt(state,1,state.board[1]) : null;
  const previousTurn = mode==='bot' && last?.actor===1 ? lastHuman.current : null;
  const boosted = !state.frozen[turn] && (state.burning[turn] || power==='fire');
  const frame:BoardFrame={state,overview,setting,reduced,showResult:review,interactive,adjust,select,boosted};
  if (botAim && botMove) {
    frame.showResult=false;
    frame.setting=instrumentSetting(botAim,botMove.answer);
  }
  return <>
    <header className="race-header">
      <button className="sa-icon" aria-label="Back to islands" onClick={onLeave}><ArrowLeft size={20}/></button>
      <div className="race-heading"><span className="sa-label">{mode==='pass'?'Pass & Play':mode==='bot'?'Vs bot':code}</span>
        <h1>{TITLES[island]}</h1></div>
      <div className="race-scores">
        <Score state={state} seat={0} mode={mode} own={seat}/>
        <Score state={state} seat={1} mode={mode} own={seat}/>
      </div>
      <button className="sa-icon" aria-label={muted?'Unmute sound':'Mute sound'} onClick={toggleMute}>
        {muted?<VolumeX size={19}/>:<Volume2 size={19}/>}
      </button>
    </header>
    <div className="race-layout">
      <div className="race-view">
        <Board frame={frame}/>
        <button type="button" className="race-view-toggle" aria-pressed={overview} onClick={()=>setOverview(v=>!v)}>
          {overview?<Focus size={16}/>:<Map size={16}/>}{overview?'Follow':'All tiers'}
        </button>
        <span className="race-orbit">{code ?? (interactive ? 'Drag island to adjust · Sky to rotate' : 'Drag sky to rotate')}</span>
      </div>
      <main ref={panel} tabIndex={-1} className="race-panel" aria-label="Science race">
        {review ? <>
          <div role="status" className="race-review">
            <span className={'race-kicker seat-'+last.actor}><span className={'race-chip seat-'+last.actor}/>{label} · {q.title}</span>
            <h2>{won?<><Trophy size={25}/>{label} wins!</>:resultLine(last,state)}</h2>
            {previousTurn ?
              <><p className="race-note">Bot chose {choiceName(q,last.answer)}.</p>
                <div className="race-kicker race-own-result seat-0">You · {resultLine(previousTurn,state)}</div>
                <p>{feedback(state,previousTurn)}</p></> :
              <p>{feedback(state,last)}</p>}
          </div>
          {won ? <>
            {restart && <button className="sa-btn sa-primary" onClick={restart}><RotateCcw size={17}/>Race again</button>}
            <button className="sa-btn" onClick={onLeave}>Back to islands</button>
          </> : botTurn ? <span className="race-bot"><Bot size={19}/>
              {botAim ? 'Bot sets '+botAim.title.toLowerCase()+'…':'Bot is planning…'}</span> :
            <button className="sa-btn sa-primary race-continue" onClick={()=>setReviewed(turnCount)}>
              {otherDevice?'Watch '+PLAYER[turn]:mode==='pass'?'Pass to '+PLAYER[turn]:'Your turn'}<ArrowRight size={18}/>
            </button>}
        </> : <>
          <div className="race-panel-top">
            <span className={'race-kicker seat-'+turn}><span className={'race-chip seat-'+turn}/>{PLAYER[turn]}{otherDevice?' is playing':'’s turn'}</span>
            <span className="race-round"><Flag size={13}/> {tier+1} of {SUMMIT}</span>
          </div>
          <h2>{q.title}</h2>
          <p className="race-evidence">{q.evidence}</p>
          <p className="race-prompt">{q.prompt}</p>
          {otherDevice ? <div className="race-bot">Waiting for {label} to finish this stage…</div> :
            <form onSubmit={event=>{event.preventDefault();void send();}}>
              <fieldset disabled={!interactive}>
                <Controls q={q} value={chosen} select={select}/>
                <div className="race-actions">
                  <button className="sa-btn sa-primary race-submit" disabled={chosen===null} type="submit">
                    {waiting===turnCount?'Sending…':q.action}{!q.choices && chosen!==null && ' · '+choiceName(q,chosen)}
                    <ChevronRight size={18}/>
                  </button>
                  <button className="sa-icon" type="button" aria-expanded={hint} aria-label="Hint" onClick={()=>setHint(v=>!v)}>
                    <Lightbulb size={19}/>
                  </button>
                </div>
                {hint && <p className="race-note">{q.hint}</p>}
                {error && <p role="alert" className="race-note">Move not sent. Check the room connection and try again.</p>}
                <div className="race-powers" data-chem={island==='chemistry'} role="group" aria-label="Arm a power for a correct answer">
                  {(island==='chemistry'?chemistryPowers:powers).map(id=>{
                    const Icon=icons[id];
                    return <button key={id} type="button" className="race-power" data-power={id} data-lit={id==='fire' && state.burning[turn]}
                      title={POWERS[id].detail} aria-pressed={power===id} disabled={!canArm(state,id)}
                      onClick={()=>setArmed(power===id?undefined:{id,at:turnCount})}>
                      <Icon size={16}/>{POWERS[id].name}<b>{POWERS[id].cost}<Zap size={11}/></b>
                    </button>;
                  })}
                </div>
                <p className="race-power-copy" aria-live="polite">{state.frozen[turn] ?
                  'Frozen this turn. Answer to thaw. A correct answer still earns energy.' :
                  power ? 'On success · '+POWERS[power].detail :
                  state.burning[turn] ? 'On fire! Each correct answer climbs two tiers.' :
                  state.energy[turn]===0 ? 'Earn 1 energy per correct answer to use powers.' :
                  `${state.energy[turn]} energy · Arm a power before you answer.`}</p>
              </fieldset>
            </form>}
        </>}
      </main>
    </div>
  </>;
}
