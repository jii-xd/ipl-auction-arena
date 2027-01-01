import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { api, getAuthToken, getErrorMessage, SOCKET_URL } from '../services/api.js';
import { rememberRoomSession } from '../services/session.js';
import { playBidSfx, playSoldSfx, playUnsoldSfx } from '../utils/sfx.js';
import { isPlaceholderGuestName, useAuth } from './AuthContext.jsx';

const RoomContext = createContext(null);

export const useRoom = () => useContext(RoomContext);

export function RoomProvider({ roomId, children }) {
  const { user, ensureGuestSession, applyAuthenticatedSession, notify } = useAuth();
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState('');
  const [connected, setConnected] = useState(false);
  const [lastAnnouncement, setLastAnnouncement] = useState(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [auctionRedirectEvent, setAuctionRedirectEvent] = useState(0);
  const [ready, setReady] = useState(() => Boolean(getAuthToken() && !isPlaceholderGuestName(user?.name)));
  const socketRef = useRef(null);
  const lastPhaseRef = useRef(null);
  const clockCalibratedRef = useRef(false);
  const announcementTimerRef = useRef(null);

  useEffect(() => {
    if (getAuthToken() && user && !isPlaceholderGuestName(user.name)) {
      setReady(true);
    } else {
      setReady(false);
    }
  }, [user]);

  const completeIdentityJoin = useCallback(
    async (name) => {
      const clean = (name || '').trim();
      if (clean.length < 2) {
        throw new Error('Please enter your name (at least 2 characters)');
      }
      const { data } = await api.post('/rooms/enter', { name: clean, roomId });
      applyAuthenticatedSession(data.token, data.user, {
        roomId: data.room._id,
        roomCode: data.room.code
      });
      if (data.matchedExisting) {
        notify(`Welcome back, ${data.user.name}! Restored your ${data.user.role === 'organizer' ? 'Organizer' : 'player'} session.`);
      }
      setReady(true);
    },
    [roomId, applyAuthenticatedSession, notify]
  );

  const applySnapshot = useCallback((nextSnap) => {
    if (nextSnap?.serverNow && !clockCalibratedRef.current) {
      setServerOffsetMs(new Date(nextSnap.serverNow).getTime() - Date.now());
    }
    const nextStatus = nextSnap?.room?.status;
    if (
      lastPhaseRef.current &&
      nextStatus &&
      lastPhaseRef.current !== nextStatus &&
      ['main', 'recall'].includes(nextStatus)
    ) {
      setAuctionRedirectEvent(Date.now());
    }
    if (nextStatus) {
      lastPhaseRef.current = nextStatus;
    }
    if (nextSnap?.room?._id) {
      rememberRoomSession(nextSnap.room._id, nextSnap.room.code);
    }
    setSnapshot(nextSnap);
    setError('');
  }, []);

  const applyBidDelta = useCallback((payload) => {
    if (!payload) return;
    setSnapshot((prev) => {
      if (!prev?.room?.auction) return prev;
      const incomingId = payload.bid?._id ? String(payload.bid._id) : null;
      const existingBids = prev.bids || [];
      const nextBids =
        payload.bid && (!incomingId || !existingBids.some((b) => String(b._id) === incomingId))
          ? [payload.bid, ...existingBids].sort((a, b) => (b.amount || 0) - (a.amount || 0)).slice(0, 30)
          : existingBids;

      const currentPrice = prev.room.auction.price || 0;
      const hasLeader = Boolean(prev.room.auction.leader);
      const isNewer = !hasLeader || (payload.price || 0) > currentPrice;

      return {
        ...prev,
        room: {
          ...prev.room,
          auction: isNewer
            ? {
                ...prev.room.auction,
                price: payload.price ?? prev.room.auction.price,
                leader: payload.leader ?? prev.room.auction.leader,
                endsAt: payload.endsAt !== undefined ? payload.endsAt : prev.room.auction.endsAt,
                remainingMs: payload.remainingMs ?? prev.room.auction.remainingMs
              }
            : prev.room.auction
        },
        bids: nextBids
      };
    });
  }, []);

  const applyAuctionStateDelta = useCallback((payload) => {
    if (!payload) return;
    setSnapshot((prev) => {
      if (!prev?.room?.auction) return prev;
      return {
        ...prev,
        room: {
          ...prev.room,
          auction: {
            ...prev.room.auction,
            state: payload.state ?? prev.room.auction.state,
            startedAt: payload.startedAt !== undefined ? payload.startedAt : prev.room.auction.startedAt,
            endsAt: payload.endsAt !== undefined ? payload.endsAt : prev.room.auction.endsAt,
            remainingMs: payload.remainingMs !== undefined ? payload.remainingMs : prev.room.auction.remainingMs
          }
        }
      };
    });
  }, []);

  const applyRtmStateDelta = useCallback((payload) => {
    const nextAuction = payload?.auction;
    if (!nextAuction) return;
    setSnapshot((prev) => {
      if (!prev?.room) return prev;
      return {
        ...prev,
        room: {
          ...prev.room,
          auction: {
            ...prev.room.auction,
            ...nextAuction
          }
        }
      };
    });
  }, []);

  const applyNominatedDelta = useCallback((payload) => {
    const nextAuction = payload?.auction;
    if (!nextAuction) return;
    if (announcementTimerRef.current) {
      clearTimeout(announcementTimerRef.current);
      announcementTimerRef.current = null;
    }
    setLastAnnouncement(null);
    const activeEntry = nextAuction.activeEntry || null;
    const activeId = activeEntry ? String(activeEntry._id) : null;

    setSnapshot((prev) => {
      if (!prev?.room) return prev;
      const nextPlayers = activeId
        ? (prev.players || []).map((p) =>
            String(p._id) === activeId
              ? {
                  ...p,
                  ...(activeEntry || {}),
                  status: 'active'
                }
              : p
          )
        : prev.players;

      return {
        ...prev,
        room: {
          ...prev.room,
          auction: {
            ...prev.room.auction,
            ...nextAuction
          }
        },
        players: nextPlayers,
        bids: []
      };
    });
  }, []);

  const applySettledDelta = useCallback((result) => {
    if (!result) return;
    const settledId = result.poolEntryId ? String(result.poolEntryId) : null;
    const settledEntry = result.poolEntry || null;

    setSnapshot((prev) => {
      if (!prev?.room) return prev;
      const round = prev.room.auction?.round || (prev.room.status === 'recall' ? 'recall' : 'main');

      const nextPlayers = settledId
        ? (prev.players || []).map((p) =>
            String(p._id) === settledId
              ? {
                  ...p,
                  ...(settledEntry || {}),
                  status: result.poolEntryStatus || result.outcome,
                  soldPrice: result.soldPrice ?? result.price ?? p.soldPrice,
                  acquiredType: result.acquiredType || p.acquiredType,
                  franchise: result.outcome === 'sold' ? (settledEntry?.franchise || result.franchise?._id || p.franchise) : p.franchise
                }
              : p
          )
        : prev.players;

      let nextFranchises = prev.franchises || [];
      if (result.outcome === 'sold' && result.franchiseUpdate && settledEntry) {
        const targetId = String(result.franchiseUpdate._id);
        nextFranchises = nextFranchises.map((f) => {
          if (String(f._id) !== targetId) return f;
          const alreadyHas = (f.players || []).some((p) => String(p._id) === String(settledEntry._id));
          const updatedPlayers = alreadyHas ? f.players : [...(f.players || []), settledEntry];
          const auctionSpend = result.franchiseUpdate.auctionSpend ?? f.auctionSpend;
          const totalSpent = (f.retentionSpend || 0) + auctionSpend - (f.tradeAdjustment || 0);
          const remaining = (f.initialPurse || 0) - totalSpent;
          const overseasCount = updatedPlayers.filter((p) => p.overseas).length;
          const roleBreakdown = updatedPlayers.reduce((acc, p) => {
            acc[p.role] = (acc[p.role] || 0) + 1;
            return acc;
          }, {});
          return {
            ...f,
            players: updatedPlayers,
            auctionSpend,
            rtmCardsRemaining: result.franchiseUpdate.rtmCardsRemaining ?? f.rtmCardsRemaining,
            totalSpent,
            remaining,
            overseasCount,
            roleBreakdown
          };
        });
      }

      let nextUnsold = prev.unsoldPlayers || [];
      if (result.outcome === 'unsold' && result.unsoldRecord) {
        const recId = String(result.unsoldRecord._id);
        const filtered = nextUnsold.filter((u) => String(u._id) !== recId);
        nextUnsold = [result.unsoldRecord, ...filtered];
      }

      return {
        ...prev,
        room: {
          ...prev.room,
          auction: {
            sessionId: null,
            round,
            state: 'idle',
            poolEntry: null,
            player: null,
            activeEntry: null,
            price: 0,
            leader: null,
            bids: [],
            startedAt: null,
            endsAt: null,
            remainingMs: 0
          }
        },
        players: nextPlayers,
        franchises: nextFranchises,
        unsoldPlayers: nextUnsold,
        bids: []
      };
    });
  }, []);

  const refresh = useCallback(async () => {
    if (!getAuthToken()) return null;
    try {
      const { data } = await api.get(`/rooms/${roomId}`);
      applySnapshot(data);
      return data;
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load auction room'));
      return null;
    }
  }, [roomId, applySnapshot]);

  useEffect(() => {
    if (ready) refresh();
  }, [ready, refresh]);

  useEffect(() => {
    const token = getAuthToken();
    if (!ready || !token || !roomId) return undefined;

    const socket = io(SOCKET_URL, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 300,
      reconnectionDelayMax: 2000
    });
    socketRef.current = socket;

    const syncServerClock = () => {
      if (!socket.connected) return;
      const sent = Date.now();
      socket.emit('time:ping', { clientSentAt: sent }, (res) => {
        if (!res?.serverNow) return;
        const recv = Date.now();
        const rtt = recv - sent;
        const offset = Math.round(res.serverNow + rtt / 2 - recv);
        clockCalibratedRef.current = true;
        setServerOffsetMs(offset);
      });
    };

    const clockInterval = setInterval(syncServerClock, 20000);

    socket.on('connect', () => {
      setConnected(true);
      syncServerClock();
      socket.emit('room:join', { roomId });
    });

    socket.on('disconnect', () => {
      setConnected(false);
    });

    socket.on('state', (snap) => {
      applySnapshot(snap);
    });

    socket.on('state:dirty', () => {
      socket.emit('state:request', { roomId });
    });

    socket.on('auction:bid', (payload) => {
      applyBidDelta(payload);
      if (payload?.bid?._id) {
        playBidSfx(`bid:${payload.bid._id}`);
      } else {
        playBidSfx();
      }
    });

    socket.on('auction:state', (payload) => {
      applyAuctionStateDelta(payload);
    });

    socket.on('auction:rtm-state', (payload) => {
      applyRtmStateDelta(payload);
    });

    socket.on('auction:nominated', (payload) => {
      if (payload?.auction) {
        applyNominatedDelta(payload);
      } else {
        socket.emit('state:request', { roomId });
      }
    });

    socket.on('room:phase', (payload) => {
      socket.emit('state:request', { roomId });
      if (payload?.status === 'main' || payload?.status === 'recall') {
        setAuctionRedirectEvent(Date.now());
        notify(
          payload.status === 'recall' ? 'Single recall round started! Redirecting to Live Auction.' : 'Main auction started! Redirecting to Live Auction.'
        );
      } else if (payload?.status === 'playing-xi') {
        notify(
          payload.autoCompleted
            ? 'All squads filled 25 players! Auction automatically completed — submit Playing XI.'
            : 'Auction ended! Playing XI submission is now open.',
          'gold'
        );
      }
    });

    socket.on('auction:pool-empty', (payload) => {
      if (payload?.message) notify(payload.message, 'gold');
    });

    socket.on('auction:settled', (result) => {
      applySettledDelta(result);
      setLastAnnouncement({ ...result, id: Date.now() });
      const settleKey = result?.poolEntryId ? `settle:${result.poolEntryId}:${result.outcome}:${result.price}` : null;
      if (result?.outcome === 'sold') {
        playSoldSfx(settleKey);
        notify(`${result.player?.name} SOLD to ${result.franchise?.shortName || result.franchise?.name}`, 'gold');
      } else if (result?.outcome === 'unsold') {
        playUnsoldSfx(settleKey);
        notify(`${result.player?.name} marked UNSOLD`, 'error');
      }
      if (announcementTimerRef.current) clearTimeout(announcementTimerRef.current);
      announcementTimerRef.current = setTimeout(() => setLastAnnouncement(null), 2800);
    });

    socket.on('room:error', (payload) => {
      if (payload?.error) notify(payload.error, 'error');
    });

    return () => {
      clearInterval(clockInterval);
      if (announcementTimerRef.current) clearTimeout(announcementTimerRef.current);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [
    ready,
    roomId,
    applySnapshot,
    applyBidDelta,
    applyAuctionStateDelta,
    applyRtmStateDelta,
    applyNominatedDelta,
    applySettledDelta,
    notify
  ]);

  const submitRtmResponse = useCallback(
    async ({ action, useRtm, amount, accept }) => {
      const socket = socketRef.current;
      if (socket && socket.connected) {
        const res = await new Promise((resolve) => {
          let settled = false;
          const timer = setTimeout(() => {
            if (!settled) {
              settled = true;
              resolve({ fallback: true });
            }
          }, 2500);
          socket.emit('rtm:respond', { roomId, action, useRtm, amount, accept }, (ack) => {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              resolve(ack || { ok: false, error: 'RTM action failed' });
            }
          });
        });

        if (!res?.fallback) {
          if (!res?.ok) {
            const err = new Error(res?.error || 'RTM action failed');
            err.response = { data: { error: res?.error || 'RTM action failed' } };
            throw err;
          }
          if (res.data?.auction) applyRtmStateDelta({ auction: res.data.auction });
          if (res.data?.settled) applySettledDelta(res.data.settled);
          return res.data;
        }
      }

      const { data } = await api.post(`/rooms/${roomId}/auction/rtm-respond`, {
        action,
        useRtm,
        amount,
        accept
      });
      if (data?.auction) applyRtmStateDelta({ auction: data.auction });
      if (data?.settled) applySettledDelta(data.settled);
      return data;
    },
    [roomId, applyRtmStateDelta, applySettledDelta]
  );

  const submitBid = useCallback(
    async ({ playerId, poolEntryId, amount, quick = false, requestId }) => {
      const socket = socketRef.current;
      if (socket && socket.connected) {
        const res = await new Promise((resolve) => {
          let settled = false;
          const timer = setTimeout(() => {
            if (!settled) {
              settled = true;
              resolve({ fallback: true });
            }
          }, 2500);
          socket.emit('bid:place', { roomId, playerId, poolEntryId, amount, quick, requestId }, (ack) => {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              resolve(ack || { ok: false, error: 'Bid rejected' });
            }
          });
        });

        if (!res?.fallback) {
          if (!res?.ok) {
            const err = new Error(res?.error || 'Bid rejected');
            err.response = { data: { error: res?.error || 'Bid rejected' } };
            throw err;
          }
          applyBidDelta(res.data);
          return res.data;
        }
      }

      const { data } = await api.post(`/rooms/${roomId}/bids`, {
        playerId,
        poolEntryId,
        amount,
        quick,
        requestId
      });
      applyBidDelta(data);
      return data;
    },
    [roomId, applyBidDelta]
  );

  const room = snapshot?.room || null;
  const franchises = snapshot?.franchises || [];
  const players = snapshot?.players || [];
  const retentions = snapshot?.retentions || [];
  const unsoldPlayers = snapshot?.unsoldPlayers || [];
  const trades = snapshot?.trades || [];
  const playingXIs = snapshot?.playingXIs || [];
  const bids = snapshot?.bids || [];
  const myFranchise = franchises.find((f) => String(f._id) === String(snapshot?.currentUserFranchise)) || null;
  const isOrganizer = Boolean(
    user?.role === 'organizer' &&
      room?.organizer &&
      String(room.organizer._id || room.organizer) === String(user.id || user._id)
  );

  return (
    <RoomContext.Provider
      value={{
        roomId,
        snapshot,
        room,
        franchises,
        players,
        retentions,
        unsoldPlayers,
        trades,
        playingXIs,
        bids,
        myFranchise,
        isOrganizer,
        connected,
        error,
        lastAnnouncement,
        clearAnnouncement: () => setLastAnnouncement(null),
        serverOffsetMs,
        auctionRedirectEvent,
        needsIdentity: !ready,
        completeIdentityJoin,
        submitBid,
        submitRtmResponse,
        applyBidDelta,
        applyAuctionStateDelta,
        applyRtmStateDelta,
        applyNominatedDelta,
        applySettledDelta,
        refresh
      }}
    >
      {children}
    </RoomContext.Provider>
  );
}
