/* ==========================================================================
   VOUCHRA FULL-STACK AUDIT DESK CONTROLLER
   Multi-view SaaS workspace powered by VouchraBackend (Supabase + /api/analyze)
   ========================================================================== */

let allPackets = [];
let allDebitNotes = [];
let activePacketId = null;
let currentFilter = 'all';
let searchQuery = '';

const naira = (n) => `₦${Number(n || 0).toLocaleString()}`;

document.addEventListener('DOMContentLoaded', async () => {
  await initWorkspace();
  bindNavigation();
  bindFiltersAndSearch();
  bindUploadControls();
  bindActions();
});

async function initWorkspace() {
  const user = await window.VouchraBackend.getCurrentUser();
  const userEl = document.getElementById('sidebar-user-name');
  const compEl = document.getElementById('sidebar-company-name');
  const dbBadge = document.getElementById('db-mode-badge');

  if (user) {
    if (userEl) userEl.textContent = user.name;
    if (compEl) compEl.textContent = user.company;
  } else {
    if (userEl) userEl.textContent = 'Guest Reviewer';
    if (compEl) compEl.textContent = 'Demo Workspace';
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

  renderKpis();
  renderQueue();
  renderInspector();
  renderDebitNotes();
  renderVendors();
}

function renderKpis() {
  const totalInv = allPackets.reduce((s, p) => s + Number(p.total_invoiced || 0), 0);
  const totalLeak = allPackets.reduce((s, p) => s + Number(p.leakage_prevented || 0), 0);
  const avgConf = allPackets.length
    ? (allPackets.reduce((s, p) => s + Number(p.ai_confidence || 99.4), 0) / allPackets.length).toFixed(1)
    : '99.5';

  const fmtCompact = (v) => v >= 1000000 ? `₦${(v / 1000000).toFixed(2)}M` : naira(v);

  document.getElementById('kpi-total-invoiced').textContent = fmtCompact(totalInv);
  document.getElementById('kpi-total-leakage').textContent = fmtCompact(totalLeak);
  document.getElementById('kpi-packet-count').textContent = String(allPackets.length);
  document.getElementById('kpi-confidence').textContent = `${avgConf}%`;
  document.getElementById('nav-count-packets').textContent = String(allPackets.length);
  document.getElementById('nav-count-debits').textContent = String(allDebitNotes.length);
}

function renderQueue() {
  const container = document.getElementById('packet-queue-list');
  const countLabel = document.getElementById('queue-count-label');
  if (!container) return;

  const filtered = allPackets.filter(p => {
    const matchesStatus = currentFilter === 'all' || p.status === currentFilter;
    const q = searchQuery.toLowerCase();
    const matchesSearch = !q ||
      (p.vendor || '').toLowerCase().includes(q) ||
      (p.packet_code || '').toLowerCase().includes(q) ||
      (p.invoice_no || '').toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });

  if (countLabel) countLabel.textContent = `${filtered.length} PACKET${filtered.length === 1 ? '' : 'S'}`;

  if (!filtered.length) {
    container.innerHTML = `<div style="padding: 28px; text-align: center; color: var(--ink-muted); font-size: 13px;">No packets match this filter.</div>`;
    return;
  }

  container.innerHTML = filtered.map(p => `
    <div class="queue-item ${p.id === activePacketId ? 'active' : ''}" data-id="${p.id}">
      <div style="display: flex; justify-content: space-between; align-items: center;">
        <span class="mono" style="font-size: 11px; font-weight: 700;">${p.packet_code}</span>
        <span class="status-tag ${p.status}">${p.status}</span>
      </div>
      <div style="font-size: 13.5px; font-weight: 700; color: var(--ink);">${p.vendor}</div>
      <div style="display: flex; justify-content: space-between; font-size: 11.5px; color: var(--ink-muted);">
        <span>${p.invoice_no}</span>
        <span class="mono" style="font-weight: 700; color: ${p.leakage_prevented > 0 ? 'var(--rose)' : 'var(--emerald)'};">
          ${p.leakage_prevented > 0 ? '-' + naira(p.leakage_prevented) : 'CLEAN'}
        </span>
      </div>
    </div>
  `).join('');

  container.querySelectorAll('.queue-item').forEach(el => {
    el.addEventListener('click', () => {
      activePacketId = el.dataset.id;
      renderQueue();
      renderInspector();
    });
  });
}

function renderInspector() {
  const pkt = allPackets.find(p => p.id === activePacketId) || allPackets[0];
  if (!pkt) return;

  document.getElementById('ins-code').textContent = `${pkt.packet_code} · PO: ${pkt.po_no || 'PO-2026'}`;
  document.getElementById('ins-vendor').textContent = pkt.vendor;
  document.getElementById('ins-meta').textContent = `${pkt.buyer} · INV: ${pkt.invoice_no} · GRN: ${pkt.waybill_no}`;

  const statusEl = document.getElementById('ins-status');
  statusEl.textContent = pkt.status.toUpperCase();
  statusEl.className = `status-tag ${pkt.status}`;

  document.getElementById('ins-invoiced').textContent = naira(pkt.total_invoiced);
  document.getElementById('ins-leakage').textContent = naira(pkt.leakage_prevented);
  document.getElementById('ins-approved').textContent = naira(pkt.total_approved);
  document.getElementById('ins-audit-note').textContent = `AI Confidence: ${pkt.ai_confidence || 99.4}% · Deterministic 3-Way Match`;

  const tbody = document.getElementById('ins-items-tbody');
  const items = Array.isArray(pkt.items) ? pkt.items : [];
  tbody.innerHTML = items.map(it => `
    <tr>
      <td style="font-weight: 700;">${it.description}</td>
      <td class="mono">${it.poQty ?? '-'}</td>
      <td class="mono">${it.grnQty ?? '-'}</td>
      <td class="mono">${it.invQty ?? '-'}</td>
      <td style="font-size: 12px; font-weight: 600; color: ${Number(it.leakage) > 0 ? 'var(--rose)' : 'var(--emerald)'};">${it.variance}</td>
      <td class="mono" style="text-align: right; font-weight: 800; color: ${Number(it.leakage) > 0 ? 'var(--rose)' : 'var(--ink-muted)'};">${naira(it.leakage)}</td>
    </tr>
  `).join('');

  const debitBtn = document.getElementById('btn-issue-debit-note');
  if (pkt.status === 'resolved') {
    debitBtn.textContent = '✓ Debit Note Issued';
    debitBtn.disabled = true;
    debitBtn.style.background = 'var(--emerald)';
    debitBtn.style.borderColor = 'var(--emerald)';
  } else if (pkt.leakage_prevented <= 0) {
    debitBtn.textContent = '✓ Cleared for Payout';
    debitBtn.disabled = true;
    debitBtn.style.background = 'var(--obsidian)';
    debitBtn.style.borderColor = 'var(--obsidian)';
  } else {
    debitBtn.textContent = `Issue Debit Note (-${naira(pkt.leakage_prevented)}) →`;
    debitBtn.disabled = false;
    debitBtn.style.background = 'var(--brand)';
    debitBtn.style.borderColor = 'var(--brand)';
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
      <td class="mono" style="font-weight: 700; color: var(--brand-dark);">${dn.debit_note_code}</td>
      <td style="font-weight: 700;">${dn.vendor}</td>
      <td style="color: var(--ink-secondary);">${dn.reason}</td>
      <td><span class="status-tag resolved">${dn.status}</span></td>
      <td class="mono" style="text-align: right; font-weight: 800; color: var(--rose);">-${naira(dn.amount)}</td>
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
    const cls = Number(pct) > 5 ? 'flagged' : (Number(pct) > 0 ? 'cleared' : 'resolved');
    return `
      <tr>
        <td style="font-weight: 700;">${v.vendor}</td>
        <td class="mono">${v.count}</td>
        <td class="mono">${naira(v.billed)}</td>
        <td class="mono" style="font-weight: 800; color: ${v.blocked > 0 ? 'var(--rose)' : 'var(--emerald)'};">${naira(v.blocked)}</td>
        <td><span class="status-tag ${cls}">${pct}% VARIANCE</span></td>
      </tr>
    `;
  }).join('');
}

