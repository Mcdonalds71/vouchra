/* ==========================================================================
   VOUCHRA ENTERPRISE FINTECH DASHBOARD CONTROLLER
   - Overview Analytics + Clickable Recent Packets
   - Split-Screen Document OCR Viewer (with OCR toggle) + 3-Way Match Ledger
   - Live AI Upload Studio with Real-Time Extraction Log
   - Debit Notes Ledger (CSV Export) & Supplier Risk Scorecard
   ========================================================================== */

let allPackets = [];
let allDebitNotes = [];
let activePacketId = null;
let searchQuery = '';

const naira = (n) => `₦${Number(n || 0).toLocaleString()}`;
const compactNaira = (v) => v >= 1000000 ? `₦${(v / 1000000).toFixed(2)}M` : naira(v);

document.addEventListener('DOMContentLoaded', async () => {
  await initWorkspace();
  bindNavigation();
  bindUploadControls();
  bindActions();
});

async function initWorkspace() {
  const user = await window.VouchraBackend.getCurrentUser();
  const compEl = document.getElementById('sidebar-company-name');
  const userEl = document.getElementById('sidebar-user-name');
  const initEl = document.getElementById('user-initials');
  const dbBadge = document.getElementById('db-mode-badge');

  if (user) {
    if (compEl) compEl.textContent = user.company;
    if (userEl) userEl.textContent = user.name;
    if (initEl) initEl.textContent = (user.company || 'VC').slice(0, 2).toUpperCase();
  }

  if (dbBadge) {
    dbBadge.textContent = window.VouchraBackend.isLiveSupabase
      ? 'SUPABASE POSTGRES LIVE'
      : 'INSTANT DEMO MODE';
  }

  await refreshData();
}

async function refreshData() {
  allPackets = await window.VouchraBackend.listPackets();
  allDebitNotes = await window.VouchraBackend.listDebitNotes();

  if (!activePacketId && allPackets.length > 0) {
    activePacketId = allPackets[0].id;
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
  if (!q) return allPackets;
  return allPackets.filter(p =>
    (p.vendor || '').toLowerCase().includes(q) ||
    (p.packet_code || '').toLowerCase().includes(q) ||
    (p.invoice_no || '').toLowerCase().includes(q) ||
    (p.po_no || '').toLowerCase().includes(q)
  );
}

function renderOverview() {
  const list = getFilteredPackets();
  const totalInv = allPackets.reduce((s, p) => s + Number(p.total_invoiced || 0), 0);
  const totalLeak = allPackets.reduce((s, p) => s + Number(p.leakage_prevented || 0), 0);
  const totalApp = allPackets.reduce((s, p) => s + Number(p.total_approved || 0), 0);

  document.getElementById('ov-total-billed').textContent = compactNaira(totalInv);
  document.getElementById('ov-total-blocked').textContent = compactNaira(totalLeak);
  document.getElementById('ov-total-approved').textContent = compactNaira(totalApp);
  document.getElementById('ov-packet-count').textContent = `${allPackets.length} Packets`;
  document.getElementById('kpi-total-leakage').textContent = `${naira(totalLeak)} blocked`;

  const tbody = document.getElementById('ov-recent-tbody');
  if (!tbody) return;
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

function renderPacketPills() {
  const container = document.getElementById('packet-pills');
  if (!container) return;

  container.innerHTML = getFilteredPackets().map(p => `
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

  document.getElementById('doc-items-tbody').innerHTML = items.map(it => {
    const lineTotal = (Number(it.invQty || 0) * Number(it.invPrice || 0)) || pkt.total_invoiced;
    return `
      <tr>
        <td>${it.description}</td>
        <td class="mono ocr-box">${it.poQty ?? '-'}</td>
        <td class="mono ocr-box">${naira(it.invPrice || it.poPrice || 0)}</td>
        <td class="mono" style="text-align: right;">${naira(lineTotal)}</td>
      </tr>
    `;
  }).join('');

  document.getElementById('ins-title').textContent = `Reconciliation · ${pkt.packet_code}`;
  document.getElementById('ins-subtitle').textContent = `${pkt.vendor} · ${pkt.po_no || 'PO-2026'} · ${pkt.buyer}`;
  document.getElementById('ins-approved-summary').innerHTML =
    `Approved net payout: <strong class="mono">${naira(pkt.total_approved)}</strong> (${naira(pkt.leakage_prevented)} variance held)`;

  const statusEl = document.getElementById('ins-status-label');
  statusEl.textContent = pkt.status.toUpperCase();
  statusEl.className = `status-pill ${pkt.status}`;

  const totalPoQty = items.reduce((s, i) => s + Number(i.poQty || 0), 0);
  const totalGrnQty = items.reduce((s, i) => s + Number(i.grnQty || 0), 0);

  document.getElementById('ins-items-tbody').innerHTML = items.map(it => {
    const lineTotal = (Number(it.invQty || 0) * Number(it.invPrice || 0)) || pkt.total_invoiced;
    const hasVar = Number(it.leakage || 0) > 0;
    return `
      <tr>
        <td>
          <div style="font-weight: 500;">${it.description}</div>
          <div style="font-size: 11.5px; color: var(--ink-muted); margin-top: 2px;">${it.variance}</div>
        </td>
        <td class="mono">${it.poQty ?? '-'}</td>
        <td class="mono" style="color: ${hasVar ? 'var(--rose)' : 'var(--ink)'};">${it.grnQty ?? '-'}</td>
        <td class="mono" style="text-align: right;">${naira(lineTotal)}</td>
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
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; color: var(--ink-muted); padding: 28px;">No debit notes issued yet.</td></tr>`;
    return;
  }
  tbody.innerHTML = allDebitNotes.map(dn => `
    <tr>
      <td class="mono" style="font-weight: 600; color: var(--brand);">${dn.debit_note_code}</td>
      <td style="font-weight: 500;">${dn.vendor}</td>
      <td style="color: var(--ink-secondary);">${dn.reason}</td>
      <td><span class="status-pill resolved">${dn.status}</span></td>
      <td class="mono" style="text-align: right; font-weight: 600; color: var(--rose);">-${naira(dn.amount)}</td>
    </tr>
  `).join('');
}

function renderVendors() {
  const tbody = document.getElementById('vendors-tbody');
  if (!tbody) return;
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
    queue: ['Reconciliations', 'Split-screen OCR document & ledger inspector'],
    upload: ['Upload & AI Scan', 'Ingest PDFs and gate waybills via Vision AI'],
    debits: ['Debit Notes', 'Persisted supplier deductions for ERP'],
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
    renderPacketPills();
  });
  document.getElementById('btn-signout')?.addEventListener('click', async () => {
    await window.VouchraBackend.signOut();
    window.location.href = 'index.html';
  });
}

