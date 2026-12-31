import React, { useState } from 'react';
import { Link, NavLink, Outlet, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowLeftRight,
  Award,
  BarChart3,
  BrainCircuit,
  Check,
  Copy,
  Database,
  Gavel,
  Layers,
  Menu,
  RotateCcw,
  Settings,
  Shield,
  ShieldCheck,
  User,
  Users,
  X
} from 'lucide-react';
import { Brand, StatusBadge } from '../../components/Brand.jsx';
import { TeamLogo } from '../../components/TeamLogo.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { RoomProvider, useRoom } from '../../context/RoomContext.jsx';
import { api, getErrorMessage } from '../../services/api.js';
import { formatRupees, titleCase } from '../../utils/format.js';

function RoomShellInner() {
  const { id } = useParams();
  const { user, notify } = useAuth();
  const { room, franchises, myFranchise, isOrganizer, connected, error, refresh } = useRoom();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [teamPickerOpen, setTeamPickerOpen] = useState(false);
  const [dismissedPicker, setDismissedPicker] = useState(false);
  const [busySeat, setBusySeat] = useState(false);

  const isAutoMode = room?.rules?.auctioneerMode === 'auto';
  const canPickTeam = Boolean(room) && (!isOrganizer || isAutoMode);

  // Prompt participants (and host in automated mode) to pick 1 of the available teams on room entry
  const shouldShowTeamPicker =
    canPickTeam && !myFranchise && franchises.some((f) => !f.owner) && (teamPickerOpen || !dismissedPicker);

  if (error) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-red-300 text-sm">{error}</p>
        <Link to="/" className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-200 hover:border-emerald-400">
          Back to Room Lobby
        </Link>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-400">
        Opening auction room…
      </div>
    );
  }

  const navItems = [
    { to: `/room/${id}`, end: true, icon: Gavel, label: 'Live Auction' },
    { to: `/room/${id}/squad`, icon: Shield, label: 'Squad' },
    { to: `/room/${id}/franchises`, icon: Users, label: 'Franchises' },
    { to: `/room/${id}/pool`, icon: Layers, label: 'Auction Pool' },
    { to: `/room/${id}/database`, icon: Database, label: 'Master Player DB' },
    { to: `/room/${id}/retention`, icon: ShieldCheck, label: 'Retentions' },
    { to: `/room/${id}/unsold`, icon: RotateCcw, label: 'Unsold Pool' },
    { to: `/room/${id}/trades`, icon: ArrowLeftRight, label: 'Trades' },
    { to: `/room/${id}/playing-xi`, icon: Award, label: 'Playing XI' },
    { to: `/room/${id}/stats`, icon: BarChart3, label: 'Statistics' },
    { to: `/room/${id}/evaluation`, icon: BrainCircuit, label: 'AI Evaluation' },
    ...(isOrganizer ? [{ to: `/room/${id}/organizer`, icon: Settings, label: 'Organizer Desk' }] : [])
  ];

  const copyInviteLink = () => {
    const link = `${window.location.origin}/join/${room.code}?invite=${room.inviteToken}`;
    navigator.clipboard?.writeText(link);
    notify('Invitation link copied to clipboard');
  };

  const claimTeam = async (franchiseId) => {
    setBusySeat(true);
    try {
      await api.post(`/rooms/${id}/franchises/${franchiseId}/claim`);
      notify('Franchise claimed! You are ready to bid.');
      setTeamPickerOpen(false);
      await refresh();
    } catch (err) {
      notify(getErrorMessage(err, 'Could not claim team'), 'error');
    } finally {
      setBusySeat(false);
    }
  };

  const releaseTeam = async () => {
    if (!myFranchise) return;
    setBusySeat(true);
    try {
      await api.post(`/rooms/${id}/franchises/${myFranchise._id}/release`);
      notify(`Released ${myFranchise.shortName}`);
      await refresh();
    } catch (err) {
      notify(getErrorMessage(err, 'Could not release team'), 'error');
    } finally {
      setBusySeat(false);
    }
  };

  const availableCount = franchises.filter((f) => !f.owner).length;

  const SidebarContent = () => (
    <div className="flex flex-col h-full p-4">
      <div className="flex items-center justify-between mb-5">
        <Brand to="/" />
        <button type="button" className="lg:hidden text-slate-400" onClick={() => setMobileNavOpen(false)}>
          <X size={18} />
        </button>
      </div>

      <Link to="/" className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white mb-4">
        <ArrowLeft size={13} /> All Rooms
      </Link>

      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 mb-4 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Room Code</span>
          <StatusBadge status={room.status} />
        </div>
        <div className="font-display text-lg font-bold text-white leading-tight truncate">{room.name}</div>
        <div className="flex items-center justify-between">
          <code className="text-xs font-mono text-emerald-300">{room.code}</code>
          <button
            type="button"
            onClick={copyInviteLink}
            className="text-[10px] text-slate-300 hover:text-emerald-300 inline-flex items-center gap-1"
          >
            <Copy size={11} /> Invite Link
          </button>
        </div>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto pr-1">
        {navItems.map(({ to, end, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={() => setMobileNavOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition ${
                isActive
                  ? 'bg-emerald-400/15 text-emerald-300 border border-emerald-500/30'
                  : 'text-slate-300 hover:bg-slate-800/70 hover:text-white border border-transparent'
              }`
            }
          >
            <Icon size={15} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between gap-2">
        <Link to="/profile" className="min-w-0 flex items-center gap-2 hover:opacity-80">
          <span className="h-8 w-8 rounded-full bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 grid place-items-center text-xs font-bold">
            <User size={14} />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">{user?.name || 'Guest'}</div>
            <div className="text-[10px] text-slate-400 truncate">
              {myFranchise?.shortName || (isOrganizer ? 'Organizer' : 'Spectator')}
            </div>
          </div>
        </Link>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#090e1a]">
      <aside className="hidden lg:block w-64 flex-shrink-0 border-r border-slate-800/80 bg-[#0b1120]">
        <div className="sticky top-0 h-screen">
          <SidebarContent />
        </div>
      </aside>

      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-[#0b1120] border-r border-slate-800 h-full">
            <SidebarContent />
          </div>
          <div className="flex-1 bg-slate-950/70" onClick={() => setMobileNavOpen(false)} />
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#0b1120]/90 backdrop-blur px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden rounded-lg border border-slate-700 p-2 text-slate-200"
            >
              <Menu size={16} />
            </button>
            <div className="min-w-0 flex items-center gap-2.5">
              {myFranchise && <TeamLogo franchise={myFranchise} size="sm" />}
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-xl font-bold text-white truncate">{room.name}</h2>
                  <StatusBadge status={room.status} />
                  <span className="hidden md:inline-block rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                    {isAutoMode ? 'Auto Auctioneer' : 'Manual Auctioneer'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 truncate">
                  {myFranchise
                    ? `Playing as: ${myFranchise.name}${isOrganizer ? ' (Host · Start/Pause)' : ''}`
                    : isOrganizer
                      ? isAutoMode
                        ? 'Host Controls Active — Pick 1 team to play'
                        : 'Organizer / Auctioneer Controls Active'
                      : 'Spectator View — Pick an available team to bid'}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {canPickTeam && (
              myFranchise ? (
                <button
                  type="button"
                  disabled={busySeat}
                  onClick={releaseTeam}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-amber-400"
                >
                  Release {myFranchise.shortName}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setTeamPickerOpen(true)}
                  className="rounded-lg bg-emerald-400 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-300"
                >
                  Pick a Team ({availableCount} open)
                </button>
              )
            )}

            <span
              className={`hidden sm:inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider ${
                connected
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
              {connected ? 'Live Sync' : 'Reconnecting'}
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto space-y-4">
          {room.status === 'retention' && !room.retentionLocked && (
            <div className="rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="text-sky-100">
                <strong className="text-sky-300">Retention Phase Open:</strong>{' '}
                {isOrganizer
                  ? 'Teams are selecting retention players from their current squads. Lock retentions or open Main Auction from Organizer Desk when ready.'
                  : myFranchise
                    ? `Review ${myFranchise.shortName}'s current squad and choose which players to retain before bidding begins.`
                    : 'Pick an available IPL team to view your current squad and select retention players.'}
              </div>
              <Link
                to={`/room/${id}/retention`}
                className="rounded-lg bg-sky-400 px-3 py-1.5 font-bold text-slate-950 hover:bg-sky-300 flex-shrink-0"
              >
                Open Retentions →
              </Link>
            </div>
          )}
          <Outlet />
        </main>
      </div>

      {shouldShowTeamPicker && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
          onClick={() => {
            setTeamPickerOpen(false);
            setDismissedPicker(true);
          }}
        >
          <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-[#0f172a] p-6 space-y-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">Room Seat Selection</p>
                <h3 className="font-display text-3xl font-bold text-white">Pick 1 of {franchises.length} IPL Teams</h3>
                <p className="text-xs text-slate-400 mt-0.5">Once a team is picked by a player, no other player can choose it.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTeamPickerOpen(false);
                  setDismissedPicker(true);
                }}
                className="text-slate-400 hover:text-white"
              >
                <X size={20} />
              </button>
            </div>
            <div className="grid sm:grid-cols-2 gap-3 max-h-[60vh] overflow-y-auto pr-1">
              {franchises.map((f) => {
                const taken = Boolean(f.owner);
                return (
                  <button
                    key={f._id}
                    type="button"
                    disabled={taken || busySeat}
                    onClick={() => claimTeam(f._id)}
                    className={`rounded-xl border p-3.5 text-left transition flex items-center justify-between gap-3 ${
                      taken
                        ? 'border-slate-800 bg-slate-950/50 opacity-50 cursor-not-allowed'
                        : 'border-slate-700 bg-slate-900/80 hover:border-emerald-400'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <TeamLogo franchise={f} size="md" />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate">{f.name}</div>
                        <div className="text-[11px] text-slate-400">
                          {taken ? `Taken by ${f.owner.name}` : `Available · ${formatRupees(f.remaining)}`}
                        </div>
                      </div>
                    </div>
                    {!taken ? (
                      <span className="rounded-lg bg-emerald-400/15 border border-emerald-400/40 px-2.5 py-1 text-[11px] font-bold text-emerald-300 inline-flex items-center gap-1">
                        <Check size={12} /> Pick
                      </span>
                    ) : (
                      <span className="rounded-lg border border-slate-700 px-2 py-0.5 text-[10px] text-slate-500">Taken</span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => {
                  setTeamPickerOpen(false);
                  setDismissedPicker(true);
                }}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-300 hover:text-white"
              >
                Watch as Spectator instead
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function RoomShell() {
  const { id } = useParams();
  return (
    <RoomProvider roomId={id}>
      <RoomShellInner />
    </RoomProvider>
  );
}
