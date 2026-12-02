/* ==========================================================================
   VOUCHRA WORKSPACE CONTROLLER
   - Clean empty state for newly signed-up accounts
   - Live dynamic charts & breakdown calculated directly from stored packets
   - Real manual 3-way match entry + PDF/image upload via /api/analyze
   - Working debit note issuance, printable PDF view, and CSV export
   ========================================================================== */

let allPackets = [];
let allDebitNotes = [];
let activePacketId = null;
let searchQuery = '';
let statusFilter = 'all';
let chartMode = 'variance';

const naira = (n) => `₦${Math.round(Number(n || 0)).toLocaleString()}`;
const compactNaira = (v) => {
  v = Number(v || 0);
  if (v >= 1000000) return `₦${(v / 1000000).toFixed(2)}M`;
  if (v >= 1000) return `₦${Math.round(v / 1000)}K`;
  return naira(v);
};

document.addEventListener('DOMContentLoaded', async () => {
  await initWorkspace();
  bindNavigation();
  bindUploadControls();
  bindManualForm();
  bindActions();
});

async function initWorkspace() {
  const ctx = await window.VouchraBackend.getContext();
  const compEl = document.getElementById('sidebar-company-name');
  const userEl = document.getElementById('sidebar-user-name');
  const initEl = document.getElementById('user-initials');
  const dbBadge = document.getElementById('db-mode-badge');
  const demoBanner = document.getElementById('demo-banner');
  const signOutBtn = document.getElementById('btn-signout');

  if (compEl) compEl.textContent = ctx.user.company;
  if (userEl) userEl.textContent = ctx.user.name;
  if (initEl) initEl.textContent = (ctx.user.company || 'VC').slice(0, 2).toUpperCase();

  if (ctx.mode === 'demo') {
    if (demoBanner) demoBanner.style.display = 'flex';
    if (dbBadge) { dbBadge.textContent = 'SAMPLE DEMO MODE'; dbBadge.className = 'db-live-pill'; }
    if (signOutBtn) signOutBtn.textContent = 'Sign in';
  } else if (ctx.mode === 'cloud') {
    if (demoBanner) demoBanner.style.display = 'none';
    if (dbBadge) { dbBadge.textContent = 'POSTGRES CONNECTED'; dbBadge.className = 'db-live-pill live'; }
    if (signOutBtn) signOutBtn.textContent = 'Sign out';
  } else {
    if (demoBanner) demoBanner.style.display = 'none';
    if (dbBadge) { dbBadge.textContent = 'BROWSER WORKSPACE'; dbBadge.className = 'db-live-pill live'; }
    if (signOutBtn) signOutBtn.textContent = 'Sign out';
  }

  await refreshData();
}

async function refreshData() {
  allPackets = await window.VouchraBackend.listPackets();
  allDebitNotes = await window.VouchraBackend.listDebitNotes();

  if (!activePacketId || !allPackets.some(p => p.id === activePacketId)) {
    activePacketId = allPackets.length > 0 ? allPackets[0].id : null;
  }

  document.getElementById('nav-count-packets').textContent = String(allPackets.length);
  document.getElementById('nav-count-debits').textContent = String(allDebitNotes.length);

  renderOverview();
  renderPacketPills();
  renderReconciliationSplit();
  renderDebitNotes();
  renderVendors();
}

function getFilteredPackets() {
  const q = searchQuery.toLowerCase();
  return allPackets.filter(p => {
    const okStatus = statusFilter === 'all' || p.status === statusFilter;
    const okQuery = !q ||
      (p.vendor || '').toLowerCase().includes(q) ||
      (p.packet_code || '').toLowerCase().includes(q) ||
      (p.invoice_no || '').toLowerCase().includes(q) ||
      (p.po_no || '').toLowerCase().includes(q);
    return okStatus && okQuery;
  });
}

