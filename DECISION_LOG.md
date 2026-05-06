# Decision Log

## What I built

### Task 1 — Market Statistics Component (`MarketStats.tsx`)

A pure presentational component that receives the already-fetched `markets` array and `loading` boolean from `App.tsx` and derives total / active / suspended counts directly from the data. It renders a three-card row that updates in real time whenever the market list or its suspension states change.

### Task 2 — Manual Suspension API

**Backend route** (`routes/markets.ts`): the `PUT /api/markets/:id/suspension` stub now validates that `marketId` is a number and that `forceSuspended` is `true`, `false`, or `null`. It returns 400 for bad input, 404 if the market isn't found, and 200 `{ success: true }` on success.

**Service method** (`marketService.ts`): `updateManualSuspension` maps the JS `boolean | null` to `1 / 0 / NULL` for MySQL. The `updated_at` column is handled automatically by the `ON UPDATE CURRENT_TIMESTAMP` schema definition, so there is no need to pass it explicitly.

**Frontend**: `useMarkets.ts` already called `api.updateManualSuspension` and already passed `null` for the clear-override path. The only change was updating the `api.ts` type signature from `suspended: boolean` to `suspended: boolean | null`, which made the existing call type-correct. The if/else branch was also collapsed into a single call.

### Task 3 — Player / Team Search

Added a text `<input>` to `MarketFilters.tsx` wired to the existing `filters.search` field. The backend's `getFilteredMarkets` already had a `search` param with a `LIKE` query on `p.name` and `p.team_nickname` — no backend changes were needed.

### Task 4 — SQL Performance (secondary)

Replaced the N+1 query pattern in `marketService.ts`. The original code ran one `SELECT MIN/MAX` query per market row for low/high lines, and up to three more per market for suspension logic (optimal-line check, then probability check). For ~100 markets that was 300–400 round trips.

The new implementation folds all of that into a single query using two LEFT JOINs against subqueries:

- `agg` — a `GROUP BY` subquery that pre-computes `MIN(line)` and `MAX(line)` per `(player_id, stat_type_id)`
- `opt` — a join back to `alternates` on `line = m.line` to fetch the optimal-line odds in the same pass

Suspension logic is now a SQL `CASE` expression evaluated per row. This reduces the query count for any page load from O(n) to O(1).

### Task 5 — Suspension Logic Bug (secondary)

The bug was a boundary condition in the probability check. The brief says a market should be suspended when **all** probabilities are ≤ 40%. The original code checked:

```typescript
const hasValidProbability = [under_odds, over_odds, push_odds].some(p => p >= 0.4);
return !hasValidProbability;
```

Using `>= 0.4` meant a market was treated as active if any probability was exactly `0.4`. For example, Cameron Oliver rebounds (`under=0.378, over=0.400, push=0.223`) would show as active because `0.4 >= 0.4` is true — even though all three values are ≤ 0.4 and the market should be suspended. The fix is `> 0.4` for the active check, or equivalently `<= 0.4` for the suspend condition as written in the SQL CASE expression.

### Task 6 — Race Condition (secondary)

`useMarkets.ts` maintains a `pendingToggles` state (`Set<number>`). When a toggle request starts the market ID is added to the set; it is removed in `finally` so it is always cleaned up even if the request throws. The set is passed down to `MarketTable`, which disables the button and shows `…` for any market currently in the set.

A `useState` is used rather than `useRef` so that adding/removing a market ID triggers a re-render and the disabled state is reflected immediately in the UI. An earlier version used `useRef` to avoid re-renders, but that meant the button was never visually disabled — defeating the purpose.

---

## Things I considered but decided against

**Debouncing the search input** — a debounce on the search field would reduce API calls while typing. I left it out because each keystroke already goes through the existing `useEffect([filters])` path, the backend query is fast (especially after the SQL optimisation), and adding debounce would require a dependency or non-trivial hook plumbing. For an assessment codebase this felt like premature complexity.

**Moving the `filterOptions` query to a cheaper endpoint** — the `/filterOptions` route currently calls `getAllMarketsWithDetails()`, which is the expensive full-join query. A purpose-built query with `SELECT DISTINCT` on players and stat_types would be faster. I kept it as-is because the overall query performance is now acceptable after the SQL refactor, and duplicating the query plumbing was not required by the brief.

---

## Where AI helped and where it didn't

The AI (Claude Code) was used throughout and was most useful for:

- Quickly identifying the N+1 pattern and structuring the replacement SQL with two LEFT JOIN subqueries
- Generating the boilerplate for `MarketStats.tsx` and CSS
- Catching the missing `null` path in the `toggleSuspension` API call

Places I modified or rejected AI output:

- The first SQL draft used a correlated subquery for the optimal-line check rather than a JOIN, which would have still been O(n). Rewrote to use a flat LEFT JOIN.
- The race-condition fix initially used `useRef` to avoid re-renders, but that meant the button was never visually disabled. Switched to `useState` so the disabled state renders correctly, and moved the guard to the button itself rather than dropping clicks silently.
- The `updateManualSuspension` original stub passed `updated_at` explicitly; removed it since the schema handles it automatically.
- AI named the suspension body field `suspended` — renamed to `forceSuspended` to better reflect the three-state semantics (`true` = force suspended, `false` = force active, `null` = defer to rules).
- AI initially described the task 5 bug as a `LIMIT 1` non-determinism issue. After checking the data and original logic more carefully, the real bug was a `>= 0.4` boundary condition that incorrectly treated a probability of exactly `0.4` as valid.

---

## What I'd do differently with more time

- **Add indexes on `alternates(player_id, stat_type_id, line)`** — the `opt` JOIN hits that triple column key; the migration only creates `idx_alternates_player_stat` on `(player_id, stat_type_id)`. Adding `line` to the index would make the JOIN a covering index scan.
- **Dedicated `/filterOptions` query** — replace the full-detail query with `SELECT DISTINCT` queries for positions and stat types.
- **Optimistic suspension revert accuracy** — when clearing a manual override the optimistic UI falls back to `market_suspended === 1`, which misses the probability-based suspension rules. A full revert would require a re-fetch from the server; a comment in the code notes this approximation.
- **Tests** — the Jest infrastructure is in place but no tests were written for the new code paths.
