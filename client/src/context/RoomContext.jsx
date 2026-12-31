import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { api, getAuthToken, getErrorMessage, SOCKET_URL } from '../services/api.js';
import { useAuth } from './AuthContext.jsx';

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
  const [ready, setReady] = useState(() => Boolean(getAuthToken()));
  const socketRef = useRef(null);
  const lastPhaseRef = useRef(null);

  useEffect(() => {
    if (getAuthToken()) {
      setReady(true);
      return;
    }
    ensureGuestSession({ role: 'spectator' })
      .then(() => setReady(true))
      .catch((err) => setError(getErrorMessage(err, 'Could not initialize guest session')));
  }, [ensureGuestSession]);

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

    socket.on('room:phase', (payload) => {
      socket.emit('state:request', { roomId });
      if (payload?.status === 'main' || payload?.status === 'recall') {
        setAuctionRedirectEvent(Date.now());
        notify(
          payload.status === 'recall' ? 'Single recall round started! Redirecting to Live Auction.' : 'Main auction started! Redirecting to Live Auction.'
        );
      }
    });

    socket.on('auction:state', (payload) => {
      socket.emit('state:request', { roomId });
      if (payload?.state === 'live') {
        setAuctionRedirectEvent(Date.now());
      }
    });

    socket.on('trade:updated', () => {
      socket.emit('state:request', { roomId });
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
  }, [ready, roomId, applySnapshot, notify]);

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
        refresh
      }}
    >
      {children}
    </RoomContext.Provider>
  );
}