function renderOverview() {
  const emptyEl = document.getElementById('ov-empty-state');
  const popEl = document.getElementById('ov-populated');

  if (allPackets.length === 0) {
    if (emptyEl) emptyEl.style.display = 'flex';
    if (popEl) popEl.style.display = 'none';
    return;
  }

  if (emptyEl) emptyEl.style.display = 'none';
  if (popEl) popEl.style.display = 'flex';

  const totalInv = allPackets.reduce((s, p) => s + Number(p.total_invoiced || 0), 0);
  const totalLeak = allPackets.reduce((s, p) => s + Number(p.leakage_prevented || 0), 0);
  const totalApp = allPackets.reduce((s, p) => s + Number(p.total_approved || 0), 0);
  const leakPct = totalInv > 0 ? ((totalLeak / totalInv) * 100).toFixed(1) : '0.0';

  document.getElementById('ov-total-billed').textContent = compactNaira(totalInv);
  document.getElementById('ov-total-blocked').textContent = compactNaira(totalLeak);
  document.getElementById('ov-total-approved').textContent = compactNaira(totalApp);
  document.getElementById('ov-count-badge').textContent = `${allPackets.length} packet${allPackets.length === 1 ? '' : 's'}`;
  document.getElementById('ov-leak-pct').textContent = totalLeak > 0 ? `-${leakPct}%` : '0%';
  document.getElementById('ov-billed-foot').textContent = `${allPackets.length} audited vendor packet${allPackets.length === 1 ? '' : 's'}`;
  document.getElementById('kpi-total-leakage').textContent = `${naira(totalLeak)} blocked`;

  renderLiveChart();
  renderBreakdown(totalLeak);

  const list = getFilteredPackets();
  const tbody = document.getElementById('ov-recent-tbody');
  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:var(--ink-muted); padding:24px;">No packets match this filter.</td></tr>`;
    return;
  }

  tbody.innerHTML = list.map(p => `
    <tr class="clickable" data-open-pkt="${p.id}">
      <td class="mono" style="font-weight: 600; color: var(--brand);">${p.packet_code}</td>
      <td style="font-weight: 500;">${p.vendor}<div style="font-size: 11.5px; color: var(--ink-muted);">${p.buyer}</div></td>
      <td class="mono" style="font-size: 12px; color: var(--ink-secondary);">${p.invoice_no}<div style="color: var(--ink-muted);">${p.waybill_no}</div></td>
      <td class="mono" style="text-align: right;">${naira(p.total_invoiced)}</td>
      <td class="mono" style="text-align: right; font-weight: 600; color: ${p.leakage_prevented > 0 ? 'var(--rose)' : 'var(--emerald)'};">
        ${p.leakage_prevented > 0 ? '-' + naira(p.leakage_prevented) : '₦0'}
      </td>
      <td><span class="status-pill ${p.status}">${p.status}</span></td>
    </tr>
  `).join('');

  tbody.querySelectorAll('[data-open-pkt]').forEach(row => {
    row.addEventListener('click', () => {
      activePacketId = row.dataset.openPkt;
      renderPacketPills();
      renderReconciliationSplit();
      switchView('queue');
    });
  });
}

