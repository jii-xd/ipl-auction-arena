import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bootstrapTabSession,
  clearUnauthorizedSession,
  rememberRoomSession,
  saveActiveSession,
  switchToNewPlayerInThisTab
} from './session.js';

function createMemStorage() {
  const map = new Map();
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    }
  };
}

test('organizer and player sessions survive page refresh, closed-tab reopen, and multi-tab switching', () => {
  const local = createMemStorage();
  const tab1Session = createMemStorage();
  const orgUser = { _id: 'org1', id: 'org1', name: 'OrgHost', role: 'organizer' };

  // 1. Organizer hosts room in Tab 1
  saveActiveSession('org-jwt', orgUser, {
    roomId: '67890abcdef1234567890abc',
    roomCode: 'HOST01',
    session: tab1Session,
    local
  });

  // 2. Organizer refreshes Tab 1 -> keeps exact same organizer identity
  let refreshedOrg = bootstrapTabSession({
    session: tab1Session,
    local,
    pathname: '/room/67890abcdef1234567890abc'
  });
  assert.equal(refreshedOrg.token, 'org-jwt');
  assert.equal(refreshedOrg.user.role, 'organizer');
  assert.equal(refreshedOrg.user.name, 'OrgHost');

  // 3. Open Tab 2 in same browser and switch to a separate test player without overwriting Tab 1 Organizer
  const tab2Session = createMemStorage();
  switchToNewPlayerInThisTab({ session: tab2Session });
  const playerUser = { _id: 'p2', id: 'p2', name: 'Virat', role: 'spectator' };
  saveActiveSession('p2-jwt', playerUser, {
    roomId: '67890abcdef1234567890abc',
    roomCode: 'HOST01',
    session: tab2Session,
    local
  });

  // Refresh Tab 1 (Organizer) AND Tab 2 (Player) -> neither leaks into the other!
  refreshedOrg = bootstrapTabSession({ session: tab1Session, local, pathname: '/room/67890abcdef1234567890abc' });
  const refreshedP2 = bootstrapTabSession({ session: tab2Session, local, pathname: '/room/67890abcdef1234567890abc' });
  assert.equal(refreshedOrg.token, 'org-jwt');
  assert.equal(refreshedOrg.user._id, 'org1');
  assert.equal(refreshedP2.token, 'p2-jwt');
  assert.equal(refreshedP2.user._id, 'p2');

  // 4. Close Tab 1 completely and reopen room URL or invite URL -> restores Organizer automatically
  const reopenedOrgTab = createMemStorage();
  const restoredOrg = bootstrapTabSession({
    session: reopenedOrgTab,
    local,
    pathname: '/room/67890abcdef1234567890abc'
  });
  assert.equal(restoredOrg.token, 'org-jwt');
  assert.equal(restoredOrg.user._id, 'org1');

  // 5. Real separate browser for Player -> closes tab and reopens via invite link -> restores Player automatically
  const playerLocal = createMemStorage();
  const playerTabA = createMemStorage();
  saveActiveSession('virat-jwt', playerUser, { session: playerTabA, local: playerLocal });
  rememberRoomSession('67890abcdef1234567890abc', 'HOST01', { session: playerTabA, local: playerLocal });

  const playerTabB = createMemStorage();
  const restoredPlayer = bootstrapTabSession({
    session: playerTabB,
    local: playerLocal,
    pathname: '/join/HOST01',
    search: '?invite=tok123'
  });
  assert.equal(restoredPlayer.token, 'virat-jwt');
  assert.equal(restoredPlayer.user.name, 'Virat');

  // 6. Unauthorized token clears cleanly when rejected
  clearUnauthorizedSession({ rejectedToken: 'virat-jwt', session: playerTabB, local: playerLocal });
  assert.equal(bootstrapTabSession({ session: playerTabB, local: playerLocal }).token, '');
});
