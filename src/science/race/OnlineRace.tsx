import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Check, Copy, Users } from 'lucide-react';
import {
  doc, onSnapshot, runTransaction, serverTimestamp,
  type DocumentReference, type DocumentSnapshot,
} from 'firebase/firestore';
import { getOnlineAuth, getOnlineDb, isOnlineMultiplayerAvailable, signInOnlineGuest } from '../../lib/firebase';
import type { Island } from '../ascent';
import { SpaceBackdrop } from '../SpaceBackdrop';
import { isRaceState, newRace, resolveRace, type RaceAction, type RaceState, type Seat } from './raceEngine';
import './online-race.css';

type Props = {
  island: Island;
  reduced?: boolean;
  onLeave: () => void;
  renderMatch: (state: RaceState, seat: Seat, submit: (action: RaceAction) => Promise<void>, code: string) => ReactNode;
};
type Session = { ref: DocumentReference; uid: string; seat: Seat };
type Room = { state: RaceState; players: string[]; status: 'waiting' | 'playing' | 'finished' };

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const unavailable = 'Online races are unavailable here. You can still race on one device.';
class RoomError extends Error {}

function createCode() {
  const random = crypto.getRandomValues(new Uint8Array(8));
  return 'SA-' + Array.from(random, byte => alphabet[byte % alphabet.length]).join('');
}

function parseCode(raw: string) {
  const value = raw.trim().toUpperCase();
  const code = value.length === 8 ? 'SA-' + value : value;
  if (!/^SA-[A-HJ-NP-Z2-9]{8}$/.test(code)) throw new RoomError('Enter a Science Ascent code with eight letters or digits after SA-.');
  return code;
}

// Keep the standard game fields in sync with the versioned race state.
function gameFields(state: RaceState, players: string[]) {
  return {
    board: state.board, turn: players[state.turn], turnCount: state.turnCount,
    winner: state.winner === null ? '' : players[state.winner],
    activeEffects: { ascentV2: state }, updatedAt: serverTimestamp(),
  };
}

function readRoom(snap: DocumentSnapshot): Room {
  if (!snap.exists()) throw new RoomError('Room not found. Check the code with the host.');
  const invalid = new RoomError('This room is not compatible with this version of Science Ascent.');
  const deck = snap.get('deckKey');
  if (typeof deck !== 'string' || !deck.startsWith('ascent_') || snap.get('id') !== snap.id) throw invalid;
  const state: unknown = snap.get('activeEffects.ascentV2');
  if (!isRaceState(state) || deck !== 'ascent_' + state.island) throw invalid;
  const players = snap.get('players');
  const status = snap.get('status');
  const board = snap.get('board');
  if (!Array.isArray(players) || players.length !== (status === 'waiting' ? 1 : 2)
    || players.some(p => typeof p !== 'string' || !p || p.startsWith('bot_')) || players[0] === players[1]
    || !['waiting', 'playing', 'finished'].includes(status) || (status === 'finished') !== (state.winner !== null)
    || (status === 'waiting' && (state.turnCount !== 0 || state.turn !== 0))
    || !Array.isArray(board) || board.length !== 2 || board.some((n, i) => n !== state.board[i])
    || snap.get('turn') !== players[state.turn] || snap.get('turnCount') !== state.turnCount
    || snap.get('winner') !== (state.winner === null ? '' : players[state.winner])) throw invalid;
  return { state, status, players };
}

async function openRoom(island: Island, joinCode?: string): Promise<Session> {
  const code = joinCode === undefined ? createCode() : parseCode(joinCode);
  const auth = getOnlineAuth();
  const db = getOnlineDb();
  if (!auth || !db) throw new RoomError(unavailable);
  await auth.authStateReady();
  const { uid } = auth.currentUser ?? await signInOnlineGuest();
  const ref = doc(db, 'games', code);
  const initial = joinCode === undefined ? newRace(island, Math.floor(Math.random() * 3)) : null;
  const seat = await runTransaction<Seat>(db, async transaction => {
    const snap = await transaction.get(ref);
    if (initial) {
      if (snap.exists()) throw new RoomError('That room code is taken. Please create another.');
      transaction.set(ref, {
        id: code, deckKey: 'ascent_' + island, status: 'waiting', players: [uid],
        playerNames: { [uid]: 'Yellow' }, createdAt: serverTimestamp(), ...gameFields(initial, [uid]),
      });
      return 0;
    }
    const { players, status } = readRoom(snap);
    if (players[0] === uid) return 0;
    if (players[1] === uid) return 1;
    if (status !== 'waiting') throw new RoomError('This race is already full or has finished.');
    transaction.update(ref, {
      status: 'playing', players: [players[0], uid],
      playerNames: { [players[0]]: 'Yellow', [uid]: 'Red' }, updatedAt: serverTimestamp(),
    });
    return 1;
  });
  return { ref, uid, seat };
}

async function playTurn(session: Session, shown: RaceState, action: RaceAction) {
  const { ref, uid, seat } = session;
  const stale = new RoomError('The turn has changed. Check the board and try again.');
  await runTransaction(ref.firestore, async transaction => {
    const { state, status, players } = readRoom(await transaction.get(ref));
    if (status !== 'playing' || players[seat] !== uid || state.turn !== seat
      || state.turnCount !== shown.turnCount || state.island !== shown.island || state.variant !== shown.variant) throw stale;
    const next = resolveRace(state, action);
    if (next === state) throw stale;
    transaction.update(ref, {
      ...gameFields(next, players), status: next.winner === null ? 'playing' : 'finished',
    });
  });
}

