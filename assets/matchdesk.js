/* ==========================================================================
   VOUCHRA EDITORIAL WORKSPACE CONTROLLER
   Split-screen Document OCR Preview + 3-Way Reconciliation Ledger
   Powered by VouchraBackend (Supabase Auth/Postgres/Storage + /api/analyze)
   ========================================================================== */

let allPackets = [];
let allDebitNotes = [];
let activePacketId = null;

const naira = (n) => `₦${Number(n || 0).toLocaleString()}`;

document.addEventListener('DOMContentLoaded', async () => {
  await initWorkspace();
  bindNavigation();
  bindUploadControls();
  bindActions();
});

async function initWorkspace() {
  const user = await window.VouchraBackend.getCurrentUser();
  const compEl = document.getElementById('sidebar-company-name');
  const initEl = document.getElementById('user-initials');
  const dbBadge = document.getElementById('db-mode-badge');

  if (user) {
    if (compEl) compEl.textContent = user.company;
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

  const totalLeak = allPackets.reduce((s, p) => s + Number(p.leakage_prevented || 0), 0);
  const leakEl = document.getElementById('kpi-total-leakage');
  if (leakEl) leakEl.textContent = `${naira(totalLeak)} blocked`;

  renderPacketPills();
  renderReconciliationSplit();
  renderDebitNotes();
  renderVendors();
}

function renderPacketPills() {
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

  // Left Stone Document Viewer (Paper Waybill with OCR Boxes)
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

  // Right White Financial Reconciliation Sheet
  document.getElementById('ins-title').textContent = `Reconciliation · ${pkt.packet_code}`;
  document.getElementById('ins-subtitle').textContent = `${pkt.vendor} · ${pkt.po_no || 'PO-2026'} · ${pkt.buyer}`;
  document.getElementById('ins-approved-summary').innerHTML =
    `Approved net payout: <strong class="mono" style="color: var(--ink);">${naira(pkt.total_approved)}</strong>`;
  document.getElementById('ins-status-label').textContent = `STATUS: ${pkt.status.toUpperCase()}`;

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
        <td class="mono" style="text-align: right; color: ${hasVar ? 'var(--rose)' : 'var(--ink-muted)'};">
          ${hasVar ? '-' + naira(it.leakage) : '₦0'}
        </td>
      </tr>
    `;
  }).join('') + `
    <tr class="total-row">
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
      <td class="mono" style="font-size: 11.5px; color: var(--emerald); text-transform: uppercase;">${dn.status}</td>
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
        <td class="mono" style="text-align: right; color: ${v.blocked > 0 ? 'var(--rose)' : 'var(--ink-muted)'};">${naira(v.blocked)}</td>
        <td class="mono" style="text-align: right; color: ${Number(pct) > 0 ? 'var(--rose)' : 'var(--emerald)'};">${pct}%</td>
      </tr>
    `;
  }).join('');
}

function switchView(viewName) {
  document.querySelectorAll('.view-section').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('[data-view]').forEach(b => b.classList.remove('active'));

  document.getElementById(`view-${viewName}`)?.classList.add('active');
  document.querySelectorAll(`[data-view="${viewName}"]`).forEach(b => b.classList.add('active'));
}

function bindNavigation() {
  document.querySelectorAll('[data-view]').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  document.getElementById('btn-quick-upload')?.addEventListener('click', () => switchView('upload'));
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
  const box = document.getElementById('ocr-progress');
  const fill = document.getElementById('ocr-fill');
  const label = document.getElementById('ocr-status-label');
  const pct = document.getElementById('ocr-percent-label');

  box.style.display = 'flex';
  fill.style.width = '25%';
  label.textContent = '1/3: SENDING TO VISION AI...';
  pct.textContent = '25%';

  const vendorHint = document.getElementById('input-vendor-hint')?.value.trim() || '';
  const poRef = document.getElementById('input-po-ref')?.value.trim() || '';

  setTimeout(() => {
    fill.style.width = '68%';
    label.textContent = '2/3: EXTRACTING QUANTITIES & PO RATES...';
    pct.textContent = '68%';
  }, 450);

  const { packet } = await window.VouchraBackend.analyzeAndCreatePacket({ file, vendorHint, poRef });

  fill.style.width = '100%';
  label.textContent = `3/3: SAVED ${packet.packet_code} TO WORKSPACE.`;
  pct.textContent = '100%';

  setTimeout(async () => {
    box.style.display = 'none';
    fill.style.width = '0%';
    activePacketId = packet.id;
    await refreshData();
    switchView('queue');
  }, 650);
}

function bindActions() {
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
