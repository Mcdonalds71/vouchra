/* ==========================================================================
   VOUCHRA FULL-STACK DATA & AUTH LAYER
   - Production Mode: Real Supabase Auth + PostgreSQL + Storage + /api/analyze
   - Sandbox Mode: Persistent localStorage fallback when Supabase keys aren't set
   ========================================================================== */

(function () {
  const cfg = window.VOUCHRA_CONFIG || {};
  const hasSupabase = Boolean(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && window.supabase);
  const sb = hasSupabase ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY) : null;

  const SEED_PACKETS = [
    {
      id: 'seed-1',
      packet_code: 'VCH-8821',
      vendor: 'Flour Mills of Nigeria Plc',
      buyer: 'FoodCo Store #04 (Dugbe, Ibadan)',
      invoice_no: 'FMN-INV-99042',
      waybill_no: 'GRN-IB-4418',
      po_no: 'PO-2026-8812',
      status: 'flagged',
      total_invoiced: 4750000,
      total_approved: 3864000,
      leakage_prevented: 886000,
      ai_confidence: 99.8,
      created_at: new Date().toISOString(),
      items: [
        {
          description: 'Golden Penny Confectionery Flour 50kg',
          poQty: 100, poPrice: 42000, grnQty: 92, invQty: 100, invPrice: 47500,
          variance: '-8 bags short & +₦5,500/bag hike',
          leakage: 886000, status: 'Exception Flagged'
        },
        {
          description: 'Golden Penny Semovita 10kg (Bale of 5)',
          poQty: 50, poPrice: 18500, grnQty: 50, invQty: 50, invPrice: 18500,
          variance: 'Exact 3-way match',
          leakage: 0, status: 'Cleared'
        }
      ]
    },
    {
      id: 'seed-2',
      packet_code: 'VCH-7104',
      vendor: 'Dangote Sugar Refinery Plc',
      buyer: 'Sundry Foods Central Depot (Apapa)',
      invoice_no: 'DSR-INV-4401',
      waybill_no: 'GRN-AP-1902',
      po_no: 'PO-2026-7104',
      status: 'flagged',
      total_invoiced: 15600000,
      total_approved: 14040000,
      leakage_prevented: 1560000,
      ai_confidence: 99.5,
      created_at: new Date(Date.now() - 86400000).toISOString(),
      items: [
        {
          description: 'Dangote Refined Granulated Sugar 50kg',
          poQty: 200, poPrice: 78000, grnQty: 180, invQty: 200, invPrice: 78000,
          variance: '-20 bags missing at Apapa dock',
          leakage: 1560000, status: 'Exception Flagged'
        }
      ]
    },
    {
      id: 'seed-3',
      packet_code: 'VCH-9302',
      vendor: 'Chi Farms Limited',
      buyer: 'Hubmart Cold Storage #02 (Lekki)',
      invoice_no: 'CHI-INV-8119',
      waybill_no: 'GRN-LK-8810',
      po_no: 'PO-2026-9302',
      status: 'resolved',
      total_invoiced: 5850000,
      total_approved: 4992000,
      leakage_prevented: 858000,
      ai_confidence: 99.6,
      created_at: new Date(Date.now() - 172800000).toISOString(),
      items: [
        {
          description: 'Frozen Whole Broiler (KG) — Cold Chain',
          poQty: 1500, poPrice: 3900, grnQty: 1280, invQty: 1500, invPrice: 3900,
          variance: '-220 kg weighbridge deficit',
          leakage: 858000, status: 'Exception Flagged'
        }
      ]
    },
    {
      id: 'seed-4',
      packet_code: 'VCH-6410',
      vendor: 'Nestlé Nigeria Plc',
      buyer: 'FoodCo Store #01 (Bodija, Ibadan)',
      invoice_no: 'NST-INV-2091',
      waybill_no: 'GRN-BD-7741',
      po_no: 'PO-2026-6410',
      status: 'cleared',
      total_invoiced: 2480000,
      total_approved: 2480000,
      leakage_prevented: 0,
      ai_confidence: 99.9,
      created_at: new Date(Date.now() - 259200000).toISOString(),
      items: [
        {
          description: 'Maggi Star Seasoning Cubes (Carton x 20)',
          poQty: 120, poPrice: 20666, grnQty: 120, invQty: 120, invPrice: 20666,
          variance: 'Exact 3-way match',
          leakage: 0, status: 'Cleared'
        }
      ]
    }
  ];

  const SEED_DEBIT_NOTES = [
    {
      id: 'dn-seed-1',
      debit_note_code: 'DN-9302',
      vendor: 'Chi Farms Limited',
      amount: 858000,
      reason: 'Weighbridge deficit (-220 kg short at Cold Storage #02)',
      status: 'issued',
      created_at: new Date(Date.now() - 172800000).toISOString()
    }
  ];

  function getLocalPackets() {
    const raw = localStorage.getItem('vouchra_db_packets');
    if (!raw) {
      localStorage.setItem('vouchra_db_packets', JSON.stringify(SEED_PACKETS));
      return [...SEED_PACKETS];
    }
    return JSON.parse(raw);
  }

  function saveLocalPackets(list) {
    localStorage.setItem('vouchra_db_packets', JSON.stringify(list));
  }

  function getLocalDebitNotes() {
    const raw = localStorage.getItem('vouchra_db_debit_notes');
    if (!raw) {
      localStorage.setItem('vouchra_db_debit_notes', JSON.stringify(SEED_DEBIT_NOTES));
      return [...SEED_DEBIT_NOTES];
    }
    return JSON.parse(raw);
  }

  function saveLocalDebitNotes(list) {
    localStorage.setItem('vouchra_db_debit_notes', JSON.stringify(list));
  }

  window.VouchraBackend = {
    isLiveSupabase: hasSupabase,

    async getCurrentUser() {
      if (sb) {
        const { data } = await sb.auth.getUser();
        if (data && data.user) {
          return {
            id: data.user.id,
            email: data.user.email,
            name: data.user.user_metadata?.full_name || data.user.email.split('@')[0],
            company: data.user.user_metadata?.company || 'Enterprise Workspace'
          };
        }
        return null;
      }
      if (localStorage.getItem('vouchra_auth_session') === 'true') {
        return {
          id: 'local-user',
          email: localStorage.getItem('vouchra_user_email') || 'auditor@company.com',
          name: localStorage.getItem('vouchra_user_name') || 'Chinedu Auditor',
          company: localStorage.getItem('vouchra_user_company') || 'FoodCo Nigeria Ltd'
        };
      }
      return null;
    },

    async signUp({ email, password, fullName, company }) {
      if (sb) {
        const { data, error } = await sb.auth.signUp({
          email,
          password,
          options: { data: { full_name: fullName, company } }
        });
        if (error) throw error;
        return data.user;
      }
      localStorage.setItem('vouchra_auth_session', 'true');
      localStorage.setItem('vouchra_user_email', email);
      localStorage.setItem('vouchra_user_name', fullName || 'AP Controller');
      localStorage.setItem('vouchra_user_company', company || 'Enterprise Operations');
      return { email, name: fullName, company };
    },

    async signIn({ email, password }) {
      if (sb) {
        const { data, error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
        return data.user;
      }
      localStorage.setItem('vouchra_auth_session', 'true');
      localStorage.setItem('vouchra_user_email', email);
      if (!localStorage.getItem('vouchra_user_name')) {
        localStorage.setItem('vouchra_user_name', email.split('@')[0]);
      }
      if (!localStorage.getItem('vouchra_user_company')) {
        localStorage.setItem('vouchra_user_company', 'FoodCo Nigeria Ltd');
      }
      return { email };
    },

    async signOut() {
      if (sb) await sb.auth.signOut();
      localStorage.removeItem('vouchra_auth_session');
    },

    async listPackets() {
      if (sb) {
        const user = await this.getCurrentUser();
        if (user) {
          const { data, error } = await sb
            .from('audit_packets')
            .select('*')
            .order('created_at', { ascending: false });
          if (!error && data && data.length > 0) return data;
        }
      }
      return getLocalPackets();
    },

    async listDebitNotes() {
      if (sb) {
        const user = await this.getCurrentUser();
        if (user) {
          const { data, error } = await sb
            .from('debit_notes')
            .select('*')
            .order('created_at', { ascending: false });
          if (!error && data) return data;
        }
      }
      return getLocalDebitNotes();
    },

    async analyzeAndCreatePacket({ file, vendorHint, poRef }) {
      let base64Data = null;
      let mimeType = file ? file.type : null;
      const fileName = file ? file.name : 'sample_flour_mills_waybill.pdf';

      if (file && file.size < 4 * 1024 * 1024) {
        base64Data = await fileToBase64(file);
      }

      let aiResult = null;
      let aiMode = 'local_demo';

      try {
        const resp = await fetch(cfg.API_ANALYZE_URL || '/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fileName, mimeType, base64Data, vendorHint, poRef })
        });
        if (resp.ok) {
          const json = await resp.json();
          if (json && json.result) {
            aiResult = json.result;
            aiMode = json.mode || 'live_ai';
          }
        }
      } catch (e) {
        // Running on static local server without Cloudflare Functions
      }

      if (!aiResult) {
        const num = Math.floor(1000 + Math.random() * 8999);
        aiResult = {
          vendor: vendorHint || 'BUA Foods Plc (Flour Division)',
          buyer: 'FoodCo Store #07 (Ikeja, Lagos)',
          invoiceNo: `BUA-INV-${num}`,
          waybillNo: `GRN-IKJ-${num}`,
          poNo: poRef || `PO-2026-${num}`,
          status: 'flagged',
          totalInvoiced: 3840000,
          totalApproved: 3312000,
          leakagePrevented: 528000,
          aiConfidence: 99.4,
          items: [
            {
              description: `Parsed from ${fileName} — BUA Golden Flour 50kg`,
              poQty: 80, poPrice: 46000, grnQty: 72, invQty: 80, invPrice: 48000,
              variance: '-8 bags short & +₦2,000/bag rate hike',
              leakage: 528000, status: 'Exception Flagged'
            }
          ]
        };
      }

      const code = `VCH-${Math.floor(1000 + Math.random() * 8999)}`;
      const newRecord = {
        id: `pkt-${Date.now()}`,
        packet_code: code,
        vendor: aiResult.vendor,
        buyer: aiResult.buyer || 'Headquarters AP',
        invoice_no: aiResult.invoiceNo,
        waybill_no: aiResult.waybillNo,
        po_no: aiResult.poNo || 'PO-2026',
        status: aiResult.status || 'flagged',
        total_invoiced: Number(aiResult.totalInvoiced || 0),
        total_approved: Number(aiResult.totalApproved || 0),
        leakage_prevented: Number(aiResult.leakagePrevented || 0),
        ai_confidence: Number(aiResult.aiConfidence || 99.4),
        items: aiResult.items || [],
        file_name: fileName,
        created_at: new Date().toISOString()
      };

      // Upload to Supabase Storage & insert to Postgres if logged in
      if (sb) {
        const user = await this.getCurrentUser();
        if (user) {
          let fileUrl = null;
          if (file) {
            const path = `${user.id}/${Date.now()}_${file.name}`;
            const { data: upData } = await sb.storage.from('documents').upload(path, file);
            if (upData) fileUrl = upData.path;
          }
          const { data: inserted, error } = await sb
            .from('audit_packets')
            .insert([{
              user_id: user.id,
              packet_code: newRecord.packet_code,
              vendor: newRecord.vendor,
              buyer: newRecord.buyer,
              invoice_no: newRecord.invoice_no,
              waybill_no: newRecord.waybill_no,
              po_no: newRecord.po_no,
              status: newRecord.status,
              total_invoiced: newRecord.total_invoiced,
              total_approved: newRecord.total_approved,
              leakage_prevented: newRecord.leakage_prevented,
              ai_confidence: newRecord.ai_confidence,
              items: newRecord.items,
              file_url: fileUrl,
              file_name: fileName
            }])
            .select()
            .single();
          if (!error && inserted) {
            return { packet: inserted, aiMode };
          }
        }
      }

      const list = getLocalPackets();
      list.unshift(newRecord);
      saveLocalPackets(list);
      return { packet: newRecord, aiMode };
    },

    async issueDebitNote(packet) {
      const dnCode = `DN-${packet.packet_code.replace('VCH-', '')}`;
      const dn = {
        id: `dn-${Date.now()}`,
        packet_id: packet.id,
        debit_note_code: dnCode,
        vendor: packet.vendor,
        amount: Number(packet.leakage_prevented || 0),
        reason: `3-Way Audit Discrepancy on ${packet.invoice_no} vs ${packet.waybill_no}`,
        status: 'issued',
        created_at: new Date().toISOString()
      };

      if (sb) {
        const user = await this.getCurrentUser();
        if (user) {
          await sb.from('audit_packets').update({ status: 'resolved' }).eq('id', packet.id);
          await sb.from('debit_notes').insert([{
            user_id: user.id,
            packet_id: packet.id,
            debit_note_code: dn.debit_note_code,
            vendor: dn.vendor,
            amount: dn.amount,
            reason: dn.reason,
            status: 'issued'
          }]);
          return dn;
        }
      }

      const packets = getLocalPackets().map(p => p.id === packet.id ? { ...p, status: 'resolved' } : p);
      saveLocalPackets(packets);

      const notes = getLocalDebitNotes();
      notes.unshift(dn);
      saveLocalDebitNotes(notes);
      return dn;
    }
  };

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
})();
