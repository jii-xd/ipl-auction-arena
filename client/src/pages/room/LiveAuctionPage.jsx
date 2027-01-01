import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  Clock3,
  FastForward,
  FlagOff,
  Gavel,
  Pause,
  Play,
  Radio,
  RotateCcw,
  ShieldAlert,
  Users,
  Volume2,
  VolumeX,
  Zap
} from 'lucide-react';
import { StatusBadge } from '../../components/Brand.jsx';
import { PlayerProfileModal } from '../../components/PlayerProfileModal.jsx';
import { TeamLogo } from '../../components/TeamLogo.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useRoom } from '../../context/RoomContext.jsx';
import { api, getErrorMessage } from '../../services/api.js';
import { formatRupees, formatTime, generateRequestId, initials, LAKH, nextIncrement, nextNormalBid, titleCase } from '../../utils/format.js';
import { isSfxMuted, playBidSfx, playCountdownBeepSfx, playRtmPromptSfx, setSfxMuted, unlockSfx } from '../../utils/sfx.js';

function getRoleCounts(franchise) {
  const rb = franchise?.roleBreakdown || {};
  const bat = rb['Batter'] || 0;
  const wk = rb['Wicketkeeper'] || 0;
  const ar = rb['All-rounder'] || 0;
  const spin = rb['Spinner'] || 0;
  const fast = (rb['Fast bowler'] || 0) + (rb['Bowler'] || 0);
  return { bat, wk, ar, spin, fast };
}

const SPIN_KEYWORDS = ['spin', 'legbreak', 'offbreak', 'orthodox', 'wrist', 'googly', 'mystery'];

function classifyRoleKey(player) {
  if (player.role === 'Wicketkeeper') return 'wicketkeeper';
  if (player.role === 'Batter') return 'batsman';
  if (player.role === 'All-rounder') return 'allrounder';
  if (player.role === 'Spinner') return 'spin';
  if (player.role === 'Fast bowler') return 'fast';
  const text = `${player.bowlingStyle || ''} ${(player.skillset || []).join(' ')} ${player.set || ''}`.toLowerCase();
  return SPIN_KEYWORDS.some((kw) => text.includes(kw)) ? 'spin' : 'fast';
}

