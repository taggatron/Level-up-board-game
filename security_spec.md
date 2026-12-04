# Security Spec

## 1. Data Invariants
- A game document must exist before a user can join it.
- A game's board is an array of exactly 16 elements (or a map).
- Only game members can update the game state.
- Updates must only alter permitted fields depending on the action (e.g., `turn`, `board`, `winner`, `status`, `players`).

## 2. Dirty Dozen Payloads
1. Empty payload.
2. Missing ID.
3. Huge string ID.
4. Payload modifying `createdAt`.
5. Joining a game with a full `players` list or overwriting `players[0]`.
6. Making a move out of turn.
7. Making a move after game is `finished`.
8. Updating `status` to an invalid string.
9. Modifying `winner` without a valid check.
10. Unauthenticated write.
11. Array out of bounds or extra keys.
12. Updating `players` as an unauthorized user.

## 3. Test Runner
We will build `firestore.rules.test.ts` to verify these rules later.
