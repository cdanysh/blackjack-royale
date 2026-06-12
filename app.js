"use strict";

// ===== Supabase client (config.js must load first) =====
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ===== Constants =====
const SUITS = ["\u2660", "\u2665", "\u2666", "\u2663"]; // spade heart diamond club
const RED_SUITS = new Set(["\u2665", "\u2666"]);
const RANKS = [
  { r: "A", v: 11 }, { r: "2", v: 2 }, { r: "3", v: 3 }, { r: "4", v: 4 },
  { r: "5", v: 5 }, { r: "6", v: 6 }, { r: "7", v: 7 }, { r: "8", v: 8 },
  { r: "9", v: 9 }, { r: "10", v: 10 }, { r: "J", v: 10 }, { r: "Q", v: 10 },
  { r: "K", v: 10 },
];

// Chips unlock as the player's balance crosses each threshold.
const CHIP_TIERS = [
  { value: 1,     cls: "chip-white",  unlock: 0 },
  { value: 5,     cls: "chip-red",    unlock: 0 },
  { value: 25,    cls: "chip-green",  unlock: 0 },
  { value: 100,   cls: "chip-black",  unlock: 0 },
  { value: 500,   cls: "chip-purple", unlock: 2500 },
  { value: 1000,  cls: "chip-gold",   unlock: 5000 },
  { value: 5000,  cls: "chip-orange", unlock: 10000 },
  { value: 25000, cls: "chip-teal",   unlock: 100000 },
];

const SESSION_KEY = "blackjack_session";

// ===== State =====
let currentUser = null;
let shoe = [];
let playerHand = [];
let dealerHand = [];
let currentBet = 0;
let roundActive = false;
let dealerRevealed = false;