function switchView(viewName) {
  document.querySelectorAll('.view-section').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.sidebar-link[data-view]').forEach(b => b.classList.remove('active'));

  const target = document.getElementById(`view-${viewName}`);
  const btn = document.querySelector(`.sidebar-link[data-view="${viewName}"]`);
  if (target) target.classList.add('active');
  if (btn) btn.classList.add('active');

  const titles = {
    queue: '3-Way Audit Queue',
    upload: 'Upload & Live AI Document Scan',
    debits: 'Debit Notes Ledger',
    vendors: 'Vendor Overbilling Risk'
  };
  document.getElementById('topbar-view-title').textContent = titles[viewName] || 'Audit Workspace';
  document.getElementById('app-sidebar').classList.remove('open');
}

function bindNavigation() {
  document.querySelectorAll('.sidebar-link[data-view]').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  document.getElementById('btn-quick-upload')?.addEventListener('click', () => switchView('upload'));
  document.getElementById('btn-toggle-sidebar')?.addEventListener('click', () => {
    document.getElementById('app-sidebar').classList.toggle('open');
  });
  document.getElementById('btn-signout')?.addEventListener('click', async () => {
    await window.VouchraBackend.signOut();
    window.location.href = 'index.html';
  });
}

function bindFiltersAndSearch() {
  document.querySelectorAll('.filter-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      currentFilter = chip.dataset.filter;
      renderQueue();
    });
  });

  document.getElementById('search-packets')?.addEventListener('input', (e) => {
    searchQuery = e.target.value.trim();
    renderQueue();
  });
}

