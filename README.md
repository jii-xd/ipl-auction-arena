# IPL Auction Arena

A full-stack, real-time multiplayer IPL fantasy auction platform built with **React, Vite, Tailwind CSS, Express, MongoDB/Mongoose, and Socket.IO**. All financial values use exact integer rupees (never floating-point arithmetic), and all auction state, concurrency locks, and validation live authoritatively on the server.

## Prerequisites

- **Node.js 20+** (tested on Node v22.19.0)
- **MongoDB 7+** locally on port `27017` (standalone or replica set) **or** Docker Desktop (`docker compose up -d`)

## Local Setup

1. **Start MongoDB**:
   - If using local MongoDB already installed on Windows/macOS, ensure `mongod` is listening on `127.0.0.1:27017`.
   - Or start the Docker Compose replica set:
     ```bash
     docker compose up -d
     ```
2. **Environment Configuration**:
   - Copy `server/.env.example` to `server/.env` (a local `server/.env` is already configured for `mongodb://127.0.0.1:27017/ipl-auction-arena`).
   - If using Docker Compose replica set, set `MONGODB_URI=mongodb://127.0.0.1:27017/ipl-auction-arena?replicaSet=rs0`.
   - Set a strong `JWT_SECRET` before sharing any environment.
3. **Install Dependencies**:
   ```bash
   npm install
   npm --prefix server install
   npm --prefix client install
   ```
4. **Seed Sample Data**:
   ```bash
   npm run seed
   ```
   Seeded local accounts (password `Arena2025!`):
   - **Organizer**: `organizer@arena.local`
   - **Franchise Owners (10 teams)**: `owner1@arena.local` through `owner10@arena.local`
   - **Spectator**: `spectator@arena.local`
   - **Public Mock Room Code**: `ARENA25` (45 sample IPL player profiles clearly marked `statsSource: "sample"`).
5. **Run Application Locally**:
   ```bash
   npm run dev
   ```
   - Frontend: `http://localhost:5178`
   - Backend API & Socket.IO: `http://localhost:4000` (`http://localhost:4000/api/health`)

## Running a Mock Auction End-to-End

1. Sign in as **Organizer** (`organizer@arena.local` / `Arena2025!`) and open room `ARENA25`.
2. Use **Retentions** (optional) to load previous-season squads, let franchise owners select retention candidates using the 2025 fixed slabs (`₹18 Cr / ₹14 Cr / ₹11 Cr / ₹18 Cr / ₹14 Cr` capped, `₹4 Cr` uncapped), and lock retentions.
3. Open **Organizer Desk** → **Open Main Auction**.
4. Nominate players manually from **Live Auction** or **Auction Pool**, then click **Start Bidding**.
5. Sign in as franchise owners (`owner1@arena.local`, `owner2@arena.local`, etc.) in separate browser windows to place synchronized standard bids and confirmed quick bids (`+₹2 Cr`, `+₹5 Cr`, `+₹10 Cr`).
6. Mark players **SOLD** or **UNSOLD** (explicitly choosing *Add to Unsold Pool* or *Do Not Add*).
7. After processing the main pool, open the **Single Recall Round** from **Unsold Pool** or **Organizer Desk**, optionally edit recall base prices, nominate recalled players, and close recall.
8. Conduct pre-auction or post-auction **Trades** (`player_for_player`, `player_plus_cash`, `multi_player`, `player_for_cash`).
9. Once every franchise meets minimum squad size (11), transition to **Playing XI** submission, let every franchise submit their ordered XI (Captain, Vice-Captain, Wicketkeeper), and run the **16-Dimension AI Team Evaluation**.

## Tests & Production Build

- Run backend unit + integration tests:
  ```bash
  npm test
  ```
- Run frontend utility tests:
  ```bash
  npm --prefix client test
  ```
- Build frontend bundle:
  ```bash
  npm --prefix client run build
  ```

See [API Documentation](docs/API.md) for the complete REST & Socket.IO reference.