const HORIZONTAL_SQUAD_ROWS = [
  { key: 'wicketkeeper', label: 'Wicketkeeper', pill: 'text-sky-300 border-sky-500/30 bg-sky-500/10' },
  { key: 'batsman', label: 'Batsman', pill: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10' },
  { key: 'allrounder', label: 'All-Rounder', pill: 'text-amber-300 border-amber-500/30 bg-amber-500/10' },
  { key: 'spin', label: 'Spin Bowler', pill: 'text-violet-300 border-violet-500/30 bg-violet-500/10' },
  { key: 'fast', label: 'Fast Bowler', pill: 'text-rose-300 border-rose-500/30 bg-rose-500/10' }
];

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
    submitRtmResponse,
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
  const [hikeLakhs, setHikeLakhs] = useState('');
  const [squadPreviewId, setSquadPreviewId] = useState('');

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
  const rtmInfo = room?.auction?.rtm || null;
  const isRtmStage = ['rtm_offer', 'rtm_hike', 'rtm_confirm'].includes(auctionState);
  const hasLeader = Boolean(room?.auction?.leader);
  const currentPrice = room?.auction?.price || activeEntry?.basePrice || 0;
  const nextBidAmount = activeEntry
    ? nextNormalBid({ currentPrice, basePrice: activeEntry.basePrice, hasLeader })
    : 0;
  const currentStep = hasLeader ? nextIncrement(currentPrice) : 0;

  useEffect(() => {
    api.get(`/rooms/${id}/activity?limit=15`).then(({ data }) => setActivity(data)).catch(() => {});
  }, [id, room?.status, room?.auction?.poolEntry, lastAnnouncement?.id]);

  // Pre-fill RTM hike input in Lakhs whenever entering rtm_hike
  useEffect(() => {
    if (auctionState === 'rtm_hike' && rtmInfo?.initialPrice) {
      setHikeLakhs(String(Math.round(rtmInfo.initialPrice / LAKH)));
    }
  }, [auctionState, rtmInfo?.initialPrice]);

  // Countdown ticker covering live bidding + all 3 RTM timer stages
  useEffect(() => {
    const timedStates = ['live', 'rtm_offer', 'rtm_hike', 'rtm_confirm'];
    if (!timedStates.includes(auctionState) || !room?.auction?.endsAt) {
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

  // Beep alert at 5, 4, 3, 2, 1 seconds on every live lot countdown (both SOLD and UNSOLD)
  useEffect(() => {
    if (auctionState === 'live' && activeEntry?._id && secondsLeft >= 1 && secondsLeft <= 5) {
      playCountdownBeepSfx(`countdown-beep:${activeEntry._id}:${room?.auction?.endsAt}:${secondsLeft}`, secondsLeft);
    }
  }, [auctionState, secondsLeft, activeEntry?._id, room?.auction?.endsAt]);

  // Beep alert when the 5-second "DO YOU WANT TO USE RTM?" prompt opens
  useEffect(() => {
    if (auctionState === 'rtm_offer' && activeEntry?._id) {
      playRtmPromptSfx(`rtm-offer:${activeEntry._id}:${room?.auction?.endsAt}`);
    }
  }, [auctionState, activeEntry?._id, room?.auction?.endsAt]);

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
    const setsOrder = room?.rules?.sets || [];
    const setRank = (setName) => {
      const idx = setsOrder.indexOf(setName);
      return idx === -1 ? 999 : idx;
    };
    const filtered =
      room?.status === 'recall'
        ? players.filter((p) => p.status === 'unsold' && recallEligibleIds.has(String(p._id)))
        : players.filter((p) => p.status === 'available');
    return [...filtered].sort((a, b) => {
      const rankDiff = setRank(a.set) - setRank(b.set);
      return rankDiff !== 0 ? rankDiff : (a.order ?? 0) - (b.order ?? 0);
    });
  }, [players, room?.status, room?.rules?.sets, recallEligibleIds]);

  const currentSetName = useMemo(() => {
    if (activeEntry?.set) return activeEntry.set;
    const availSets = new Set(upcomingPlayers.map((p) => p.set));
    return (room?.rules?.sets || []).find((s) => availSets.has(s)) || upcomingPlayers[0]?.set || '';
  }, [activeEntry?.set, upcomingPlayers, room?.rules?.sets]);

  const enabledQuickBids = (room?.rules?.quickBids || []).filter((q) => q.enabled);

  const isSquadFull = myFranchise ? myFranchise.players.length >= (room?.rules?.maxSquad || 25) : false;
  const isOverseasFull = myFranchise ? myFranchise.overseasCount >= (room?.rules?.maxOverseas || 8) : false;
  const blockedByOverseas = Boolean(activeEntry?.overseas && isOverseasFull);
  const isLeadingSelf = Boolean(
    myFranchise && room?.auction?.leader && String(room.auction.leader._id || room.auction.leader) === String(myFranchise._id)
  );

  const rtmEligibleTeam = useMemo(() => {
    if (!room?.rules?.rtmEnabled || !activeEntry || (room?.status || 'main') !== 'main') return null;
    const prev = (activeEntry.previousFranchise || '').trim().toLowerCase();
    if (!prev) return null;
    const match = franchises.find(
      (f) => (f.shortName || '').toLowerCase() === prev || (f.name || '').toLowerCase() === prev
    );
    if (!match || !match.owner || (match.rtmCardsRemaining || 0) <= 0) return null;
    return match;
  }, [room?.rules?.rtmEnabled, activeEntry, franchises, room?.status]);

  const rtmFranchiseObj = useMemo(() => {
    const raw = rtmInfo?.rtmFranchise;
    if (!raw) return null;
    return franchises.find((f) => String(f._id) === String(raw._id || raw)) || raw;
  }, [rtmInfo?.rtmFranchise, franchises]);

  const winningFranchiseObj = useMemo(() => {
    const raw = rtmInfo?.winningFranchise;
    if (!raw) return null;
    return franchises.find((f) => String(f._id) === String(raw._id || raw)) || raw;
  }, [rtmInfo?.winningFranchise, franchises]);

  const canActRtmTeam = Boolean(
    rtmFranchiseObj && myFranchise && String(myFranchise._id) === String(rtmFranchiseObj._id)
  );
  const canActWinningTeam = Boolean(
    winningFranchiseObj && myFranchise && String(myFranchise._id) === String(winningFranchiseObj._id)
  );
  const isMyTeamPromptedRtm = canActRtmTeam;
  const isMyTeamPromptedConfirm = Boolean(
    myFranchise && rtmFranchiseObj && String(myFranchise._id) === String(rtmFranchiseObj._id)
  );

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

  const handleRtmAction = async (payload) => {
    unlockSfx();
    setBusy(true);
    try {
      await submitRtmResponse(payload);
    } catch (err) {
      notify(getErrorMessage(err, 'RTM action failed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const runOrganizerAction = async (endpoint, body = {}, msg = '') => {
    unlockSfx();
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
        if (data?.pendingRtm && data?.auction) {
          // RTM offer started; socket updates state cleanly
        } else {
          applySettledDelta(data);
        }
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

  const myCounts = myFranchise ? getRoleCounts(myFranchise) : null;

  const previewFranchise = useMemo(() => {
    if (squadPreviewId) {
      const found = franchises.find((f) => String(f._id) === String(squadPreviewId));
      if (found) return found;
    }
    return myFranchise || franchises[0] || null;
  }, [squadPreviewId, franchises, myFranchise]);

  const previewGroupedSquad = useMemo(() => {
    const groups = { wicketkeeper: [], batsman: [], allrounder: [], spin: [], fast: [] };
    for (const p of previewFranchise?.players || []) {
      groups[classifyRoleKey(p)].push(p);
    }
    return groups;
  }, [previewFranchise]);

  return (
    <div className="space-y-4">
      <div className="grid lg:grid-cols-12 gap-4 items-start">
        {/* Left: Compact Fixed-Height Player Desk + Squad Breakdown right underneath */}
        <div className="lg:col-span-8 space-y-3">
          <section
            className={`h-[285px] sm:h-[295px] rounded-2xl border bg-[#0f172a] p-3.5 sm:p-4 flex flex-col overflow-hidden transition-shadow ${
              auctionState === 'rtm_offer' && isMyTeamPromptedRtm
                ? 'border-sky-400 shadow-[0_0_28px_rgba(56,189,248,0.45)]'
                : 'border-slate-800'
            }`}
          >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <StatusBadge status={auctionState} />
              <span className="text-xs text-slate-400">
                Round: <strong className="text-slate-200">{titleCase(room?.status)}</strong>
                {currentSetName && <span className="text-slate-500"> · {currentSetName}</span>}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span>{players.filter((p) => p.status === 'sold').length} Sold</span>
              <span>·</span>
              <span>{upcomingPlayers.length} Left</span>
              <button
                type="button"
                onClick={toggleMute}
                title={muted ? 'Unmute auction sound effects' : 'Mute auction sound effects'}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:border-emerald-400 hover:text-white inline-flex items-center gap-1"
              >
                {muted ? <VolumeX size={12} className="text-slate-400" /> : <Volume2 size={12} className="text-emerald-400" />}
                <span>{muted ? 'Muted' : 'SFX'}</span>
              </button>
              {isOrganizer && room?.status === 'main' && !room?.recallRoundUsed && (
                <Link
                  to={`/room/${id}/unsold`}
                  className="rounded-lg border border-violet-400/50 bg-violet-500/15 px-2 py-1 text-[11px] font-bold text-violet-200 hover:bg-violet-500/25 inline-flex items-center gap-1"
                >
                  <RotateCcw size={11} /> Recall Setup
                </Link>
              )}
              {isOrganizer && room?.status === 'main' && !isRtmStage && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => runOrganizerAction('pool/skip-set', {}, 'Skipped to next auction pool!')}
                  className="rounded-lg border border-sky-400/50 bg-sky-500/15 px-2 py-1 text-[11px] font-bold text-sky-200 hover:bg-sky-500/25 disabled:opacity-40 inline-flex items-center gap-1"
                >
                  <FastForward size={11} /> Skip Pool
                </button>
              )}
              {isOrganizer && ['main', 'recall'].includes(room?.status) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => runOrganizerAction('transitions/playing-xi', { force: true }, 'Auction ended! Playing XI submission is now open.')}
                  className="rounded-lg border border-amber-400/50 bg-amber-400/15 px-2 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-400/25 disabled:opacity-40 inline-flex items-center gap-1"
                >
                  <FlagOff size={11} /> End Auction
                </button>
              )}
            </div>
          </div>

          {/* 1. Interactive 3-Stage RTM Panel inside Player Desk */}
          {activeEntry && isRtmStage ? (
            <div className="flex-1 flex flex-col justify-center py-2 overflow-y-auto">
              {auctionState === 'rtm_offer' && (
                <div
                  className={`rounded-2xl border p-4 sm:p-5 text-center space-y-3 ${
                    isMyTeamPromptedRtm
                      ? 'border-sky-400 bg-sky-500/15 animate-pulse shadow-[0_0_24px_rgba(56,189,248,0.35)]'
                      : 'border-sky-500/40 bg-sky-500/10'
                  }`}
                >
                  <div className="flex items-center justify-center gap-2 text-xs font-bold uppercase tracking-widest text-sky-300">
                    <ShieldAlert size={16} />
                    <span>DO YOU WANT TO USE RTM?</span>
                    <span className="rounded-full bg-sky-400 text-slate-950 px-2 py-0.5 font-mono text-xs">
                      {secondsLeft ?? 5}s
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    {rtmFranchiseObj && <TeamLogo franchise={rtmFranchiseObj} size="md" />}
                    <div className="text-left">
                      <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white">{activeEntry.name}</h2>
                      <p className="text-xs text-slate-300">
                        Winning bid {formatRupees(rtmInfo?.initialPrice || currentPrice)} by{' '}
                        <strong className="text-amber-300">{winningFranchiseObj?.shortName}</strong> · RTM eligible:{' '}
                        <strong className="text-sky-300">{rtmFranchiseObj?.shortName}</strong>
                      </p>
                    </div>
                  </div>
                  {canActRtmTeam ? (
                    <div className="flex justify-center gap-3 pt-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRtmAction({ action: 'offer', useRtm: true })}
                        className="rounded-xl bg-sky-400 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-sky-300 shadow-lg"
                      >
                        YES — Use RTM Card
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRtmAction({ action: 'offer', useRtm: false })}
                        className="rounded-xl border border-slate-600 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
                      >
                        NO — Sell to {winningFranchiseObj?.shortName}
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-sky-200">
                      Waiting for {rtmFranchiseObj?.name} to decide RTM ({secondsLeft ?? 5}s)…
                    </p>
                  )}
                </div>
              )}

              {auctionState === 'rtm_hike' && (
                <div
                  className={`rounded-2xl border p-4 sm:p-5 text-center space-y-3 ${
                    canActWinningTeam
                      ? 'border-amber-400 bg-amber-500/15 shadow-[0_0_24px_rgba(251,191,36,0.3)]'
                      : 'border-amber-400/50 bg-amber-500/10'
                  }`}
                >
                  <div className="flex items-center justify-center gap-2 text-xs font-bold uppercase tracking-widest text-amber-300">
                    <Zap size={15} />
                    <span>Winning Bidder Price Hike (1-Min Window)</span>
                    <span className="rounded-full bg-amber-400 text-slate-950 px-2 py-0.5 font-mono text-xs">
                      {secondsLeft ?? 60}s
                    </span>
                  </div>
                  <div>
                    <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white">{activeEntry.name}</h2>
                    <p className="text-xs text-slate-300">
                      <strong className="text-sky-300">{rtmFranchiseObj?.shortName}</strong> used RTM! Only winning bidder{' '}
                      <strong className="text-amber-300">{winningFranchiseObj?.shortName}</strong> can enter a final hiked price (&ge;{' '}
                      <strong>{formatRupees(rtmInfo?.initialPrice || currentPrice)}</strong>).
                    </p>
                  </div>
                  {canActWinningTeam ? (
                    <div className="space-y-2.5 max-w-md mx-auto">
                      <div className="flex flex-wrap justify-center gap-1.5">
                        {[0, 25 * LAKH, 50 * LAKH, 100 * LAKH, 200 * LAKH].map((delta) => {
                          const targetAmt = (rtmInfo?.initialPrice || currentPrice) + delta;
                          const canAfford = (myFranchise?.remaining ?? Infinity) >= targetAmt;
                          return (
                            <button
                              key={delta}
                              type="button"
                              disabled={!canAfford}
                              onClick={() => setHikeLakhs(String(Math.round(targetAmt / LAKH)))}
                              className="rounded-lg border border-amber-400/40 bg-slate-950 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-400/20 disabled:opacity-35"
                            >
                              {delta === 0 ? `Keep ${formatRupees(targetAmt)}` : `+${formatRupees(delta).replace('₹', '')}`}
                            </button>
                          );
                        })}
                      </div>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const amt = Math.round(Number(hikeLakhs) * LAKH);
                          handleRtmAction({ action: 'hike', amount: amt });
                        }}
                        className="flex gap-2"
                      >
                        <input
                          type="number"
                          min={Math.round((rtmInfo?.initialPrice || currentPrice) / LAKH)}
                          max={myFranchise ? Math.floor(myFranchise.remaining / LAKH) : undefined}
                          step="5"
                          required
                          value={hikeLakhs}
                          onChange={(e) => setHikeLakhs(e.target.value)}
                          placeholder="Amount in Lakhs"
                          className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                        />
                        <button
                          type="submit"
                          disabled={
                            busy ||
                            !hikeLakhs ||
                            (myFranchise && Math.round(Number(hikeLakhs) * LAKH) > myFranchise.remaining)
                          }
                          className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-40"
                        >
                          Confirm Hike ({hikeLakhs ? formatRupees(Math.round(Number(hikeLakhs) * LAKH)) : '—'})
                        </button>
                      </form>
                    </div>
                  ) : (
                    <p className="text-xs text-amber-200">
                      Waiting for winning bidder <strong>{winningFranchiseObj?.name}</strong> to enter the hiked price ({secondsLeft ?? 60}s)…
                    </p>
                  )}
                </div>
              )}

              {auctionState === 'rtm_confirm' && (
                <div
                  className={`rounded-2xl border p-4 sm:p-5 text-center space-y-3 ${
                    isMyTeamPromptedConfirm
                      ? 'border-sky-400 bg-sky-500/15 animate-pulse shadow-[0_0_24px_rgba(56,189,248,0.35)]'
                      : 'border-emerald-500/40 bg-emerald-500/10'
                  }`}
                >
                  <div className="flex items-center justify-center gap-2 text-xs font-bold uppercase tracking-widest text-sky-300">
                    <Gavel size={15} />
                    <span>Final RTM Purchase Confirmation</span>
                    <span className="rounded-full bg-sky-400 text-slate-950 px-2 py-0.5 font-mono text-xs">
                      {secondsLeft ?? 15}s
                    </span>
                  </div>
                  <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
                    Do you want to buy {activeEntry.name} at{' '}
                    <span className="text-amber-300">{formatRupees(rtmInfo?.hikeAmount || currentPrice)}</span>?
                  </h2>
                  <p className="text-xs text-slate-300">
                    Asking <strong className="text-sky-300">{rtmFranchiseObj?.name}</strong> (RTM): YES buys via RTM at{' '}
                    <strong>{formatRupees(rtmInfo?.hikeAmount || currentPrice)}</strong> · NO sells to{' '}
                    <strong className="text-amber-300">{winningFranchiseObj?.shortName}</strong>.
                  </p>
                  {canActRtmTeam ? (
                    <div className="flex justify-center gap-3 pt-1">
                      <button
                        type="button"
                        disabled={
                          busy ||
                          (myFranchise &&
                            String(myFranchise._id) === String(rtmFranchiseObj?._id) &&
                            myFranchise.remaining < (rtmInfo?.hikeAmount || currentPrice))
                        }
                        onClick={() => handleRtmAction({ action: 'confirm', accept: true })}
                        className="rounded-xl bg-sky-400 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-sky-300 disabled:opacity-40"
                      >
                        YES — Buy at {formatRupees(rtmInfo?.hikeAmount || currentPrice)} (RTM)
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRtmAction({ action: 'confirm', accept: false })}
                        className="rounded-xl border border-amber-400/50 bg-amber-500/20 px-4 py-2 text-xs font-bold text-amber-200 hover:bg-amber-500/30"
                      >
                        NO — Sell to {winningFranchiseObj?.shortName}
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-sky-200">
                      Waiting for {rtmFranchiseObj?.name} to answer Yes or No at {formatRupees(rtmInfo?.hikeAmount || currentPrice)} ({secondsLeft ?? 15}s)…
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : activeEntry ? (
            /* 2. Compact Active Player Bidding Desk */
            <div className="flex-1 flex flex-col justify-between py-1.5 gap-2 overflow-y-auto pr-1">
              <div className="flex gap-3 items-center">
                <button
                  type="button"
                  onClick={() => setProfileModalPlayer(activeEntry)}
                  className="relative h-20 w-16 sm:h-22 sm:w-20 flex-shrink-0 rounded-xl border border-slate-700 bg-gradient-to-br from-slate-800 to-slate-900 overflow-hidden grid place-items-center"
                >
                  {activeEntry.photo ? (
                    <img src={activeEntry.photo} alt={activeEntry.name} className="h-full w-full object-cover" />
                  ) : (
                    <span className="font-display text-2xl font-extrabold text-emerald-300">{initials(activeEntry.name)}</span>
                  )}
                  <span className="absolute bottom-1 left-1 rounded bg-slate-950/90 border border-slate-700 px-1 py-0.5 text-[9px] text-slate-200">
                    {activeEntry.nationality}
                  </span>
                </button>

                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">
                      {activeEntry.overseas ? 'Overseas' : 'Indian'} · {activeEntry.capped ? 'Capped' : 'Uncapped'} · {activeEntry.set}
                    </span>
                    {rtmEligibleTeam && (
                      <span className="rounded-full border border-sky-400/50 bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-300">
                        RTM: {rtmEligibleTeam.shortName}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="font-display text-xl sm:text-2xl font-extrabold text-white truncate">{activeEntry.name}</h1>
                    <button
                      type="button"
                      onClick={() => setProfileModalPlayer(activeEntry)}
                      className="rounded-md border border-slate-700 px-2 py-0.5 text-[10px] text-slate-300 hover:border-emerald-400"
                    >
                      Profile
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
                    <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 font-semibold text-emerald-300">
                      {activeEntry.role}
                    </span>
                    <span>Bat: <strong>{activeEntry.battingStyle || '—'}</strong></span>
                    <span>Bowl: <strong>{activeEntry.bowlingStyle || '—'}</strong></span>
                    <span>Base: <strong>{formatRupees(activeEntry.basePrice)}</strong></span>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2 grid sm:grid-cols-3 gap-2 items-center">
                <div>
                  <span className="text-[10px] uppercase tracking-wider text-slate-400">
                    {hasLeader ? 'Current Highest Bid' : 'Opening Base Price'}
                  </span>
                  <div className="font-display text-xl sm:text-2xl font-extrabold text-emerald-400">
                    {formatRupees(currentPrice)}
                  </div>
                </div>

                <div>
                  <span className="text-[10px] uppercase tracking-wider text-slate-400">Highest Bidding Franchise</span>
                  <div className="mt-0.5 flex items-center gap-2">
                    {room.auction.leader ? (
                      <>
                        <TeamLogo franchise={room.auction.leader} size="sm" />
                        <span className="text-xs sm:text-sm font-semibold text-white truncate">{room.auction.leader.name}</span>
                      </>
                    ) : (
                      <span className="text-xs text-slate-400">Awaiting opening bid</span>
                    )}
                  </div>
                </div>

                <div className="sm:text-right">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400">Auction Clock</span>
                  <div className="mt-0.5 inline-flex items-center gap-1.5 font-display text-xl sm:text-2xl font-bold text-white">
                    <Clock3 size={16} className={secondsLeft !== null && secondsLeft <= 5 ? 'text-red-400 animate-pulse' : 'text-emerald-400'} />
                    <span
                      className={
                        secondsLeft !== null && secondsLeft <= 5
                          ? hasLeader
                            ? 'text-amber-300'
                            : 'text-red-400'
                          : ''
                      }
                    >
                      {secondsLeft !== null ? `${secondsLeft}s` : '—'}
                    </span>
                  </div>
                </div>
              </div>

              {isOrganizer && (
                <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-800">
                  {auctionState === 'idle' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => runOrganizerAction('auction/start', {}, 'Bidding started!')}
                      className="rounded-lg bg-emerald-400 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-300 inline-flex items-center gap-1.5"
                    >
                      <Radio size={14} /> Start Bidding
                    </button>
                  )}
                  {auctionState === 'live' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => runOrganizerAction('auction/pause', {}, 'Auction paused')}
                      className="rounded-lg border border-slate-600 px-3.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 inline-flex items-center gap-1.5"
                    >
                      <Pause size={14} /> Pause
                    </button>
                  )}
                  {auctionState === 'paused' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => runOrganizerAction('auction/resume', {}, 'Auction resumed')}
                      className="rounded-lg bg-emerald-400 px-3.5 py-1.5 text-xs font-bold text-slate-950 inline-flex items-center gap-1.5"
                    >
                      <Play size={14} /> Resume
                    </button>
                  )}
                  {!isAutoMode && (
                    <>
                      <button
                        type="button"
                        disabled={busy || !hasLeader || auctionState === 'idle'}
                        onClick={() => runOrganizerAction('auction/settle', { outcome: 'sold' })}
                        className="rounded-lg bg-amber-400 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-40 inline-flex items-center gap-1.5"
                      >
                        <Gavel size={14} /> Mark SOLD
                      </button>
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
                        className="rounded-lg bg-red-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-40"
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
                        className="ml-auto rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:border-red-400"
                      >
                        Cancel Lot
                      </button>
                    </>
                  )}
                  {isAutoMode && (
                    <span className="ml-auto self-center text-[11px] text-slate-400">
                      Automated Auctioneer — auto-settles at 0s
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : lastAnnouncement ? (
            /* 3. SOLD / UNSOLD Verdict inside Player Desk with Prominent Team Logo */
            <div className="flex-1 flex flex-col justify-center py-1">
              <div
                className={`rounded-2xl border p-3.5 text-center space-y-2 ${
                  lastAnnouncement.outcome === 'sold'
                    ? 'border-amber-400/60 bg-amber-500/10 text-amber-100'
                    : 'border-red-500/60 bg-red-500/10 text-red-100'
                }`}
              >
                <div className="flex items-center justify-center gap-3">
                  {lastAnnouncement.outcome === 'sold' && soldAnnouncementFranchise && (
                    <TeamLogo franchise={soldAnnouncementFranchise} size="lg" className="shadow-lg" />
                  )}
                  <span
                    className={`rounded-xl px-3.5 py-0.5 font-display text-xl sm:text-2xl font-extrabold uppercase tracking-wider shadow ${
                      lastAnnouncement.outcome === 'sold' ? 'bg-amber-400 text-slate-950' : 'bg-red-500 text-white'
                    }`}
                  >
                    {lastAnnouncement.outcome}
                  </span>
                </div>

                <div className="space-y-0.5">
                  <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
                    {lastAnnouncement.player?.name}
                  </h2>
                  <p className="text-[11px] text-slate-300">{lastAnnouncement.player?.role}</p>
                </div>

                {lastAnnouncement.outcome === 'sold' ? (
                  <div className="inline-flex flex-wrap items-center justify-center gap-3 rounded-xl border border-amber-400/40 bg-slate-950/70 px-3.5 py-1.5">
                    {soldAnnouncementFranchise && <TeamLogo franchise={soldAnnouncementFranchise} size="xs" />}
                    <div className="text-left">
                      <div className="text-[9px] text-slate-400">Acquired By</div>
                      <div className="text-xs font-bold text-white">{soldAnnouncementFranchise?.name}</div>
                    </div>
                    <div className="h-5 w-px bg-slate-800 hidden sm:block" />
                    <div className="text-left">
                      <div className="text-[9px] text-slate-400">Final Price</div>
                      <div className="font-display text-lg font-extrabold text-amber-300">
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
                      className="rounded-lg border border-slate-700 px-3 py-1 text-[11px] text-slate-300 hover:border-emerald-400 hover:text-white"
                    >
                      Continue
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* 4. Idle / No Player On The Block */
            <div className="flex-1 flex flex-col justify-center py-2 text-center space-y-2.5 overflow-y-auto">
              <div className="mx-auto h-9 w-9 rounded-xl border border-slate-700 bg-slate-900 grid place-items-center text-emerald-400">
                <Gavel size={18} />
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white">No Player On The Block</h2>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                {room?.status === 'setup' || room?.status === 'retention'
                  ? 'Pre-auction phase active. Open Main Auction from Organizer Desk when ready.'
                  : isAutoMode
                    ? 'Automated Auctioneer draws randomly from the current pool when started.'
                    : 'Organizer selects and nominates every player manually.'}
              </p>

              {isOrganizer && ['main', 'recall'].includes(room?.status) && (
                <div className="space-y-2">
                  {isAutoMode && (
                    <div>
                      <button
                        type="button"
                        disabled={busy || upcomingPlayers.length === 0}
                        onClick={() => runOrganizerAction('auction/start', {}, 'Random player picked by Automated Auctioneer!')}
                        className="rounded-xl bg-emerald-400 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-300 disabled:opacity-40 inline-flex items-center gap-1.5"
                      >
                        <Radio size={15} /> {room?.status === 'recall' ? 'Start Automated Recall' : 'Draw Next Random Player'}
                      </button>
                    </div>
                  )}

                  {!isAutoMode && (
                    <div className="max-w-md mx-auto flex flex-col sm:flex-row gap-2">
                      <select
                        value={selectedPoolId}
                        onChange={(e) => setSelectedPoolId(e.target.value)}
                        className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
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
                        className="rounded-xl bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-300 disabled:opacity-40"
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
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 mx-auto"
                >
                  Open Organizer Desk
                </Link>
              )}
            </div>
          )}
        </section>

        {/* Squad Breakdown bar placed directly under the Player Desk */}
        {myFranchise && myCounts && (
          <div className="rounded-xl border border-slate-800 bg-[#0f172a] px-4 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 font-semibold text-white">
              <TeamLogo franchise={myFranchise} size="xs" />
              <span>{myFranchise.shortName} Squad Breakdown</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="rounded-md bg-slate-900 border border-slate-800 px-2 py-0.5 text-slate-300">
                Bat <strong className="text-white">{myCounts.bat}</strong>
              </span>
              <span className="rounded-md bg-slate-900 border border-slate-800 px-2 py-0.5 text-slate-300">
                WK <strong className="text-white">{myCounts.wk}</strong>
              </span>
              <span className="rounded-md bg-slate-900 border border-slate-800 px-2 py-0.5 text-slate-300">
                AR <strong className="text-white">{myCounts.ar}</strong>
              </span>
              <span className="rounded-md bg-slate-900 border border-slate-800 px-2 py-0.5 text-slate-300">
                Spin <strong className="text-white">{myCounts.spin}</strong>
              </span>
              <span className="rounded-md bg-slate-900 border border-slate-800 px-2 py-0.5 text-slate-300">
                Fast <strong className="text-white">{myCounts.fast}</strong>
              </span>
              <span
                className={`rounded-md border px-2 py-0.5 font-semibold ${
                  isOverseasFull
                    ? 'border-red-500/50 bg-red-500/15 text-red-200'
                    : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                }`}
              >
                Overseas {myFranchise.overseasCount}/{room?.rules?.maxOverseas}
              </span>
              <span className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-semibold text-emerald-300">
                Total {myFranchise.players.length}/{room?.rules?.maxSquad}
              </span>
            </div>
          </div>
        )}
        </div>

        {/* Right: Bidding Panel & Franchise Status */}
        <aside className="lg:col-span-4 rounded-2xl border border-slate-800 bg-[#0f172a] p-4 sm:p-5 flex flex-col justify-between space-y-4">
          {myFranchise ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Your Franchise</span>
                  <h3 className="font-display text-xl font-bold text-white">{myFranchise.name}</h3>
                </div>
                <TeamLogo franchise={myFranchise} size="md" />
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-1.5">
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
                <div className="grid grid-cols-3 gap-2 pt-0.5 text-xs">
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

              {isSquadFull && (
                <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-red-200">
                  Squad limit of {room?.rules?.maxSquad} reached. Bidding is disabled.
                </div>
              )}
              {!isSquadFull && blockedByOverseas && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-200">
                  Overseas limit of {room?.rules?.maxOverseas} reached. Only Indian players can be bid on.
                </div>
              )}

              <div className="space-y-2">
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
                  className="w-full rounded-xl bg-emerald-400 px-4 py-3 text-slate-950 font-bold hover:bg-emerald-300 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center justify-between"
                >
                  <span className="inline-flex items-center gap-2 text-sm">
                    <Gavel size={16} />
                    {isLeadingSelf ? 'You Hold Highest Bid' : hasLeader ? 'Place Next Bid' : 'Open Bid at Base'}
                  </span>
                  <span className="font-display text-xl font-extrabold">{formatRupees(nextBidAmount)}</span>
                </button>
                {activeEntry && auctionState === 'live' && (
                  <p className="text-[11px] text-center text-slate-400">
                    {hasLeader ? `Standard increment: +${formatRupees(currentStep)}` : 'Opening bid equals base price'} · Accepted bids are final
                  </p>
                )}

                {enabledQuickBids.length > 0 && (
                  <div className="pt-0.5">
                    <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400 mb-1">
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
                  {isOrganizer && !isAutoMode ? 'Auctioneer Mode' : 'Pick an Available Team to Play'}
                </div>
                <p className="text-slate-400 mt-1">
                  {isOrganizer && !isAutoMode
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
          <div className="border-t border-slate-800 pt-3 space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="font-display text-base font-bold text-white">Current Lot Bid History</h4>
              <span className="text-[11px] text-slate-400">{bids.length} bid(s)</span>
            </div>
            <div className="space-y-1 max-h-40 overflow-y-auto pr-1">
              {bids.length === 0 ? (
                <p className="text-xs text-slate-500">No bids placed yet for this lot.</p>
              ) : (
                bids.map((b, i) => (
                  <div
                    key={b._id}
                    className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-950/60 px-3 py-1.5 text-xs"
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

      {/* Upcoming Players, Live Activity Feed & Horizontal Linear Squad Column (3 columns side by side) */}
      <div className="grid lg:grid-cols-3 gap-4 items-start">
        <section className="rounded-2xl border border-slate-800 bg-[#0f172a] p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-bold text-white">Upcoming Players</h3>
            <Link to={`/room/${id}/pool`} className="text-xs text-emerald-400 hover:underline">Manage Pool →</Link>
          </div>
          <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
            {upcomingPlayers.slice(0, 8).map((p) => (
              <div
                key={p._id}
                onClick={() => setProfileModalPlayer(p)}
                className="cursor-pointer flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-950/60 px-3 py-2 hover:border-slate-600 transition"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate">{p.name}</div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {p.role} · {p.set} · {p.nationality}
                  </div>
                </div>
                <span className="text-xs font-semibold text-emerald-300 flex-shrink-0 ml-2">{formatRupees(p.basePrice)}</span>
              </div>
            ))}
            {upcomingPlayers.length === 0 && <p className="text-xs text-slate-500">No upcoming players remaining in this round.</p>}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-[#0f172a] p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-bold text-white inline-flex items-center gap-2">
              <Activity size={16} className="text-emerald-400" /> Live Activity Feed
            </h3>
            <Link to={`/room/${id}/stats`} className="text-xs text-emerald-400 hover:underline">Statistics →</Link>
          </div>
          <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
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

        <section className="rounded-2xl border border-slate-800 bg-[#0f172a] p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Users size={16} className="text-emerald-400 flex-shrink-0" />
              <h3 className="font-display text-lg font-bold text-white truncate">Squad Lineup</h3>
            </div>
            {franchises.length > 0 && (
              <select
                value={previewFranchise?._id || ''}
                onChange={(e) => setSquadPreviewId(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] font-semibold text-slate-200 max-w-[140px]"
              >
                {franchises.map((f) => (
                  <option key={f._id} value={f._id}>
                    {f.shortName || f.name} ({f.players?.length || 0})
                  </option>
                ))}
              </select>
            )}
          </div>

          {previewFranchise ? (
            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
              {HORIZONTAL_SQUAD_ROWS.map((cat) => {
                const list = previewGroupedSquad[cat.key] || [];
                return (
                  <div
                    key={cat.key}
                    className="rounded-xl border border-slate-800/80 bg-slate-950/60 px-2.5 py-2 text-[11px]"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${cat.pill}`}>
                        {cat.label} ({list.length})
                      </span>
                      {list.length === 0 ? (
                        <span className="text-slate-500 text-[10px]">—</span>
                      ) : (
                        list.map((p, idx) => (
                          <button
                            key={p._id}
                            type="button"
                            onClick={() => setProfileModalPlayer(p)}
                            className="inline-flex items-center gap-1 rounded-md bg-slate-900 border border-slate-800 px-1.5 py-0.5 text-[11px] text-slate-100 hover:border-emerald-400 transition"
                          >
                            <span className="font-mono text-[10px] text-emerald-400">{idx + 1}.</span>
                            <span className="font-medium">{p.name}</span>
                            {p.overseas && <span className="text-[9px] text-amber-300">(OS)</span>}
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-slate-500">Claim or select a franchise to inspect its horizontal squad lineup.</p>
          )}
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