function renderLiveChart() {
  const container = document.getElementById('live-chart-container');
  if (!container) return;

  const series = [...allPackets].slice(0, 7).reverse();
  const values = series.map(p => chartMode === 'billed' ? Number(p.total_invoiced || 0) : Number(p.leakage_prevented || 0));
  const maxVal = Math.max(...values, 100000);
  const topTick = Math.ceil(maxVal / 100000) * 100000;

  const W = 640, H = 205, left = 56, right = 620, topY = 24, botY = 168;
  const step = series.length > 1 ? (right - left) / (series.length - 1) : 0;

  const pts = series.map((p, i) => {
    const x = series.length === 1 ? (left + right) / 2 : left + i * step;
    const ratio = values[i] / topTick;
    const y = botY - ratio * (botY - topY);
    return { x: Math.round(x), y: Math.round(y), val: values[i], label: p.packet_code.replace('VCH-', '#') };
  });

  const peak = pts.reduce((a, b) => (b.val >= a.val ? b : a), pts[0]);
  const linePath = pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x} ${pt.y}`).join(' ');
  const areaPath = pts.length > 1 ? `${linePath} L${pts[pts.length - 1].x} ${botY} L${pts[0].x} ${botY} Z` : '';

  const barsSvg = pts.map(pt => {
    const bh = Math.max(4, botY - pt.y);
    return `<rect class="chart-bar-grow" x="${pt.x - 14}" y="${pt.y}" width="28" height="${bh}" rx="4" fill="${pt === peak ? '#E9F4F5' : '#F1F0EA'}"/>`;
  }).join('');

  const labelsSvg = pts.map(pt => `<text x="${pt.x}" y="192" text-anchor="middle">${pt.label}</text>`).join('');
  const dotsSvg = pts.map(pt => `<circle cx="${pt.x}" cy="${pt.y}" r="${pt === peak ? 4.5 : 3.5}" fill="${pt === peak ? '#111214' : '#0E6B74'}" ${pt === peak ? 'stroke="#FFFFFF" stroke-width="2"' : ''}/>`).join('');

  const calloutX = Math.min(Math.max(peak.x - 42, 48), 544);

  container.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" style="width: 100%; height: 200px; display: block;">
      <defs>
        <linearGradient id="ovGradLive" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#0E6B74" stop-opacity="0.22"/>
          <stop offset="100%" stop-color="#0E6B74" stop-opacity="0.0"/>
        </linearGradient>
      </defs>
      <g font-family="JetBrains Mono, monospace" font-size="10" fill="#A1A1AA">
        <text x="0" y="28">${compactNaira(topTick)}</text><line x1="48" y1="24" x2="628" y2="24" stroke="#F1F0EB"/>
        <text x="0" y="76">${compactNaira(topTick * 0.66)}</text><line x1="48" y1="72" x2="628" y2="72" stroke="#F1F0EB"/>
        <text x="0" y="124">${compactNaira(topTick * 0.33)}</text><line x1="48" y1="120" x2="628" y2="120" stroke="#F1F0EB"/>
        <text x="0" y="172">₦0</text><line x1="48" y1="168" x2="628" y2="168" stroke="#F1F0EB"/>
      </g>
      <g>${barsSvg}</g>
      ${areaPath ? `<path class="chart-area-fade" d="${areaPath}" fill="url(#ovGradLive)"/>` : ''}
      ${pts.length > 1 ? `<path class="chart-spline-draw" pathLength="1" d="${linePath}" fill="none" stroke="#0E6B74" stroke-width="2.2" stroke-linecap="round"/>` : ''}
      <g>${dotsSvg}</g>
      <g class="chart-node-pop">
        <rect x="${calloutX}" y="${Math.max(2, peak.y - 26)}" width="84" height="20" rx="4" fill="#111214"/>
        <text x="${calloutX + 42}" y="${Math.max(15, peak.y - 13)}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="10" font-weight="600" fill="#FFFFFF">${compactNaira(peak.val)}</text>
      </g>
      <g font-family="JetBrains Mono, monospace" font-size="10" fill="#71717A">${labelsSvg}</g>
    </svg>
  `;
}

function renderBreakdown(totalLeak) {
  const shortAmt = allPackets.reduce((s, p) => s + Number(p.shortfall_total || 0), 0);
  const priceAmt = allPackets.reduce((s, p) => s + Number(p.price_total || 0), 0);
  const otherAmt = Math.max(0, totalLeak - shortAmt - priceAmt);

  const pct = (v) => totalLeak > 0 ? Math.round((v / totalLeak) * 100) : 0;
  const rows = [
    { name: 'Gate Quantity Shortfalls', val: shortAmt, p: pct(shortAmt), color: 'var(--brand)' },
    { name: 'Unit Price Above PO', val: priceAmt, p: pct(priceAmt), color: 'var(--charcoal)' },
    { name: 'Other Variances', val: otherAmt, p: pct(otherAmt), color: 'var(--rose)' }
  ];

  document.getElementById('bk-total-label').textContent = compactNaira(totalLeak);
  document.getElementById('bk-stacked-bar').innerHTML = totalLeak > 0
    ? rows.filter(r => r.p > 0).map(r => `<div style="width:${r.p}%; background:${r.color};"></div>`).join('')
    : `<div style="width:100%; background:#E4E3DD;"></div>`;

  document.getElementById('bk-rows').innerHTML = rows.map(r => `
    <div class="bk-item">
      <div class="bk-left"><span class="bk-swatch" style="background:${r.color};"></span><span class="bk-name">${r.name}</span></div>
      <div class="bk-val">${compactNaira(r.val)}<span class="bk-pct">${r.p}%</span></div>
    </div>
  `).join('');

  const flaggedTotal = allPackets.filter(p => p.leakage_prevented > 0).length;
  const resolvedCount = allPackets.filter(p => p.status === 'resolved').length;
  document.getElementById('bk-resolved-ratio').textContent = `${resolvedCount} / ${flaggedTotal} resolved`;
}