function bindUploadControls() {
  const dropzone = document.getElementById('upload-dropzone');
  const fileInput = document.getElementById('file-doc-input');
  const browseBtn = document.getElementById('btn-browse-file');
  const sampleBtn = document.getElementById('btn-run-sample');

  browseBtn?.addEventListener('click', () => fileInput.click());
  fileInput?.addEventListener('change', () => {
    if (fileInput.files.length > 0) runAiUpload(fileInput.files[0]);
  });
  sampleBtn?.addEventListener('click', () => runAiUpload(null));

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
  const box = document.getElementById('ocr-progress');
  const fill = document.getElementById('ocr-fill');
  const label = document.getElementById('ocr-status-label');
  const pct = document.getElementById('ocr-percent-label');

  box.style.display = 'flex';
  fill.style.width = '25%';
  label.textContent = '1/3: SENDING DOCUMENT TO VISION AI ENGINE...';
  pct.textContent = '25%';

  const vendorHint = document.getElementById('input-vendor-hint')?.value.trim() || '';
  const poRef = document.getElementById('input-po-ref')?.value.trim() || '';

  setTimeout(() => {
    fill.style.width = '68%';
    label.textContent = '2/3: EXTRACTING LINE ITEMS & MATCHING PO RATES...';
    pct.textContent = '68%';
  }, 500);

  const { packet } = await window.VouchraBackend.analyzeAndCreatePacket({ file, vendorHint, poRef });

  fill.style.width = '100%';
  label.textContent = `3/3: SAVED PACKET ${packet.packet_code} TO DATABASE.`;
  pct.textContent = '100%';

  setTimeout(async () => {
    box.style.display = 'none';
    fill.style.width = '0%';
    activePacketId = packet.id;
    await refreshData();
    switchView('queue');
  }, 700);
}

function bindActions() {
  document.getElementById('btn-issue-debit-note')?.addEventListener('click', async () => {
    const pkt = allPackets.find(p => p.id === activePacketId);
    if (!pkt) return;
    await window.VouchraBackend.issueDebitNote(pkt);
    await refreshData();
  });

  document.getElementById('btn-print-packet')?.addEventListener('click', () => {
    window.print();
  });

  document.getElementById('btn-export-csv')?.addEventListener('click', () => {
    const rows = [
      ['Debit Note', 'Vendor', 'Reason', 'Status', 'Amount (NGN)'],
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
