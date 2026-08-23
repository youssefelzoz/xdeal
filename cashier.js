/**
 * X Deal – Cashier POS Controller v3.0
 * Clean POS: scan customer QR → apply discount → receipt
 */
'use strict';

const CashierApp = {
  _cashier: null,
  _vendor: null,
  _currentCustomer: null,
  _currentSub: null,

  $ (id) { return document.getElementById(id); },
  _val (id) { const e = this.$(id); return e ? e.value : ''; },
  _setText (id, v) { const e = this.$(id); if (e) e.textContent = v; },
  _setVal (id, v) { const e = this.$(id); if (e) e.value = v; },
  _setHtml (id, v) { const e = this.$(id); if (e) e.innerHTML = v; },
  _vis (id, show) { const e = this.$(id); if (e) e.classList.toggle('hidden', !show); },
  _disable (id, v) { const e = this.$(id); if (e) e.disabled = v; },
  _esc (s) { const d = document.createElement('div'); d.appendChild(document.createTextNode(s ?? '')); return d.innerHTML; },

  init() {
    if (typeof Locale !== 'undefined') Locale.init();
    if (typeof Store === 'undefined') { this._showLogin(); return; }
    try { Store.seedDefaults(); } catch (e) { console.error('[Cashier] seed', e); }
    this._boot();
  },

  _boot() {
    try {
      this._migrateOffers();
      const all = Store.getCashiers();
      if (!all || all.length === 0) {
        Store._cache[LS_CASHIERS] = undefined;
        if (!Store.getCashiers() || !Store.getCashiers().length) {
          // Demo seeds – passwords hashed (salt + SHA-256), never plaintext.
          const seeds = [
            { id: 'c001', name: 'Mohamed Adel', email: 'cashier@xdeal.com', password: 'cashier123', vendorId: 'mv001' },
            { id: 'c002', name: 'Nour Salah', email: 'cashier2@xdeal.com', password: 'cashier123', vendorId: 'mv002' },
          ].map(c => (typeof X !== 'undefined' && X.cred ? X.cred.migrate(c) : c));
          Store.set(LS_CASHIERS, seeds);
        }
      }
      // One-time migration of any legacy plaintext cashier passwords.
      Store.migrateCredentials();
      const saved = Store.get(LS_CASHIER_SESSION);
      if (saved && saved.id && saved.token && saved.exp) {
        try {
          const c = Store.getCashiers().find(x => x.id === saved.id);
          if (c && Date.now() < saved.exp) {
            this._cashier = c;
            this._loadVendor();
            this._showPOS();
            return;
          }
        } catch (_) {}
      }
      localStorage.removeItem(LS_CASHIER_SESSION);
      this._showLogin();
    } catch (e) {
      console.error('[Cashier] Boot error', e);
      this._showLogin();
    }
  },

  _showLogin() {
    this.$('cashierLoginScreen')?.classList.remove('hidden');
    this.$('cashierPOSShell')?.classList.add('hidden');
    this._bindLoginForm();
  },

  _bindLoginForm() {
    if (this._loginBound) return;
    this._loginBound = true;
    const form = this.$('cashierLoginForm');
    form?.addEventListener('submit', e => { e.preventDefault(); this._doLogin(); });
    this.$('cposPassToggle')?.addEventListener('click', () => {
      const inp = this.$('cposPassword');
      const icon = this.$('cposPassToggleIcon');
      if (!inp || !icon) return;
      const isPass = inp.type === 'password';
      inp.type = isPass ? 'text' : 'password';
      icon.className = isPass ? 'fa-regular fa-eye-slash' : 'fa-regular fa-eye';
    });
    ['cposEmail', 'cposPassword'].forEach(id => {
      this.$(id)?.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); this._doLogin(); }
      });
    });
  },

  async _doLogin() {
    if (this._loggingIn) return;
    this._loggingIn = true;
    const emailEl = this.$('cposEmail');
    const passEl = this.$('cposPassword');
    const btn = this.$('cashierLoginBtn');
    const txtEl = this.$('cashierLoginBtnText');
    const spinEl = this.$('cashierLoginSpinner');
    if (!emailEl || !passEl) { this._loggingIn = false; return; }
    const email = emailEl.value.trim();
    const pass = passEl.value;
    this._setText('cposEmailErr', '');
    this._setText('cposPassErr', '');
    if (!email) { this._setText('cposEmailErr', 'البريد الإلكتروني مطلوب'); emailEl.focus(); this._loggingIn = false; return; }
    if (pass.length < 4) { this._setText('cposPassErr', 'كلمة المرور قصيرة جداً'); passEl.focus(); this._loggingIn = false; return; }
    if (btn) btn.disabled = true;
    txtEl?.classList.add('hidden');
    spinEl?.classList.remove('hidden');
    await new Promise(r => setTimeout(r, 700));
    const cashier = Store.authenticateCashier(email, pass);
    if (!cashier) {
      if (btn) btn.disabled = false;
      txtEl?.classList.remove('hidden');
      spinEl?.classList.add('hidden');
      this._setText('cposEmailErr', 'البريد الإلكتروني أو كلمة المرور غير صحيحة');
      this._loggingIn = false;
      return;
    }
    Store.createCashierSession(cashier.id);
    this._cashier = cashier;
    this._loggingIn = false;
    this._loadVendor();
    this._showPOS();
    Toast.show(`مرحباً، ${cashier.name}!`, 2500);
  },

  _doLogout() {
    localStorage.removeItem(LS_CASHIER_SESSION);
    this._cashier = null; this._vendor = null; this._currentCustomer = null;
    this._eventsBound = false; this._loginBound = false;
    if (this._clockTimer) { clearInterval(this._clockTimer); this._clockTimer = null; }
    if (this._qrTimer) { clearInterval(this._qrTimer); this._qrTimer = null; }
    if (this._docMenuClose) { document.removeEventListener('click', this._docMenuClose); this._docMenuClose = null; }
    if (this._docOfferAction) { document.removeEventListener('click', this._docOfferAction); this._docOfferAction = null; }
    this.$('cashierPOSShell')?.classList.add('hidden');
    this.$('cashierLoginScreen')?.classList.remove('hidden');
    Toast.show('تم تسجيل الخروج.', 2000);
    window.location.hash = '';
  },

  _loadVendor() {
    this._vendor = Store.getVendors().find(v => v.id === this._cashier.vendorId) || null;
    if (!this._vendor) Toast.show('لم يتم العثور على التاجر.', 4000, 'error');
  },

  /** Migrate old vendor-based offers to new cashier-based storage */
  _migrateOffers() {
    try {
      const oldRaw = localStorage.getItem('xdeal_vendor_offers');
      if (oldRaw) {
        const oldAll = JSON.parse(oldRaw);
        const newKey = 'xdeal_cashier_offers';
        const newAll = JSON.parse(localStorage.getItem(newKey)) || {};
        const cashiers = Store.getCashiers();
        let changed = false;
        for (const vendorId in oldAll) {
          const cashier = cashiers.find(c => c.vendorId === vendorId);
          if (cashier && oldAll[vendorId]?.length) {
            const cid = cashier.id;
            if (!newAll[cid] || !newAll[cid].length) {
              newAll[cid] = oldAll[vendorId].map(o => ({ ...o, status: o.status || 'active' }));
              changed = true;
            }
          }
        }
        if (changed) {
          localStorage.setItem(newKey, JSON.stringify(newAll));
          Store._cache[newKey] = undefined;
        }
        localStorage.removeItem('xdeal_vendor_offers');
      }
      // Backfill vendorId on all existing offers
      const all = Store.get('xdeal_cashier_offers');
      if (all) {
        const cashiers = Store.getCashiers();
        let dirty = false;
        for (const cashierId in all) {
          const c = cashiers.find(x => x.id === cashierId);
          if (!c) continue;
          all[cashierId] = all[cashierId].map(o => {
            if (!o.vendorId) { o.vendorId = c.vendorId; dirty = true; }
            return o;
          });
        }
        if (dirty) Store.set('xdeal_cashier_offers', all);
      }
    } catch (e) { /* migration not needed */ }
  },

  _showPOS() {
    this.$('cashierLoginScreen')?.classList.add('hidden');
    this.$('cashierPOSShell')?.classList.remove('hidden');
    const c = this._cashier, v = this._vendor;
    const setText = (id, val) => { const el = this.$(id); if (el) el.textContent = val; };
    setText('cposVendorName', v ? (Locale.field(v,'name')) : '—');
    setText('cposCashierName', c?.name);
    setText('cposCashierAvatar', (c?.name || 'C').charAt(0).toUpperCase());

    // Demo header
    if (v) {
      setText('cposPosVendorName', Locale.field(v,'name') || 'Store');
      setText('cposPosVendorMeta', (v.category || '—') + ' · Active offers below');
      setText('cposPosDefaultPct', '—%');
    }
    this._updateWelcomeStats();
    this._populateDemoCustomers();
    this._startClock();
    this._bindEvents();

    // restore view from URL hash, default to pos
    const hash = window.location.hash.replace('#', '') || 'pos';
    if (['pos', 'details', 'offers', 'reports'].includes(hash)) {
      this._switchView(hash);
    }
  },

  _startClock() {
    if (this._clockTimer) clearInterval(this._clockTimer);
    const update = () => {
      const el = this.$('cposTime');
      if (!el) return;
      const n = new Date();
      el.textContent = `${String(n.getHours()).padStart(2,'0')}:${String(n.getMinutes()).padStart(2,'0')}`;
    };
    update();
    this._clockTimer = setInterval(update, 30_000);
  },

  _bindEvents() {
    if (this._eventsBound) return;
    this._eventsBound = true;
    // Menu
    const menuBtn = this.$('cposMenuBtn');
    const menu = this.$('cposMenuDropdown');
    menuBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      menu?.classList.toggle('hidden');
    });
    this._docMenuClose = () => menu?.classList.add('hidden');
    document.addEventListener('click', this._docMenuClose);
    menu?.addEventListener('click', e => e.stopPropagation());

    this.$('cposMenuStore')?.addEventListener('click', () => {
      menu?.classList.add('hidden');
      this._openPanel('panel-store');
    });
    this.$('cposLogoutBtn')?.addEventListener('click', () => {
      menu?.classList.add('hidden');
      if (confirm('تسجيل الخروج؟')) this._doLogout();
    });

    // Panel closes
    this.$('cposCloseStore')?.addEventListener('click', () => this._closePanel('panel-store'));
    this.$('cposCancelStore')?.addEventListener('click', () => this._closePanel('panel-store'));


    // View switching (nav links)
    document.querySelectorAll('.cpos-navlink[data-panel], .cpos-bottom-item[data-panel]').forEach(btn => {
      btn.addEventListener('click', () => this._switchView(btn.dataset.panel));
    });

    // Live revenue: refresh stats when an operation is recorded in another tab.
    window.addEventListener('storage', (e) => {
      if (e.key === LS_TRANSACTIONS) this._updateWelcomeStats();
    });


    // Demo POS
    this.$('cposDemoCustomer')?.addEventListener('change', () => this._onDemoChange());
    this.$('cposDemoBill')?.addEventListener('input', () => this._onDemoChange());
    this.$('cposDemoApply')?.addEventListener('click', () => this._demoApply());
    this.$('cposDemoReset')?.addEventListener('click', () => this._demoReset());

    // Action buttons (Customer QR, Customer ID, Generate QR)
    this.$('cposDemoQrScanBtn')?.addEventListener('click', () => this._startCustomerScan());
    this.$('cposDemoIdSearchBtn')?.addEventListener('click', () => this._openManualLookup());
    this.$('cposGenQrBtn')?.addEventListener('click', () => this._generateQrCode());
    this.$('cposQrCancelBtn')?.addEventListener('click', () => this._cancelQrCode());
    this.$('cposScanCancelBtn')?.addEventListener('click', () => this._stopCustomerScan());
    this.$('cposScanFile')?.addEventListener('change', (e) => this._scanCustomerFile(e.target.files && e.target.files[0]));

    // QR offer modal
    this.$('closeQrOfferModal')?.addEventListener('click', () => this._closeModal('qrOfferModal'));
    this.$('qrOfferList')?.addEventListener('click', (e) => {
      const card = e.target.closest('.cpos-offer-card');
      if (card) {
        const offerId = card.dataset.offerId || '';
        const type = card.dataset.type || 'special';
        this._applyQrOffer(offerId, type);
      }
    });

    // Manual lookup modal
    this.$('closeManualLookup')?.addEventListener('click', () => this._closeModal('manualLookupModal'));
    this.$('manualLookupBtn')?.addEventListener('click', () => this._manualLookup());
    this.$('manualLookupInput')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') this._manualLookup();
    });
    this.$('manualLookupApply')?.addEventListener('click', () => {
      if (!this._currentCustomer) return;
      const price = this._getPrice() || 0;
      let best = null, bestDisc = 0;
      const mOffers = Store.getCashierOffers(this._cashier.id).filter(o => o.status === 'active');
      for (const o of mOffers) {
        let disc = o.discount || 0;
        if (o.tiers?.length) {
          const sorted = [...o.tiers].sort((a, b) => b.minAmount - a.minAmount);
          for (const t of sorted) {
            if (price >= t.minAmount) {
              const higher = o.tiers.filter(h => h.minAmount > t.minAmount);
              const nextMin = higher.length ? Math.min(...higher.map(h => h.minAmount)) : Infinity;
              if (price < nextMin && t.discount > bestDisc) { bestDisc = t.discount; best = o; }
              break;
            }
          }
        } else if (o.discount > bestDisc) { bestDisc = o.discount; best = o; }
      }
      this._applyDiscount(this._currentCustomer, null, best ? { discountPct: bestDisc, price, offerId: best.id, title: best.title, image: best.image } : null);
    });

    // Guest modal
    this.$('closeGuestModal')?.addEventListener('click', () => this._closeModal('guestModal'));
    this.$('guestCheckoutForm')?.addEventListener('submit', e => {
      e.preventDefault();
      const name = this._val('guestName').trim() || 'Guest';
      const phone = this._val('guestPhone').trim();
      this._applyDiscount(null, { name, phone });
    });

    // Receipt modal
    this.$('closeReceiptModal')?.addEventListener('click', () => this._closeModal('receiptModal'));
    this.$('receiptPrintBtn')?.addEventListener('click', () => window.print());
    this.$('receiptPdfBtn')?.addEventListener('click', () => this._downloadReceiptPdf());
    this.$('receiptNewBtn')?.addEventListener('click', () => this._closeModal('receiptModal'));

    // Store settings
    this.$('sSaveInfoBtn')?.addEventListener('click', () => this._saveStore());

    // Details inline edit
    this.$('detailEditToggle')?.addEventListener('click', () => this._toggleDetailEdit(true));
    this.$('detailSaveBtn')?.addEventListener('click', () => this._saveDetails());
    this.$('detailCancelBtn')?.addEventListener('click', () => this._toggleDetailEdit(false));

    // New offer modal
    this.$('cposAddOfferBtn')?.addEventListener('click', () => {
      this._setVal('editOfferId', '');
      this._setHtml('noModalTitle', '<i class="fa-solid fa-tag"></i> عرض جديد');
      this._setHtml('noSubmitBtn', `<i class="fa-solid fa-check"></i> إنشاء عرض`);
      this._setHtml('noBillTiers', '');
      this._addBillTier(0, 10);
      this._populateBranches([]);
      this._setVal('noItemPrice', '');
      this._setVal('noItemDisc', '');
      this._switchOfferType('bill');
      // Single-branch vendors: auto-select, hide wrap. Multi-branch: show wrap for mandatory selection.
      const branches = this._vendor?.branches;
      const wrap = this.$('noBranchesWrap');
      if (wrap && branches && branches.length > 1) wrap.style.display = '';
      this._openModal('newOfferModal');
    });

    // Offer type toggle
    document.querySelectorAll('.cpos-type-option').forEach(opt => {
      opt.addEventListener('click', () => {
        const type = opt.dataset.type;
        document.querySelectorAll('.cpos-type-option').forEach(o => o.classList.remove('active'));
        opt.classList.add('active');
        this._switchOfferType(type);
      });
    });
    this.$('closeNewOfferModal')?.addEventListener('click', () => {
      this._closeModal('newOfferModal');
      this._setHtml('noModalTitle', '<i class="fa-solid fa-tag"></i> عرض جديد');
    });
    this.$('newOfferForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      this._createOffer();
    });
    // Offer action delegation
    this._docOfferAction = (e) => {
      const btn = e.target.closest('.cpos-offer-toggle, .cpos-offer-delete, .cpos-offer-edit');
      if (btn) {
        const id = btn.dataset.id;
        if (btn.classList.contains('cpos-offer-toggle')) this._toggleOffer(id);
        if (btn.classList.contains('cpos-offer-delete')) this._deleteOffer(id);
        if (btn.classList.contains('cpos-offer-edit')) this._editOffer(id);
        return;
      }
      const tierBtn = e.target.closest('#addBillTier');
      if (tierBtn) {
        this._addBillTier();
      }
    };
    document.addEventListener('click', this._docOfferAction);

  },

  _getPrice() {
    const el = this.$('cposDemoBill');
    const val = Number(el?.value);
    return val > 0 ? val : null;
  },

  /* ── Demo POS ────────────────────────────────────────── */
  _populateDemoCustomers() {
    const sel = this.$('cposDemoCustomer');
    if (!sel) return;
    // Force re-read from localStorage
    Store._cache[LS_USERS_DATA] = undefined;
    let users = Store.get(LS_USERS_DATA) || {};
    
    const existingVal = sel.value;
    sel.innerHTML = '<option value="">— Select a customer —</option>';
    Object.values(users).forEach(u => {
      const opt = document.createElement('option');
      opt.value = u.email;
      opt.textContent = u.name + ' (' + u.email + ')';
      sel.appendChild(opt);
    });
    if (existingVal) sel.value = existingVal;
  },

  _onDemoChange() {
    const billEl = this.$('cposDemoBill');
    const custEl = this.$('cposDemoCustomer');
    if (!billEl || !custEl) return;
    const billAmount = Number(billEl.value) || 0;
    const custEmail = custEl.value;
    const statusEl = this.$('cposDemoCustStatus');
    if (custEmail) {
      const users = Store.get(LS_USERS_DATA) || {};
      const subs = Store.get(LS_SUBS_DATA) || {};
      const u = users[custEmail];
      const sub = subs[custEmail];
      const expiry = sub?.endDate || sub?.expiryDate;
      const active = sub && (sub.status === 'active' || (expiry && new Date(expiry) > new Date()));
      this._setText('cposDemoCustName', u?.name || '—');
      const dot = this.$('cposDemoCustDot');
      if (dot) dot.className = 'cpos-demo-dot ' + (active ? 'cpos-demo-dot--active' : 'cpos-demo-dot--expired');
      this._setText('cposDemoCustMeta', 'Since ' + (u?.createdAt ? DateUtil.format(u.createdAt) : '—'));
      statusEl?.classList.remove('hidden');
    } else {
      statusEl?.classList.add('hidden');
    }
    this._renderDemoTiers(billAmount);
  },

  _getDemoTiers(billAmount) {
    const v = this._vendor;
    if (!v || !billAmount || billAmount <= 0) return [];

    const offers = Store.getCashierOffers(this._cashier.id).filter(o => o.status === 'active');
    const allTiers = [];

    offers.forEach(o => {
      if (o.tiers && o.tiers.length > 0) {
        const sorted = [...o.tiers].sort((a, b) => b.minAmount - a.minAmount);
        sorted.forEach((t, i, arr) => {
          const nextTier = arr[i - 1];
          const maxAmount = nextTier ? nextTier.minAmount - 1 : Infinity;
          allTiers.push({
            pct: t.discount,
            label: o.title,
            range: (t.minAmount === 0 ? 'EGP 0' : 'EGP ' + t.minAmount.toLocaleString()) + (maxAmount < Infinity ? ' – EGP ' + maxAmount.toLocaleString() : '+'),
            active: billAmount >= t.minAmount && billAmount < (nextTier ? nextTier.minAmount : Infinity),
            offerName: o.title,
            minAmount: t.minAmount,
            maxAmount,
          });
        });
      } else if (o.discount) {
        allTiers.push({
          pct: o.discount,
          label: o.title,
          range: 'All purchases',
          active: billAmount > 0,
          offerName: o.title,
          minAmount: 0,
          maxAmount: Infinity,
        });
      }
    });

    allTiers.sort((a, b) => a.minAmount - b.minAmount);

    let bestDisc = 0;
    let bestOfferName = '—';

    offers.forEach(o => {
      if (o.tiers && o.tiers.length > 0) {
        const sortedDesc = [...o.tiers].sort((a, b) => b.minAmount - a.minAmount);
        for (const t of sortedDesc) {
          if (billAmount >= t.minAmount) {
            const higherTiers = o.tiers.filter(h => h.minAmount > t.minAmount);
            const nextMin = higherTiers.length > 0 ? Math.min(...higherTiers.map(h => h.minAmount)) : Infinity;
            if (billAmount < nextMin && t.discount > bestDisc) {
              bestDisc = t.discount;
              bestOfferName = o.title;
            }
            break;
          }
        }
      } else if (o.discount > bestDisc) {
        bestDisc = o.discount;
        bestOfferName = o.title;
      }
    });

    const displayTiers = allTiers.map(t => ({
      ...t,
      active: t.pct === bestDisc && t.offerName === bestOfferName && billAmount > 0,
    }));

    displayTiers.sort((a, b) => b.pct - a.pct);

    let hasActive = false;
    displayTiers.forEach(t => {
      if (t.active && hasActive) t.active = false;
      if (t.active) hasActive = true;
    });

    const save = Math.round(billAmount * (bestDisc / 100));
    this._updateDemoCalc(billAmount, bestDisc, save, bestOfferName);

    return displayTiers;
  },

  _renderDemoTiers(billAmount) {
    const container = this.$('cposDemoLadder');
    if (!container) return;
    const tiers = this._getDemoTiers(billAmount);
    const applyBtn = this.$('cposDemoApply');

    if (!applyBtn) return;
    if (!billAmount || billAmount <= 0) {
      container.innerHTML = '<div class="cpos-demo-ladder__empty"><i class="fa-solid fa-tag"></i><p>أدخل قيمة الفاتورة لرؤية الخصومات المتاحة</p></div>';
      applyBtn.disabled = true;
      return;
    }

    const icons = ['fa-crown', 'fa-star', 'fa-bolt', 'fa-tag'];
    container.innerHTML = tiers.map((t, i) => `
      <div class="cpos-demo-tier ${t.active ? 'cpos-demo-tier--active' : ''}">
        <div class="cpos-demo-tier__icon"><i class="fa-solid ${icons[i] || 'fa-tag'}"></i></div>
        <div class="cpos-demo-tier__info">
          <div class="cpos-demo-tier__pct">${t.pct}% <small>${t.label}</small></div>
          <div class="cpos-demo-tier__range">${t.range}</div>
        </div>
        <div class="cpos-demo-tier__check"><i class="fa-solid fa-check"></i></div>
      </div>
    `).join('');

    applyBtn.disabled = false;
  },

  _updateDemoCalc(billAmount, discPct, save, offerName) {
    const emptyEl = this.$('cposDemoCalcEmpty');
    const bodyEl = this.$('cposDemoCalcBody');
    if (!billAmount || billAmount <= 0) {
      emptyEl?.classList.remove('hidden');
      bodyEl?.classList.add('hidden');
      return;
    }
    emptyEl?.classList.add('hidden');
    bodyEl?.classList.remove('hidden');
    this._setText('cposDemoOrig', 'EGP ' + billAmount.toLocaleString());
    this._setText('cposDemoDiscPct', discPct + '%');
    this._setText('cposDemoSave', '-EGP ' + save.toLocaleString());
    this._setText('cposDemoFinal', 'EGP ' + (billAmount - save).toLocaleString());
    this._setText('cposDemoOfferText', offerName || '—');
  },

  _demoReset() {
    this._setVal('cposDemoBill', '');
    this._setVal('cposDemoCustomer', '');
    this.$('cposDemoCustStatus')?.classList.add('hidden');
    this._disable('cposDemoApply', true);
    this.$('cposDemoCalcBody')?.classList.add('hidden');
    this.$('cposDemoCalcEmpty')?.classList.remove('hidden');
    this._setHtml('cposDemoLadder', '<div class="cpos-demo-ladder__empty"><i class="fa-solid fa-tag"></i><p>أدخل قيمة الفاتورة لرؤية الخصومات المتاحة</p></div>');
    this._currentCustomer = null;
    this._currentSub = null;
  },

  _demoApply() {
    const v = this._vendor;
    if (!v) return;
    const billEl = this.$('cposDemoBill');
    const custEl = this.$('cposDemoCustomer');
    if (!billEl || !custEl) return;
    const billAmount = Number(billEl.value);
    if (!billAmount || billAmount <= 0) { Toast.show('أدخل قيمة الفاتورة.', 2000, 'error'); return; }

    const custEmail = custEl.value || (this._currentCustomer && this._currentCustomer.email) || '';
    if (!custEmail && !this._currentCustomer) { Toast.show('اختر عميلاً.', 2000, 'error'); return; }

    const users = Store.get(LS_USERS_DATA) || {};
    const subs = Store.get(LS_SUBS_DATA) || {};
    const u = users[custEmail] || this._currentCustomer;
    if (!u) { Toast.show('العميل غير موجود.', 2000, 'error'); return; }

    const sub = subs[custEmail] || this._currentSub;
    const expiry = sub?.endDate || sub?.expiryDate;
    const active = sub && (sub.status === 'active' || (expiry && new Date(expiry) > new Date()));
    if (!active) { Toast.show('العميل ليس لديه اشتراك نشط.', 2500, 'error'); return; }

    // Find best offer details
    let bestOffer = null;
    let discountPct = 0;
    const dOffers = Store.getCashierOffers(this._cashier.id).filter(o => o.status === 'active');
    for (const o of dOffers) {
      let disc = o.discount || 0;
      if (o.tiers?.length) {
        const sorted = [...o.tiers].sort((a, b) => b.minAmount - a.minAmount);
        for (const t of sorted) {
          if (billAmount >= t.minAmount) {
            const higher = o.tiers.filter(h => h.minAmount > t.minAmount);
            const nextMin = higher.length ? Math.min(...higher.map(h => h.minAmount)) : Infinity;
            if (billAmount < nextMin && t.discount > discountPct) {
              discountPct = t.discount;
              bestOffer = o;
            }
            break;
          }
        }
      } else if (o.discount > discountPct) {
        discountPct = o.discount;
        bestOffer = o;
      }
    }
    if (!discountPct) { Toast.show('لا يوجد عرض مناسب لهذا المبلغ.', 2500, 'error'); return; }

    this._currentCustomer = u;
    this._currentSub = sub;
    const payMethod = 'customer_scan';
    const save = Math.round(billAmount * (discountPct / 100));

    const txn = {
      vendorId: v.id, vendorName: Locale.field(v,'name'),
      discountPct, originalPrice: billAmount, savedAmount: save,
      method: 'customer_scan',
      paymentMethod: payMethod,
      cashierId: this._cashier.id, cashierName: this._cashier.name,
      isGuest: false,
      customerId: u.id, customerName: u.name, customerEmail: u.email,
    };
    Store.saveTransaction(txn);

    u.discountHistory = u.discountHistory || [];
    u.discountHistory.push({
      id: txn.id, vendor: txn.vendorName, category: v.category,
      date: new Date().toLocaleDateString('en-GB', { day:'2-digit', month:'short', year:'numeric' }),
      originalPrice: billAmount, discountPct, savedAmount: save, cover: v.cover,
      offerTitle: bestOffer?.title || null,
      offerImage: bestOffer?.image || null,
      offerId: bestOffer?.id || null,
    });
    users[custEmail] = u;
    Store.set(LS_USERS_DATA, users);

    this._showReceipt(txn);
    this._updateWelcomeStats();
    this._demoReset();
    Toast.show('تم تطبيق الخصم! توفير ' + save + ' ج.م', 3500);
  },

  _updateWelcomeStats() {
    const v = this._vendor;
    if (!v) return;
    const txns = v.id ? Store.getVendorTransactions(v.id) : [];
    const today = new Date().toDateString();
    const todayTxns = txns.filter(t => new Date(t.timestamp).toDateString() === today);
    const uniqueToday = new Set(todayTxns.map(t => t.customerEmail || t.guestPhone || 'guest')).size;
    const uniqueAll = new Set(txns.map(t => t.customerEmail || t.guestPhone || 'guest')).size;
    const saved = txns.reduce((s, t) => s + (t.savedAmount || 0), 0);
    // Revenue model: EGP 1 / operation + 4% of the full deal — recorded per transaction.
    const revToday = todayTxns.reduce((s, t) => s + (Number(t.fee) || TRANSACTION_FEE) + (Number(t.commission) || 0), 0);
    this._setText('cposPosToday', uniqueToday);
    this._setText('cposPosCustomers', uniqueAll);
    this._setText('cposPosSaved', 'EGP ' + saved.toLocaleString());
    this._setText('cposPosRevenue', 'EGP ' + revToday.toLocaleString());
  },

  /* ── Manual Lookup ──────────────────────────────────── */
  _openManualLookup() {
    this.$('manualLookupResult')?.classList.add('hidden');
    this._setVal('manualLookupInput', '');
    this._currentCustomer = null;
    this._currentSub = null;
    this._openModal('manualLookupModal');
    setTimeout(() => this.$('manualLookupInput')?.focus(), 100);
  },

  _manualLookup() {
    const inputEl = this.$('manualLookupInput');
    const q = (inputEl?.value || '').trim().toLowerCase();
    if (!q) { Toast.show('أدخل البريد الإلكتروني أو الرقم.', 2000, 'error'); return; }
    const users = Store.get(LS_USERS_DATA) || {};
    let u = users[q] || Object.values(users).find(x => x && (x.id || '').toLowerCase() === q || (x.email || '').toLowerCase() === q);
    const res = this.$('manualLookupResult');
    if (!u) { res?.classList.add('hidden'); Toast.show('غير موجود.', 2500, 'error'); return; }
    const subs = Store.get(LS_SUBS_DATA) || {};
    const sub = subs[u.email];
    const expiry = sub?.endDate || sub?.expiryDate;
    const active = sub && (sub.status === 'active' || (expiry && new Date(expiry) > new Date()));
    this._currentCustomer = u;
    this._currentSub = sub;
    this._setText('manualAvatar', (u.name || 'U').charAt(0).toUpperCase());
    this._setText('manualName', u.name);
    this._setText('manualEmail', u.email);
    this._setText('manualBadge', active ? 'Active' : 'Inactive');
    const badgeEl = this.$('manualBadge');
    if (badgeEl) badgeEl.className = `cpos-badge ${active ? 'cpos-badge--active' : 'cpos-badge--inactive'}`;
    const hist = u.discountHistory || [];
    const sv = hist.reduce((s, h) => s + (h.savedAmount || 0), 0);
    this._setText('manualSaved', `EGP ${sv}`);
    this._setText('manualVisits', hist.length);
    this._setText('manualExpiry', expiry ? DateUtil.format(expiry) : '—');
    const v = this._vendor;
    const price = this._getPrice() || 0;
    const bestDisc = this._calculateBestDiscount(price);
    const saveAmt = Math.round(price * (bestDisc / 100));
    this._setText('manualPct', bestDisc);
    this._setText('manualOriginal', `EGP ${price}`);
    this._setText('manualSave', `EGP ${saveAmt}`);
    this._disable('manualLookupApply', !active);
    res?.classList.remove('hidden');
    if (!active) Toast.show('لا يوجد اشتراك نشط.', 3000, 'error');
  },

  /* ── Guest Checkout (uses demo bill) ──────────────────── */

  /* ── Apply Discount ──────────────────────────────────── */
  _calculateBestDiscount(billAmount, offerId = null) {
    if (!this._vendor || !billAmount || billAmount <= 0) return 0;
    let bestDisc = 0;
    const offers = Store.getCashierOffers(this._cashier.id).filter(o => o.status === 'active');
    
    offers.forEach(o => {
      if (offerId && o.id !== offerId) return;
      if (o.tiers && o.tiers.length > 0) {
        const sorted = [...o.tiers].sort((a, b) => b.minAmount - a.minAmount);
        for (const t of sorted) {
          if (billAmount >= t.minAmount) {
            const higherTiers = o.tiers.filter(h => h.minAmount > t.minAmount);
            const nextMin = higherTiers.length > 0 ? Math.min(...higherTiers.map(h => h.minAmount)) : Infinity;
            if (billAmount < nextMin && t.discount > bestDisc) {
              bestDisc = t.discount;
            }
            break;
          }
        }
      } else if (o.discount > bestDisc) {
        bestDisc = o.discount;
      }
    });
    return bestDisc;
  },

  _applyDiscount(customer = null, guestData = null, offerData = null) {
    const v = this._vendor;
    if (!v) return;
    const price = offerData?.price != null ? offerData.price : (this._getPrice() || 0);
    
    let discountPct;
    if (offerData && offerData.discountPct != null) {
      discountPct = offerData.discountPct;
    } else if (offerData && offerData.offerId) {
      discountPct = this._calculateBestDiscount(price, offerData.offerId);
    } else {
      discountPct = this._calculateBestDiscount(price);
    }
    
    if (!discountPct) { Toast.show('لا يوجد عرض مناسب.', 2500, 'error'); return; }
    const save = Math.round(price * (discountPct / 100));
    const isGuest = !!guestData;
    const txn = {
      vendorId: v.id, vendorName: Locale.field(v,'name'),
      discountPct, originalPrice: price, savedAmount: save,

      method: isGuest ? 'guest' : 'customer_scan',
      cashierId: this._cashier.id, cashierName: this._cashier.name,
      isGuest,
      guestName: guestData?.name || null, guestPhone: guestData?.phone || null,
      customerId: customer?.id || null, customerName: customer?.name || (guestData?.name || null),
      customerEmail: customer?.email || null,
    };
    Store.saveTransaction(txn);
    // Append to the registered customer's history whenever the txn references one
    // (manual lookup, demo apply, or a future real customer-QR scan). True guests
    // (no account) have no history to update.
    const custEmail = customer?.email || txn.customerEmail;
    if (custEmail) {
      const users = Store.get(LS_USERS_DATA) || {};
      const u = users[custEmail];
      if (u) {
        u.discountHistory = u.discountHistory || [];
        u.discountHistory.push({
          id: txn.id, vendor: txn.vendorName, category: v.category,
          date: new Date().toLocaleDateString('en-GB', { day:'2-digit', month:'short', year:'numeric' }),
          originalPrice: price, discountPct, savedAmount: save, cover: v.cover,
          offerTitle: offerData?.title || null,
          offerImage: offerData?.image || null,
          offerId: offerData?.offerId || null,
        });
        users[custEmail] = u;
        Store.set(LS_USERS_DATA, users);
      }
    }
    this._closeAllModals();
    this._showReceipt(txn);
  },

  _showReceipt(txn) {
    this._lastTxn = txn;
    const time = new Date(txn.timestamp).toLocaleString('en-GB', {
      day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit',
    });
    const methodLabels = { customer_scan: 'مسح QR', guest: 'زائر' };
    const customerLine = txn.isGuest
      ? `${txn.guestName || 'Guest'}${txn.guestPhone ? ' · ' + txn.guestPhone : ''}`
      : `${txn.customerName || '—'} (${txn.customerEmail || '—'})`;
    this._setHtml('cposReceiptContent', `
      <div class="cpos-receipt-header">
        <div class="cpos-receipt-logo"><span class="brand-x">X</span><span class="brand-deal">Deal</span></div>
        <p class="cpos-receipt-date">${this._esc(time)}</p>
      </div>
      <div class="cpos-receipt-divider"><span>إيصال</span></div>
      <div class="cpos-receipt-rows">
        <div class="cpos-receipt-row"><span>التاجر</span><strong>${this._esc(txn.vendorName)}</strong></div>
        <div class="cpos-receipt-row"><span>العميل</span><strong>${this._esc(customerLine)}</strong></div>
        <div class="cpos-receipt-row"><span>الطريقة</span><strong>${this._esc(methodLabels[txn.method] || txn.method)}</strong></div>
        <div class="cpos-receipt-row"><span>الأصل</span><strong>EGP ${this._esc(txn.originalPrice)}</strong></div>
        <div class="cpos-receipt-row"><span>الخصم</span><strong>${this._esc(txn.discountPct)}%</strong></div>
        <div class="cpos-receipt-row"><span>عمولة المنصة (4%)</span><strong>EGP ${this._esc(txn.commission ?? 0)}</strong></div>
      </div>
      <div class="cpos-receipt-save-banner">
        <span>وفرت</span>
        <span class="cpos-receipt-save-amount">EGP ${this._esc(txn.savedAmount)}</span>
      </div>
      <div class="cpos-receipt-divider"><span>شكراً لك!</span></div>
      <p class="cpos-receipt-footer">الكاشير: ${this._esc(txn.cashierName)}</p>
      <p class="cpos-receipt-id">${this._esc(txn.id)}</p>`);
    this._openModal('receiptModal');
    Toast.show('تم التوفير ' + txn.savedAmount + ' ج.م!', 3500);
  },

  /** Build + download a PDF invoice for the last receipt (M6). */
  _downloadReceiptPdf() {
    const txn = this._lastTxn;
    if (!txn) return;
    if (typeof PdfCtrl === 'undefined' || !PdfCtrl.invoice) {
      Toast.show('مكوّن الفواتير غير متاح.', 3000, 'error');
      return;
    }
    const v = this._vendor;
    const branchName = (v && v.branches && v.branches[0] && v.branches[0].name) || '';
    const methodLabels = { customer_scan: 'مسح QR', guest: 'زائر' };
    const customerLine = txn.isGuest
      ? `${txn.guestName || 'Guest'}${txn.guestPhone ? ' · ' + txn.guestPhone : ''}`
      : `${txn.customerName || '—'} (${txn.customerEmail || '—'})`;
    const net = (Number(txn.originalPrice) || 0) - (Number(txn.savedAmount) || 0);

    let qrText = txn.id;
    if (typeof EMVQR !== 'undefined' && typeof EMVQR.build === 'function' && v) {
      qrText = EMVQR.build({
        merchantId: v.id,
        merchantName: Locale.field(v,'name') || 'Store',
        city: branchName,
        amount: net,
        txnRef: txn.id,
        storeLabel: branchName,
      });
    }

    const ok = PdfCtrl.invoice({
      invoiceNo: txn.id,
      filename: 'XDeal-Receipt-' + txn.id,
      date: new Date(txn.timestamp).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      vendorName: txn.vendorName,
      branchName,
      customerLine,
      methodLabel: methodLabels[txn.method] || txn.method,
      cashierName: txn.cashierName,
      originalPrice: txn.originalPrice,
      discountPct: txn.discountPct,
      savedAmount: txn.savedAmount,
      offerTitle: txn.offerTitle || null,
      qrText,
    });
    if (!ok) Toast.show('تعذر توليد ملف PDF.', 3000, 'error');
  },

  /* ── Recent ──────────────────────────────────────────── */
  /* ── Store / Reports Panels ──────────────────────────── */
  _openPanel(id) {
    if (id === 'panel-store') {
      const modal = this.$('modalStore');
      if (modal) {
        modal.classList.remove('hidden');
        modal.classList.add('open');
        this._renderStore();
      }
    } else {
      const el = this.$(id);
      if (el) {
        el.classList.remove('hidden');
        el.classList.add('cpos-panel--side-open');
        const activePanel = document.querySelector('.cpos-panel.active');
        if (activePanel) activePanel.classList.add('cpos-panel--pushed');
      }
    }
    if (id === 'panel-reports') this._renderReports();
  },

  _closePanel(id) {
    if (id === 'panel-store') {
      const modal = this.$('modalStore');
      if (modal) {
        modal.classList.add('hidden');
        modal.classList.remove('open');
      }
    } else {
      const el = this.$(id);
      if (el) {
        el.classList.add('hidden');
        el.classList.remove('cpos-panel--side-open');
        const activePanel = document.querySelector('.cpos-panel.active');
        if (activePanel) activePanel.classList.remove('cpos-panel--pushed');
      }
    }
  },

  _switchView(id) {
    // close any open side panel first
    ['panel-store'].forEach(pid => {
      const el = this.$(pid);
      if (el && !el.classList.contains('hidden')) {
        el.classList.add('hidden');
        el.classList.remove('cpos-panel--side-open');
      }
    });
    document.querySelectorAll('.cpos-panel.cpos-panel--pushed').forEach(p => p.classList.remove('cpos-panel--pushed'));

    // switch main panel
    document.querySelectorAll('.cpos-panel').forEach(p => p.classList.remove('active'));
    const target = this.$('panel-' + id);
    if (target) target.classList.add('active');

    // render on first switch
    if (id === 'details') this._renderDetails();
    if (id === 'offers') this._renderOffers();
    if (id === 'reports') this._renderReports();

    // update nav link active state
    document.querySelectorAll('.cpos-navlink[data-panel], .cpos-bottom-item[data-panel]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.panel === id);
    });


    // persist view in URL hash
    window.location.hash = id;
  },

  _updateGlobalUI() {
    const v = this._vendor;
    if (!v) return;
    const name = Locale.field(v,'name') || 'Store';
    this._setText('cposVendorName', name);
    this._setText('cposPosVendorName', name);
    this._setText('cposPosVendorMeta', (v.category || '—') + ' · Active offers below');
    this._setText('cposPosDefaultPct', '—%');
  },

  _renderStore() {
    const v = this._vendor;
    if (!v) return;
    this._setVal('sName_en', v.name_en || '');
    this._setVal('sName_ar', v.name_ar || '');
    this._setVal('sCategory', v.category || 'cafes');
    this._setVal('sCover', v.cover || '');
    this._setVal('sPhone', v.phone || '');
    this._setVal('sWhatsapp', v.whatsapp || '');
    const b = (v.branches && v.branches[0]) || {};
    this._setVal('sBranchName', b.name || '');
    this._setVal('sBranchAddress', b.address || '');
    this._setVal('sBranchPhone', b.phone || '');
    this._setVal('sBranchHours', b.hours || '');
    this._setVal('sBranchLocation', b.location || '');
    this._setVal('sTerms', v.terms || '');
  },

  _saveStore() {
    const v = this._vendor;
    if (!v) return;
    const name_en = this._val('sName_en').trim();
    const name_ar = this._val('sName_ar').trim();
    const category = this._val('sCategory');
    const cover = this._val('sCover').trim();
    const phone = this._val('sPhone').trim();
    const whatsapp = this._val('sWhatsapp').trim();
    if (!name_en && !name_ar) { Toast.show('أدخل اسماً.', 2000, 'error'); return; }
    const branchName = this._val('sBranchName').trim();
    if (!branchName) { Toast.show('أدخل اسم الفرع على الأقل.', 2000, 'error'); return; }
    const branch = {
      name: branchName,
      address: this._val('sBranchAddress').trim(),
      phone: this._val('sBranchPhone').trim(),
      hours: this._val('sBranchHours').trim(),
      location: this._val('sBranchLocation').trim(),
    };
    const existingBranches = v.branches || [];
    const idx = existingBranches.findIndex(b => b.name === branchName);
    if (idx >= 0) existingBranches[idx] = branch;
    else existingBranches.push(branch);
    Object.assign(v, { name_en, name_ar, category, cover, phone, whatsapp, branches: existingBranches });
    Store.saveVendor(v);
    this._vendor = Store.getVendors().find(x => x.id === v.id) || v;
    this._updateGlobalUI();
    this._renderStore();
    Toast.show('تم الحفظ!');
  },

  _saveTerms() {
    const v = this._vendor;
    if (!v) return;
    v.terms = this._val('sTerms').trim();
    Store.saveVendor(v);
    Toast.show('تم حفظ الشروط!');
  },

  _renderDetails() {
    const v = this._vendor;
    if (!v) return;

    // Fill display values
    this._setText('dvNameEn', v.name_en || '—');
    this._setText('dvNameAr', v.name_ar || '—');
    const cats = { supermarkets:'Supermarkets', cafes:'Cafes', restaurants:'Restaurants', services:'Services', fashion:'Fashion', electronics:'Electronics', health:'Health & Beauty', sports:'Sports', travel:'Travel', education:'Education' };
    this._setText('dvCategory', cats[v.category] || v.category || '—');
    this._setText('dvPhone', v.phone || '—');
    this._setText('dvWhatsapp', v.whatsapp || '—');
    this._setText('dvCover', v.cover || '—');

    // Fill edit inputs
    this._setVal('deNameEn', v.name_en || '');
    this._setVal('deNameAr', v.name_ar || '');
    this._setVal('deCategory', v.category || 'cafes');
    this._setVal('dePhone', v.phone || '');
    this._setVal('deWhatsapp', v.whatsapp || '');
    this._setVal('deCover', v.cover || '');

    // Stats
    const txns = v.id ? Store.getVendorTransactions(v.id) : [];
    const totalSaved = txns.reduce((s, t) => s + (t.savedAmount || 0), 0);
    const bestOffer = Store.getCashierOffers(this._cashier.id).filter(o => o.status === 'active')
      .reduce((best, o) => Math.max(best, o.discount || 0), 0);
    this._setText('dStatDiscount', (bestOffer || '—') + '%');
    this._setText('dStatSaved', 'EGP ' + totalSaved.toLocaleString());
    const served = new Set(txns.map(t => t.customerEmail || t.guestPhone || 'guest')).size;
    this._setText('dStatServed', served);
    const valid = v.validUntil ? new Date(v.validUntil).toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'numeric' }) : 'Ongoing';
    this._setText('dStatValid', valid);
  },

  _saveDetails() {
    const v = this._vendor;
    if (!v) return;
    const name_en = this._val('deNameEn').trim();
    const name_ar = this._val('deNameAr').trim();
    const category = this._val('deCategory');
    const phone = this._val('dePhone').trim();
    const whatsapp = this._val('deWhatsapp').trim();
    const cover = this._val('deCover').trim();
    if (!name_en && !name_ar) { Toast.show('أدخل اسماً.', 2000, 'error'); return; }
    Object.assign(v, { name_en, name_ar, category, phone, whatsapp, cover });
    Store.saveVendor(v);
    this._vendor = Store.getVendors().find(x => x.id === v.id) || v;
    this._updateGlobalUI();
    this._toggleDetailEdit(false);
    this._renderDetails();
    Toast.show('تم الحفظ!');
  },

  _toggleDetailEdit(editing) {
    document.querySelectorAll('#panel-details .cpos-detail-val').forEach(el => el.classList.toggle('hidden', editing));
    document.querySelectorAll('#panel-details .cpos-detail-input').forEach(el => el.classList.toggle('hidden', !editing));
    this.$('detailEditActions')?.classList.toggle('hidden', !editing);
    this.$('detailEditToggle')?.classList.toggle('hidden', editing);
  },

  _renderOffers() {
    if (!this._vendor) return;

    const offers = Store.getCashierOffers(this._cashier.id);
    const container = this.$('cposOffersList');
    if (!container) return;
    if (!offers.length) {
      container.innerHTML = '<div class="cpos-offer-empty"><i class="fa-solid fa-tags"></i><p>لا توجد عروض بعد. أنشئ أول عرض!</p></div>';
      return;
    }
    container.innerHTML = offers.map(o => {
      const isItem = o.type === 'item';
      const tierSummary = isItem
        ? `EGP ${o.price} → EGP ${o.discountedPrice} (خصم ${o.discount}%)`
        : (o.tiers?.length ? o.tiers.map(t => `EGP ${t.minAmount}+ → ${t.discount}%`).join(' · ') : `${o.discount}%`);
      const badgePct = isItem ? `${o.discount}%` : `${o.discount}%`;
      const chipLabel = isItem ? 'منتج' : 'فواتير';
      return `
      <div class="cpos-offer-card" data-offer-id="${this._esc(o.id)}">
        <div class="cpos-offer-card__head">
          <div class="cpos-offer-card__info">
            <h4>${this._esc(o.title)}</h4>
            <p>${this._esc(o.startDate || '—')} → ${this._esc(o.endDate || 'مستمر')}</p>
          </div>
          <span class="cpos-offer-card__pct">${this._esc(badgePct)}</span>
        </div>
        <div class="cpos-offer-card__body">
          <p class="cpos-offer-card__terms" style="font-size:var(--font-xs)">${this._esc(tierSummary)}</p>
          <p class="cpos-offer-card__terms">${this._esc(o.terms || '—')}</p>
          <div class="cpos-offer-card__actions">
            <span class="cpos-chip cpos-chip--info">${this._esc(chipLabel)}</span>
            <span class="cpos-badge ${o.status === 'active' ? 'cpos-badge--active' : 'cpos-badge--inactive'}">${o.status === 'active' ? 'نشط' : 'غير نشط'}</span>
          </div>
        </div>
        <div class="cpos-offer-card__footer">
          <button class="cpos-offer-toggle" data-id="${this._esc(o.id)}"><i class="fa-solid ${o.status === 'active' ? 'fa-pause' : 'fa-play'}"></i> ${o.status === 'active' ? 'إيقاف' : 'تفعيل'}</button>
          <button class="cpos-offer-edit" data-id="${this._esc(o.id)}"><i class="fa-solid fa-pen"></i> تعديل</button>
          <button class="cpos-text-danger cpos-offer-delete" data-id="${this._esc(o.id)}"><i class="fa-solid fa-trash-can"></i> حذف</button>
        </div>
      </div>`;}).join('');
  },

  _renderReports() {
    const v = this._vendor;
    if (!v) return;
    // Bind the period pickers (panel re-opened on each switch to reports).
    const fromEl = this.$('reportFrom');
    const toEl = this.$('reportTo');
    if (fromEl && !fromEl.dataset.bound) {
      fromEl.dataset.bound = '1';
      fromEl.addEventListener('change', () => { this._repFrom = fromEl.value || undefined; this._renderReports(); });
    }
    if (toEl && !toEl.dataset.bound) {
      toEl.dataset.bound = '1';
      toEl.addEventListener('change', () => { this._repTo = toEl.value || undefined; this._renderReports(); });
    }
    const clearBtn = this.$('reportRangeClear');
    if (clearBtn && !clearBtn.dataset.bound) {
      clearBtn.dataset.bound = '1';
      clearBtn.addEventListener('click', () => {
        this._repFrom = this._repTo = undefined;
        if (fromEl) fromEl.value = '';
        if (toEl) toEl.value = '';
        this._renderReports();
      });
    }
    document.querySelectorAll('.cpos-report-card').forEach(el => el.classList.add('cpos-skeleton'));
    setTimeout(() => {
      const all = Store.getVendorTransactions(v.id);
      const from = this._repFrom;
      const to = this._repTo;
      const fromMs = from ? new Date(from + 'T00:00:00').getTime() : 0;
      const toMs = to ? new Date(to + 'T23:59:59.999').getTime() : Date.now();
      const inRange = t => { const ts = new Date(t.timestamp).getTime(); return ts >= fromMs && ts <= toMs; };
      const txns = from || to ? all.filter(inRange) : all;
      document.querySelectorAll('.cpos-report-card').forEach(el => el.classList.remove('cpos-skeleton'));
      const today = new Date().toDateString();
      const todayTxns = all.filter(t => new Date(t.timestamp).toDateString() === today);
      const uniqueToday = new Set(todayTxns.map(t => t.customerEmail || t.guestPhone || 'guest')).size;
      const uniqueAll = new Set(all.map(t => t.customerEmail || t.guestPhone || 'guest')).size;
      const totalSavings = txns.reduce((s, t) => s + (t.savedAmount || 0), 0);
      this._animateStat('rval-today', uniqueToday);
      this._animateStat('rval-unique', uniqueAll);
      this._animateStat('rval-savings', totalSavings, 'EGP ');
      this._animateStat('rval-total', txns.length);
      // Revenue plan: EGP 1 / operation + 4% of the full deal, per transaction.
      const feesRange = txns.reduce((s, t) => s + (Number(t.fee) || TRANSACTION_FEE), 0);
      const dealsRange = txns.reduce((s, t) => s + (Number(t.commission) || 0), 0);
      const feesTotal = all.reduce((s, t) => s + (Number(t.fee) || TRANSACTION_FEE), 0);
      const dealsTotal = all.reduce((s, t) => s + (Number(t.commission) || 0), 0);
      this._animateStat('rval-fees', feesRange, 'EGP ');
      this._animateStat('rval-deals', dealsRange, 'EGP ');
      this._animateStat('rval-rev-today', feesRange + dealsRange, 'EGP ');
      this._animateStat('rval-rev-all', feesTotal + dealsTotal, 'EGP ');
      const list = this.$('cposTxnList');
      if (!list) return;
      const recent = txns.slice(0, 10);
      if (!recent.length) { list.innerHTML = '<p class="cpos-empty">لا توجد معاملات.</p>'; return; }
      list.innerHTML = recent.map(t => {
        const time = new Date(t.timestamp).toLocaleString('en-GB', { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit' });
        const name = t.isGuest ? (t.guestName || 'Guest') : (t.customerName || t.customerEmail || '—');
        return `<div class="cpos-txn-row">
          <div class="cpos-txn-info"><p>${this._esc(name)}</p><p class="cpos-txn-time">${this._esc(time)}</p></div>
          <div class="cpos-txn-save"><p>EGP ${this._esc(t.savedAmount)}</p><p>${this._esc(t.discountPct)}%</p></div>
        </div>`;
      }).join('');
    }, 500);
  },

  _animateStat(id, target, prefix = '') {
    const el = this.$(id);
    if (!el) return;
    let cur = 0;
    const step = Math.max(1, Math.ceil(target / 30));
    const t = setInterval(() => {
      cur = Math.min(cur + step, target);
      el.textContent = prefix + cur.toLocaleString();
      if (cur >= target) clearInterval(t);
    }, 25);
  },

  /* ── Offer management ──────────────────────────────────── */

  _addBillTier(min = '', disc = '') {
    const container = this.$('noBillTiers');
    if (!container) {
      console.error('Container noBillTiers not found');
      return;
    }
    const row = document.createElement('div');
    row.className = 'cpos-tier-row';
    row.innerHTML = `
      <input type="number" class="form-input tier-min" placeholder="الحد الأدنى" value="${this._esc(min)}" min="0" />
      <input type="number" class="form-input tier-disc" placeholder="نسبة الخصم" value="${this._esc(disc)}" min="1" max="100" />
      <button type="button" class="cpos-tier-remove"><i class="fa-solid fa-trash"></i></button>
    `;
    row.querySelector('.cpos-tier-remove').addEventListener('click', () => {
      row.remove();
    });
    container.appendChild(row);
  },

  _populateBranches(selected = []) {
    const container = this.$('noBranchesList');
    const wrap = this.$('noBranchesWrap');
    if (!container || !wrap) return;
    const branches = this._vendor?.branches;
    if (!branches || branches.length <= 1) { wrap.style.display = 'none'; return; }
    wrap.style.display = '';
    container.innerHTML = branches.map((b, i) => `
      <label class="cpos-branch-label">
        <input type="checkbox" value="${i}" ${selected.includes(String(i)) || selected.includes(i) ? 'checked' : ''} />
        <span>${this._esc(b.name || 'فرع ' + (i+1))}</span>
      </label>
    `).join('');
  },

  _collectBranches() {
    const branches = this._vendor?.branches;
    if (!branches || !branches.length) return [];
    if (branches.length === 1) return ['0'];
    const checks = document.querySelectorAll('#noBranchesList input[type="checkbox"]:checked');
    return Array.from(checks).map(cb => cb.value);
  },

  _switchOfferType(type) {
    const tiersField = this.$('noTiersField');
    const priceField = this.$('noItemPriceField');
    const discField = this.$('noItemDiscField');
    if (!tiersField || !priceField || !discField) return;
    if (type === 'item') {
      tiersField.style.display = 'none';
      priceField.style.display = '';
      discField.style.display = '';
    } else {
      tiersField.style.display = '';
      priceField.style.display = 'none';
      discField.style.display = 'none';
    }
  },

  _createOffer() {
    if (!this._vendor) return;
    const editId = this._val('editOfferId');
    const typeEl = document.querySelector('.cpos-type-option.active');
    const type = typeEl ? typeEl.dataset.type : 'bill';

    const title = this._val('noTitle').trim();
    const image = this._val('noImage').trim();
    const status = this._val('noStatus');
    const terms = this._val('noTerms').trim();
    const startDate = this._val('noStart');
    const endDate = this._val('noEnd');
    if (!title) { Toast.show('أدخل عنوان العرض.', 2000, 'error'); return; }
    if (title.length > 100) { Toast.show('العنوان طويل جداً (الحد 100 حرف).', 2000, 'error'); return; }
    if (startDate && endDate && new Date(startDate) > new Date(endDate)) {
      Toast.show('تاريخ النهاية يجب أن يكون بعد تاريخ البداية.', 2000, 'error'); return;
    }

    const branchIds = this._collectBranches();
    const vendorBranches = this._vendor?.branches;
    if (vendorBranches && vendorBranches.length > 1 && !branchIds.length) {
      Toast.show('اختر فرعاً واحداً على الأقل.', 2000, 'error'); return;
    }

    let offer;

    if (type === 'item') {
      const price = Number(this._val('noItemPrice'));
      const disc = Number(this._val('noItemDisc'));
      if (!price || price <= 0) { Toast.show('أدخل سعر المنتج.', 2000, 'error'); return; }
      if (!disc || disc <= 0 || disc > 99) { Toast.show('أدخل نسبة خصم صالحة (1-99).', 2000, 'error'); return; }
      const discountedPrice = Math.floor(price - (price * disc / 100));
      offer = {
        id: editId || ('off-' + Date.now()),
        type: 'item', title, image: image || '', discount: disc, discountedPrice,
        price, status, terms, startDate, endDate,
        tiers: [], branchIds,
        vendorId: this._vendor.id,
        createdAt: editId ? Store.getCashierOffers(this._cashier.id).find(o => o.id === editId)?.createdAt || new Date().toISOString() : new Date().toISOString(),
      };
    } else {
      const tierRows = document.querySelectorAll('.cpos-tier-row');
      if (!tierRows.length) { Toast.show('أضف مستوى خصم واحد على الأقل.', 2000, 'error'); return; }
      const tiers = [];
      tierRows.forEach(row => {
        const min = Number(row.querySelector('.tier-min')?.value);
        const disc = Number(row.querySelector('.tier-disc')?.value);
        if (!isNaN(min) && !isNaN(disc) && disc > 0 && disc <= 100) {
          tiers.push({ minAmount: min, discount: disc });
        }
      });
      if (!tiers.length) { Toast.show('أدخل مستوى خصم صالحاً واحداً على الأقل.', 2000, 'error'); return; }
      tiers.sort((a, b) => b.minAmount - a.minAmount);
      const discount = tiers[0].discount;
      offer = {
        id: editId || ('off-' + Date.now()),
        type: 'bill', title, image: image || '', discount, status, terms, startDate, endDate,
        tiers, branchIds,
        price: 0, discountedPrice: 0,
        vendorId: this._vendor.id,
        createdAt: editId ? Store.getCashierOffers(this._cashier.id).find(o => o.id === editId)?.createdAt || new Date().toISOString() : new Date().toISOString(),
      };
    }

    Store.saveCashierOffer(this._cashier.id, offer);
    this._closeModal('newOfferModal');
    this.$('newOfferForm')?.reset();
    this._setVal('editOfferId', '');
    this._setHtml('noBillTiers', '');
    this._renderOffers();
    Toast.show(editId ? 'تم تحديث العرض!' : 'تم إنشاء العرض!');
  },

  _editOffer(offerId) {
    if (!this._vendor) return;

    const offer = Store.getCashierOffers(this._cashier.id).find(o => o.id === offerId);
    if (!offer) return;

    const type = offer.type === 'item' ? 'item' : 'bill';

    this._setVal('editOfferId', offer.id);
    this._setVal('noTitle', offer.title);
    this._setVal('noImage', offer.image || '');
    this._setVal('noStatus', offer.status);
    this._setVal('noTerms', offer.terms || '');
    this._setVal('noStart', offer.startDate || '');
    this._setVal('noEnd', offer.endDate || '');

    this._switchOfferType(type);
    document.querySelectorAll('.cpos-type-option').forEach(o => o.classList.toggle('active', o.dataset.type === type));

    if (type === 'item') {
      this._setVal('noItemPrice', offer.price || '');
      this._setVal('noItemDisc', offer.discount || '');
      this._setHtml('noBillTiers', '');
    } else {
      this._setHtml('noBillTiers', '');
      const tiers = offer.tiers || (offer.discount ? [{minAmount: 0, discount: offer.discount}] : []);
      tiers.forEach(t => this._addBillTier(t.minAmount, t.discount));
    }

    this._populateBranches(offer.branchIds || []);
    this._setHtml('noSubmitBtn', `<i class="fa-solid fa-save"></i> تحديث العرض`);
    this._openModal('newOfferModal');
  },

  _toggleOffer(offerId) {
    if (!this._vendor) return;
    const offers = Store.getCashierOffers(this._cashier.id);
    const offer = offers.find(o => o.id === offerId);
    if (!offer) return;
    offer.status = offer.status === 'active' ? 'inactive' : 'active';
    Store.saveCashierOffer(this._cashier.id, offer);
    this._renderOffers();
  },

  _deleteOffer(offerId) {
    if (!this._vendor) return;
    if (!confirm('حذف هذا العرض؟')) return;
    Store.deleteCashierOffer(this._cashier.id, offerId);
    this._renderOffers();
    Toast.show('تم حذف العرض.');
  },

  /* ── QR Payment ───────────────────────────────────────── */

  _generateQrCode() {
    const v = this._vendor;
    if (!v) return;

    const code = 'QR-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
    const expiresAt = Date.now() + 5 * 60 * 1000;
    const branchName = (v.branches && v.branches[0] && v.branches[0].name) || '';

    const payload = (typeof EMVQR !== 'undefined' && typeof EMVQR.build === 'function')
      ? EMVQR.build({
          merchantId: v.id,
          merchantName: Locale.field(v,'name') || 'Store',
          city: branchName,
          txnRef: code,
          expiryEpoch: expiresAt,
          storeLabel: branchName,
        })
      : null;
    if (!payload) {
      Toast.show('تعذر إنشاء رمز QR.', 3000, 'error');
      if (typeof X !== 'undefined') X.log('error', 'cashier', 'QR build failed for vendor ' + v.id);
      return;
    }
    this._qrData = { code, expiresAt, vendorId: v.id, payload };

    const tempCodes = Store.getTempCodes();
    tempCodes.push({
      code, vendorId: v.id,
      type: 'qr-payment',
      expiresAt: new Date(expiresAt).toISOString(),
      used: false,
      createdAt: new Date().toISOString(),
    });
    Store.set('xdeal_temp_codes', tempCodes);

    const container = this.$('cposQrCode');
    if (container) {
      container.innerHTML = '';
      if (typeof qrcode === 'function') {
        try {
          const qr = qrcode(0, 'M');
          qr.addData(payload);
          qr.make();
          container.innerHTML = qr.createImgTag(4, 12);
        } catch (err) {
          if (typeof X !== 'undefined') X.log('error', 'cashier', 'QR render failed: ' + err.message);
          container.innerHTML = '<span style="font-size:.8rem;color:var(--color-text-muted)">تعذر إنشاء رمز QR</span>';
        }
      } else {
        container.innerHTML = '<span style="font-size:.8rem;color:var(--color-text-muted)">QR library not loaded</span>';
      }
    }

    this._setText('cposQrCodeText', 'Code: ' + code);
    this.$('cposQrDisplay')?.classList.remove('hidden');
    this._disable('cposGenQrBtn', true);
    this._setHtml('cposGenQrBtn', '<i class="fa-solid fa-spinner fa-spin"></i> نشط');

    this._startQrTimer();
    Toast.show('تم إنشاء رمز QR! صالح لمدة 5 دقائق.');
  },

  _startQrTimer() {
    if (this._qrTimer) clearInterval(this._qrTimer);
    const el = this.$('cposQrTimer');
    if (!el) return;
    this._qrTimer = setInterval(() => {
      if (!this._qrData) { el.textContent = '—'; return; }
      const remaining = Math.max(0, Math.floor((this._qrData.expiresAt - Date.now()) / 1000));
      const mins = Math.floor(remaining / 60);
      const secs = remaining % 60;
      el.textContent = `${mins}:${String(secs).padStart(2, '0')}`;
      if (remaining <= 0) {
        clearInterval(this._qrTimer);
        this._cancelQrCode();
        Toast.show('انتهت صلاحية رمز QR.', 2000, 'error');
      }
    }, 1000);
  },

  _cancelQrCode() {
    if (this._qrTimer) clearInterval(this._qrTimer);
    this._qrData = null;
    this.$('cposQrDisplay')?.classList.add('hidden');
    this._disable('cposGenQrBtn', false);
    this._setHtml('cposGenQrBtn', '<i class="fa-solid fa-qrcode"></i> إنشاء QR');
    this._setHtml('cposQrCode', '');
  },

  /* ── Customer QR scan (reads the real customer/offer QR) ──── */

  _setCustomerScanStatus(msg) {
    const el = this.$('cposScanStatus');
    if (el) el.textContent = msg || '';
  },

  _startCustomerScan() {
    const v = this._vendor;
    if (!v) { Toast.show('سجّل الدخول ككاشير أولاً.', 2000, 'error'); return; }
    this._custScanned = false;
    this.$('cposQrDisplay')?.classList.add('hidden');
    this.$('cposScanResult') && (this.$('cposScanResult').innerHTML = '');
    this.$('cposScanDisplay')?.classList.remove('hidden');
    const host = this.$('cposScanHost');
    if (!host) return;
    if (typeof Html5Qrcode === 'undefined') {
      this._setCustomerScanStatus('مكتبة المسح غير محمّلة — استخدم «مسح من صورة».');
      return;
    }
    if (this._custScanner) { return; }
    this.$('cposScanResult') && (this.$('cposScanResult').innerHTML = '');
    if (host) host.style.display = '';
    this._setCustomerScanStatus('وجّه الكاميرا نحو رمز العميل…');
    this._custScanner = new Html5Qrcode('cposScanHost');
    this._custScanner.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: 220 },
      (text) => this._onCustomerQr(text),
      () => {}
    ).catch((err) => {
      this._setCustomerScanStatus('تعذّر تشغيل الكاميرا — استخدم «مسح من صورة». ' + (err && err.message ? err.message : ''));
    });
  },

  _scanCustomerFile(file) {
    if (!file) return;
    if (typeof Html5Qrcode === 'undefined') { this._setCustomerScanStatus('مكتبة المسح غير محمّلة.'); return; }
    this._custScanned = false;
    this.$('cposScanDisplay')?.classList.remove('hidden');
    this._setCustomerScanStatus('جارٍ قراءة الصورة…');
    Html5Qrcode.scanFile(file, true).then((text) => {
      this._onCustomerQr(text);
    }).catch(() => {
      this._setCustomerScanStatus('لم يتم العثور على رمز صالح في الصورة.');
    });
  },

  _stopCustomerScan() {
    this._stopCamera();
    this._custScanned = false;
    this.$('cposScanDisplay')?.classList.add('hidden');
    this.$('cposScanResult') && (this.$('cposScanResult').innerHTML = '');
  },

  _stopCamera() {
    if (this._custScanner) {
      try {
        this._custScanner.stop().then(() => {
          try { this._custScanner.clear(); } catch (e) {}
        }).catch(() => {});
      } catch (e) {}
      this._custScanner = null;
    }
  },

  /**
   * Parse the multi-line Arabic payload produced by the customer QR
   * (see QRModal._renderRealCode in app.js).
   */
  parseCustomerOfferPayload(text) {
    if (!text || typeof text !== 'string') return null;
    const lines = text.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
    if (!lines.length || lines[0].indexOf('2X DEAL') !== 0) return null;
    const get = function (label) {
      const l = lines.find(function (x) { return x.indexOf(label + ':') === 0; });
      return l ? l.slice(label.length + 1).trim() : null;
    };
    const sub = get('الاشتراك');
    const disc = get('الخصم');
    return {
      raw: text,
      customerName: get('العميل'),
      memberId: get('العضوية'),
      subscriptionActive: sub === 'نشط',
      validUntil: get('ينتهي'),
      offerTitle: get('العرض'),
      discountPct: disc ? (parseInt(disc, 10) || 0) : 0,
      vendorName: get('التاجر'),
      offerId: get('رمز العرض'),
      hasOffer: !!(get('العرض') || get('رمز العرض')),
    };
  },

  // LS_USERS_DATA is an object keyed by email (see core.js). Resolve a profile by member id.
  _findUserById(memberId) {
    if (!memberId) return null;
    try {
      const data = (typeof Store !== 'undefined') ? Store.get('xdeal_users_data') : null;
      const obj = data && typeof data === 'object' ? data : null;
      if (!obj) return null;
      const vals = Object.keys(obj).map(function (k) { return obj[k]; });
      return vals.find(function (x) { return x && (x.id === memberId || x.memberId === memberId); }) || null;
    } catch (e) { return null; }
  },

  _resolveEmailById(memberId) {
    const u = this._findUserById(memberId);
    return u ? (u.email || null) : null;
  },

  _resolveNameById(memberId) {
    const u = this._findUserById(memberId);
    return u ? (u.name || u.fullName || null) : null;
  },

  _onCustomerQr(text) {
    if (this._custScanned) return;
    this._custScanned = true;
    const data = this.parseCustomerOfferPayload(text);
    if (!data) {
      this._stopCamera();
      this._setCustomerScanStatus('هذا الرمز ليس رمز عميل 2X Deal.');
      return;
    }
    this._stopCamera();
    const email = this._resolveEmailById(data.memberId);
    if (!data.customerName) data.customerName = this._resolveNameById(data.memberId) || data.memberId;
    const select = this.$('cposDemoCustomer');
    // Feed the scanned customer into the EXISTING POS form so the standard
    // "Apply discount" button (and the existing status card) do the work.
    if (email && select) {
      select.value = email;
      this._onDemoChange();
    }
    this._showScannedCustomer(data, email);
    this._currentCustomer = { id: data.memberId, name: data.customerName, email: email || null };
    this._currentSub = data.subscriptionActive ? { status: 'active', endDate: data.validUntil } : null;
    const host = this.$('cposScanHost');
    if (host) host.style.display = 'none';
    this._renderScannedCard(data);
    this._setCustomerScanStatus('');
    const offerMsg = data.hasOffer
      ? (' · عرض: ' + (data.offerTitle || '—') + ' (' + data.discountPct + '%)')
      : '';
    Toast.show(
      (data.customerName || 'عميل') + (data.subscriptionActive ? ' · اشتراك نشط' : ' · اشتراك منتهٍ') + offerMsg,
      4000
    );
    if (typeof X !== 'undefined') {
      X.log('info', 'Cashier', 'customer QR scanned: ' + (data.customerName || '?') + ' sub=' + data.subscriptionActive);
    }
  },

  _showScannedCustomer(data, email) {
    const statusEl = this.$('cposDemoCustStatus');
    if (!statusEl) return;
    const dot = this.$('cposDemoCustDot');
    if (dot) dot.className = 'cpos-demo-dot ' + (data.subscriptionActive ? 'cpos-demo-dot--active' : 'cpos-demo-dot--expired');
    if (!email) {
      this._setText('cposDemoCustName', data.customerName || '—');
      this._setText('cposDemoCustMeta', data.memberId || '');
      statusEl.classList.remove('hidden');
    }
    if (data.hasOffer) {
      const meta = this.$('cposDemoCustMeta');
      if (meta) {
        const prefix = (meta.textContent && meta.textContent !== '—') ? meta.textContent + ' · ' : '';
        meta.textContent = prefix + 'عرض: ' + (data.offerTitle || '—') + ' (' + data.discountPct + '%)';
      }
    }
  },

  _renderScannedCard(data) {
    const host = this.$('cposScanResult');
    if (!host) return;
    host.innerHTML = buildScanCardHtml(data);
  },

  _simulateCustomerScan() {
    if (!this._qrData) return;
    const v = this._vendor;
    if (!v) return;
    if (Date.now() > this._qrData.expiresAt) {
      Toast.show('انتهت صلاحية رمز QR. أنشئ واحداً جديداً.', 2000, 'error');
      this._cancelQrCode();
      return;
    }
    this._showQrOfferSelection();
  },

  _showQrOfferSelection() {
    const v = this._vendor;
    if (!v) return;
    this._setText('qrOfferVendorName', Locale.field(v,'name') || 'Store');

    const offers = Store.getCashierOffers(this._cashier.id).filter(o => o.status === 'active');
    const container = this.$('qrOfferList');
    if (!container) { Toast.show('حاوية قائمة العروض غير موجودة.', 3000, 'error'); return; }
    let html = `<p style="font-size:var(--font-sm);color:var(--color-text-muted);margin-bottom:var(--sp-3)">عروض متاحة من <strong>${this._esc(Locale.field(v,'name') || 'Store')}</strong>. اختر واحداً:</p>`;

    offers.forEach(o => {
      const tierSummary = o.tiers?.length ? o.tiers.map(t => `EGP ${this._esc(t.minAmount)}+ → ${this._esc(t.discount)}%`).join(', ') : `${this._esc(o.discount)}%`;
      html += `
      <div class="cpos-offer-card" data-offer-id="${this._esc(o.id)}">
        <div class="cpos-offer-card__head">
          <div class="cpos-offer-card__info">
            <h4>${this._esc(o.title)}</h4>
            <p>${this._esc(o.startDate || '—')} → ${this._esc(o.endDate || 'Ongoing')}</p>
          </div>
          <span class="cpos-offer-card__pct">${this._esc(o.discount)}%</span>
        </div>
        <div class="cpos-offer-card__body">
          <p class="cpos-offer-card__terms">Tiers: ${this._esc(tierSummary)}</p>
        </div>
      </div>`;
    });

    container.innerHTML = html || '<p style="text-align:center;color:var(--color-text-muted)">لا توجد عروض نشطة متاحة.</p>';
    this._openModal('qrOfferModal');
  },

  _applyQrOffer(offerId, type = 'special') {
    if (!this._vendor) return;

    let discountPct = 0;
    let offerTitle = '—';
    let offerImage = null;
    if (offerId) {
      const offers = Store.getCashierOffers(this._cashier.id);
      const offer = offers.find(o => o.id === offerId);
      if (offer) {
        const price = this._getPrice();
        if (!price) {
          Toast.show('أدخل قيمة الفاتورة أولاً.', 2500, 'error');
          this._closeModal('qrOfferModal');
          return;
        }
        // Find best matching tier
        let bestTier = 0;
        if (offer.tiers?.length) {
          const sorted = [...offer.tiers].sort((a, b) => b.minAmount - a.minAmount);
          for (const t of sorted) {
            if (price >= t.minAmount) {
              const higherTiers = offer.tiers.filter(h => h.minAmount > t.minAmount);
              const nextMin = higherTiers.length > 0 ? Math.min(...higherTiers.map(h => h.minAmount)) : Infinity;
              if (price < nextMin) { bestTier = t.discount; break; }
            }
          }
        }
        discountPct = bestTier || offer.discount || 0;
        offerTitle = offer.title;
        offerImage = offer.image || null;
      }
    }

    if (!discountPct) {
      Toast.show('لا يوجد عرض مناسب لهذا المبلغ.', 2500, 'error');
      this._closeModal('qrOfferModal');
      return;
    }

    const price = this._getPrice();
    const saved = Math.floor(price * (discountPct / 100));

    const customer = {
      name: 'QR Customer',
      email: 'qr@customer.demo',
      isGuest: true,
      guestName: 'QR Customer',
    };
    this._currentCustomer = customer;
    this._currentSub = null;

    this._closeModal('qrOfferModal');
    this._applyDiscount(customer, { name: 'QR Customer', offerTitle, discountPct }, { discountPct, price, offerId, title: offerTitle, image: offerImage });

    if (this._qrData) {
      const tempCodes = Store.getTempCodes();
      const found = tempCodes.find(t => t.code === this._qrData.code);
      if (found) found.used = true;
      Store.set('xdeal_temp_codes', tempCodes);
    }
    this._cancelQrCode();
  },

  /* ── Modal helpers ──────────────────────────────────── */
  _openModal(id) {
    const m = this.$(id);
    if (!m) return;
    m.classList.add('open');
    m.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  },

  _closeModal(id) {
    const m = this.$(id);
    if (!m) return;
    m.classList.remove('open');
    m.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    if (id === 'manualLookupModal') { this._currentCustomer = null; this._currentSub = null; }
    if (id === 'newOfferModal') {
      this._setHtml('noModalTitle', '<i class="fa-solid fa-tag"></i> عرض جديد');
    }
  },

  _closeAllModals() {
    ['manualLookupModal', 'guestModal', 'receiptModal', 'newOfferModal', 'qrOfferModal'].forEach(id => this._closeModal(id));
  },
};

