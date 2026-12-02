/* ==========================================================================
   VOUCHRA DATA & AUTH LAYER
   Three honest modes:
   - cloud : Supabase Auth + PostgreSQL + Storage (when keys are configured)
   - local : real sign-up / sign-in stored in this browser; workspace starts EMPTY
   - demo  : clearly labelled sample workspace with fictional suppliers
   ========================================================================== */
(function () {
  const cfg = window.VOUCHRA_CONFIG || {};
  const hasSupabase = Boolean(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && window.supabase);
  const sb = hasSupabase ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY) : null;

  const K = {
    accounts: 'vouchra_accounts_v2',
    session: 'vouchra_session_v2',
    demoPackets: 'vouchra_demo_packets_v2',
    demoDebits: 'vouchra_demo_debits_v2'
  };

  /* ---------- helpers ---------- */
  const readJSON = (k, fb) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; } catch (e) { return fb; } };
  const writeJSON = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '_');
  const naira = (n) => `₦${Math.round(Number(n || 0)).toLocaleString()}`;
  const daysAgo = (d, h = 10) => { const t = new Date(); t.setDate(t.getDate() - d); t.setHours(h, 15, 0, 0); return t.toISOString(); };

  async function sha256(s) {
    if (window.crypto && crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
      return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
    return btoa(unescape(encodeURIComponent(s)));
  }

  /* ---------- 3-way math (single source of truth) ---------- */
  function computeItem(it) {
    const invQty = Number(it.invQty) || 0;
    const invPrice = Number(it.invPrice) || 0;
    const poPrice = Number(it.poPrice) > 0 ? Number(it.poPrice) : invPrice;
    const grnQty = it.grnQty !== undefined && it.grnQty !== null && it.grnQty !== '' ? Number(it.grnQty) : invQty;
    const poQty = it.poQty !== undefined && it.poQty !== null && it.poQty !== '' ? Number(it.poQty) : invQty;
    const okQty = Math.min(grnQty, invQty);
    const okPrice = Math.min(invPrice, poPrice);
    const billed = invQty * invPrice;
    const approved = okQty * okPrice;
    const shortfall = Math.max(0, invQty - grnQty) * invPrice;
    const priceVar = Math.max(0, invPrice - poPrice) * okQty;
    const parts = [];
    if (invQty > grnQty) parts.push(`${invQty - grnQty} short at gate`);
    if (invPrice > poPrice) parts.push(`${naira(invPrice - poPrice)}/unit above PO`);
    return {
      description: it.description || 'Line item',
      poQty, poPrice, grnQty, invQty, invPrice,
      billed, approved, shortfall, priceVar,
      leakage: billed - approved,
      variance: parts.length ? parts.join(' · ') : 'Matched to PO & GRN'
    };
  }

  function normalizePacket(p) {
    const items = (Array.isArray(p.items) ? p.items : []).map(computeItem);
    const total_invoiced = items.reduce((s, i) => s + i.billed, 0);
    const total_approved = items.reduce((s, i) => s + i.approved, 0);
    const leakage_prevented = total_invoiced - total_approved;
    let status = p.status === 'resolved' ? 'resolved' : (leakage_prevented > 0 ? 'flagged' : 'cleared');
    return {
      ...p,
      items,
      total_invoiced,
      total_approved,
      leakage_prevented,
      shortfall_total: items.reduce((s, i) => s + i.shortfall, 0),
      price_total: items.reduce((s, i) => s + i.priceVar, 0),
      status
    };
  }

  /* ---------- fictional sample workspace ---------- */
  const SAMPLE_BUYER = 'Sample Retail Co.';
  function seedPackets() {
    return [
      {
        id: 'demo-1042', packet_code: 'VCH-1042', vendor: 'Crowncrest Flour Mills Ltd',
        buyer: `${SAMPLE_BUYER} · Store #04, Ikeja`, invoice_no: 'CFM-INV-3301', waybill_no: 'GRN-IKJ-0418',
        po_no: 'PO-2026-0112', status: 'flagged', source: 'sample', created_at: daysAgo(1),
        items: [
          { description: 'Premium baking flour, 50kg', poQty: 100, poPrice: 42000, grnQty: 92, invQty: 100, invPrice: 47500 },
          { description: 'Semolina, 10kg (bale of 5)', poQty: 50, poPrice: 18500, grnQty: 50, invQty: 50, invPrice: 18500 }
        ]
      },
      {
        id: 'demo-1038', packet_code: 'VCH-1038', vendor: 'Savannah Sugar Distributors',
        buyer: `${SAMPLE_BUYER} · Central depot, Apapa`, invoice_no: 'SSD-INV-0877', waybill_no: 'GRN-APP-0213',
        po_no: 'PO-2026-0108', status: 'flagged', source: 'sample', created_at: daysAgo(4),
        items: [
          { description: 'Granulated sugar, 50kg', poQty: 120, poPrice: 78000, grnQty: 112, invQty: 120, invPrice: 78000 }
        ]
      },
      {
        id: 'demo-1031', packet_code: 'VCH-1031', vendor: 'Akoview Poultry Ltd',
        buyer: `${SAMPLE_BUYER} · Cold room #02, Lekki`, invoice_no: 'AKP-INV-1190', waybill_no: 'GRN-LKK-0094',
        po_no: 'PO-2026-0101', status: 'resolved', source: 'sample', created_at: daysAgo(8),
        items: [
          { description: 'Frozen whole chicken (kg)', poQty: 600, poPrice: 3900, grnQty: 552, invQty: 600, invPrice: 3900 }
        ]
      },
      {
        id: 'demo-1027', packet_code: 'VCH-1027', vendor: 'Lagoon Beverages Ltd',
        buyer: `${SAMPLE_BUYER} · Store #01, Yaba`, invoice_no: 'LGB-INV-0452', waybill_no: 'GRN-YAB-0331',
        po_no: 'PO-2026-0097', status: 'cleared', source: 'sample', created_at: daysAgo(11),
        items: [
          { description: 'Bottled water 75cl (carton)', poQty: 200, poPrice: 2600, grnQty: 200, invQty: 200, invPrice: 2600 },
          { description: 'Malt drink 33cl (carton)', poQty: 80, poPrice: 9800, grnQty: 80, invQty: 80, invPrice: 9800 }
        ]
      },
      {
        id: 'demo-1019', packet_code: 'VCH-1019', vendor: 'Meridian Bulk Foods',
        buyer: `${SAMPLE_BUYER} · Store #04, Ikeja`, invoice_no: 'MBF-INV-2215', waybill_no: 'GRN-IKJ-0402',
        po_no: 'PO-2026-0090', status: 'flagged', source: 'sample', created_at: daysAgo(15),
        items: [
          { description: 'Vegetable oil, 25L', poQty: 40, poPrice: 38500, grnQty: 40, invQty: 40, invPrice: 41000 }
        ]
      }
    ];
  }

  function seedDebits() {
    return [{
      id: 'demo-dn-1031', packet_id: 'demo-1031', debit_note_code: 'DN-1031', vendor: 'Akoview Poultry Ltd',
      invoice_no: 'AKP-INV-1190', amount: 187200,
      reason: '48 kg short at gate on AKP-INV-1190 vs GRN-LKK-0094', status: 'issued', created_at: daysAgo(7)
    }];
  }

  /* ---------- context ---------- */
  let ctxCache = null;

  async function resolveContext() {
    if (sb) {
      const { data } = await sb.auth.getSession();
      const u = data && data.session && data.session.user;
      if (u) {
        return {
          mode: 'cloud',
          user: {
            id: u.id, email: u.email,
            name: (u.user_metadata && u.user_metadata.full_name) || u.email.split('@')[0],
            company: (u.user_metadata && u.user_metadata.company) || 'Your company'
          }
        };
      }
    }
    const email = localStorage.getItem(K.session);
    if (email) {
      const acc = readJSON(K.accounts, {})[email];
      if (acc) return { mode: 'local', user: { id: slug(email), email, name: acc.name, company: acc.company } };
    }
    return { mode: 'demo', user: { id: 'demo', email: '', name: 'Sample reviewer', company: SAMPLE_BUYER } };
  }

  function localKey(ctx, kind) {
    if (ctx.mode === 'demo') return kind === 'packets' ? K.demoPackets : K.demoDebits;
    return `vouchra_ws_${ctx.user.id}_${kind}`;
  }

  function readLocal(ctx, kind) {
    const key = localKey(ctx, kind);
    let list = readJSON(key, null);
    if (!list) {
      list = ctx.mode === 'demo' ? (kind === 'packets' ? seedPackets() : seedDebits()) : [];
      writeJSON(key, list);
    }
    return list;
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || '');
        resolve(res.includes(',') ? res.split(',')[1] : res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  const byNewest = (a, b) => new Date(b.created_at) - new Date(a.created_at);

  window.VouchraBackend = {
    isLiveSupabase: hasSupabase,
    computeItem,
    normalizePacket,

    async getContext() {
      if (!ctxCache) ctxCache = await resolveContext();
      return ctxCache;
    },

    async getCurrentUser() {
      const ctx = await this.getContext();
      return ctx.mode === 'demo' ? null : ctx.user;
    },

    async signUp({ email, password, fullName, company }) {
      email = String(email || '').trim().toLowerCase();
      if (sb) {
        const { data, error } = await sb.auth.signUp({
          email, password, options: { data: { full_name: fullName, company } }
        });
        if (error) throw error;
        ctxCache = null;
        return { needsConfirmation: !data.session };
      }
      const accounts = readJSON(K.accounts, {});
      if (accounts[email]) throw new Error('An account with this email already exists. Please sign in.');
      accounts[email] = {
        name: fullName || email.split('@')[0],
        company: company || 'Your company',
        pass: await sha256(`${email}:${password}`),
        created_at: new Date().toISOString()
      };
      writeJSON(K.accounts, accounts);
      localStorage.setItem(K.session, email);
      ctxCache = null;
      return { needsConfirmation: false };
    },

    async signIn({ email, password }) {
      email = String(email || '').trim().toLowerCase();
      if (sb) {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
        ctxCache = null;
        return true;
      }
      const acc = readJSON(K.accounts, {})[email];
      if (!acc) throw new Error('No account found for this email. Create a workspace first.');
      if (acc.pass !== await sha256(`${email}:${password}`)) throw new Error('Incorrect email or password.');
      localStorage.setItem(K.session, email);
      ctxCache = null;
      return true;
    },

    async enterDemo() {
      if (sb) await sb.auth.signOut();
      localStorage.removeItem(K.session);
      ctxCache = null;
    },

    async signOut() {
      if (sb) await sb.auth.signOut();
      localStorage.removeItem(K.session);
      ctxCache = null;
    },

    resetDemo() {
      localStorage.removeItem(K.demoPackets);
      localStorage.removeItem(K.demoDebits);
    },

    async listPackets() {
      const ctx = await this.getContext();
      if (ctx.mode === 'cloud') {
        const { data, error } = await sb.from('audit_packets').select('*').order('created_at', { ascending: false });
        return (error || !data ? [] : data).map(normalizePacket);
      }
      return readLocal(ctx, 'packets').map(normalizePacket).sort(byNewest);
    },

    async listDebitNotes() {
      const ctx = await this.getContext();
      if (ctx.mode === 'cloud') {
        const { data, error } = await sb.from('debit_notes').select('*').order('created_at', { ascending: false });
        return error || !data ? [] : data;
      }
      return readLocal(ctx, 'debits').sort(byNewest);
    },

    async analyzeAndCreatePacket({ file, vendorHint, poRef }) {
      const ctx = await this.getContext();
      const fileName = file ? file.name : 'sample-waybill.pdf';
      const mimeType = file ? file.type : null;
      let base64Data = null;
      if (file && file.size < 4 * 1024 * 1024) base64Data = await fileToBase64(file);

      let result = null;
      let source = 'sample_extraction';
      try {
        const resp = await fetch(cfg.API_ANALYZE_URL || '/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fileName, mimeType, base64Data, vendorHint, poRef })
        });
        if (resp.ok) {
          const json = await resp.json();
          if (json && json.mode === 'live_ai' && json.result) {
            result = json.result;
            source = 'live_ai';
          }
        }
      } catch (e) { /* static preview without the API route */ }

      if (!result) {
        // Honest fallback: clearly labelled sample extraction (AI engine not connected).
        result = {
          vendor: vendorHint || 'Sample Supplier Ltd',
          buyer: ctx.user.company,
          invoiceNo: `INV-${String(Date.now()).slice(-4)}`,
          waybillNo: `GRN-${String(Date.now()).slice(-4)}`,
          poNo: poRef || 'PO not provided',
          items: [
            { description: `Sample line item (${fileName})`, poQty: 60, poPrice: 25000, grnQty: 56, invQty: 60, invPrice: 25000 }
          ]
        };
      }

      const record = {
        id: `pkt-${Date.now()}`,
        packet_code: `VCH-${String(Date.now()).slice(-4)}`,
        vendor: result.vendor || vendorHint || 'Unknown supplier',
        buyer: result.buyer || ctx.user.company,
        invoice_no: result.invoiceNo || 'Not detected',
        waybill_no: result.waybillNo || 'Not detected',
        po_no: result.poNo || poRef || 'Not provided',
        status: 'flagged',
        source,
        file_name: fileName,
        items: (result.items || []).map(i => ({
          description: i.description, poQty: i.poQty, poPrice: i.poPrice,
          grnQty: i.grnQty, invQty: i.invQty, invPrice: i.invPrice
        })),
        created_at: new Date().toISOString()
      };

      if (ctx.mode === 'cloud') {
        let fileUrl = null;
        if (file) {
          const path = `${ctx.user.id}/${Date.now()}_${file.name}`;
          const { data: up } = await sb.storage.from('documents').upload(path, file);
          if (up) fileUrl = up.path;
        }
        const n = normalizePacket(record);
        const { data: inserted, error } = await sb.from('audit_packets').insert([{
          user_id: ctx.user.id, packet_code: n.packet_code, vendor: n.vendor, buyer: n.buyer,
          invoice_no: n.invoice_no, waybill_no: n.waybill_no, po_no: n.po_no, status: n.status,
          total_invoiced: n.total_invoiced, total_approved: n.total_approved,
          leakage_prevented: n.leakage_prevented, items: record.items, source,
          file_url: fileUrl, file_name: fileName
        }]).select().single();
        if (error) throw error;
        return { packet: normalizePacket(inserted), source };
      }

      const list = readLocal(ctx, 'packets');
      list.unshift(record);
      writeJSON(localKey(ctx, 'packets'), list);
      return { packet: normalizePacket(record), source };
    },

    async createManualPacket({ vendor, item, invoiceNo, waybillNo, invQty, grnQty, poPrice, invPrice }) {
      const ctx = await this.getContext();
      const record = {
        id: `pkt-${Date.now()}`,
        packet_code: `VCH-${String(Date.now()).slice(-4)}`,
        vendor,
        buyer: ctx.user.company,
        invoice_no: invoiceNo,
        waybill_no: waybillNo,
        po_no: `PO-${String(Date.now()).slice(-4)}`,
        status: 'flagged',
        source: 'manual',
        items: [{ description: item, poQty: invQty, grnQty, invQty, poPrice, invPrice }],
        created_at: new Date().toISOString()
      };
      const n = normalizePacket(record);

      if (ctx.mode === 'cloud') {
        const { data: inserted, error } = await sb.from('audit_packets').insert([{
          user_id: ctx.user.id, packet_code: n.packet_code, vendor: n.vendor, buyer: n.buyer,
          invoice_no: n.invoice_no, waybill_no: n.waybill_no, po_no: n.po_no, status: n.status,
          total_invoiced: n.total_invoiced, total_approved: n.total_approved,
          leakage_prevented: n.leakage_prevented, items: record.items, source: 'manual'
        }]).select().single();
        if (error) throw error;
        return normalizePacket(inserted);
      }

      const list = readLocal(ctx, 'packets');
      list.unshift(record);
      writeJSON(localKey(ctx, 'packets'), list);
      return n;
    },

    async issueDebitNote(packet) {
      const ctx = await this.getContext();
      const parts = [];
      if (packet.shortfall_total > 0) parts.push(`${naira(packet.shortfall_total)} short-delivered`);
      if (packet.price_total > 0) parts.push(`${naira(packet.price_total)} billed above PO rate`);
      const dn = {
        id: `dn-${Date.now()}`,
        packet_id: packet.id,
        debit_note_code: `DN-${String(packet.packet_code).replace('VCH-', '')}`,
        vendor: packet.vendor,
        invoice_no: packet.invoice_no,
        amount: packet.leakage_prevented,
        reason: `${parts.join(' + ') || 'Variance'} on ${packet.invoice_no} vs ${packet.waybill_no}`,
        status: 'issued',
        created_at: new Date().toISOString()
      };

      if (ctx.mode === 'cloud') {
        await sb.from('audit_packets').update({ status: 'resolved' }).eq('id', packet.id);
        await sb.from('debit_notes').insert([{
          user_id: ctx.user.id, packet_id: packet.id, debit_note_code: dn.debit_note_code,
          vendor: dn.vendor, amount: dn.amount, reason: dn.reason, status: 'issued'
        }]);
        return dn;
      }

      const packets = readLocal(ctx, 'packets').map(p => p.id === packet.id ? { ...p, status: 'resolved' } : p);
      writeJSON(localKey(ctx, 'packets'), packets);
      const notes = readLocal(ctx, 'debits');
      notes.unshift(dn);
      writeJSON(localKey(ctx, 'debits'), notes);
      return dn;
    }
  };
})();
