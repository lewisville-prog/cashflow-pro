import { db } from "./firebase.js";

import {
  doc,
  setDoc,
  getDoc,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ─── FIRESTORE DOCS ──────────────────────────────────────────────────────────
const FIRESTORE_DOC = doc(db, "business", "cashflow");
const PINS_DOC      = doc(db, "business", "pins");

// ─── DEFAULT PINS ────────────────────────────────────────────────────────────
const DEFAULT_APP_PIN   = "1234";
const DEFAULT_ADMIN_PIN = "9999";

// ─── LIVE PINS ───────────────────────────────────────────────────────────────
let APP_PIN   = DEFAULT_APP_PIN;
let ADMIN_PIN = DEFAULT_ADMIN_PIN;

// ─── INSTALL APP ─────────────────────────────────────────────────────────────
let deferredPrompt;

// ─── DEFAULT DEPARTMENTS ─────────────────────────────────────────────────────
const DEFAULT_DEPTS = [
  "Step by Step",
  "Mali Mali",
  "Fashion",
  "Butchery",
  "Chips",
  "Tea"
];

// ─── DEPARTMENTS THAT USE SIMPLE MODE (no stock tracking) ────────────────────
// These three always use simple mode. Everything else gets stock tracking.
const SIMPLE_DEPTS = ["step by step", "mali mali", "fashion"];

// ─── STATE ───────────────────────────────────────────────────────────────────
let appData         = { depts: [...DEFAULT_DEPTS], records: {} };
let currentDept     = null;
let editingRecordId = null;
let isAdmin         = false;
let unsubscribe     = null;

// ─── HELPERS ─────────────────────────────────────────────────────────────────

function isSimpleDept(dept) {
  if (!dept) return false;
  return SIMPLE_DEPTS.includes(dept.trim().toLowerCase());
}

function todayStr() {
  return new Date().toISOString().split("T")[0];
}

function formatDate(dateStr) {
  if (!dateStr) return "Unknown date";
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString("en-KE", {
    weekday: "short", year: "numeric", month: "short", day: "numeric"
  });
}

function n(x) {
  return Number(x || 0).toLocaleString();
}

function showScreen(id) {
  document.querySelectorAll(".screen").forEach(s => s.classList.remove("active"));
  document.getElementById(id).classList.add("active");
}

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/[&<>]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[m]));
}

// ─── STOCK SUMMARY ───────────────────────────────────────────────────────────

function getDeptStockSummary(dept) {
  const recs = (appData.records[dept] || []).slice()
    .sort((a, b) => a.date.localeCompare(b.date));
  let totalStockBought = 0;
  let totalStockUsed   = 0;
  recs.forEach(r => {
    totalStockBought += (r.stockBought || 0);
    totalStockUsed   += (r.stockUsed   || 0);
  });
  return {
    totalStockBought,
    totalStockUsed,
    remainingStock: totalStockBought - totalStockUsed
  };
}

// ─── LIVE TOTAL ──────────────────────────────────────────────────────────────

window.updateLiveTotal = function () {
  const mpesa    = Number(document.getElementById("inMpesa")?.value    || 0);
  const cash     = Number(document.getElementById("inCash")?.value     || 0);
  const expenses = Number(document.getElementById("inExpenses")?.value || 0);
  const totalSales = mpesa + cash;

  const totalEl = document.getElementById("liveTotalValue");
  if (totalEl) totalEl.textContent = "Ksh " + n(totalSales);

  if (currentDept && !isSimpleDept(currentDept)) {
    const stockUsed   = Number(document.getElementById("inStockUsed")?.value   || 0);
    const stockBought = Number(document.getElementById("inStockBought")?.value || 0);
    const net = totalSales - stockUsed - expenses;

    const netEl = document.getElementById("liveNetValue");
    if (netEl) {
      netEl.textContent = "Ksh " + n(net);
      netEl.className = "live-net-value " + (net >= 0 ? "net-pos" : "net-neg");
    }

    // Stock preview
    const { remainingStock } = getDeptStockSummary(currentDept);
    let baseRemaining = remainingStock;
    if (editingRecordId) {
      const old = (appData.records[currentDept] || []).find(r => r.id === editingRecordId);
      if (old) baseRemaining = remainingStock - (old.stockBought || 0) + (old.stockUsed || 0);
    }
    const newRemaining = baseRemaining + stockBought - stockUsed;
    const previewEl = document.getElementById("stockPreview");
    if (previewEl) {
      previewEl.textContent = "Ksh " + n(newRemaining);
      previewEl.className = "stock-preview-val " + (newRemaining >= 0 ? "stock-ok" : "stock-warn");
    }
  } else {
    const purchases = Number(document.getElementById("inPurchases")?.value || 0);
    const net = totalSales - expenses - purchases;
    const netEl = document.getElementById("liveNetValue");
    if (netEl) {
      netEl.textContent = "Ksh " + n(net);
      netEl.className = "live-net-value " + (net >= 0 ? "net-pos" : "net-neg");
    }
  }
};

