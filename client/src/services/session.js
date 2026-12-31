const TOKEN_KEY = 'arena-token';
const USER_KEY = 'arena-user';
const ROOM_SESSIONS_KEY = 'arena-room-sessions';
const TAB_ISOLATED_KEY = 'arena-tab-isolated';

function getSafeStorage(kind) {
  try {
    return typeof globalThis !== 'undefined' ? globalThis[kind] || null : null;
  } catch {
    return null;
  }
}

export function extractRoomLookupKeys(pathname = '', search = '') {
  const keys = [];
  const roomMatch = String(pathname || '').match(/\/room\/([a-f0-9]{12,})/i);
  if (roomMatch) keys.push(roomMatch[1]);

  const joinMatch = String(pathname || '').match(/\/join\/([A-Za-z0-9_-]+)/i);
  if (joinMatch) keys.push(`CODE:${joinMatch[1].toUpperCase()}`);

  if (search) {
    try {
      const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
      const qCode = params.get('code');
      if (qCode) keys.push(`CODE:${qCode.trim().toUpperCase()}`);
    } catch {
      // Ignore malformed query string
    }
  }
  return keys;
}

function readRoomSessionsMap(local) {
  if (!local) return {};
  try {
    const raw = local.getItem(ROOM_SESSIONS_KEY);
    return raw ? JSON.parse(raw) || {} : {};
  } catch {
    return {};
  }
}

function writeRoomSessionsMap(local, map) {
  if (!local) return;
  try {
    const entries = Object.entries(map).slice(-30);
    local.setItem(ROOM_SESSIONS_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota errors
  }
}

export function isTabIsolated(session = getSafeStorage('sessionStorage')) {
  return Boolean(session && session.getItem(TAB_ISOLATED_KEY) === '1');
}

export function bootstrapTabSession({
  session = getSafeStorage('sessionStorage'),
  local = getSafeStorage('localStorage'),
  pathname = typeof window !== 'undefined' ? window.location.pathname : '',
  search = typeof window !== 'undefined' ? window.location.search : ''
} = {}) {
  if (session) {
    const tabToken = session.getItem(TOKEN_KEY) || '';
    const tabUserRaw = session.getItem(USER_KEY);
    if (tabToken && tabUserRaw) {
      try {
        return { token: tabToken, user: JSON.parse(tabUserRaw) };
      } catch {
        // Fall through if corrupted
      }
    }
    if (isTabIsolated(session)) {
      return { token: '', user: null };
    }
  }

  if (local) {
    const lookupKeys = extractRoomLookupKeys(pathname, search);
    const roomMap = readRoomSessionsMap(local);
    for (const key of lookupKeys) {
      const candidate = roomMap[key];
      if (candidate?.token && candidate?.user) {
        if (session) {
          session.setItem(TOKEN_KEY, candidate.token);
          session.setItem(USER_KEY, JSON.stringify(candidate.user));
        }
        return candidate;
      }
    }

    const savedToken = local.getItem(TOKEN_KEY) || '';
    const savedUserRaw = local.getItem(USER_KEY);
    if (savedToken && savedUserRaw) {
      try {
        const parsedUser = JSON.parse(savedUserRaw);
        if (session) {
          session.setItem(TOKEN_KEY, savedToken);
          session.setItem(USER_KEY, savedUserRaw);
        }
        return { token: savedToken, user: parsedUser };
      } catch {
        // Ignore invalid JSON
      }
    }
  }

  return { token: '', user: null };
}

export function getActiveToken(opts) {
  return bootstrapTabSession(opts).token || '';
}

export function getActiveUser(opts) {
  return bootstrapTabSession(opts).user || null;
}

export function saveActiveSession(
  token,
  user,
  {
    roomId = null,
    roomCode = null,
    session = getSafeStorage('sessionStorage'),
    local = getSafeStorage('localStorage')
  } = {}
) {
  const userJson = JSON.stringify(user);
  if (session) {
    session.setItem(TOKEN_KEY, token);
    session.setItem(USER_KEY, userJson);
  }

  if (local && !isTabIsolated(session)) {
    local.setItem(TOKEN_KEY, token);
    local.setItem(USER_KEY, userJson);
    if (roomId || roomCode) {
      const map = readRoomSessionsMap(local);
      if (roomId) map[String(roomId)] = { token, user };
      if (roomCode) map[`CODE:${String(roomCode).trim().toUpperCase()}`] = { token, user };
      writeRoomSessionsMap(local, map);
    }
  }
}

export function rememberRoomSession(
  roomId,
  roomCode = null,
  {
    session = getSafeStorage('sessionStorage'),
    local = getSafeStorage('localStorage')
  } = {}
) {
  if (isTabIsolated(session)) return;
  const active = bootstrapTabSession({ session, local });
  if (!active.token || !active.user) return;
  saveActiveSession(active.token, active.user, { roomId, roomCode, session, local });
}

export function switchToNewPlayerInThisTab({ session = getSafeStorage('sessionStorage') } = {}) {
  if (!session) return;
  session.removeItem(TOKEN_KEY);
  session.removeItem(USER_KEY);
  session.setItem(TAB_ISOLATED_KEY, '1');
}

export function clearUnauthorizedSession({
  rejectedToken = '',
  session = getSafeStorage('sessionStorage'),
  local = getSafeStorage('localStorage')
} = {}) {
  if (session) {
    session.removeItem(TOKEN_KEY);
    session.removeItem(USER_KEY);
  }
  if (local && !isTabIsolated(session)) {
    const localToken = local.getItem(TOKEN_KEY) || '';
    if (!rejectedToken || localToken === rejectedToken) {
      local.removeItem(TOKEN_KEY);
      local.removeItem(USER_KEY);
    }
    if (rejectedToken) {
      const map = readRoomSessionsMap(local);
      let changed = false;
      for (const [k, v] of Object.entries(map)) {
        if (v?.token === rejectedToken) {
          delete map[k];
          changed = true;
        }
      }
      if (changed) writeRoomSessionsMap(local, map);
    }
  }
}

export function clearAllSessions({
  session = getSafeStorage('sessionStorage'),
  local = getSafeStorage('localStorage')
} = {}) {
  if (session) {
    session.removeItem(TOKEN_KEY);
    session.removeItem(USER_KEY);
    session.removeItem(TAB_ISOLATED_KEY);
  }
  if (local) {
    local.removeItem(TOKEN_KEY);
    local.removeItem(USER_KEY);
    local.removeItem(ROOM_SESSIONS_KEY);
  }
}
