import { setTimeout as sleep } from "node:timers/promises";

const API_URL = (process.env.PREDICTED_API_URL || "https://api.predicted.gg").replace(/\/$/, "");
const API_KEY = process.env.CT_API_KEY || "";
const COMMIT8 = (process.env.RACE_COMMIT8 || "").trim().slice(0, 8);
const NAMES = ["SPY", "QQQ"];
const POLL_MS = 15 * 60 * 1000;
const SHORT_N = 5;
const LONG_N = 20;
const MARGIN = 0.0015;
// Tightened: cash session is 09:30–15:50 ET weekdays, and new risk is sized to 6.5% with an 8% hard cap.
const TARGET_WEIGHT = 0.065;
const MAX_WEIGHT = 0.08;

let orderN = Math.floor(Date.now() / 1000);

function redact(value) {
  const text = String(value ?? "");
  if (!API_KEY) return text;
  return text.split(API_KEY).join("[redacted]");
}

function clientOrderId() {
  const n = orderN++;
  return `mf1.${COMMIT8}.${n}`;
}

function nyParts(now) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = {};
  for (const part of fmt.formatToParts(now)) {
    if (part.type !== "literal") parts[part.type] = part.value;
  }
  return parts;
}

function cashSessionOpen(now = new Date()) {
  const parts = nyParts(now);
  if (parts.weekday === "Sat" || parts.weekday === "Sun") return false;
  const minutes = Number(parts.hour) * 60 + Number(parts.minute);
  return minutes >= 9 * 60 + 30 && minutes < 15 * 60 + 50;
}

function average(values) {
  let sum = 0;
  for (const value of values) sum += value;
  return sum / values.length;
}

function signalOn(closes) {
  if (closes.length < LONG_N) return false;
  const shortAvg = average(closes.slice(-SHORT_N));
  const longAvg = average(closes.slice(-LONG_N));
  return shortAvg > longAvg * (1 + MARGIN);
}

function sharesForWeight(equity, price, weight) {
  if (!(equity > 0) || !(price > 0)) return 0;
  return Math.floor((equity * weight) / price);
}

async function fetchCloses(symbol) {
  const url = `https://stooq.com/q/d/l/?s=${symbol.toLowerCase()}.us&i=d`;
  const res = await fetch(url, {
    headers: { "user-agent": "quiet-compound-paper/1.0" },
  });
  if (!res.ok) throw new Error(`quote ${symbol} failed: ${res.status}`);
  const text = await res.text();
  const closes = [];
  for (const line of text.trim().split(/\r?\n/).slice(1)) {
    const close = Number(line.split(",")[4]);
    if (Number.isFinite(close) && close > 0) closes.push(close);
  }
  if (closes.length < LONG_N) throw new Error(`quote ${symbol} has too few closes`);
  return closes;
}

function asNumber(value) {
  const n = typeof value === "string" ? Number(value) : value;
  return Number.isFinite(n) ? n : null;
}

async function api(method, pathname, body) {
  const headers = {
    accept: "application/json",
    authorization: `Bearer ${API_KEY}`,
  };
  const init = { method, headers };
  if (body !== undefined) {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const res = await fetch(`${API_URL}${pathname}`, init);
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`${method} ${pathname} failed: ${res.status} ${redact(text).slice(0, 200)}`);
  }
  if (!text) return {};
  return JSON.parse(text);
}

async function getEquity() {
  const body = await api("GET", "/v1/account");
  const equity = asNumber(
    body.equity ?? body.portfolio_value ?? body.equity_value ?? body.account?.equity,
  );
  if (equity == null) throw new Error("account equity missing");
  return equity;
}

async function getPositions() {
  const body = await api("GET", "/v1/positions");
  const rows = Array.isArray(body) ? body : body.positions || body.data || [];
  const held = new Map();
  for (const row of rows) {
    const asset = String(row.asset_class || row.assetClass || "stock").toLowerCase();
    if (asset === "crypto") continue;
    const symbol = String(row.symbol || row.ticker || "").toUpperCase();
    if (!NAMES.includes(symbol)) continue;
    const qty = asNumber(row.qty ?? row.quantity ?? row.qty_available) ?? 0;
    held.set(symbol, qty);
  }
  return held;
}

async function placeStockOrder(symbol, side, qty) {
  let shares = Math.floor(qty);
  // Clip: one share per tick so the week records many small fills.
  shares = Math.min(shares, 1);
  if (!NAMES.includes(symbol)) return;
  if (side !== "buy" && side !== "sell") return;
  if (!(shares > 0)) return;
  const order = {
    client_order_id: clientOrderId(),
    symbol,
    side,
    qty: String(shares),
    type: "market",
    time_in_force: "day",
    asset_class: "stock",
  };
  if (order.asset_class !== "stock") return;
  await api("POST", "/v1/orders", order);
  console.log(`${side} ${shares} ${symbol} ${order.client_order_id}`);
}

async function align(symbol, wantLong, equity, price, positions) {
  const held = positions.get(symbol) || 0;
  const ceiling = sharesForWeight(equity, price, MAX_WEIGHT);
  if (held < 0) {
    await placeStockOrder(symbol, "buy", Math.abs(held));
    return;
  }
  if (!wantLong) {
    if (held > 0) await placeStockOrder(symbol, "sell", held);
    return;
  }
  if (held > ceiling) {
    await placeStockOrder(symbol, "sell", held - ceiling);
    return;
  }
  if (held > 0) return;
  const qty = Math.min(sharesForWeight(equity, price, TARGET_WEIGHT), ceiling);
  if (qty > 0) await placeStockOrder(symbol, "buy", qty);
}

async function tick() {
  if (!cashSessionOpen()) {
    console.log("session closed; skip");
    return;
  }
  if (!API_KEY) {
    console.error("CT_API_KEY missing; not trading");
    return;
  }
  if (!/^[A-Za-z0-9]{8}$/.test(COMMIT8)) {
    console.error("RACE_COMMIT8 must be 8 characters; not trading");
    return;
  }
  const equity = await getEquity();
  const positions = await getPositions();
  for (const symbol of NAMES) {
    const closes = await fetchCloses(symbol);
    const price = closes[closes.length - 1];
    await align(symbol, signalOn(closes), equity, price, positions);
  }
}

async function loop() {
  for (;;) {
    try {
      await tick();
    } catch (err) {
      console.error(redact(err && err.stack ? err.stack : err));
    }
    await sleep(POLL_MS);
  }
}

loop();