// ─── LOAD PINS ───────────────────────────────────────────────────────────────

async function loadPins() {
  try {
    const snap = await getDoc(PINS_DOC);
    if (snap.exists()) {
      const data = snap.data();
      APP_PIN   = data.appPin   || DEFAULT_APP_PIN;
      ADMIN_PIN = data.adminPin || DEFAULT_ADMIN_PIN;
    } else {
      await setDoc(PINS_DOC, { appPin: DEFAULT_APP_PIN, adminPin: DEFAULT_ADMIN_PIN });
    }
  } catch (e) { console.error("Could not load PINs:", e); }
}

async function savePins() {
  try {
    await setDoc(PINS_DOC, { appPin: APP_PIN, adminPin: ADMIN_PIN });
  } catch (e) { console.error("Could not save PINs:", e); alert("Error saving PINs."); }
}

// ─── STARTUP ─────────────────────────────────────────────────────────────────

async function startup() {
  await loadPins();
  if (sessionStorage.getItem("pin_ok") === "true") {
    isAdmin = sessionStorage.getItem("is_admin") === "true";
    init();
  } else {
    showScreen("pinScreen");
  }
}

startup();

// ─── PIN SCREEN ──────────────────────────────────────────────────────────────

window.checkPin = function () {
  const entered = document.getElementById("pinInput").value.trim();
  if (entered === APP_PIN) {
    sessionStorage.setItem("pin_ok", "true");
    document.getElementById("pinError").style.display = "none";
    init();
  } else {
    document.getElementById("pinError").style.display = "block";
    document.getElementById("pinInput").value = "";
    document.getElementById("pinInput").focus();
  }
};

document.getElementById("pinInput")
  .addEventListener("keydown", e => { if (e.key === "Enter") window.checkPin(); });

// ─── ADMIN LOGIN ─────────────────────────────────────────────────────────────

window.showAdminLogin = function () {
  document.getElementById("adminModal").style.display = "flex";
  document.getElementById("adminPinInput").value = "";
  document.getElementById("adminPinError").style.display = "none";
  setTimeout(() => document.getElementById("adminPinInput").focus(), 100);
};

window.closeAdminModal = function () {
  document.getElementById("adminModal").style.display = "none";
};

window.checkAdminPin = function () {
  const entered = document.getElementById("adminPinInput").value.trim();
  if (entered === ADMIN_PIN) {
    isAdmin = true;
    sessionStorage.setItem("is_admin", "true");
    document.getElementById("adminModal").style.display = "none";
    applyAdminUI();
    if (currentDept && document.getElementById("deptScreen").classList.contains("active")) {
      renderDeptRecords();
    }
    alert("✅ Admin mode activated!");
  } else {
    document.getElementById("adminPinError").style.display = "block";
    document.getElementById("adminPinInput").value = "";
    document.getElementById("adminPinInput").focus();
  }
};

document.getElementById("adminPinInput")
  .addEventListener("keydown", e => { if (e.key === "Enter") window.checkAdminPin(); });

window.adminLogout = function () {
  isAdmin = false;
  sessionStorage.removeItem("is_admin");
  applyAdminUI();
  if (currentDept && document.getElementById("deptScreen").classList.contains("active")) {
    renderDeptRecords();
  }
  renderHome();
};

// ─── PIN SETTINGS ────────────────────────────────────────────────────────────

window.showPinSettings = function () {
  if (!isAdmin) { alert("Admin access required."); return; }
  document.getElementById("newAppPin").value = "";
  document.getElementById("newAdminPin").value = "";
  document.getElementById("confirmAdminPin").value = "";
  document.getElementById("pinSettingsMsg").textContent = "";
  document.getElementById("pinSettingsModal").style.display = "flex";
};