function bindUploadControls() {
  const dropzone = document.getElementById('upload-dropzone');
  const fileInput = document.getElementById('file-doc-input');

  document.getElementById('btn-browse-file')?.addEventListener('click', () => fileInput.click());
  fileInput?.addEventListener('change', () => {
    if (fileInput.files.length > 0) runAiUpload(fileInput.files[0]);
  });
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

  fill.style.width = '28%';
  pct.textContent = '28%';
  log.innerHTML = `
    <div style="color:#FFFFFF;">&gt; Ingesting ${file ? file.name : 'sample_bua_waybill.pdf'}...</div>
    <div>&gt; Calling POST /api/analyze (Gemini 2.0 Flash Vision)...</div>
  `;

  const vendorHint = document.getElementById('input-vendor-hint')?.value.trim() || '';
  const poRef = document.getElementById('input-po-ref')?.value.trim() || '';

  setTimeout(() => {
    fill.style.width = '72%';
    pct.textContent = '72%';
    log.innerHTML += `<div style="color:#2DD4BF;">&gt; Extracted quantities, unit prices &amp; gate count stamps.</div>`;
  }, 450);

  const { packet } = await window.VouchraBackend.analyzeAndCreatePacket({ file, vendorHint, poRef });

  fill.style.width = '100%';
  pct.textContent = '100%';
  log.innerHTML += `
    <div style="color:#34D399;">&gt; Saved packet ${packet.packet_code} (${packet.vendor})</div>
    <div style="color:#FDA4AF;">&gt; Variance flagged: -${naira(packet.leakage_prevented)}</div>
  `;

  setTimeout(async () => {
    activePacketId = packet.id;
    await refreshData();
    switchView('queue');
  }, 850);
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
