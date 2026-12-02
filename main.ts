// Stocks race bot: single disciplined pattern — 60-minute trend rider.
//
// Entry: a symbol's 60-bar return is strong, its price sits above its fast
// EMA, the fast EMA sits above the slow EMA, and the whole traded universe
// drifts up (regime gate). Exit: tight stop-loss, or a fixed time stop.
// No take-profit, no trailing stop, no trend-break exit: the grid showed all
// three cut the long rally rides that carry the profit. No averaging down:
// a new slice is only added at or above the entry price of every open slice.
// SPYX is never traded: its typical 60-minute move is below the round-trip
// cost, so it cannot pay for itself.
//
// Everything is a pure function of the batches: no clock, no randomness,
// no network, no files. Two runs on the same data give the same orders.
import { runBars } from "./vendor/makefun-bars.ts";
import type { BarsState, Batch, OrderInput } from "./vendor/makefun-bars.ts";

// ---- final constants (C3, validated — see ../VALIDATION.md) ----
const MOM_RET60_BPS = 45;
const REGIME_MIN_BPS = 30;
const STOP_LOSS_BPS = 55;
const TIME_STOP_BARS = 300;
const COOLDOWN_BARS = 10;
const SLICE_NOTIONAL = 200_000_000n; // $200 in quote units
const MAX_OPEN_NOTIONAL = 800_000_000n; // $800 in quote units
const MAX_SLICES_PER_SYMBOL = 2;
const MAX_SLIPPAGE_BPS = 150;
const WARMUP_BARS = 60;

const TRADED = ["NVDAX", "TSLAX", "QQQX"];

interface Slice {
  qty: bigint;
  entry: number; // fill price in dollars
  entryBar: number;
}

const closes = new Map<string, number[]>();
const emaFast = new Map<string, number>();
const emaSlow = new Map<string, number>();
const slices = new Map<string, Slice[]>();
const coolUntil = new Map<string, number>();
const pendingBuy = new Map<string, string>(); // client id -> symbol
const pendingSell = new Map<string, Slice>(); // client id -> slice object
let nextId = 1;
let bar = -1;

for (const s of TRADED) {
  closes.set(s, []);
  slices.set(s, []);
  coolUntil.set(s, -1);
}

function closeOf(symbol: string): number | null {
  const arr = closes.get(symbol);
  if (arr === undefined || arr.length === 0) return null;
  return arr[arr.length - 1];
}

function ret60Bps(symbol: string): number | null {
  const arr = closes.get(symbol);
  if (arr === undefined || arr.length <= WARMUP_BARS) return null;
  const now = arr[arr.length - 1];
  const ago = arr[arr.length - 1 - WARMUP_BARS];
  return ((now - ago) / ago) * 10000;
}

function openNotional(state: BarsState): bigint {
  let total = 0n;
  for (const sym of TRADED) {
    const list = slices.get(sym);
    if (list === undefined) continue;
    for (const sl of list) total += state.value(sym, sl.qty);
  }
  return total;
}

