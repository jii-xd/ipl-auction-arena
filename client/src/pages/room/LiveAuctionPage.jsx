import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Activity, Clock3, FlagOff, Gavel, Pause, Play, Radio, RotateCcw, Users, Volume2, VolumeX, Zap } from 'lucide-react';
import { StatusBadge } from '../../components/Brand.jsx';
import { PlayerProfileModal } from '../../components/PlayerProfileModal.jsx';
import { TeamLogo } from '../../components/TeamLogo.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useRoom } from '../../context/RoomContext.jsx';
import { api, getErrorMessage } from '../../services/api.js';
import { formatRupees, formatTime, generateRequestId, initials, nextIncrement, nextNormalBid, titleCase } from '../../utils/format.js';
import { isSfxMuted, playBidSfx, setSfxMuted, unlockSfx } from '../../utils/sfx.js';

export function LiveAuctionPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { notify } = useAuth();
  const {
    room,
    franchises,
    players,
    unsoldPlayers,
    bids,
    myFranchise,
    isOrganizer,
    lastAnnouncement,
    clearAnnouncement,
    serverOffsetMs,
    submitBid,
    applyAuctionStateDelta,
    applyNominatedDelta,
    applySettledDelta,
    refresh
  } = useRoom();

  const [busy, setBusy] = useState(false);
  const [unsoldModalOpen, setUnsoldModalOpen] = useState(false);
  const [selectedPoolId, setSelectedPoolId] = useState('');
  const [activity, setActivity] = useState([]);
  const [profileModalPlayer, setProfileModalPlayer] = useState(null);
  const [secondsLeft, setSecondsLeft] = useState(null);
  const [muted, setMuted] = useState(() => isSfxMuted());

  useEffect(() => {
    const handleUnlock = () => unlockSfx();
    window.addEventListener('pointerdown', handleUnlock, { once: true });
    return () => window.removeEventListener('pointerdown', handleUnlock);
  }, []);

  const toggleMute = () => {
    const next = !muted;
    setSfxMuted(next);
    setMuted(next);
    if (!next) unlockSfx();
  };

  const activeEntry = room?.auction?.activeEntry || null;
  const isAutoMode = room?.rules?.auctioneerMode === 'auto';
  const auctionState = room?.auction?.state || 'idle';
  const hasLeader = Boolean(room?.auction?.leader);
  const currentPrice = room?.auction?.price || activeEntry?.basePrice || 0;
  const nextBidAmount = activeEntry
    ? nextNormalBid({ currentPrice, basePrice: activeEntry.basePrice, hasLeader })
    : 0;
  const currentStep = hasLeader ? nextIncrement(currentPrice) : 0;

  useEffect(() => {
    api.get(`/rooms/${id}/activity?limit=15`).then(({ data }) => setActivity(data)).catch(() => {});
  }, [id, room?.status, room?.auction?.poolEntry, lastAnnouncement?.id]);

  useEffect(() => {
    if (auctionState !== 'live' || !room?.auction?.endsAt) {
      if (auctionState === 'paused' && room?.auction?.remainingMs) {
        setSecondsLeft(Math.ceil(room.auction.remainingMs / 1000));
      } else {
        setSecondsLeft(null);
      }
      return undefined;
    }

    const updateTimer = () => {
      const serverNow = Date.now() + serverOffsetMs;
      const diff = Math.max(0, Math.ceil((new Date(room.auction.endsAt).getTime() - serverNow) / 1000));
      setSecondsLeft((prev) => (prev === diff ? prev : diff));
    };
    updateTimer();
    const timerId = setInterval(updateTimer, 100);
    return () => clearInterval(timerId);
  }, [auctionState, room?.auction?.endsAt, room?.auction?.remainingMs, serverOffsetMs]);

  const recallEligibleIds = useMemo(
    () =>
      new Set(
        (unsoldPlayers || [])
          .filter((u) => u.addedToUnsoldPool && !u.recalled)
          .map((u) => String(u.poolEntry?._id || u.poolEntry))
      ),
    [unsoldPlayers]
  );

  const upcomingPlayers = useMemo(() => {
    if (room?.status === 'recall') {
      return players.filter((p) => p.status === 'unsold' && recallEligibleIds.has(String(p._id)));
    }
    return players.filter((p) => p.status === 'available');
  }, [players, room?.status, recallEligibleIds]);

  const enabledQuickBids = (room?.rules?.quickBids || []).filter((q) => q.enabled);

  const isSquadFull = myFranchise ? myFranchise.players.length >= (room?.rules?.maxSquad || 25) : false;
  const isOverseasFull = myFranchise ? myFranchise.overseasCount >= (room?.rules?.maxOverseas || 8) : false;
  const blockedByOverseas = Boolean(activeEntry?.overseas && isOverseasFull);
  const isLeadingSelf = Boolean(
    myFranchise && room?.auction?.leader && String(room.auction.leader._id || room.auction.leader) === String(myFranchise._id)
  );

  const rtmEligibleTeam = useMemo(() => {
    if (!room?.rules?.rtmEnabled || !activeEntry || !hasLeader) return null;
    const prev = (activeEntry.previousFranchise || '').trim().toLowerCase();
    if (!prev) return null;
    const match = franchises.find(
      (f) => (f.shortName || '').toLowerCase() === prev || (f.name || '').toLowerCase() === prev
    );
    if (!match || (match.rtmCardsRemaining || 0) <= 0) return null;
    if (String(match._id) === String(room.auction.leader?._id || room.auction.leader)) return null;
    return match;
  }, [room?.rules?.rtmEnabled, activeEntry, hasLeader, franchises, room?.auction?.leader]);

  const canMyTeamRTM = Boolean(myFranchise && rtmEligibleTeam && String(myFranchise._id) === String(rtmEligibleTeam._id));

  const soldAnnouncementFranchise = useMemo(() => {
    if (lastAnnouncement?.outcome !== 'sold' || !lastAnnouncement.franchise) return null;
    return (
      franchises.find(
        (f) => String(f._id) === String(lastAnnouncement.franchise?._id || lastAnnouncement.franchise)
      ) || lastAnnouncement.franchise
    );
  }, [lastAnnouncement, franchises]);

  const placeBid = async (amount, isQuick = false) => {
    if (!activeEntry) return;
    unlockSfx();
    const requestId = generateRequestId();
    setBusy(true);
    try {
      const res = await submitBid({
        playerId: activeEntry.playerId,
        poolEntryId: activeEntry._id,
        amount,
        quick: isQuick,
        requestId
      });
      playBidSfx(res?.bid?._id ? `bid:${res.bid._id}` : null);
    } catch (err) {
      notify(getErrorMessage(err, 'Bid rejected'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const runOrganizerAction = async (endpoint, body = {}, msg = '') => {
    setBusy(true);
    try {
      const { data } = await api.post(`/rooms/${id}/${endpoint}`, body);
      if (msg) notify(msg);
      if (endpoint === 'auction/pause' || endpoint === 'auction/resume') {
        applyAuctionStateDelta(data);
      } else if (endpoint === 'auction/start') {
        if (data?.activeEntry) {
          applyNominatedDelta({ auction: data });
        } else {
          applyAuctionStateDelta(data);
        }
      } else if (endpoint === 'nominate') {
        if (data?.auction) {
          applyNominatedDelta({ auction: data.auction });
        } else {
          await refresh();
        }
      } else if (endpoint === 'auction/settle' || endpoint === 'auction/rtm') {
        applySettledDelta(data);
      } else {
        await refresh();
      }
      if (endpoint === 'transitions/playing-xi') {
        navigate(`/room/${id}/playing-xi`);
      }
    } catch (err) {
      notify(getErrorMessage(err, 'Action failed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const claimTeam = async (franchiseId) => {
    setBusy(true);
    try {
      await api.post(`/rooms/${id}/franchises/${franchiseId}/claim`);
      notify('Franchise claimed! You can now bid, retain, trade & submit XI.');
      await refresh();
    } catch (err) {
      notify(getErrorMessage(err, 'Could not pick franchise'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSettleUnsold = async (addToUnsold) => {
    setUnsoldModalOpen(false);
    await runOrganizerAction(
      'auction/settle',
      { outcome: 'unsold', addToUnsold },
      addToUnsold ? 'Marked UNSOLD & added to recall pool' : 'Marked UNSOLD (excluded from recall pool)'
    );
  };

  return (
    <div className="space-y-5">
      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* Left: Main Player Block (locked height prevents any layout shift between active lot & SOLD/UNSOLD verdict) */}
        <section className="lg:col-span-8 h-[500px] sm:h-[520px] rounded-2xl border border-slate-800 bg-[#0f172a] p-5 sm:p-6 flex flex-col overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <StatusBadge status={auctionState} />
              <span className="text-xs text-slate-400">
                Round: <strong className="text-slate-200">{titleCase(room?.status)}</strong>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
              <span>{players.filter((p) => p.status === 'sold').length} Sold</span>
              <span>·</span>
              <span>{upcomingPlayers.length} Remaining</span>
              <button
                type="button"
                onClick={toggleMute}
                title={muted ? 'Unmute auction sound effects' : 'Mute auction sound effects'}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:border-emerald-400 hover:text-white inline-flex items-center gap-1"
              >
                {muted ? <VolumeX size={13} className="text-slate-400" /> : <Volume2 size={13} className="text-emerald-400" />}
                <span>{muted ? 'Muted' : 'SFX'}</span>
              </button>
              {isOrganizer && room?.status === 'main' && !room?.recallRoundUsed && (
                <Link
                  to={`/room/${id}/unsold`}
                  className="rounded-lg border border-violet-400/50 bg-violet-500/15 px-2.5 py-1 text-[11px] font-bold text-violet-200 hover:bg-violet-500/25 inline-flex items-center gap-1"
                >
                  <RotateCcw size={12} /> Recall Pool Setup
                </Link>
              )}
              {isOrganizer && ['main', 'recall'].includes(room?.status) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => runOrganizerAction('transitions/playing-xi', { force: true }, 'Auction ended! Playing XI submission is now open.')}
                  className="rounded-lg border border-amber-400/50 bg-amber-400/15 px-2.5 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-400/25 disabled:opacity-40 inline-flex items-center gap-1"
                >
                  <FlagOff size={12} /> End Auction
                </button>
              )}
            </div>
          </div>

          {activeEntry ? (
            <div className="flex-1 flex flex-col justify-between py-4 gap-4 overflow-y-auto pr-1">
              <div className="flex flex-col sm:flex-row gap-6 items-start sm:items-center">
                <button
                  type="button"
                  onClick={() => setProfileModalPlayer(activeEntry)}
                  className="relative h-44 w-40 flex-shrink-0 rounded-2xl border border-slate-700 bg-gradient-to-br from-slate-800 to-slate-900 overflow-hidden grid place-items-center group"
                >
                  {activeEntry.photo ? (
                    <img src={activeEntry.photo} alt={activeEntry.name} className="h-full w-full object-cover" />
                  ) : (
                    <span className="font-display text-6xl font-extrabold text-emerald-300">{initials(activeEntry.name)}</span>
                  )}
                  <span className="absolute bottom-2 left-2 rounded bg-slate-950/90 border border-slate-700 px-2 py-0.5 text-[10px] text-slate-200">
                    {activeEntry.nationality}
                  </span>
                </button>

                <div className="flex-1 min-w-0 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">
                      {activeEntry.overseas ? 'Overseas' : 'Indian'} · {activeEntry.capped ? 'Capped' : 'Uncapped'} · {activeEntry.set}
                    </span>
                    <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-300">
                      {activeEntry.statsSource === 'verified' ? 'Verified Stats' : 'Sample Stats'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <h1 className="font-display text-4xl sm:text-5xl font-extrabold text-white">{activeEntry.name}</h1>
                    <button
                      type="button"
                      onClick={() => setProfileModalPlayer(activeEntry)}
                      className="rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:border-emerald-400"
                    >
                      View Profile
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
                    <span className="rounded-md bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 font-semibold text-emerald-300">
                      {activeEntry.role}
                    </span>
                    <span>Bat: <strong>{activeEntry.battingStyle || '—'}</strong></span>
                    <span>Bowl: <strong>{activeEntry.bowlingStyle || '—'}</strong></span>
                    <span>Base: <strong>{formatRupees(activeEntry.basePrice)}</strong></span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {(activeEntry.skillset || []).map((skill) => (
                      <span key={skill} className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-[11px] text-slate-300">
                        {skill}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 sm:p-5 grid sm:grid-cols-3 gap-4 items-center">
                <div>
                  <span className="text-[10px] uppercase tracking-wider text-slate-400">
                    {hasLeader ? 'Current Highest Bid' : 'Opening Base Price'}
                  </span>
                  <div className="font-display text-4xl font-extrabold text-emerald-400 mt-0.5">
                    {formatRupees(currentPrice)}
                  </div>
                </div>

                <div>
                  <span className="text-[10px] uppercase tracking-wider text-slate-400">Highest Bidding Franchise</span>
                  <div className="mt-1 flex items-center gap-2.5">
                    {room.auction.leader ? (
                      <>
                        <TeamLogo franchise={room.auction.leader} size="sm" />
                        <span className="text-sm font-semibold text-white">{room.auction.leader.name}</span>
                      </>
                    ) : (
                      <span className="text-sm text-slate-400">Awaiting opening bid</span>
                    )}
                  </div>
                </div>

                <div className="sm:text-right">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400">Auction Clock</span>
                  <div className="mt-1 inline-flex items-center gap-2 font-display text-3xl font-bold text-white">
                    <Clock3 size={20} className={secondsLeft !== null && secondsLeft <= 5 ? 'text-red-400 animate-pulse' : 'text-emerald-400'} />
                    <span>{secondsLeft !== null ? `${secondsLeft}s` : '—'}</span>
                  </div>
                </div>
              </div>

              {isOrganizer && (
                <div className="flex flex-wrap gap-2.5 pt-2 border-t border-slate-800">
                  {auctionState === 'idle' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => runOrganizerAction('auction/start', {}, 'Bidding started!')}
                      className="rounded-xl bg-emerald-400 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-300 inline-flex items-center gap-1.5"
                    >
                      <Radio size={15} /> Start Bidding
                    </button>
                  )}
                  {auctionState === 'live' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => runOrganizerAction('auction/pause', {}, 'Auction paused')}
                      className="rounded-xl border border-slate-600 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 inline-flex items-center gap-1.5"
                    >
                      <Pause size={15} /> Pause
                    </button>
                  )}
                  {auctionState === 'paused' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => runOrganizerAction('auction/resume', {}, 'Auction resumed')}
                      className="rounded-xl bg-emerald-400 px-4 py-2.5 text-xs font-bold text-slate-950 inline-flex items-center gap-1.5"
                    >
                      <Play size={15} /> Resume
                    </button>
                  )}
                  {!isAutoMode && (
                    <>
                  <button
                    type="button"
                    disabled={busy || !hasLeader || auctionState === 'idle'}
                    onClick={() => runOrganizerAction('auction/settle', { outcome: 'sold' })}
                    className="rounded-xl bg-amber-400 px-5 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-40 inline-flex items-center gap-1.5"
                  >
                    <Gavel size={15} /> Mark SOLD
                  </button>
                  {rtmEligibleTeam && (
                    <button
                      type="button"
                      disabled={busy || auctionState === 'idle'}
                      onClick={() =>
                        runOrganizerAction(
                          'auction/rtm',
                          { franchiseId: rtmEligibleTeam._id },
                          `RTM matched by ${rtmEligibleTeam.shortName}!`
                        )
                      }
                      className="rounded-xl border border-sky-400/50 bg-sky-500/20 px-4 py-2.5 text-xs font-bold text-sky-200 hover:bg-sky-500/30 disabled:opacity-40"
                    >
                      Execute RTM ({rtmEligibleTeam.shortName} · {rtmEligibleTeam.rtmCardsRemaining} left)
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy || auctionState === 'idle'}
                    onClick={() => {
                      if (room?.status === 'recall') {
                        handleSettleUnsold(false);
                      } else {
                        setUnsoldModalOpen(true);
                      }
                    }}
                    className="rounded-xl bg-red-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-40"
                  >
                    Mark UNSOLD
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      const note = window.prompt('Reason for cancelling current nomination:');
                      if (note && note.trim().length >= 3) {
                        runOrganizerAction('auction/correct', { type: 'cancel_nomination', note: note.trim() }, 'Nomination cancelled');
                      }
                    }}
                    className="ml-auto rounded-xl border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:border-red-400"
                  >
                    Cancel Nomination
                  </button>
                    </>
                  )}
                  {isAutoMode && (
                    <span className="ml-auto self-center text-[11px] text-slate-400">
                      Automated Auctioneer active — settles automatically when clock hits 0s
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : lastAnnouncement ? (
            <div className="flex-1 flex flex-col justify-center py-4">
              <div
                className={`rounded-2xl border p-6 sm:p-8 text-center space-y-4 ${
                  lastAnnouncement.outcome === 'sold'
                    ? 'border-amber-400/60 bg-amber-500/10 text-amber-100'
                    : 'border-red-500/60 bg-red-500/10 text-red-100'
                }`}
              >
                <div className="flex items-center justify-center gap-4">
                  {lastAnnouncement.outcome === 'sold' && soldAnnouncementFranchise && (
                    <TeamLogo franchise={soldAnnouncementFranchise} size="xl" className="shadow-lg" />
                  )}
                  <span
                    className={`rounded-xl px-5 py-1.5 font-display text-3xl font-extrabold uppercase tracking-wider shadow ${
                      lastAnnouncement.outcome === 'sold' ? 'bg-amber-400 text-slate-950' : 'bg-red-500 text-white'
                    }`}
                  >
                    {lastAnnouncement.outcome}
                  </span>
                </div>

                <div className="space-y-1">
                  <h2 className="font-display text-4xl sm:text-5xl font-extrabold text-white">
                    {lastAnnouncement.player?.name}
                  </h2>
                  <p className="text-xs text-slate-300">{lastAnnouncement.player?.role}</p>
                </div>

                {lastAnnouncement.outcome === 'sold' ? (
                  <div className="inline-flex flex-wrap items-center justify-center gap-3 rounded-xl border border-amber-400/40 bg-slate-950/70 px-5 py-3">
                    {soldAnnouncementFranchise && <TeamLogo franchise={soldAnnouncementFranchise} size="md" />}
                    <div className="text-left">
                      <div className="text-xs text-slate-400">Acquired By</div>
                      <div className="text-sm font-bold text-white">{soldAnnouncementFranchise?.name}</div>
                    </div>
                    <div className="h-7 w-px bg-slate-800 hidden sm:block" />
                    <div className="text-left">
                      <div className="text-xs text-slate-400">Final Price</div>
                      <div className="font-display text-2xl font-extrabold text-amber-300">
                        {formatRupees(lastAnnouncement.price)}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-red-200">
                    {lastAnnouncement.addedToUnsoldPool
                      ? 'Added to Single Recall Unsold Pool'
                      : 'Excluded from Recall Pool'}
                  </p>
                )}

                {!isAutoMode && (
                  <div>
                    <button
                      type="button"
                      onClick={clearAnnouncement}
                      className="rounded-lg border border-slate-700 px-3 py-1.5 text-[11px] text-slate-300 hover:border-emerald-400 hover:text-white"
                    >
                      Continue
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-center py-6 text-center space-y-4 overflow-y-auto">
              <div className="mx-auto h-14 w-14 rounded-2xl border border-slate-700 bg-slate-900 grid place-items-center text-emerald-400">
                <Gavel size={24} />
              </div>
              <h2 className="font-display text-3xl font-bold text-white">No Player On The Block</h2>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                {room?.status === 'setup' || room?.status === 'retention'
                  ? 'The room is currently in pre-auction phase. Open Main Auction from the Organizer Desk when ready.'
                  : 'The organizer selects and nominates every player manually—no automatic nominations.'}
              </p>

              {isOrganizer && ['main', 'recall'].includes(room?.status) && (
                <div className="space-y-3">
                  {isAutoMode && (
                    <div>
                      <button
                        type="button"
                        disabled={busy || upcomingPlayers.length === 0}
                        onClick={() => runOrganizerAction('auction/start', {}, 'Random player picked by Automated Auctioneer!')}
                        className="rounded-xl bg-emerald-400 px-5 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-300 disabled:opacity-40 inline-flex items-center gap-1.5"
                      >
                        <Radio size={15} /> {room?.status === 'recall' ? 'Draw Random Recall Player' : 'Draw Next Random Player'}
                      </button>
                    </div>
                  )}

                  {(!isAutoMode || room?.status === 'recall') && (
                    <div className="max-w-md mx-auto pt-1 flex flex-col sm:flex-row gap-2">
                      <select
                        value={selectedPoolId}
                        onChange={(e) => setSelectedPoolId(e.target.value)}
                        className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white"
                      >
                        <option value="">{room?.status === 'recall' ? 'Manually choose recall player…' : 'Choose player to nominate…'}</option>
                        {(room?.rules?.sets || []).map((setName) => {
                          const setPlayers = upcomingPlayers.filter((p) => p.set === setName);
                          if (!setPlayers.length) return null;
                          return (
                            <optgroup key={setName} label={`${setName} (${setPlayers.length})`}>
                              {setPlayers.map((p) => (
                                <option key={p._id} value={p._id}>
                                  {p.name} ({p.role} · {formatRupees(p.basePrice)})
                                </option>
                              ))}
                            </optgroup>
                          );
                        })}
                        {upcomingPlayers
                          .filter((p) => !(room?.rules?.sets || []).includes(p.set))
                          .map((p) => (
                            <option key={p._id} value={p._id}>
                              {p.name} ({p.role} · {p.set} · {formatRupees(p.basePrice)})
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        disabled={!selectedPoolId || busy}
                        onClick={() =>
                          runOrganizerAction('nominate', { poolEntryId: selectedPoolId }, 'Player nominated!')
                            .then(() => setSelectedPoolId(''))
                        }
                        className="rounded-xl bg-emerald-400 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-300 disabled:opacity-40"
                      >
                        Nominate
                      </button>
                    </div>
                  )}
                </div>
              )}

              {isOrganizer && !['main', 'recall'].includes(room?.status) && (
                <Link
                  to={`/room/${id}/organizer`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-4 py-2.5 text-xs font-bold text-slate-950"
                >
                  Open Organizer Desk
                </Link>
              )}
            </div>
          )}
        </section>

        {/* Right: Bidding Panel & Franchise Status */}
        <aside className="lg:col-span-4 rounded-2xl border border-slate-800 bg-[#0f172a] p-5 flex flex-col justify-between space-y-5">
          {myFranchise ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Your Franchise</span>
                  <h3 className="font-display text-2xl font-bold text-white">{myFranchise.name}</h3>
                </div>
                <TeamLogo franchise={myFranchise} size="md" />
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 space-y-2">
                <div className="flex items-baseline justify-between">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400">Remaining Purse</span>
                  <span className="font-display text-2xl font-extrabold text-emerald-400">
                    {formatRupees(myFranchise.remaining)}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-400"
                    style={{
                      width: `${Math.min(100, Math.max(0, (myFranchise.remaining / Math.max(1, myFranchise.initialPurse)) * 100))}%`
                    }}
                  />
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                  <div className="text-slate-400">
                    Squad: <strong className="text-white">{myFranchise.players.length}/{room?.rules?.maxSquad}</strong>
                  </div>
                  <div className="text-center text-slate-400">
                    OS: <strong className="text-white">{myFranchise.overseasCount}/{room?.rules?.maxOverseas}</strong>
                  </div>
                  <div className="text-right text-slate-400">
                    RTM: <strong className="text-sky-300">{myFranchise.rtmCardsRemaining ?? 0}</strong>
                  </div>
                </div>
              </div>

              {canMyTeamRTM && auctionState !== 'idle' && (
                <button
                  type="button"
                  disabled={busy || isSquadFull || blockedByOverseas || myFranchise.remaining < currentPrice}
                  onClick={() => runOrganizerAction('auction/rtm', {}, `RTM used by ${myFranchise.shortName}!`)}
                  className="w-full rounded-xl border border-sky-400/60 bg-sky-500/20 py-2.5 text-xs font-bold text-sky-200 hover:bg-sky-500/30 disabled:opacity-40"
                >
                  Use RTM Card ({myFranchise.rtmCardsRemaining} left) — Match {formatRupees(currentPrice)}
                </button>
              )}

              {isSquadFull && (
                <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
                  Squad limit of {room?.rules?.maxSquad} reached. Bidding is disabled.
                </div>
              )}
              {!isSquadFull && blockedByOverseas && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
                  Overseas limit of {room?.rules?.maxOverseas} reached. Only Indian players can be bid on.
                </div>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={
                    busy ||
                    !activeEntry ||
                    auctionState !== 'live' ||
                    isSquadFull ||
                    blockedByOverseas ||
                    isLeadingSelf ||
                    myFranchise.remaining < nextBidAmount
                  }
                  onClick={() => placeBid(nextBidAmount, false)}
                  className="w-full rounded-xl bg-emerald-400 px-4 py-3.5 text-slate-950 font-bold hover:bg-emerald-300 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center justify-between"
                >
                  <span className="inline-flex items-center gap-2 text-sm">
                    <Gavel size={17} />
                    {isLeadingSelf ? 'You Hold Highest Bid' : hasLeader ? 'Place Next Bid' : 'Open Bid at Base'}
                  </span>
                  <span className="font-display text-xl font-extrabold">{formatRupees(nextBidAmount)}</span>
                </button>
                {activeEntry && (
                  <p className="text-[11px] text-center text-slate-400">
                    {hasLeader ? `Standard increment: +${formatRupees(currentStep)}` : 'Opening bid equals base price'} · Accepted bids are final
                  </p>
                )}

                {enabledQuickBids.length > 0 && (
                  <div className="pt-1">
                    <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400 mb-1.5">
                      <span>Quick Bid Jumps</span>
                      <span>Direct Jump</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {enabledQuickBids.map((qb) => {
                        const targetAmount = currentPrice + qb.amount;
                        const disabled =
                          busy ||
                          !activeEntry ||
                          auctionState !== 'live' ||
                          isSquadFull ||
                          blockedByOverseas ||
                          isLeadingSelf ||
                          myFranchise.remaining < targetAmount;
                        return (
                          <button
                            key={qb.amount}
                            type="button"
                            disabled={disabled}
                            onClick={() => placeBid(targetAmount, true)}
                            className="rounded-lg border border-slate-700 bg-slate-900 py-2 px-2 text-xs font-semibold text-amber-300 hover:border-amber-400 disabled:opacity-35 inline-flex items-center justify-center gap-1"
                          >
                            <Zap size={12} /> +{formatRupees(qb.amount).replace('₹', '')}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-xs text-slate-300 space-y-3">
              <div>
                <div className="font-semibold text-white">
                  {isOrganizer ? 'Auctioneer Mode' : 'Pick an Available Team to Play'}
                </div>
                <p className="text-slate-400 mt-1">
                  {isOrganizer
                    ? 'Use the controls on the block to nominate, start, pause, resume, and settle players.'
                    : 'Claim any open franchise below to bid live, or stay in Spectator mode.'}
                </p>
              </div>
              {(!isOrganizer || isAutoMode) && franchises.length > 0 && (
                <div className="grid grid-cols-2 gap-2 pt-1 max-h-56 overflow-y-auto pr-1">
                  {franchises.map((f) => {
                    const taken = Boolean(f.owner);
                    return (
                      <button
                        key={f._id}
                        type="button"
                        disabled={taken || busy}
                        onClick={() => claimTeam(f._id)}
                        className={`rounded-lg border p-2 text-left transition ${
                          taken
                            ? 'border-slate-800 bg-slate-950/50 opacity-50 cursor-not-allowed'
                            : 'border-slate-700 bg-slate-950 hover:border-emerald-400'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <TeamLogo franchise={f} size="xs" />
                          <span className="font-display text-sm font-bold text-white">{f.shortName}</span>
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {taken ? `Taken · ${f.owner.name}` : 'Click to Pick'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Bid History */}
          <div className="border-t border-slate-800 pt-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="font-display text-lg font-bold text-white">Current Lot Bid History</h4>
              <span className="text-[11px] text-slate-400">{bids.length} bid(s)</span>
            </div>
            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
              {bids.length === 0 ? (
                <p className="text-xs text-slate-500">No bids placed yet for this lot.</p>
              ) : (
                bids.map((b, i) => (
                  <div
                    key={b._id}
                    className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-950/60 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono text-slate-500">#{bids.length - i}</span>
                      <TeamLogo franchise={b.franchise} size="xs" />
                      <span className="font-semibold text-slate-200">{b.franchise?.shortName || b.franchise?.name}</span>
                      {b.isQuickBid && (
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] text-amber-300">QUICK</span>
                      )}
                    </div>
                    <span className="font-bold text-emerald-300">{formatRupees(b.amount)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* Franchise Purse Strip */}
      <section className="rounded-2xl border border-slate-800 bg-[#0f172a] p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-display text-xl font-bold text-white inline-flex items-center gap-2">
            <Users size={17} className="text-emerald-400" /> Franchise Purse & Squad Strip
          </h3>
          <Link to={`/room/${id}/franchises`} className="text-xs text-emerald-400 hover:underline">
            Full Franchise Dashboards →
          </Link>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-2.5">
          {franchises.map((f) => (
            <div key={f._id} className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5 space-y-1">
              <div className="flex items-center justify-between gap-1.5">
                <span className="font-display text-sm font-bold text-white">{f.shortName || f.name}</span>
                <TeamLogo franchise={f} size="xs" />
              </div>
              <div className="text-xs font-bold text-emerald-300">{formatRupees(f.remaining)}</div>
              <div className="text-[10px] text-slate-400">
                Sq {f.players.length}/{room?.rules?.maxSquad} · OS {f.overseasCount}/{room?.rules?.maxOverseas}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Upcoming Players & Live Activity Feed */}
      <div className="grid lg:grid-cols-2 gap-5">
        <section className="rounded-2xl border border-slate-800 bg-[#0f172a] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-xl font-bold text-white">Upcoming Players</h3>
            <Link to={`/room/${id}/pool`} className="text-xs text-emerald-400 hover:underline">Manage Pool →</Link>
          </div>
          <div className="space-y-2">
            {upcomingPlayers.slice(0, 6).map((p) => (
              <div
                key={p._id}
                onClick={() => setProfileModalPlayer(p)}
                className="cursor-pointer flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-950/60 px-3 py-2.5 hover:border-slate-600 transition"
              >
                <div>
                  <div className="text-xs font-semibold text-white">{p.name}</div>
                  <div className="text-[11px] text-slate-400">
                    {p.role} · {p.set} · {p.nationality}
                  </div>
                </div>
                <span className="text-xs font-semibold text-emerald-300">{formatRupees(p.basePrice)}</span>
              </div>
            ))}
            {upcomingPlayers.length === 0 && <p className="text-xs text-slate-500">No upcoming players remaining in this round.</p>}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-[#0f172a] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-xl font-bold text-white inline-flex items-center gap-2">
              <Activity size={17} className="text-emerald-400" /> Live Activity Feed
            </h3>
            <Link to={`/room/${id}/stats`} className="text-xs text-emerald-400 hover:underline">Statistics →</Link>
          </div>
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {activity.map((item) => (
              <div key={item._id} className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-950/60 px-3 py-2 text-xs">
                <div className="min-w-0">
                  <span className="font-semibold text-white">{item.actor?.name || 'System'}</span>{' '}
                  <span className="text-slate-300">{item.action.replaceAll('.', ' ')}</span>
                  {item.details?.playerName && <span className="text-emerald-300"> · {item.details.playerName}</span>}
                  {item.details?.amount && <span className="text-amber-300"> · {formatRupees(item.details.amount)}</span>}
                </div>
                <span className="text-[10px] text-slate-500 flex-shrink-0 ml-2">{formatTime(item.createdAt)}</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {unsoldModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#0f172a] p-6 space-y-4 shadow-2xl">
            <p className="text-[10px] font-bold uppercase tracking-widest text-red-400">Unsold Decision Required</p>
            <h3 className="font-display text-2xl font-bold text-white">
              Add {activeEntry?.name} to the Unsold Recall Pool?
            </h3>
            <p className="text-xs text-slate-300">
              Only players explicitly added to the Unsold Pool can be nominated in the single recall round after the main auction.
            </p>
            <div className="grid gap-2.5 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSettleUnsold(true)}
                className="w-full rounded-xl bg-amber-400 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-300"
              >
                1. Add to Unsold Pool
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSettleUnsold(false)}
                className="w-full rounded-xl border border-red-500/50 bg-red-500/15 py-2.5 text-xs font-bold text-red-200 hover:bg-red-500/25"
              >
                2. Do Not Add (Exclude from Recall)
              </button>
              <button
                type="button"
                onClick={() => setUnsoldModalOpen(false)}
                className="w-full rounded-xl border border-slate-700 py-2 text-xs text-slate-400"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <PlayerProfileModal player={profileModalPlayer} onClose={() => setProfileModalPlayer(null)} />
    </div>
  );
}