// Pure card-HTML builder for the scanned customer (reuses existing .cpos-customer-card
// styles; all user data goes through X.esc). Kept at module scope so it is unit-testable.
function buildScanCardHtml(data) {
  const active = !!data.subscriptionActive;
  const initial = (data.customerName || '؟').charAt(0);
  const meta = [];
  if (data.memberId) meta.push(X.esc(data.memberId));
  if (data.hasOffer) meta.push('عرض: ' + X.esc(data.offerTitle || '—') + ' · ' + (data.discountPct || 0) + '%');
  const dotCls = active ? 'cpos-customer-status-dot--active' : 'cpos-customer-status-dot--expired';
  const badgeCls = active ? 'cpos-sub-badge--active' : 'cpos-sub-badge--expired';
  const badgeTxt = active ? 'اشتراك نشط' : 'اشتراك منتهٍ';
  return '<div class="cpos-customer-card">'
    + '<div class="cpos-customer-avatar-wrap">'
    + '<div class="cpos-customer-avatar">' + X.esc(initial) + '</div>'
    + '<span class="cpos-customer-status-dot ' + dotCls + '"></span>'
    + '</div>'
    + '<div class="cpos-customer-info"><h4>' + X.esc(data.customerName || '—') + '</h4>'
    + '<p>' + (meta.join(' · ') || '—') + '</p></div>'
    + '<span class="cpos-sub-badge ' + badgeCls + '">' + badgeTxt + '</span>'
    + '</div>';
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    buildScanCardHtml: buildScanCardHtml,
    parseCustomerOfferPayload: function (t) { return CashierApp.parseCustomerOfferPayload(t); },
    _resolveEmailById: function (id) { return CashierApp._resolveEmailById(id); },
    _resolveNameById: function (id) { return CashierApp._resolveNameById(id); }
  };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => CashierApp.init());
  } else {
    CashierApp.init();
  }
}
