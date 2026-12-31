import React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext.jsx';
import { useRoom } from './context/RoomContext.jsx';
import { AuthPage } from './pages/AuthPage.jsx';
import { RoomsLobbyPage } from './pages/RoomsLobbyPage.jsx';
import { ProfileSettingsPage } from './pages/ProfileSettingsPage.jsx';
import { MasterPlayersPage } from './pages/MasterPlayersPage.jsx';
import { RoomShell } from './pages/room/RoomShell.jsx';
import { LiveAuctionPage } from './pages/room/LiveAuctionPage.jsx';
import { SquadPage } from './pages/room/SquadPage.jsx';
import { FranchisesPage } from './pages/room/FranchisesPage.jsx';
import { AuctionPoolPage } from './pages/room/AuctionPoolPage.jsx';
import { RetentionPage } from './pages/room/RetentionPage.jsx';
import { UnsoldPoolPage } from './pages/room/UnsoldPoolPage.jsx';
import { TradesPage } from './pages/room/TradesPage.jsx';
import { PlayingXIPage } from './pages/room/PlayingXIPage.jsx';
import { StatsPage } from './pages/room/StatsPage.jsx';
import { EvaluationPage } from './pages/room/EvaluationPage.jsx';
import { OrganizerDeskPage } from './pages/room/OrganizerDeskPage.jsx';

function RoomDatabaseRoute() {
  const { id } = useParams();
  const { refresh } = useRoom();
  return <MasterPlayersPage roomId={id} onAddedToRoom={refresh} />;
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<RoomsLobbyPage />} />
        <Route path="/lobby" element={<RoomsLobbyPage />} />
        <Route path="/join/:code" element={<RoomsLobbyPage />} />
        <Route path="/auth" element={<AuthPage />} />
        <Route path="/players" element={<MasterPlayersPage />} />
        <Route path="/profile" element={<ProfileSettingsPage />} />
        <Route path="/room/:id" element={<RoomShell />}>
          <Route index element={<LiveAuctionPage />} />
          <Route path="squad" element={<SquadPage />} />
          <Route path="franchises" element={<FranchisesPage />} />
          <Route path="pool" element={<AuctionPoolPage />} />
          <Route path="database" element={<RoomDatabaseRoute />} />
          <Route path="retention" element={<RetentionPage />} />
          <Route path="unsold" element={<UnsoldPoolPage />} />
          <Route path="trades" element={<TradesPage />} />
          <Route path="playing-xi" element={<PlayingXIPage />} />
          <Route path="stats" element={<StatsPage />} />
          <Route path="evaluation" element={<EvaluationPage />} />
          <Route path="organizer" element={<OrganizerDeskPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default function RootApp() {
  return (
    <AuthProvider>
      <App />
    </AuthProvider>
  );
}