// ===== Helpers =====
const $ = (id) => document.getElementById(id);
const fmt = (n) => "$" + Number(n).toLocaleString("en-US");
function escapeHtml(s) {
  return String(s).replace(/[&<>\"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '\"': "&quot;", "'": "&#39;" }[c]));
}
function normalizeUser(row) {
  return {
    id: row.id,
    username: row.username,
    balance: Number(row.balance),
    highest_balance: Number(row.highest_balance),
  };
}
function prettyErr(err) {
  return (err && (err.message || err.error_description)) || "Something went wrong.";
}

// ===== Deck =====
function buildShoe() {
  shoe = [];
  for (let d = 0; d < 6; d++) {
    for (const s of SUITS) {
      for (const rk of RANKS) shoe.push({ s, r: rk.r, v: rk.v });
    }
  }
  for (let i = shoe.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shoe[i], shoe[j]] = [shoe[j], shoe[i]];
  }
}
function draw() {
  if (shoe.length < 20) buildShoe();
  return shoe.pop();
}
function handValue(hand) {
  let total = 0, aces = 0;
  for (const c of hand) {
    total += c.v;
    if (c.r === "A") aces++;
  }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return total;
}

// ===== Rendering =====
function cardEl(card, hidden) {
  const div = document.createElement("div");
  div.className = "card" + (hidden ? " card-back" : "");
  if (hidden) return div;
  if (RED_SUITS.has(card.s)) div.classList.add("red");
  div.innerHTML =
    '<span class="rank">' + card.r + '</span><span class="suit">' + card.s + "</span>";
  return div;
}
function render() {
  const dc = $("dealer-cards");
  const pc = $("player-cards");
  dc.innerHTML = "";
  pc.innerHTML = "";
  dealerHand.forEach((c, i) => dc.appendChild(cardEl(c, !dealerRevealed && i === 1)));
  playerHand.forEach((c) => pc.appendChild(cardEl(c, false)));
  $("player-score").textContent = playerHand.length ? handValue(playerHand) : "";
  if (!dealerHand.length) $("dealer-score").textContent = "";
  else $("dealer-score").textContent = dealerRevealed ? handValue(dealerHand) : "?";
}
function setMessage(msg) { $("message").textContent = msg; }
function renderBalance() {
  $("balance-display").textContent = fmt(currentUser.balance);
  $("highest-display").textContent = fmt(currentUser.highest_balance);
  renderChips();
  updateButtons();
}
function renderBet() {
  $("bet-display").textContent = fmt(currentBet);
  renderChips();
  updateButtons();
}
function renderChips() {
  const rack = $("chip-rack");
  rack.innerHTML = "";
  CHIP_TIERS.forEach((t) => {
    if (currentUser.balance < t.unlock) return;
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip " + t.cls;
    chip.textContent = t.value >= 1000 ? t.value / 1000 + "K" : t.value;
    chip.disabled = roundActive || currentBet + t.value > currentUser.balance;
    chip.addEventListener("click", () => addChip(t.value));
    rack.appendChild(chip);
  });
}
function updateButtons() {
  $("deal-btn").disabled = roundActive || currentBet <= 0;
  $("clear-bet-btn").disabled = roundActive || currentBet <= 0;
  $("hit-btn").disabled = !roundActive;
  $("stand-btn").disabled = !roundActive;
}

// ===== Betting =====
function addChip(v) {
  if (roundActive) return;
  if (currentBet + v > currentUser.balance) { setMessage("Not enough chips for that bet."); return; }
  currentBet += v;
  renderBet();
}
function clearBet() {
  if (roundActive) return;
  currentBet = 0;
  renderBet();
}

// ===== Game flow =====
function deal() {
  if (roundActive) return;
  if (currentBet <= 0) { setMessage("Place a bet first!"); return; }
  if (currentBet > currentUser.balance) { setMessage("Not enough chips for that bet."); return; }
  roundActive = true;
  dealerRevealed = false;
  currentUser.balance -= currentBet;
  renderBalance();
  playerHand = [draw(), draw()];
  dealerHand = [draw(), draw()];
  render();
  updateButtons();
  setMessage("Hit or Stand?");
  if (handValue(playerHand) === 21 || handValue(dealerHand) === 21) settle();
}
function hit() {
  if (!roundActive) return;
  playerHand.push(draw());
  render();
  if (handValue(playerHand) > 21) settle();
}
function stand() { if (roundActive) settle(); }

async function settle() {
  roundActive = false;
  dealerRevealed = true;
  updateButtons();
  render();

  const pv = handValue(playerHand);
  const playerBJ = pv === 21 && playerHand.length === 2;
  const dealerBJ = handValue(dealerHand) === 21 && dealerHand.length === 2;

  let payout = 0;   // total chips returned to balance (stake + winnings)
  let resultText = "";

  if (playerBJ || dealerBJ) {
    if (playerBJ && dealerBJ) { payout = currentBet; resultText = "Push \u2014 both have Blackjack."; }
    else if (playerBJ) { payout = currentBet + Math.floor(currentBet * 1.5); resultText = "Blackjack! Pays 3:2 \uD83C\uDF89"; }
    else { payout = 0; resultText = "Dealer has Blackjack \u2014 you lose."; }
  } else if (pv > 21) {
    payout = 0; resultText = "Bust! You lose.";
  } else {
    while (handValue(dealerHand) < 17) dealerHand.push(draw());
    render();
    const dv = handValue(dealerHand);
    if (dv > 21) { payout = currentBet * 2; resultText = "Dealer busts \u2014 you win!"; }
    else if (pv > dv) { payout = currentBet * 2; resultText = "You win! \uD83C\uDF89"; }
    else if (pv === dv) { payout = currentBet; resultText = "Push \u2014 bet returned."; }
    else { payout = 0; resultText = "Dealer wins."; }
  }

  currentUser.balance += payout;
  if (currentUser.balance > currentUser.highest_balance) currentUser.highest_balance = currentUser.balance;

  let resetMsg = "";
  if (currentUser.balance <= 0) { currentUser.balance = 1000; resetMsg = " You ran out of chips \u2014 reset to $1,000."; }

  renderBalance();
  setMessage(resultText + resetMsg);
  currentBet = 0;
  renderBet();

  await persistBalance();
  await loadLeaderboard();
}

// ===== Persistence =====
async function persistBalance() {
  try {
    const { data, error } = await sb.rpc("app_update_balance", {
      p_user_id: currentUser.id,
      p_balance: currentUser.balance,
    });
    if (error) throw error;
    if (data && data[0]) {
      currentUser = normalizeUser(data[0]);
      saveSession();
      renderBalance();
    }
  } catch (e) {
    console.error("persistBalance failed:", e);
  }
}

// ===== Leaderboard =====
function showLeaderboardSkeleton() {
  const list = $("leaderboard-list");
  list.innerHTML = "";
  for (let i = 0; i < 6; i++) {
    const li = document.createElement("li");
    li.className = "lb-row";
    li.innerHTML =
      '<span class="skeleton sk-line" style="width:55%"></span>' +
      '<span class="skeleton sk-line" style="width:25%"></span>';
    list.appendChild(li);
  }
}
async function loadLeaderboard() {
  showLeaderboardSkeleton();
  try {
    const { data, error } = await sb.rpc("app_leaderboard");
    if (error) throw error;
    renderLeaderboard(data);
  } catch (e) {
    console.error("loadLeaderboard failed:", e);
    $("leaderboard-list").innerHTML = '<li class="lb-empty">Could not load leaderboard.</li>';
  }
}
function renderLeaderboard(rows) {
  const list = $("leaderboard-list");
  list.innerHTML = "";
  if (!rows || !rows.length) {
    list.innerHTML = '<li class="lb-empty">No players yet \u2014 be the first!</li>';
    return;
  }
  rows.forEach((row, i) => {
    const li = document.createElement("li");
    const isMe = currentUser && row.username === currentUser.username;
    li.className = "lb-row" + (isMe ? " lb-me" : "");
    const medal = i === 0 ? "\uD83E\uDD47" : i === 1 ? "\uD83E\uDD48" : i === 2 ? "\uD83E\uDD49" : i + 1 + ".";
    li.innerHTML =
      '<span class="lb-name">' + medal + " " + escapeHtml(row.username) + "</span>" +
      '<span class="lb-amt">' + fmt(Number(row.highest_balance)) + "</span>";
    list.appendChild(li);
  });
}

// ===== Auth =====
function switchAuthTab(which) {
  const login = which === "login";
  $("tab-login").classList.toggle("active", login);
  $("tab-signup").classList.toggle("active", !login);
  $("login-form").classList.toggle("hidden", !login);
  $("signup-form").classList.toggle("hidden", login);
  $("auth-error").textContent = "";
}
function setAuthLoading(on) {
  document.querySelectorAll(".auth-submit").forEach((b) => (b.disabled = on));
}
async function handleLogin(e) {
  e.preventDefault();
  $("auth-error").textContent = "";
  setAuthLoading(true);
  try {
    const { data, error } = await sb.rpc("app_login", {
      p_username: $("login-username").value.trim(),
      p_password: $("login-password").value,
    });
    if (error) throw error;
    currentUser = normalizeUser(data[0]);
    onAuthSuccess();
  } catch (err) {
    $("auth-error").textContent = prettyErr(err);
  } finally {
    setAuthLoading(false);
  }
}
async function handleSignup(e) {
  e.preventDefault();
  $("auth-error").textContent = "";
  const u = $("signup-username").value.trim();
  const p = $("signup-password").value;
  if (u.length < 3) { $("auth-error").textContent = "Username must be at least 3 characters."; return; }
  if (p.length < 6) { $("auth-error").textContent = "Password must be at least 6 characters."; return; }
  setAuthLoading(true);
  try {
    const { data, error } = await sb.rpc("app_signup", { p_username: u, p_password: p });
    if (error) throw error;
    currentUser = normalizeUser(data[0]);
    onAuthSuccess();
  } catch (err) {
    $("auth-error").textContent = prettyErr(err);
  } finally {
    setAuthLoading(false);
  }
}
function saveSession() {
  localStorage.setItem(SESSION_KEY, JSON.stringify({ id: currentUser.id, username: currentUser.username }));
}
async function restoreSession() {
  const raw = localStorage.getItem(SESSION_KEY);
  if (!raw) return false;
  try {
    const s = JSON.parse(raw);
    const { data, error } = await sb.rpc("app_get_player", { p_user_id: s.id });
    if (error || !data || !data[0]) { localStorage.removeItem(SESSION_KEY); return false; }
    currentUser = normalizeUser(data[0]);
    return true;
  } catch (e) {
    localStorage.removeItem(SESSION_KEY);
    return false;
  }
}
function onAuthSuccess() {
  saveSession();
  $("auth-overlay").classList.add("hidden");
  $("app").classList.remove("hidden");
  $("username-display").textContent = currentUser.username;
  playerHand = []; dealerHand = []; currentBet = 0; roundActive = false; dealerRevealed = false;
  render();
  renderBalance();
  renderBet();
  setMessage("Place your bet to begin!");
  loadLeaderboard();
}
function logout() {
  localStorage.removeItem(SESSION_KEY);
  currentUser = null;
  $("app").classList.add("hidden");
  $("auth-overlay").classList.remove("hidden");
  $("login-form").reset();
  $("signup-form").reset();
}

// ===== Init =====
document.addEventListener("DOMContentLoaded", async () => {
  $("login-form").addEventListener("submit", handleLogin);
  $("signup-form").addEventListener("submit", handleSignup);
  $("tab-login").addEventListener("click", () => switchAuthTab("login"));
  $("tab-signup").addEventListener("click", () => switchAuthTab("signup"));
  $("logout-btn").addEventListener("click", logout);
  $("deal-btn").addEventListener("click", deal);
  $("hit-btn").addEventListener("click", hit);
  $("stand-btn").addEventListener("click", stand);
  $("clear-bet-btn").addEventListener("click", clearBet);

  buildShoe();
  if (await restoreSession()) onAuthSuccess();
});