function onBatch(state: BarsState, batch: Batch): OrderInput[] {
  bar += 1;
  const orders: OrderInput[] = [];

  // 1) Fold in this batch's closes and update EMAs.
  for (const b of batch.bars) {
    if (!TRADED.includes(b.symbol)) continue;
    const price = Number(b.c) / 1e7;
    const arr = closes.get(b.symbol);
    if (arr === undefined) continue;
    arr.push(price);
    const prevFast = emaFast.get(b.symbol);
    const prevSlow = emaSlow.get(b.symbol);
    if (prevFast === undefined || prevSlow === undefined) {
      emaFast.set(b.symbol, price);
      emaSlow.set(b.symbol, price);
    } else {
      emaFast.set(b.symbol, price * (2 / 21) + prevFast * (19 / 21));
      emaSlow.set(b.symbol, price * (2 / 61) + prevSlow * (59 / 61));
    }
  }

  // 2) Fold in this batch's fills: record buy fills as slices, drop slices
  // whose sell filled. A rejected sell leaves its slice open.
  for (const f of batch.fills) {
    if (f.status !== "filled") continue;
    if (f.side === "buy") {
      const sym = pendingBuy.get(f.client_id);
      if (sym !== undefined) {
        pendingBuy.delete(f.client_id);
        const list = slices.get(sym);
        if (list !== undefined) {
          list.push({ qty: BigInt(f.qty), entry: Number(f.price) / 1e7, entryBar: bar });
        }
      }
    } else {
      const sl = pendingSell.get(f.client_id);
      if (sl !== undefined) {
        pendingSell.delete(f.client_id);
        for (const sym of TRADED) {
          const list = slices.get(sym);
          if (list === undefined) continue;
          const i = list.indexOf(sl);
          if (i >= 0) list.splice(i, 1);
        }
      }
    }
  }

  if (state.warmingUp) return orders;

  // 3) Exits first: stop-loss, or the fixed time stop.
  for (const sym of TRADED) {
    const close = closeOf(sym);
    if (close === null) continue;
    const list = slices.get(sym);
    if (list === undefined) continue;
    const kept: Slice[] = [];
    for (const sl of list) {
      const changeBps = ((close - sl.entry) / sl.entry) * 10000;
      const exit =
        changeBps <= -STOP_LOSS_BPS || bar - sl.entryBar >= TIME_STOP_BARS;
      if (exit) {
        const id = `s${nextId}`;
        nextId += 1;
        pendingSell.set(id, sl);
        orders.push({
          side: "sell",
          client_id: id,
          symbol: sym,
          qty: sl.qty,
          max_slippage_bps: MAX_SLIPPAGE_BPS,
        });
        coolUntil.set(sym, bar + COOLDOWN_BARS);
      } else {
        kept.push(sl);
      }
    }
    slices.set(sym, kept);
  }

  // 4) Entries: only with 60 bars of history, only in an uptrend, only
  // when the whole traded universe drifts up.
  if (bar < WARMUP_BARS) return orders;
  let regimeSum = 0;
  for (const sym of TRADED) {
    const r = ret60Bps(sym);
    if (r === null) return orders;
    regimeSum += r;
  }
  if (regimeSum / TRADED.length < REGIME_MIN_BPS) return orders;

  let cashLeft = state.cash;
  let open = openNotional(state);
  for (const sym of TRADED) {
    const close = closeOf(sym);
    const fast = emaFast.get(sym);
    const slow = emaSlow.get(sym);
    const r60 = ret60Bps(sym);
    if (close === null || fast === undefined || slow === undefined || r60 === null) continue;
    if (bar < (coolUntil.get(sym) ?? -1)) continue;
    const list = slices.get(sym);
    if (list === undefined || list.length >= MAX_SLICES_PER_SYMBOL) continue;
    if (open >= MAX_OPEN_NOTIONAL) continue;
    if (cashLeft < SLICE_NOTIONAL) continue;
    if (fast <= slow) continue;
    if (r60 < MOM_RET60_BPS) continue;
    if (close <= fast) continue;
    let pyramidOk = true;
    for (const sl of list) {
      if (close < sl.entry) pyramidOk = false;
    }
    if (!pyramidOk) continue;
    const held = state.value(sym, list.reduce((a, sl) => a + sl.qty, 0n));
    if (held + SLICE_NOTIONAL > (state.equity * 5000n) / 10000n) continue;
    const id = `b${nextId}`;
    nextId += 1;
    pendingBuy.set(id, sym);
    orders.push({
      side: "buy",
      client_id: id,
      symbol: sym,
      notional_quote_units: SLICE_NOTIONAL,
      max_slippage_bps: MAX_SLIPPAGE_BPS,
    });
    cashLeft -= SLICE_NOTIONAL;
    open += SLICE_NOTIONAL;
  }

  return orders;
}

runBars({ onBatch }).catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