window.closePinSettings = function () {
  document.getElementById("pinSettingsModal").style.display = "none";
};

window.savePinSettings = async function () {
  const newApp     = document.getElementById("newAppPin").value.trim();
  const newAdmin   = document.getElementById("newAdminPin").value.trim();
  const confirmAdm = document.getElementById("confirmAdminPin").value.trim();
  const msgEl      = document.getElementById("pinSettingsMsg");

  if (!newApp && !newAdmin) { msgEl.textContent = "❗ Enter at least one PIN."; return; }
  if (newAdmin && newAdmin !== confirmAdm) { msgEl.textContent = "❗ Admin PINs do not match."; return; }

  if (newApp)   APP_PIN   = newApp;
  if (newAdmin) ADMIN_PIN = newAdmin;
  await savePins();
  msgEl.textContent = "✅ PINs saved successfully!";
};

// ─── INIT ────────────────────────────────────────────────────────────────────

async function init() {
  showScreen("homeScreen");
  applyAdminUI();
  const cached = loadLocal();
  if (cached) { appData = cached; renderHome(); }
  startRealtimeSync();
}

// ─── REALTIME SYNC ───────────────────────────────────────────────────────────

function startRealtimeSync() {
  if (unsubscribe) unsubscribe();
  unsubscribe = onSnapshot(FIRESTORE_DOC, (snap) => {
    if (snap.exists()) {
      const data = snap.data();
      appData.depts   = (data.depts && data.depts.length > 0) ? data.depts : [...DEFAULT_DEPTS];
      appData.records = data.records || {};
    } else {
      appData = { depts: [...DEFAULT_DEPTS], records: {} };
      saveData();
    }
    saveLocal(appData);
    renderHome();
    if (currentDept && document.getElementById("deptScreen").classList.contains("active")) {
      renderDeptRecords();
    }
  });
}

// ─── LOCAL CACHE ─────────────────────────────────────────────────────────────

function saveLocal(data) {
  try { localStorage.setItem("cashflow_data", JSON.stringify(data)); } catch (e) {}
}