function renderPacketPills() {
  const emptyQ = document.getElementById('queue-empty');
  const popQ = document.getElementById('queue-populated');
  if (allPackets.length === 0) {
    if (emptyQ) emptyQ.style.display = 'block';
    if (popQ) popQ.style.display = 'none';
    return;
  }
  if (emptyQ) emptyQ.style.display = 'none';
  if (popQ) popQ.style.display = 'block';

  const container = document.getElementById('packet-pills');
  if (!container) return;
  container.innerHTML = allPackets.map(p => `
    <button class="pkt-pill ${p.id === activePacketId ? 'active' : ''}" data-id="${p.id}">
      <span class="pkt-dot ${p.status}"></span>
      <span class="mono">${p.packet_code}</span>
      <span style="color: var(--ink-muted);">${p.vendor.split(' ').slice(0, 2).join(' ')}</span>
    </button>
  `).join('');

  container.querySelectorAll('.pkt-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      activePacketId = btn.dataset.id;
      renderPacketPills();
      renderReconciliationSplit();
    });
  });
}

function renderReconciliationSplit() {
  const pkt = allPackets.find(p => p.id === activePacketId) || allPackets[0];
  if (!pkt) return;

  const items = Array.isArray(pkt.items) ? pkt.items : [];
  document.getElementById('doc-vendor').textContent = pkt.vendor;
  document.getElementById('doc-buyer').textContent = pkt.buyer;
  document.getElementById('doc-inv-code').textContent = pkt.invoice_no;
  document.getElementById('doc-grn-code').textContent = pkt.waybill_no;
  document.getElementById('doc-total-billed').textContent = naira(pkt.total_invoiced);
  document.getElementById('doc-source-seal').textContent =
    pkt.source === 'live_ai' ? 'LIVE VISION AI EXTRACTED' :
    pkt.source === 'manual' ? 'MANUAL 3-WAY ENTRY' : 'SAMPLE EXTRACTION';

  document.getElementById('doc-items-tbody').innerHTML = items.map(it => `
    <tr>
      <td>${it.description}</td>
      <td class="mono ocr-box">${it.poQty}</td>
      <td class="mono ocr-box">${naira(it.invPrice)}</td>
      <td class="mono" style="text-align: right;">${naira(it.billed)}</td>
    </tr>
  `).join('');

  document.getElementById('ins-title').textContent = `Reconciliation · ${pkt.packet_code}`;
  document.getElementById('ins-subtitle').textContent = `${pkt.vendor} · ${pkt.po_no || 'PO'} · ${pkt.buyer}`;
  document.getElementById('ins-approved-summary').innerHTML =
    `Approved net payout: <strong class="mono">${naira(pkt.total_approved)}</strong> (${naira(pkt.leakage_prevented)} variance held)`;

  const statusEl = document.getElementById('ins-status-label');
  statusEl.textContent = pkt.status.toUpperCase();
  statusEl.className = `status-pill ${pkt.status}`;

  const totalPoQty = items.reduce((s, i) => s + Number(i.poQty || 0), 0);
  const totalGrnQty = items.reduce((s, i) => s + Number(i.grnQty || 0), 0);

  document.getElementById('ins-items-tbody').innerHTML = items.map(it => {
    const hasVar = Number(it.leakage || 0) > 0;
    return `
      <tr>
        <td>
          <div style="font-weight: 500;">${it.description}</div>
          <div style="font-size: 11.5px; color: var(--ink-muted); margin-top: 2px;">${it.variance}</div>
        </td>
        <td class="mono">${it.poQty}</td>
        <td class="mono" style="color: ${hasVar ? 'var(--rose)' : 'var(--ink)'};">${it.grnQty}</td>
        <td class="mono" style="text-align: right;">${naira(it.billed)}</td>
        <td class="mono" style="text-align: right; font-weight: 600; color: ${hasVar ? 'var(--rose)' : 'var(--ink-muted)'};">
          ${hasVar ? '-' + naira(it.leakage) : '₦0'}
        </td>
      </tr>
    `;
  }).join('') + `
    <tr style="background: #FAF9F6; font-weight: 600;">
      <td>Total</td>
      <td class="mono">${totalPoQty}</td>
      <td class="mono">${totalGrnQty}</td>
      <td class="mono" style="text-align: right;">${naira(pkt.total_invoiced)}</td>
      <td class="mono" style="text-align: right; color: ${pkt.leakage_prevented > 0 ? 'var(--rose)' : 'var(--emerald)'};">
        ${pkt.leakage_prevented > 0 ? '-' + naira(pkt.leakage_prevented) : '₦0'}
      </td>
    </tr>
  `;

  const debitBtn = document.getElementById('btn-issue-debit-note');
  if (pkt.status === 'resolved') {
    debitBtn.textContent = 'Debit Note Issued ✓';
    debitBtn.disabled = true;
    debitBtn.style.opacity = '0.6';
  } else if (pkt.leakage_prevented <= 0) {
    debitBtn.textContent = 'Cleared for Payout ✓';
    debitBtn.disabled = true;
    debitBtn.style.opacity = '0.6';
  } else {
    debitBtn.textContent = 'Issue Debit Note';
    debitBtn.disabled = false;
    debitBtn.style.opacity = '1';
  }
}

