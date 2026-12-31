import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Database, Gavel, Lock, Plus, Radio, Settings, Users } from 'lucide-react';
import { Brand, StatusBadge } from '../components/Brand.jsx';
import { isPlaceholderGuestName, useAuth } from '../context/AuthContext.jsx';
import { api, getAuthToken, getErrorMessage } from '../services/api.js';
import { CRORE, formatRupees } from '../utils/format.js';

export function RoomsLobbyPage() {
  const { user, ensureGuestSession, applyAuthenticatedSession, rememberRoom, switchTabPlayer, notify } = useAuth();
  const navigate = useNavigate();
  const { code: paramCode } = useParams();
  const [searchParams] = useSearchParams();

  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [joinCode, setJoinCode] = useState(paramCode || 'ARENA25');
  const [playerName, setPlayerName] = useState(() => (isPlaceholderGuestName(user?.name) ? '' : user?.name || ''));
  const [busy, setBusy] = useState(false);
  const [pendingJoinTarget, setPendingJoinTarget] = useState(null);
  const [promptName, setPromptName] = useState('');
  const joiningInviteRef = useRef(false);

  useEffect(() => {
    if (user?.name && !isPlaceholderGuestName(user.name)) {
      setPlayerName((prev) => prev || user.name);
      setNewRoom((prev) => (prev.hostName ? prev : { ...prev, hostName: user.name }));
    }
  }, [user?.name]);

  const [newRoom, setNewRoom] = useState({
    hostName: user?.name || '',
    name: 'IPL Mega Auction 2025',
    auctioneerMode: 'auto',
    isPublic: true,
    seedStandardTeams: true,
    seedSamplePlayers: true,
    initialPurseCr: 150,
    minSquad: 11,
    maxSquad: 25,
    maxOverseas: 8,
    trading: true,
    timerSeconds: 15
  });

  const loadRooms = async () => {
    try {
      const endpoint = getAuthToken() ? '/rooms' : '/rooms/public';
      const { data } = await api.get(endpoint);
      setRooms(data);
    } catch {
      try {
        const { data } = await api.get('/rooms/public');
        setRooms(data);
      } catch (err) {
        notify(getErrorMessage(err, 'Could not load rooms'), 'error');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRooms();
  }, [user?._id]);

  const hasNamedSession = Boolean(getAuthToken() && user && !isPlaceholderGuestName(user.name));

  // Auto-handle direct invite links (/join/:code?invite=... or /?code=...) without login
  // If the user already has a persisted named session, rejoin immediately as the exact same person;
  // otherwise ask for their name first instead of assigning a random Player-XXXX name.
  useEffect(() => {
    const inviteToken = searchParams.get('invite');
    const queryCode = searchParams.get('code');
    const effectiveCode = paramCode || queryCode;
    if (!effectiveCode && !inviteToken) return;
    if (joiningInviteRef.current) return;

    if (!hasNamedSession) {
      setPendingJoinTarget({
        code: effectiveCode ? effectiveCode.toUpperCase() : undefined,
        inviteToken: inviteToken || undefined
      });
      return;
    }

    (async () => {
      try {
        await ensureGuestSession({ name: user.name, role: 'spectator' });
        const { data } = await api.post('/rooms/join', {
          code: effectiveCode ? effectiveCode.toUpperCase() : undefined,
          inviteToken: inviteToken || undefined
        });
        rememberRoom(data._id, data.code);
        navigate(`/room/${data._id}`);
      } catch (err) {
        notify(getErrorMessage(err, 'Invalid room code or invitation link'), 'error');
      }
    })();
  }, [paramCode, searchParams, hasNamedSession, user?.name]);

  const enterRoomWithNameFallback = async ({ name, code, inviteToken }) => {
    if (getAuthToken() && user && !isPlaceholderGuestName(user.name)) {
      await ensureGuestSession({ name, role: 'spectator' });
      const { data } = await api.post('/rooms/join', {
        code: code ? code.toUpperCase() : undefined,
        inviteToken: inviteToken || undefined
      });
      rememberRoom(data._id, data.code);
      return data;
    }
    const { data } = await api.post('/rooms/enter', {
      name,
      code: code ? code.toUpperCase() : undefined,
      inviteToken: inviteToken || undefined
    });
    applyAuthenticatedSession(data.token, data.user, {
      roomId: data.room._id,
      roomCode: data.room.code
    });
    if (data.matchedExisting) {
      notify(`Welcome back, ${data.user.name}! Restored your existing room session.`);
    }
    return data.room;
  };

  const enterRoomByCode = async (e) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    const cleanName = playerName.trim();
    if (!cleanName || cleanName.length < 2) {
      notify('Please enter your name (at least 2 characters)', 'error');
      return;
    }
    setBusy(true);
    try {
      const joinedRoom = await enterRoomWithNameFallback({
        name: cleanName,
        code: joinCode.trim().toUpperCase()
      });
      navigate(`/room/${joinedRoom._id}`);
    } catch (err) {
      notify(getErrorMessage(err, 'Room code not found'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const enterPublicRoom = async (room) => {
    const candidateName = playerName.trim() || (!isPlaceholderGuestName(user?.name) ? user?.name : '');
    if (!candidateName || candidateName.length < 2) {
      setPendingJoinTarget({ code: room.code, roomName: room.name });
      return;
    }
    setBusy(true);
    try {
      const joinedRoom = await enterRoomWithNameFallback({
        name: candidateName,
        code: room.code
      });
      navigate(`/room/${joinedRoom._id}`);
    } catch (err) {
      notify(getErrorMessage(err, 'Could not enter room'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const submitPendingNameJoin = async (e) => {
    e.preventDefault();
    if (!pendingJoinTarget) return;
    const clean = promptName.trim();
    if (clean.length < 2) {
      notify('Please enter your name (at least 2 characters)', 'error');
      return;
    }
    setBusy(true);
    joiningInviteRef.current = true;
    try {
      const joinedRoom = await enterRoomWithNameFallback({
        name: clean,
        code: pendingJoinTarget.code,
        inviteToken: pendingJoinTarget.inviteToken
      });
      setPlayerName(clean);
      setPendingJoinTarget(null);
      navigate(`/room/${joinedRoom._id}`);
    } catch (err) {
      joiningInviteRef.current = false;
      notify(getErrorMessage(err, 'Could not join auction room'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    const cleanHost = (newRoom.hostName || playerName || '').trim();
    if (cleanHost.length < 2) {
      notify('Please enter your host name (at least 2 characters)', 'error');
      return;
    }
    setBusy(true);
    try {
      await ensureGuestSession({
        name: cleanHost,
        role: 'organizer'
      });
      const { data } = await api.post('/rooms', {
        name: newRoom.name,
        isPublic: newRoom.isPublic,
        seedStandardTeams: newRoom.seedStandardTeams,
        seedSamplePlayers: newRoom.seedSamplePlayers,
        rules: {
          auctioneerMode: newRoom.auctioneerMode,
          initialPurse: Number(newRoom.initialPurseCr) * CRORE,
          minSquad: Number(newRoom.minSquad),
          maxSquad: Number(newRoom.maxSquad),
          maxOverseas: Number(newRoom.maxOverseas),
          trading: Boolean(newRoom.trading),
          timerSeconds: Number(newRoom.timerSeconds)
        }
      });
      rememberRoom(data._id, data.code);
      notify(`Hosted "${data.name}" (Code: ${data.code})`);
      navigate(`/room/${data._id}`);
    } catch (err) {
      notify(getErrorMessage(err, 'Could not create room'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-slate-800/80 bg-[#0b1120]/90 backdrop-blur px-5 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-4">
        <Brand to="/" />
        <div className="flex flex-wrap items-center gap-2.5">
          {user && (
            <Link
              to="/players"
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-slate-500 inline-flex items-center gap-1.5"
            >
              <Database size={14} className="text-emerald-400" /> Master Player DB
            </Link>
          )}
          {user ? (
            <div className="flex items-center gap-2">
              <Link
                to="/profile"
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-slate-500 inline-flex items-center gap-1.5"
              >
                <Settings size={14} /> {user.name}
              </Link>
              <button
                type="button"
                onClick={() => {
                  switchTabPlayer();
                  setPlayerName('');
                }}
                title="Start a separate player identity in this tab without logging out other tabs"
                className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:text-white"
              >
                New Player (This Tab)
              </button>
            </div>
          ) : (
            <Link
              to="/auth"
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-300 hover:text-white"
            >
              Organizer Sign-in (Optional)
            </Link>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-5 sm:px-8 py-8 space-y-8">
        <div className="rounded-2xl border border-slate-800 bg-gradient-to-br from-[#111c33] to-[#0b1222] p-6 sm:p-8 grid lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-6 space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-300">
              <Gavel size={12} /> No Login Required · Instant Room Entry
            </div>
            <h1 className="font-display text-4xl sm:text-6xl font-extrabold leading-[0.9] text-white">
              JOIN BY ROOM CODE. <span className="text-emerald-400">PICK YOUR TEAM.</span>
            </h1>
            <p className="text-sm text-slate-300 max-w-xl">
              Enter any auction room code, claim an available IPL franchise right inside the room, and start bidding live—no registration needed.
            </p>
            <div className="pt-1 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/20 inline-flex items-center gap-1.5"
              >
                <Plus size={15} /> Host New Auction Room
              </button>
            </div>
          </div>

          <form
            onSubmit={enterRoomByCode}
            className="lg:col-span-6 rounded-2xl border border-slate-700/80 bg-[#090e1a]/90 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-400 inline-flex items-center gap-1.5">
                <Radio size={14} /> Instant Room Access
              </span>
              <span className="text-[11px] text-slate-400">Demo code: <strong className="text-white">ARENA25</strong></span>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-semibold text-slate-300 block">Auctioneer Mode</span>
              <div className="grid sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setNewRoom({ ...newRoom, auctioneerMode: 'auto' })}
                  className={`rounded-xl border p-3 text-left transition ${
                    newRoom.auctioneerMode === 'auto'
                      ? 'border-emerald-400 bg-emerald-500/15'
                      : 'border-slate-700 bg-slate-950 hover:border-slate-500'
                  }`}
                >
                  <div className="text-xs font-bold text-white">1. Automated Auctioneer</div>
                  <p className="mt-1 text-[11px] text-slate-300 leading-snug">
                    Randomly picks players set-by-set & runs auto-timer. Host can also pick 1 team & bid, and Start/Pause/Resume.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setNewRoom({ ...newRoom, auctioneerMode: 'manual' })}
                  className={`rounded-xl border p-3 text-left transition ${
                    newRoom.auctioneerMode === 'manual'
                      ? 'border-emerald-400 bg-emerald-500/15'
                      : 'border-slate-700 bg-slate-950 hover:border-slate-500'
                  }`}
                >
                  <div className="text-xs font-bold text-white">2. Manual Auctioneer</div>
                  <p className="mt-1 text-[11px] text-slate-300 leading-snug">
                    Host conducts the auction manually (chooses players, marks SOLD/UNSOLD) and does not pick a team.
                  </p>
                </button>
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Your Name <span className="text-emerald-400">*</span></span>
                <input
                  required
                  minLength={2}
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  placeholder="Enter your name (e.g. Virat)"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-400"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Room Code</span>
                <input
                  required
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="ARENA25"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm font-mono uppercase text-white outline-none focus:border-emerald-400"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-emerald-400 py-3 text-sm font-bold text-slate-950 hover:bg-emerald-300 transition inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {busy ? 'Entering Room…' : 'Enter Room & Pick Team'} <ArrowRight size={16} />
            </button>
          </form>
        </div>

        <section>
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-2xl font-bold text-white">Public Auction Rooms</h2>
            <span className="rounded-full border border-slate-700 px-3 py-1 text-xs text-slate-300">
              {rooms.length} room{rooms.length === 1 ? '' : 's'}
            </span>
          </div>

          {loading ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-10 text-center text-sm text-slate-400">
              Loading rooms…
            </div>
          ) : rooms.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-700 bg-slate-900/40 p-12 text-center">
              <p className="text-sm text-slate-300">No public rooms yet. Enter a private room code above or host a new room.</p>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {rooms.map((room) => (
                <button
                  key={room._id}
                  type="button"
                  disabled={busy}
                  onClick={() => enterPublicRoom(room)}
                  className="text-left group rounded-2xl border border-slate-800 bg-[#0f172a] p-5 hover:border-emerald-400/60 transition flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <StatusBadge status={room.status} />
                      <span className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 text-[11px] font-mono text-slate-300">
                        {!room.isPublic && <Lock size={11} className="text-amber-400" />}
                        {room.code}
                      </span>
                    </div>
                    <h3 className="mt-4 font-display text-2xl font-bold text-white group-hover:text-emerald-300 transition">
                      {room.name}
                    </h3>
                    <p className="mt-1 text-xs text-slate-400">
                      Purse {formatRupees(room.rules?.initialPurse)} · Squad {room.rules?.minSquad}-{room.rules?.maxSquad}
                    </p>
                  </div>
                  <div className="mt-5 pt-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
                    <span className="inline-flex items-center gap-1.5">
                      <Users size={14} /> Host: {room.organizer?.name || 'Organizer'}
                    </span>
                    <span className="h-7 w-7 rounded-full bg-emerald-400/10 text-emerald-300 grid place-items-center group-hover:bg-emerald-400 group-hover:text-slate-950 transition">
                      <ArrowUpRight size={14} />
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </main>

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4" onClick={() => setShowCreate(false)}>
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-slate-700 bg-[#0f172a] p-6 space-y-4 shadow-2xl"
          >
            <h3 className="font-display text-2xl font-bold text-white">Host New Auction Room</h3>
            <div className="space-y-2">
              <span className="text-xs font-semibold text-slate-300 block">Auctioneer Mode</span>
              <div className="grid sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setNewRoom({ ...newRoom, auctioneerMode: 'auto' })}
                  className={`rounded-xl border p-3 text-left transition ${
                    newRoom.auctioneerMode === 'auto'
                      ? 'border-emerald-400 bg-emerald-500/15'
                      : 'border-slate-700 bg-slate-950 hover:border-slate-500'
                  }`}
                >
                  <div className="text-xs font-bold text-white">1. Automated Auctioneer</div>
                  <p className="mt-1 text-[11px] text-slate-300 leading-snug">
                    Randomly picks players set-by-set & runs auto-timer. Host can also pick 1 team & bid, and Start/Pause/Resume.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setNewRoom({ ...newRoom, auctioneerMode: 'manual' })}
                  className={`rounded-xl border p-3 text-left transition ${
                    newRoom.auctioneerMode === 'manual'
                      ? 'border-emerald-400 bg-emerald-500/15'
                      : 'border-slate-700 bg-slate-950 hover:border-slate-500'
                  }`}
                >
                  <div className="text-xs font-bold text-white">2. Manual Auctioneer</div>
                  <p className="mt-1 text-[11px] text-slate-300 leading-snug">
                    Host conducts the auction manually (chooses players, marks SOLD/UNSOLD) and does not pick a team.
                  </p>
                </button>
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Room Name</span>
                <input
                  required
                  minLength={3}
                  value={newRoom.name}
                  onChange={(e) => setNewRoom({ ...newRoom, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Your Host Name <span className="text-emerald-400">*</span></span>
                <input
                  required
                  minLength={2}
                  value={newRoom.hostName}
                  onChange={(e) => setNewRoom({ ...newRoom, hostName: e.target.value })}
                  placeholder="Enter your name"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Purse (Cr)</span>
                <input type="number" min={20} max={500} value={newRoom.initialPurseCr} onChange={(e) => setNewRoom({ ...newRoom, initialPurseCr: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Min Squad</span>
                <input type="number" min={11} max={25} value={newRoom.minSquad} onChange={(e) => setNewRoom({ ...newRoom, minSquad: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Max Squad</span>
                <input type="number" min={11} max={30} value={newRoom.maxSquad} onChange={(e) => setNewRoom({ ...newRoom, maxSquad: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Max OS</span>
                <input type="number" min={0} max={15} value={newRoom.maxOverseas} onChange={(e) => setNewRoom({ ...newRoom, maxOverseas: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
              </label>
            </div>
            <div className="space-y-2 text-xs text-slate-300">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={newRoom.seedStandardTeams} onChange={(e) => setNewRoom({ ...newRoom, seedStandardTeams: e.target.checked })} />
                Pre-create 10 IPL Franchises (available for players to pick)
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={newRoom.seedSamplePlayers} onChange={(e) => setNewRoom({ ...newRoom, seedSamplePlayers: e.target.checked })} />
                Pre-load Master Player Pool into this room
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={newRoom.isPublic} onChange={(e) => setNewRoom({ ...newRoom, isPublic: e.target.checked })} />
                Public Room (visible in lobby)
              </label>
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button type="button" onClick={() => setShowCreate(false)} className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-300">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="rounded-lg bg-emerald-400 px-5 py-2 text-xs font-bold text-slate-950">
                {busy ? 'Creating…' : 'Create & Enter Room'}
              </button>
            </div>
          </form>
        </div>
      )}

      {pendingJoinTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm">
          <form
            onSubmit={submitPendingNameJoin}
            className="w-full max-w-md rounded-2xl border border-emerald-500/40 bg-[#0f172a] p-6 space-y-4 shadow-2xl"
          >
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">Player Identity</p>
              <h3 className="font-display text-2xl font-bold text-white mt-0.5">Enter Your Name to Join</h3>
              <p className="text-xs text-slate-400 mt-1">
                If you disconnected or refreshed, enter the same name you used before to restore your Organizer or Team seat.
              </p>
            </div>

            <label className="block space-y-1">
              <span className="text-xs text-slate-300">Your Name <span className="text-emerald-400">*</span></span>
              <input
                autoFocus
                required
                minLength={2}
                maxLength={60}
                value={promptName}
                onChange={(e) => setPromptName(e.target.value)}
                placeholder="e.g. Rohit / Rahul"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-400"
              />
            </label>

            <div className="flex justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPendingJoinTarget(null)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-emerald-400 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-300 disabled:opacity-50"
              >
                {busy ? 'Joining…' : 'Join Auction Room'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
