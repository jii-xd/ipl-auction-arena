import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { api, getAuthToken, getErrorMessage, SOCKET_URL } from '../services/api.js';
import { isPlaceholderGuestName, useAuth } from './AuthContext.jsx';

const RoomContext = createContext(null);

export const useRoom = () => useContext(RoomContext);

export function RoomProvider({ roomId, children }) {
  const { user, ensureGuestSession, notify } = useAuth();
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState('');
  const [connected, setConnected] = useState(false);
  const [lastAnnouncement, setLastAnnouncement] = useState(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [auctionRedirectEvent, setAuctionRedirectEvent] = useState(0);
  const [ready, setReady] = useState(() => Boolean(getAuthToken() && !isPlaceholderGuestName(user?.name)));
  const socketRef = useRef(null);
  const lastPhaseRef = useRef(null);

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
      await ensureGuestSession({ name: clean, role: 'spectator' });
      setReady(true);
    },
    [ensureGuestSession]
  );

  const applySnapshot = useCallback((nextSnap) => {
    if (nextSnap?.serverNow) {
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
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnected(true);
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
    });

    socket.on('auction:state', (payload) => {
      applyAuctionStateDelta(payload);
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
      setLastAnnouncement({ ...result, id: Date.now() });
      if (result?.outcome === 'sold') {
        notify(`${result.player?.name} SOLD to ${result.franchise?.shortName || result.franchise?.name}`, 'gold');
      } else if (result?.outcome === 'unsold') {
        notify(`${result.player?.name} marked UNSOLD`, 'error');
      }
      setTimeout(() => setLastAnnouncement(null), 6500);
    });

    socket.on('room:error', (payload) => {
      if (payload?.error) notify(payload.error, 'error');
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [ready, roomId, applySnapshot, applyBidDelta, applyAuctionStateDelta, notify]);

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
        serverOffsetMs,
        auctionRedirectEvent,
        needsIdentity: !ready,
        completeIdentityJoin,
        applyBidDelta,
        applyAuctionStateDelta,
        refresh
      }}
    >
      {children}
    </RoomContext.Provider>
  );
}