function renderDebitNotes() {
  const tbody = document.getElementById('debits-tbody');
  if (!tbody) return;
  if (!allDebitNotes.length) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; color: var(--ink-muted); padding: 32px;">No debit notes issued yet. Flagged packets appear here once you issue a debit note.</td></tr>`;
    return;
  }
  tbody.innerHTML = allDebitNotes.map(dn => `
    <tr>
      <td class="mono" style="font-weight: 600; color: var(--brand);">${dn.debit_note_code}</td>
      <td style="font-weight: 500;">${dn.vendor}</td>
      <td style="color: var(--ink-secondary); white-space: normal;">${dn.reason}</td>
      <td><span class="status-pill resolved">${dn.status}</span></td>
      <td class="mono" style="text-align: right; font-weight: 600; color: var(--rose);">-${naira(dn.amount)}</td>
    </tr>
  `).join('');
}

function renderVendors() {
  const tbody = document.getElementById('vendors-tbody');
  if (!tbody) return;
  if (!allPackets.length) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; color: var(--ink-muted); padding: 32px;">Suppliers will appear here automatically as you audit vendor packets.</td></tr>`;
    return;
  }
  const map = new Map();
  allPackets.forEach(p => {
    const cur = map.get(p.vendor) || { vendor: p.vendor, count: 0, billed: 0, blocked: 0 };
    cur.count += 1;
    cur.billed += Number(p.total_invoiced || 0);
    cur.blocked += Number(p.leakage_prevented || 0);
    map.set(p.vendor, cur);
  });

  tbody.innerHTML = Array.from(map.values()).map(v => {
    const pct = v.billed > 0 ? ((v.blocked / v.billed) * 100).toFixed(1) : '0.0';
    return `
      <tr>
        <td style="font-weight: 500;">${v.vendor}</td>
        <td class="mono">${v.count}</td>
        <td class="mono" style="text-align: right;">${naira(v.billed)}</td>
        <td class="mono" style="text-align: right; font-weight: 600; color: ${v.blocked > 0 ? 'var(--rose)' : 'var(--ink-muted)'};">${naira(v.blocked)}</td>
        <td style="width: 180px;">
          <div style="display: flex; align-items: center; gap: 8px;">
            <div class="bk-track" style="flex: 1;"><div class="bk-fill" style="width: ${Math.min(Number(pct) * 4, 100)}%; background: ${Number(pct) > 5 ? 'var(--rose)' : 'var(--brand)'};"></div></div>
            <span class="mono" style="font-size: 11.5px;">${pct}%</span>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function switchView(viewName) {
  document.querySelectorAll('.view-section').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.sb-link[data-view]').forEach(b => b.classList.remove('active'));
  document.getElementById(`view-${viewName}`)?.classList.add('active');
  document.querySelector(`.sb-link[data-view="${viewName}"]`)?.classList.add('active');

  const meta = {
    overview: ['Overview', 'Real-time 3-way AP audit performance'],
    queue: ['Reconciliations', 'Split-screen document & 3-way ledger inspector'],
    upload: ['New Audit', 'Upload a document or run a manual 3-way check'],
    debits: ['Debit Notes', 'Supplier deductions saved in your workspace'],
    vendors: ['Suppliers', 'Vendor overbilling variance scorecard']
  };
  const [title, sub] = meta[viewName] || ['Workspace', ''];
  document.getElementById('topbar-title').textContent = title;
  document.getElementById('topbar-sub').textContent = sub;
  document.getElementById('pro-sidebar')?.classList.remove('open');
}

function bindNavigation() {
  document.querySelectorAll('[data-view]').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  document.getElementById('btn-quick-upload')?.addEventListener('click', () => switchView('upload'));
  document.getElementById('btn-toggle-sidebar')?.addEventListener('click', () => {
    document.getElementById('pro-sidebar')?.classList.toggle('open');
  });
  document.getElementById('global-search')?.addEventListener('input', (e) => {
    searchQuery = e.target.value.trim();
    renderOverview();
  });
  document.querySelectorAll('#status-filter-tabs .seg-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#status-filter-tabs .seg-tab').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      statusFilter = btn.dataset.status;
      renderOverview();
    });
  });
  document.querySelectorAll('[data-chart-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-chart-mode]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      chartMode = btn.dataset.chartMode;
      renderLiveChart();
    });
  });
  document.getElementById('btn-signout')?.addEventListener('click', async () => {
    const ctx = await window.VouchraBackend.getContext();
    if (ctx.mode === 'demo') {
      window.location.href = 'login.html';
    } else {
      await window.VouchraBackend.signOut();
      window.location.href = 'index.html';
    }
  });
  document.getElementById('btn-reset-demo')?.addEventListener('click', async () => {
    window.VouchraBackend.resetDemo();
    activePacketId = null;
    await refreshData();
  });
  document.getElementById('btn-switch-to-demo')?.addEventListener('click', async () => {
    await window.VouchraBackend.enterDemo();
    activePacketId = null;
    await initWorkspace();
  });
}

function bindUploadControls() {
  const dropzone = document.getElementById('upload-dropzone');
  const fileInput = document.getElementById('file-doc-input');
  document.getElementById('btn-browse-file')?.addEventListener('click', () => fileInput.click());
  fileInput?.addEventListener('change', () => { if (fileInput.files.length > 0) runAiUpload(fileInput.files[0]); });
  document.getElementById('btn-run-sample')?.addEventListener('click', () => runAiUpload(null));

  ['dragenter', 'dragover'].forEach(ev => {
    dropzone?.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add('drag-over'); });
  });
  ['dragleave', 'drop'].forEach(ev => {
    dropzone?.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove('drag-over'); });
  });
  dropzone?.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (file) runAiUpload(file);
  });
}

async function runAiUpload(file) {
  const fill = document.getElementById('ocr-fill');
  const pct = document.getElementById('ocr-percent-label');
  const log = document.getElementById('ai-log-lines');

  fill.style.width = '30%';
  pct.textContent = '30%';
  log.innerHTML = `<div style="color:#FFFFFF;">&gt; Processing ${file ? file.name : 'sample-waybill.pdf'}...</div><div>&gt; Calling POST /api/analyze...</div>`;

  const vendorHint = document.getElementById('input-vendor-hint')?.value.trim() || '';
  const poRef = document.getElementById('input-po-ref')?.value.trim() || '';

  const { packet, source } = await window.VouchraBackend.analyzeAndCreatePacket({ file, vendorHint, poRef });

  fill.style.width = '100%';
  pct.textContent = '100%';
  log.innerHTML += `
    <div style="color:#2DD4BF;">&gt; Engine mode: ${source === 'live_ai' ? 'Live Gemini Vision AI' : 'Sample fallback (connect API key for live OCR)'}</div>
    <div style="color:#34D399;">&gt; Saved ${packet.packet_code} (${packet.vendor}) &middot; Variance: ${naira(packet.leakage_prevented)}</div>
  `;

  setTimeout(async () => {
    activePacketId = packet.id;
    await refreshData();
    switchView('queue');
  }, 750);
}

function bindManualForm() {
  const form = document.getElementById('manual-audit-form');
  if (!form) return;

  function updatePreview() {
    const item = window.VouchraBackend.computeItem({
      description: document.getElementById('m-item').value || 'Line item',
      poQty: document.getElementById('m-inv-qty').value,
      invQty: document.getElementById('m-inv-qty').value,
      grnQty: document.getElementById('m-grn-qty').value,
      poPrice: document.getElementById('m-po-price').value,
      invPrice: document.getElementById('m-inv-price').value
    });
    document.getElementById('manual-preview').innerHTML =
      `Billed: <strong>${naira(item.billed)}</strong> &middot; Approved: <strong style="color:var(--brand);">${naira(item.approved)}</strong> &middot; Variance: <strong style="color:${item.leakage > 0 ? 'var(--rose)' : 'var(--emerald)'};">${item.leakage > 0 ? '-' + naira(item.leakage) : '₦0'}</strong>`;
  }

  ['m-inv-qty', 'm-grn-qty', 'm-po-price', 'm-inv-price'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', updatePreview);
  });
  updatePreview();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const ctx = await window.VouchraBackend.getContext();
    const invQty = Number(document.getElementById('m-inv-qty').value);
    const grnQty = Number(document.getElementById('m-grn-qty').value);
    const poPrice = Number(document.getElementById('m-po-price').value);
    const invPrice = Number(document.getElementById('m-inv-price').value);

    const record = window.VouchraBackend.normalizePacket({
      id: `pkt-${Date.now()}`,
      packet_code: `VCH-${String(Date.now()).slice(-4)}`,
      vendor: document.getElementById('m-vendor').value.trim(),
      buyer: ctx.user.company,
      invoice_no: document.getElementById('m-inv').value.trim(),
      waybill_no: document.getElementById('m-grn').value.trim(),
      po_no: `PO-${String(Date.now()).slice(-4)}`,
      source: 'manual',
      items: [{
        description: document.getElementById('m-item').value.trim(),
        poQty: invQty, grnQty, invQty, poPrice, invPrice
      }],
      created_at: new Date().toISOString()
    });

    // Persist directly via storage helper
    const key = ctx.mode === 'demo' ? 'vouchra_demo_packets_v2' : `vouchra_ws_${ctx.user.id}_packets`;
    const list = JSON.parse(localStorage.getItem(key) || '[]');
    list.unshift(record);
    localStorage.setItem(key, JSON.stringify(list));

    activePacketId = record.id;
    await refreshData();
    switchView('queue');
  });
}

function bindActions() {
  document.getElementById('toggle-ocr-boxes')?.addEventListener('change', (e) => {
    document.getElementById('waybill-preview')?.classList.toggle('hide-ocr', !e.target.checked);
  });

  document.getElementById('btn-issue-debit-note')?.addEventListener('click', async () => {
    const pkt = allPackets.find(p => p.id === activePacketId);
    if (!pkt) return;
    await window.VouchraBackend.issueDebitNote(pkt);
    await refreshData();
  });

  document.getElementById('btn-print-packet')?.addEventListener('click', () => window.print());

  document.getElementById('btn-export-csv')?.addEventListener('click', () => {
    const rows = [
      ['Debit Note', 'Supplier', 'Reason', 'Status', 'Amount (NGN)'],
      ...allDebitNotes.map(d => [d.debit_note_code, d.vendor, d.reason, d.status, d.amount])
    ];
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'vouchra_debit_notes.csv';
    a.click();
  });
}