function loadLocal() {
  try {
    const raw = localStorage.getItem("cashflow_data");
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}

// ─── SAVE DATA ───────────────────────────────────────────────────────────────

async function saveData() {
  saveLocal(appData);
  try {
    await setDoc(FIRESTORE_DOC, appData);
  } catch (error) {
    console.error("Save error:", error);
    alert("Error saving data.");
  }
}

// ─── ADMIN UI ────────────────────────────────────────────────────────────────

function applyAdminUI() {
  document.getElementById("adminBadge").style.display      = isAdmin ? "inline-flex" : "none";
  document.getElementById("adminLoginBtn").style.display   = isAdmin ? "none" : "inline-flex";
  document.getElementById("adminLogoutBtn").style.display  = isAdmin ? "inline-flex" : "none";
  document.getElementById("pinSettingsBtn").style.display  = isAdmin ? "inline-flex" : "none";
  document.getElementById("addDeptSection").style.display  = isAdmin ? "flex" : "none";
}

// ─── ADD DEPARTMENT ──────────────────────────────────────────────────────────

window.addDept = async function () {
  if (!isAdmin) { alert("Admin access required."); return; }
  const input = document.getElementById("newDeptInput");
  const name  = input.value.trim();
  if (!name) { alert("Enter department name"); return; }
  if (appData.depts.includes(name)) { alert("Department already exists"); return; }
  appData.depts.push(name);
  await saveData();
  input.value = "";
};

// ─── OPEN DEPARTMENT ─────────────────────────────────────────────────────────

window.openDept = function (dept) {
  currentDept     = dept;
  editingRecordId = null;
  document.getElementById("deptScreenTitle").textContent = dept;
  buildDeptForm(dept);
  renderDeptRecords();
  showScreen("deptScreen");
};

window.goHome = function () {
  resetForm();
  currentDept = null;
  showScreen("homeScreen");
};

// ─── BUILD FORM ──────────────────────────────────────────────────────────────

function buildDeptForm(dept) {
  const formCard = document.getElementById("recordFormCard");

  if (isSimpleDept(dept)) {
    formCard.innerHTML = `
      <h4 id="formTitle">➕ Add Transaction</h4>

      <div class="form-group">
        <label>💳 M-Pesa Amount</label>
        <input type="number" id="inMpesa" placeholder="0.00" step="0.01" oninput="window.updateLiveTotal()">
      </div>

      <div class="form-group">
        <label>💵 Cash Amount</label>
        <input type="number" id="inCash" placeholder="0.00" step="0.01" oninput="window.updateLiveTotal()">
      </div>

      <div class="live-total-box">
        <span class="live-total-label">💰 Total Sales</span>
        <span class="live-total-value" id="liveTotalValue">Ksh 0</span>
      </div>

      <div class="form-group">
        <label>📋 Expenses</label>
        <input type="number" id="inExpenses" placeholder="0.00" step="0.01" oninput="window.updateLiveTotal()">
      </div>

      <div class="form-group">
        <label>🛒 Purchases</label>
        <input type="number" id="inPurchases" placeholder="0.00" step="0.01" oninput="window.updateLiveTotal()">
      </div>

      <div class="live-net-box">
        <span class="live-total-label">📊 Net Profit</span>
        <span class="live-net-value" id="liveNetValue">Ksh 0</span>
      </div>

      <button class="submit-btn save-btn" id="saveBtn" onclick="window.addRecord()">💾 Save Record</button>
      <button class="submit-btn cancel-btn" id="cancelEditBtn" onclick="window.cancelEdit()" style="display:none;">✖️ Cancel Edit</button>
    `;
  } else {
    const { remainingStock, totalStockBought, totalStockUsed } = getDeptStockSummary(dept);

    formCard.innerHTML = `
      <h4 id="formTitle">➕ Add Daily Record</h4>

      <div class="stock-banner">
        <div class="stock-banner-row">
          <span class="stock-banner-label">📦 Stock Available</span>
          <span class="stock-banner-amount ${remainingStock < 0 ? 'stock-warn' : 'stock-ok'}">
            Ksh ${n(remainingStock)}
          </span>
        </div>
        <div class="stock-banner-sub">
          Total Bought: Ksh ${n(totalStockBought)} &nbsp;·&nbsp; Total Used: Ksh ${n(totalStockUsed)}
        </div>
      </div>

      <div class="form-group">
        <label>📦 Stock Bought Today <span class="form-hint">(raw materials / goods purchased today)</span></label>
        <input type="number" id="inStockBought" placeholder="0.00" step="0.01" oninput="window.updateLiveTotal()">
      </div>

      <div class="form-group">
        <label>🔄 Stock Used Today <span class="form-hint">(cost of stock used to produce / sell today)</span></label>
        <input type="number" id="inStockUsed" placeholder="0.00" step="0.01" oninput="window.updateLiveTotal()">
      </div>

      <div class="stock-preview-box">
        <span class="live-total-label">📦 Stock After This Entry</span>
        <span class="stock-preview-val stock-ok" id="stockPreview">Ksh ${n(remainingStock)}</span>
      </div>

      <div class="form-group">
        <label>💳 M-Pesa Amount</label>
        <input type="number" id="inMpesa" placeholder="0.00" step="0.01" oninput="window.updateLiveTotal()">
      </div>

      <div class="form-group">
        <label>💵 Cash Amount</label>
        <input type="number" id="inCash" placeholder="0.00" step="0.01" oninput="window.updateLiveTotal()">
      </div>

      <div class="live-total-box">
        <span class="live-total-label">💰 Total Sales Today</span>
        <span class="live-total-value" id="liveTotalValue">Ksh 0</span>
      </div>

      <div class="form-group">
        <label>📋 Other Expenses <span class="form-hint">(wages, gas, packaging, etc.)</span></label>
        <input type="number" id="inExpenses" placeholder="0.00" step="0.01" oninput="window.updateLiveTotal()">
      </div>

      <div class="live-net-box">
        <span class="live-total-label">📊 Net Profit Today</span>
        <span class="live-net-value" id="liveNetValue">Ksh 0</span>
      </div>

      <button class="submit-btn save-btn" id="saveBtn" onclick="window.addRecord()">💾 Save Record</button>
      <button class="submit-btn cancel-btn" id="cancelEditBtn" onclick="window.cancelEdit()" style="display:none;">✖️ Cancel Edit</button>
    `;
  }
}

// ─── RESET FORM ──────────────────────────────────────────────────────────────

function resetForm() {
  editingRecordId = null;
  if (currentDept) buildDeptForm(currentDept);
}

// ─── ADD / EDIT RECORD ───────────────────────────────────────────────────────

window.addRecord = async function () {
  if (!currentDept) return;

  const mpesa    = Number(document.getElementById("inMpesa")?.value    || 0);
  const cash     = Number(document.getElementById("inCash")?.value     || 0);
  const expenses = Number(document.getElementById("inExpenses")?.value || 0);

  if (!appData.records[currentDept]) appData.records[currentDept] = [];

  const isEdit = !!editingRecordId;

  if (isSimpleDept(currentDept)) {
    const purchases = Number(document.getElementById("inPurchases")?.value || 0);
    if (mpesa === 0 && cash === 0 && expenses === 0 && purchases === 0) { alert("Enter at least one value"); return; }

    if (isEdit) {
      if (!isAdmin) { alert("❌ Admin access required to edit records."); return; }
      const idx = appData.records[currentDept].findIndex(r => r.id === editingRecordId);
      if (idx !== -1) {
        appData.records[currentDept][idx] = {
          ...appData.records[currentDept][idx],
          mpesa, cash, expenses, purchases,
          total: (mpesa + cash) - (expenses + purchases),
          editedAt: new Date().toISOString(), editedBy: "admin"
        };
      }
    } else {
      appData.records[currentDept].push({
        id: Date.now().toString(), date: todayStr(),
        mpesa, cash, expenses, purchases,
        total: (mpesa + cash) - (expenses + purchases)
      });
    }
  } else {
    const stockBought = Number(document.getElementById("inStockBought")?.value || 0);
    const stockUsed   = Number(document.getElementById("inStockUsed")?.value   || 0);
    if (mpesa === 0 && cash === 0 && expenses === 0 && stockBought === 0 && stockUsed === 0) { alert("Enter at least one value"); return; }

    // Stock deficit warning
    const { remainingStock } = getDeptStockSummary(currentDept);
    let effectiveRemaining = remainingStock;
    if (isEdit) {
      const old = (appData.records[currentDept] || []).find(r => r.id === editingRecordId);
      if (old) effectiveRemaining = remainingStock - (old.stockBought || 0) + (old.stockUsed || 0);
    }
    const afterStock = effectiveRemaining + stockBought - stockUsed;
    if (afterStock < 0) {
      const confirmed = confirm(
        `⚠️ Stock Warning!\n\nAvailable stock: Ksh ${n(effectiveRemaining + stockBought)}\nStock used: Ksh ${n(stockUsed)}\nDeficit: Ksh ${n(Math.abs(afterStock))}\n\nContinue anyway?`
      );
      if (!confirmed) return;
    }

    const netProfit = (mpesa + cash) - stockUsed - expenses;

    if (isEdit) {
      if (!isAdmin) { alert("❌ Admin access required to edit records."); return; }
      const idx = appData.records[currentDept].findIndex(r => r.id === editingRecordId);
      if (idx !== -1) {
        appData.records[currentDept][idx] = {
          ...appData.records[currentDept][idx],
          mpesa, cash, expenses, stockBought, stockUsed,
          total: netProfit,
          editedAt: new Date().toISOString(), editedBy: "admin"
        };
      }
    } else {
      appData.records[currentDept].push({
        id: Date.now().toString(), date: todayStr(),
        mpesa, cash, expenses, stockBought, stockUsed,
        total: netProfit
      });
    }
  }

  editingRecordId = null;
  await saveData();
  resetForm();
  alert(isEdit ? "✅ Record updated!" : "✅ Record saved!");
};

// ─── EDIT RECORD ─────────────────────────────────────────────────────────────

window.startEdit = function (recordId) {
  if (!isAdmin) { alert("❌ Admin access required to edit records."); return; }
  if (!currentDept) return;

  const rec = (appData.records[currentDept] || []).find(r => r.id === recordId);
  if (!rec) return;

  editingRecordId = recordId;
  buildDeptForm(currentDept);

  document.getElementById("inMpesa").value    = rec.mpesa    || "";
  document.getElementById("inCash").value     = rec.cash     || "";
  document.getElementById("inExpenses").value = rec.expenses || "";

  if (isSimpleDept(currentDept)) {
    document.getElementById("inPurchases").value = rec.purchases || "";
  } else {
    document.getElementById("inStockBought").value = rec.stockBought || "";
    document.getElementById("inStockUsed").value   = rec.stockUsed   || "";
  }

  window.updateLiveTotal();

  document.getElementById("formTitle").textContent = `✏️ Edit — ${formatDate(rec.date)}`;
  const saveBtn = document.getElementById("saveBtn");
  saveBtn.textContent = "✅ Update Record";
  saveBtn.classList.add("editing");
  document.getElementById("cancelEditBtn").style.display = "block";
  document.getElementById("recordFormCard").classList.add("edit-mode");
};

window.cancelEdit = function () { resetForm(); };

// ─── DELETE RECORD ───────────────────────────────────────────────────────────

window.deleteRecord = async function (recordId) {
  if (!isAdmin) { alert("❌ Admin access required to delete records."); return; }
  if (!currentDept) return;
  if (!confirm("Delete this record? This cannot be undone.")) return;
  appData.records[currentDept] = (appData.records[currentDept] || []).filter(r => r.id !== recordId);
  await saveData();
  renderDeptRecords();
};

// ─── RENDER RECORDS ──────────────────────────────────────────────────────────

function renderDeptRecords() {
  const container = document.getElementById("recordsList");
  if (!container) return;

  const allRecs = appData.records[currentDept] || [];
  const recs    = allRecs.slice().reverse();

  if (recs.length === 0) {
    container.innerHTML = '<div class="no-records">No records yet. Add your first transaction above.</div>';
    return;
  }

  // Build running stock map (oldest → newest)
  const stockAfterMap = {};
  if (!isSimpleDept(currentDept)) {
    let running = 0;
    const sorted = allRecs.slice().sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    sorted.forEach(r => {
      running += (r.stockBought || 0);
      running -= (r.stockUsed   || 0);
      stockAfterMap[r.id] = running;
    });
  }

  container.innerHTML = "";
  const fragment = document.createDocumentFragment();

  recs.forEach(r => {
    const sales = (r.mpesa || 0) + (r.cash || 0);
    const card  = document.createElement("div");
    card.className = "record-card";

    let adminActions = isAdmin
      ? `<button class="edit-btn"   onclick="window.startEdit('${r.id}')">✏️ Edit</button>
         <button class="delete-btn" onclick="window.deleteRecord('${r.id}')">🗑️ Delete</button>`
      : `<span class="view-only-tag">👁️ View Only</span>`;

    if (isSimpleDept(currentDept)) {
      const costs  = (r.expenses || 0) + (r.purchases || 0);
      const profit = sales - costs;
      card.innerHTML = `
        <div class="rec-header">
          <span class="rec-date">📅 ${formatDate(r.date)}</span>
          <div class="rec-actions">${adminActions}</div>
        </div>
        <div class="rec-row">
          ${r.mpesa     ? `<span class="rec-tag tag-mpesa">💳 M-Pesa: Ksh ${n(r.mpesa)}</span>` : ""}
          ${r.cash      ? `<span class="rec-tag tag-cash">💵 Cash: Ksh ${n(r.cash)}</span>` : ""}
          ${r.expenses  ? `<span class="rec-tag tag-exp">📋 Expenses: Ksh ${n(r.expenses)}</span>` : ""}
          ${r.purchases ? `<span class="rec-tag tag-purch">🛒 Purchases: Ksh ${n(r.purchases)}</span>` : ""}
        </div>
        <div class="rec-sales-total">💰 Total Sales: Ksh ${n(sales)}</div>
        <div class="rec-total ${profit >= 0 ? 'rec-profit-pos' : 'rec-profit-neg'}">
          ${profit >= 0 ? "📈" : "📉"} Net: Ksh ${n(profit)}
        </div>
        ${r.editedAt ? `<div class="rec-edited">✏️ edited by admin · ${new Date(r.editedAt).toLocaleString()}</div>` : ""}
      `;
    } else {
      const stockBought = r.stockBought || 0;
      const stockUsed   = r.stockUsed   || 0;
      const expenses    = r.expenses    || 0;
      const profit      = sales - stockUsed - expenses;
      const stockAfter  = stockAfterMap[r.id] ?? 0;
      card.innerHTML = `
        <div class="rec-header">
          <span class="rec-date">📅 ${formatDate(r.date)}</span>
          <div class="rec-actions">${adminActions}</div>
        </div>
        <div class="rec-row">
          ${stockBought ? `<span class="rec-tag tag-stock-in">📦 Stock In: Ksh ${n(stockBought)}</span>` : ""}
          ${stockUsed   ? `<span class="rec-tag tag-stock-used">🔄 Stock Used: Ksh ${n(stockUsed)}</span>` : ""}
          ${r.mpesa     ? `<span class="rec-tag tag-mpesa">💳 M-Pesa: Ksh ${n(r.mpesa)}</span>` : ""}
          ${r.cash      ? `<span class="rec-tag tag-cash">💵 Cash: Ksh ${n(r.cash)}</span>` : ""}
          ${expenses    ? `<span class="rec-tag tag-exp">📋 Expenses: Ksh ${n(expenses)}</span>` : ""}
        </div>
        <div class="rec-sales-total">💰 Sales: Ksh ${n(sales)}</div>
        <div class="rec-stock-remaining ${stockAfter < 0 ? 'stock-warn-text' : 'stock-ok-text'}">
          📦 Stock Remaining After: Ksh ${n(stockAfter)}
        </div>
        <div class="rec-total ${profit >= 0 ? 'rec-profit-pos' : 'rec-profit-neg'}">
          ${profit >= 0 ? "📈" : "📉"} Net Profit: Ksh ${n(profit)}
        </div>
        ${r.editedAt ? `<div class="rec-edited">✏️ edited by admin · ${new Date(r.editedAt).toLocaleString()}</div>` : ""}
      `;
    }

    fragment.appendChild(card);
  });

  container.appendChild(fragment);
}

// ─── RENDER HOME ─────────────────────────────────────────────────────────────

function renderHome() {
  const grid = document.getElementById("deptGrid");
  let totalSales = 0, totalExpenses = 0, totalProfit = 0;

  (appData.depts || []).forEach(dept => {
    (appData.records[dept] || []).forEach(r => {
      totalSales    += (r.mpesa || 0) + (r.cash || 0);
      totalExpenses += (r.expenses || 0) + (r.purchases || 0) + (r.stockUsed || 0);
      totalProfit   += r.total || 0;
    });
  });

  document.getElementById("homeSales").textContent  = n(totalSales);
  document.getElementById("homeExp").textContent    = n(totalExpenses);
  document.getElementById("homeProfit").textContent = n(totalProfit);

  grid.innerHTML = "";

  (appData.depts || []).forEach(dept => {
    const recs = appData.records[dept] || [];
    let sales = 0, profit = 0;
    recs.forEach(r => {
      sales  += (r.mpesa || 0) + (r.cash || 0);
      profit += r.total || 0;
    });

    let stockLine = "";
    if (!isSimpleDept(dept)) {
      const { remainingStock } = getDeptStockSummary(dept);
      stockLine = `
        <div class="dept-stock-tag ${remainingStock < 0 ? 'stock-warn-tag' : 'stock-ok-tag'}">
          📦 Stock: Ksh ${n(remainingStock)}
        </div>`;
    }

    const card = document.createElement("div");
    card.className = "dept-card";
    card.innerHTML = `
      <div class="dept-name">🏢 ${escapeHtml(dept)}</div>
      <div class="dept-profit ${profit < 0 ? 'expense' : ''}">
        💰 Profit: Ksh ${n(profit)}
      </div>
      ${stockLine}
      <div class="dept-sub">📊 ${recs.length} records · 💵 Sales Ksh ${n(sales)}</div>
    `;
    card.onclick = () => window.openDept(dept);
    grid.appendChild(card);
  });
}

// ─── INSTALL APP ─────────────────────────────────────────────────────────────

const installBtn = document.getElementById("installBtn");

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredPrompt = e;
  if (installBtn) installBtn.style.display = "inline-flex";
});

installBtn?.addEventListener("click", async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice;
  if (outcome === "accepted") console.log("✅ App installed");
  deferredPrompt = null;
  installBtn.style.display = "none";
});

window.addEventListener("appinstalled", () => {
  console.log("✅ PWA Installed");
  if (installBtn) installBtn.style.display = "none";
});

console.log("✅ Cash Flow Pro loaded!");