export function OnlineRace({ island, reduced = false, onLeave, renderMatch }: Props) {
  const available = isOnlineMultiplayerAvailable();
  const [code, setCode] = useState('');
  const [session, setSession] = useState<Session | null>(null);
  const [match, setMatch] = useState<RaceState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [cached, setCached] = useState(false);
  const [copied, setCopied] = useState(false);
  const sending = useRef(false);

  useEffect(() => {
    const change = () => setOffline(!navigator.onLine);
    window.addEventListener('offline', change);
    window.addEventListener('online', change);
    return () => {
      window.removeEventListener('offline', change);
      window.removeEventListener('online', change);
    };
  }, []);

  useEffect(() => {
    if (!session) return;
    function fail(reason: unknown) {
      setError(reason instanceof RoomError ? reason.message : 'Connection lost. Rejoin using your race code.');
      setMatch(null);
      setSession(null);
      setCached(false);
    }
    return onSnapshot(session.ref, { includeMetadataChanges: true }, snap => {
      if (snap.metadata.hasPendingWrites) return;
      setCached(snap.metadata.fromCache);
      if (snap.metadata.fromCache) return;
      try {
        const { players, status, state } = readRoom(snap);
        if (players[session.seat] !== session.uid) throw new RoomError('Your seat is no longer available.');
        if (status !== 'waiting') setMatch(state);
      } catch (reason) { fail(reason); }
    }, fail);
  }, [session]);

  async function connect(join: boolean) {
    if (busy || offline || !available) return;
    setBusy(true);
    setError('');
    setCopied(false);
    try {
      const room = await openRoom(island, join ? code : undefined);
      setCode(room.ref.id);
      setSession(room);
    } catch (reason) {
      setError(reason instanceof RoomError ? reason.message : 'Could not connect. Check your connection and try again.');
    } finally { setBusy(false); }
  }

  async function closeRoom() {
    if (!session || busy || offline) return;
    setBusy(true);
    setError('');
    const { ref, uid } = session;
    try {
      await runTransaction(ref.firestore, async transaction => {
        const room = readRoom(await transaction.get(ref));
        if (room.players[0] !== uid || room.status !== 'waiting') throw new RoomError('This race has already started.');
        transaction.delete(ref);
      });
      onLeave();
    } catch {
      setError('Could not close this room. Check the connection and try again.');
    } finally { setBusy(false); }
  }

  async function copyCode() {
    setError('');
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      setError('Select the room code above and copy it manually.');
    }
  }

  if (session && match) {
    const submit = async (action: RaceAction) => {
      if (offline || cached || sending.current || getOnlineAuth()?.currentUser?.uid !== session.uid) {
        throw new RoomError('Wait for the race to reconnect before trying again.');
      }
      sending.current = true;
      try { await playTurn(session, match, action); }
      finally { sending.current = false; }
    };
    return <>
      {renderMatch(match, session.seat, submit, code)}
      {(offline || cached) && <p className="sa-race-reconnect" role="status">Race paused. Reconnecting…</p>}
    </>;
  }

  const disabled = busy || offline || !available;
  return <>
    <SpaceBackdrop palette={island} reduced={reduced} />
    <header className="sa-header">
      <button className="sa-icon" onClick={onLeave} aria-label="Back to islands"><ArrowLeft size={21} /></button>
      <span className="sa-label">Two devices</span>
    </header>
    <main className="sa-room">
      <Users size={35} aria-hidden="true" />
      {session ? <>
        <h1>{session.seat === 0 ? 'Waiting for Red' : 'Joining the race'}</h1>
        <p>{session.seat === 0 ? 'You’re Yellow. Share this code with Red on a second device.' : 'You’re Red. Yellow takes the first turn.'}</p>
        <div className="sa-room-code">
          <strong>{code}</strong>
          <button className="sa-btn" onClick={copyCode}>
            {copied ? <Check size={18} /> : <Copy size={18} />}{copied ? 'Copied' : 'Copy'}
          </button>
        </div>
        {session.seat === 0 && <button className="sa-hint" onClick={closeRoom} disabled={disabled}>Cancel room</button>}
      </> : <>
        <h1>Online race</h1>
        <p>Host a <strong>{island}</strong> race as Yellow or join a room as Red. The first to the summit wins.</p>
        {available ? <>
          <button className="sa-btn sa-primary" disabled={disabled} onClick={() => void connect(false)}>Create room</button>
          <form onSubmit={event => { event.preventDefault(); void connect(true); }}>
            <label htmlFor="sa-room-input">Room code</label>
            <div>
              <input id="sa-room-input" value={code} placeholder="SA-XXXXXXXX" autoComplete="off" spellCheck={false}
                maxLength={16} autoCapitalize="characters" disabled={busy}
                onChange={event => { setCode(event.target.value.toUpperCase()); setError(''); }} />
              <button className="sa-btn" disabled={disabled || !code.trim()}>Join race</button>
            </div>
          </form>
          <small>Creating or joining connects to Firebase and signs you in as a guest if needed. Only your counter colour appears in the race.</small>
        </> : <p>{unavailable}</p>}
      </>}
      {(offline || cached || busy) && <p role="status">{offline ? 'You’re offline. Reconnect to continue.' : cached ? 'Reconnecting…' : 'Please wait…'}</p>}
      {error && <p role="alert">{error}</p>}
    </main>
  </>;
}
