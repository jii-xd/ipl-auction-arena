# IPL Auction Arena — REST & Socket.IO API Reference

Base URL: `http://localhost:4000/api`

All protected routes require `Authorization: Bearer <JWT>`.

## Authentication
- `POST /auth/register` — `{ name, email, password, role: "organizer" | "owner" | "spectator" }`
- `POST /auth/login` — `{ email, password }`
- `GET /auth/me` — Current authenticated user profile
- `PATCH /auth/me` — Update display name, favorite team, bio, avatar, or password

## Master Player Database
- `GET /players` — Search & filter master players (`search`, `role`, `nationality`, `overseas`, `capped`, `previousFranchise`)
- `GET /players/:playerId?roomId=...` — Full player profile + optional room auction history
- `POST /players` *(Organizer)* — Create master player record
- `PATCH /players/:playerId` *(Organizer)* — Edit master player record
- `DELETE /players/:playerId` *(Organizer)* — Delete unattached master player
- `POST /players/import` *(Organizer)* — Bulk import CSV or `.xlsx` via `{ filename, contentBase64 | csvText, roomId? }`

## Auction Rooms & Franchises
- `GET /rooms` — List public rooms and rooms the user owns/joined
- `POST /rooms` *(Organizer)* — Create public/private room with configurable rules
- `POST /rooms/join` — Join room by `{ code }` or `{ inviteToken }`
- `GET /rooms/:id` — Full authoritative room snapshot (room, franchises, pool, retentions, unsold, trades, Playing XIs, bids)
- `PATCH /rooms/:id/rules` *(Organizer)* — Update purse, squad limits, quick bids, retention slabs, sets, trading rules, XI constraints
- `POST /rooms/:id/franchises` *(Organizer)* — Add franchise & initial `PurseTransaction`
- `PUT /rooms/:id/franchises/:franchiseId/owner` *(Organizer)* — Assign Franchise Owner by email

## Room Pool & Retention
- `POST /rooms/:id/players` *(Organizer)* — Create master player + add to room pool
- `POST /rooms/:id/pool/add` *(Organizer)* — Add existing master players to room pool
- `POST /rooms/:id/pool/import` *(Organizer)* — Import CSV/XLSX directly into master DB + room pool
- `PATCH /rooms/:id/pool/:poolEntryId` *(Organizer)* — Edit set, order, or base price
- `DELETE /rooms/:id/pool/:poolEntryId` *(Organizer)* — Remove unprocessed player from pool
- `POST /rooms/:id/pool/reorder` *(Organizer)* — Persist ordered array of `poolEntryId`s
- `POST /rooms/:id/retention/load-squads` *(Organizer)* — Load previous-franchise squads into `pool` status
- `POST /rooms/:id/retention` *(Owner / Organizer)* — Submit retention candidates; system applies fixed 2025 slabs
- `POST /rooms/:id/retention/lock` *(Organizer)* — Lock retentions, record `PurseTransaction`s, release unretained players to main auction pool

## Live Auction Engine
- `POST /rooms/:id/nominate` *(Organizer)* — Nominate player (`{ poolEntryId }`)
- `POST /rooms/:id/auction/start` *(Organizer)* — Start bidding & countdown timer
- `POST /rooms/:id/auction/pause` *(Organizer)* — Pause bidding & freeze remaining clock
- `POST /rooms/:id/auction/resume` *(Organizer)* — Resume bidding
- `POST /rooms/:id/bids` *(Franchise Owner)* — Atomic server-validated bid (`{ playerId, poolEntryId, amount, quick, requestId }`)
- `POST /rooms/:id/auction/settle` *(Organizer)* — Mark `sold` or `unsold` (`{ outcome, addToUnsold }`)
- `POST /rooms/:id/auction/correct` *(Organizer)* — Error correction (`undo_last_bid`, `revert_last_settlement`, `cancel_nomination`)

## Unsold Pool, Lifecycle, Trading, Playing XI, Stats & AI Evaluation
- `GET /rooms/:id/unsold` — List/filter unsold players
- `PATCH /rooms/:id/unsold/:poolEntryId` *(Organizer)* — Toggle `addToUnsoldPool` and edit `recallBasePrice`
- `POST /rooms/:id/transitions/:phase` *(Organizer)* — `retention`, `main`, `recall`, `close-recall`, `playing-xi`, `complete`
- `POST /rooms/:id/trades` *(Owner)* — Propose `player_for_player`, `player_plus_cash`, `multi_player`, or `player_for_cash` trade
- `POST /rooms/:id/trades/:tradeId/decide` — Approve, reject, or cancel trade
- `POST /rooms/:id/playing-xi` *(Owner)* — Submit validated 11-player XI (`players`, `captain`, `viceCaptain`, `wicketkeeper`)
- `GET /rooms/:id/playing-xi` — View all submitted franchise Playing XIs
- `GET /rooms/:id/stats` — Room statistics, top buys, highest spenders, purse comparisons
- `GET /rooms/:id/transactions` — Complete integer purse ledger
- `GET /rooms/:id/activity` — Audit log feed
- `POST /rooms/:id/evaluation-prompt` *(Organizer)* — Save custom evaluation prompt
- `POST /rooms/:id/evaluations/run` *(Organizer)* — Generate 16-dimension team evaluation (all/single, squad/Playing XI)
- `GET /rooms/:id/evaluations` — View stored evaluation history

## Socket.IO Events
- Client → Server: `room:join` (`{ roomId }`), `state:request` (`{ roomId }`)
- Server → Client: `state` (full snapshot), `state:dirty`, `auction:nominated`, `auction:state`, `auction:bid`, `auction:settled`, `auction:corrected`, `trade:updated`, `xi:submitted`, `retention:updated`, `retention:locked`, `room:phase`, `room:error`
