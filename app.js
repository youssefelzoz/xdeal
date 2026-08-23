/**
 * X Deal – Application JavaScript v2.0
 * =========================================
 * Modules:
 *  Store           – centralised localStorage state manager
 *  Locale          – i18n translations + RTL
 *  Clock           – live status-bar time
 *  Toast           – ephemeral notifications
 *  Counter         – animated number counters
 *  AuthController  – login / register flow
 *  SubController   – subscription + QR validity
 *  AppShell        – shell switcher (auth ↔ main)
 *  NavCtrl         – top-nav + bottom-nav + footer
 *  SubPromoModal   – premium upsell modal
 *  QRModal         – QR code modal with cashier simulation
 *  VendorCtrl      – vendor grid rendering + filtering
 *  ReferralCtrl    – referral code copy + friends list
 *  ProfileCtrl     – profile page population
 *  CheckoutCtrl    – payment + success state
 *  OfferDetailCtrl – offer detail page with coupon usage
 *  SwiperCtrl      – Swiper.js carousel for offers
 *  TickerCtrl      – continuous billboard ticker for categories
 *  App             – bootstrap
 *
 *  All backend integration points marked with: @API_HOOK
 */

'use strict';

/* HTML-escape user/merchant-supplied values before innerHTML interpolation. */
const esc = (v) => (typeof X !== 'undefined' ? X.esc(v) : String(v ?? ''));

/* ============================================================
   CONSTANTS
   ============================================================ */
const SUBSCRIPTION_PRICE = 250;
const SUBSCRIPTION_DAYS = 30;
const REFERRAL_BONUS = 100;
const MILESTONE_COUNT = 5;

/* Revenue model (business plan): three sources
   1) Subscriptions  – EGP 100 / month per customer
   2) Transactions   – EGP 1 per discount transaction
   3) Deal commission– 4% of the full deal amount (الثفقة)
   @API_HOOK – backend computes real ledger entries; rates live in config. */
const TRANSACTION_FEE = 1;
const COMMISSION_RATE = 0.04;

/* localStorage keys */
const LS_USER = 'xdeal_user';
const LS_SUB = 'xdeal_subscription';
const LS_USERS_REG = 'xdeal_users';
const LS_REFERRALS = 'xdeal_referrals';
const LS_LANG = 'xdeal_lang';
const LS_USERS_DATA = 'xdeal_users_data';
const LS_SUBS_DATA = 'xdeal_subs_data';
const LS_VENDORS = 'xdeal_vendors';
const LS_MERCHANT_REQUESTS = 'xdeal_merchant_requests';
const LS_CATEGORIES = 'xdeal_categories';
const LS_DEMO_ROLE = 'xdeal_demo_role';
const LS_CASHIERS = 'xdeal_cashiers';
const LS_TRANSACTIONS = 'xdeal_transactions';
const LS_TEMP_CODES = 'xdeal_temp_codes';
const LS_ACTIVITY_LOG = 'xdeal_activity_log';
const LS_CASHIER_SESSION = 'xdeal_cashier_session';
const LS_USER_SESSION = 'xdeal_user_session';
const LS_CONSENTS = 'xdeal_consents';
const LS_RETENTION = 'xdeal_retention';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24h session expiry

const DESKTOP_BP = 900;

/* ============================================================
   PLACEHOLDER IMAGE PATH
   ============================================================ */
const PLACEHOLDER_IMG = 'assets/images/placeholder-image.png';


/* ============================================================
   STORE – Centralised state + localStorage manager
   ============================================================ */
const Store = {
  _cache: {},

  get(key) {
    if (this._cache[key] !== undefined) return this._cache[key];
    try {
      const val = JSON.parse(localStorage.getItem(key));
      this._cache[key] = val;
      return val;
    } catch { return null; }
  },

  set(key, val) {
    this._cache[key] = val;
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { console.warn('[Store] write failed', e); }

    // Auto-sync user session data to permanent global data map
    if (key === LS_USER && val) {
      const data = this.get(LS_USERS_DATA) || {};
      data[val.email] = val;
      try { localStorage.setItem(LS_USERS_DATA, JSON.stringify(data)); } catch (e) { }
      this._cache[LS_USERS_DATA] = data;
    }

    // Auto-sync subscription data to permanent global data map
    if (key === LS_SUB && val) {
      const user = this.user();
      if (user) {
        const data = this.get(LS_SUBS_DATA) || {};
        data[user.email] = val;
        try { localStorage.setItem(LS_SUBS_DATA, JSON.stringify(data)); } catch (e) { }
        this._cache[LS_SUBS_DATA] = data;
      }
    }
  },

  remove(key) {
    delete this._cache[key];
    localStorage.removeItem(key);
  },

  /** Get current user */
  user() { return this.get(LS_USER); },

  /** Get current subscription */
  sub() { return this.get(LS_SUB); },

  /** Get referral data map */
  referrals() { return this.get(LS_REFERRALS) || {}; },

  /** Get users registry */
  registry() { return this.get(LS_USERS_REG) || {}; },

  /** Get discount history for current user */
  discountHistory() {
    const user = this.user();
    if (!user) return [];
    return user.discountHistory || [];
  },

  /** Set discount history for current user */
  setDiscountHistory(history) {
    const user = this.user();
    if (!user) return;
    user.discountHistory = history;
    this.set(LS_USER, user);
  },

  /** Get referred friends for current user */
  myReferrals() {
    const user = this.user();
    if (!user?.referralCode) return [];
    const refs = this.referrals();
    return refs[user.referralCode] || [];
  },

  /* ── Vendor (Admin) management ───────────────────────────── */

  /** All admin-managed vendors (approved merchant vendors) */
  getVendors() { return this.get(LS_VENDORS) || []; },

  /** Save (create or update) a vendor object. Returns the saved vendor. */
  saveVendor(vendor) {
    if (!vendor) return null;
    const vendors = this.getVendors();
    if (!vendor.id) vendor.id = `mv${Date.now()}`;
    const idx = vendors.findIndex(v => v.id === vendor.id);
    if (idx >= 0) vendors[idx] = { ...vendors[idx], ...vendor };
    else vendors.push(vendor);
    this.set(LS_VENDORS, vendors);
    return vendor;
  },

  deleteVendor(id) {
    const vendors = this.getVendors().filter(v => v.id !== id);
    this.set(LS_VENDORS, vendors);
    const actor = (this.user() || {}).email || 'unknown';
    this.logActivity({ type: 'vendor_delete', message: `Vendor ${id} deleted`, ref: id, actor });
  },

  /** RBAC (M7): change a user's role. Logs an audit entry with actor. */
  setUserRole(email, role) {
    const usersData = this.get(LS_USERS_DATA) || {};
    const u = usersData[email];
    if (!u || !role) return null;
    u.role = role;
    usersData[email] = u;
    this.set(LS_USERS_DATA, usersData);
    const actor = (this.user() || {}).email || 'unknown';
    this.logActivity({
      type: 'role',
      message: `Role of ${email} changed to ${role}`,
      ref: email,
      actor,
    });
    return u;
  },

  /* ── Merchant requests (vendor applications) ─────────────── */

  getMerchantRequests() { return this.get(LS_MERCHANT_REQUESTS) || []; },

  saveMerchantRequest(req) {
    const list = this.getMerchantRequests();
    req.id = req.id || `mr${Date.now()}`;
    req.status = req.status || 'pending';
    req.kycStatus = req.kycStatus || 'pending';
    req.createdAt = req.createdAt || new Date().toISOString();
    list.unshift(req);
    this.set(LS_MERCHANT_REQUESTS, list);
    return req;
  },

  approveMerchantRequest(id, adminNote) {
    const list = this.getMerchantRequests();
    const req = list.find(r => r.id === id);
    if (!req) return null;
    req.status = 'approved';
    req.kycStatus = 'verified';
    req.adminNote = adminNote || '';
    this.set(LS_MERCHANT_REQUESTS, list);
    const actor = (this.user() || {}).email || 'unknown';
    this.logActivity({ type: 'merchant_approve', message: `Merchant application ${id} approved`, ref: id, actor });

    const vd = req.vendorData || {};
    const vendor = this.saveVendor({
      name_en: vd.name_en, name_ar: vd.name_ar,
      category: vd.category, discount: vd.discount, price: vd.price,
      cover: vd.cover, branches: vd.branches || [], terms: vd.terms || '',
      validUntil: vd.validUntil || '', status: 'active', createdBy: req.userId,
      phone: vd.phone || '', socialLink: vd.socialLink || '',
      commercialReg: vd.commercialReg || '', taxId: vd.taxId || '',
      kycStatus: 'verified',
    });

    // Notify the merchant user on their next login
    const usersData = this.get(LS_USERS_DATA) || {};
    const u = usersData[req.userEmail];
    if (u) {
      u.role = 'merchant';
      u.pendingNotification = `Your vendor application for "${Locale.field(vd,'name')}" was approved!`;
      usersData[req.userEmail] = u;
      this.set(LS_USERS_DATA, usersData);

      // Create a cashier account so the merchant can log into the POS
      if (u.passwordHash && u.salt) {
        this.saveCashier({
          name: u.name || req.userName,
          email: u.email,
          salt: u.salt,
          passwordHash: u.passwordHash,
          vendorId: vendor.id,
        });
      } else if (u.password) {
        // Legacy plaintext user – hash the shared password for the cashier
        this.hashRecord(u);
        this.saveCashier({
          name: u.name || req.userName,
          email: u.email,
          salt: u.salt,
          passwordHash: u.passwordHash,
          vendorId: vendor.id,
        });
        usersData[u.email] = u;
        this.set(LS_USERS_DATA, usersData);
      }
    }
    return vendor;
  },

  rejectMerchantRequest(id, reason) {
    const list = this.getMerchantRequests();
    const req = list.find(r => r.id === id);
    if (!req) return null;
    req.status = 'rejected';
    req.adminNote = reason || '';
    this.set(LS_MERCHANT_REQUESTS, list);
    const actor = (this.user() || {}).email || 'unknown';
    this.logActivity({ type: 'merchant_reject', message: `Merchant application ${id} rejected`, ref: id, actor, note: reason || '' });
    return req;
  },

  /**
   * Genesis Admin Init – runs once when localStorage is completely empty.
   * Creates a single default admin account so the system can be bootstrapped.
   * Does nothing if any xdeal data already exists.
   */
  initGenesisAdmin() {
    // Check if any xdeal key already exists in localStorage
    const hasData = Object.keys(localStorage).some(k => k.startsWith('xdeal_'));
    if (hasData) return;

    const admin = {
      id: 'XD-ADMIN-0001',
      name: 'Admin',
      email: 'admin@xdeal.com',
      phone: '',
      role: 'admin',
      createdAt: new Date().toISOString(),
      referralCode: 'XDEAL-ADMIN1',
      discountHistory: [],
      // Demo bootstrap: password '123456' is seeded as a hash, never stored plaintext.
      password: '123456',
    };
    this.hashRecord(admin);

    const usersData = {};
    usersData[admin.email] = admin;
    this.set(LS_USERS_DATA, usersData);

    const reg = {};
    reg[admin.referralCode] = { name: admin.name, email: admin.email, joined: admin.createdAt };
    this.set(LS_USERS_REG, reg);

    console.info('[X Deal] Genesis admin account created. Login: admin@xdeal.com / 123456');
  },

  /**
   * Demo catalog – only seeded when LS_VENDORS is empty, so the sample
   * cashiers (c001/c002 → mv001/mv002) resolve and the home offers render.
   * @returns {Array} the seeded vendor list
   */
  _seedDemoCatalog() {
    const validUntil = new Date(Date.now() + 45 * 24 * 60 * 60 * 1000).toISOString();
    const cover = 'assets/images/placeholder-image.png';
    const vendors = [
      { id: 'mv001', name_en: 'ABC Hammers', name_ar: 'مطعم ABC', category: 'restaurants', discount: 25, price: 250, cover, status: 'active', validUntil, phone: '01000000001', socialLink: '', terms: 'الخصم لا يدمج مع أي عروض أخرى.\nيُعرض رمز QR قبل طلب الفاتورة.', description_en: '', description_ar: '', terms_en: '', branches: [{ name: 'فرع وسط البلد', name_en: '', phone: '01000000001', address: 'وسط البلد، القاهرة', hours: '12 ظهراً – 12 منتصف الليل' }] },
      { id: 'mv002', name_en: 'Cairo Coffee', name_ar: 'كافيه القاهرة', category: 'cafes', discount: 20, price: 120, cover, status: 'active', validUntil, phone: '01000000002', socialLink: '', terms: 'الخصم ساري على المشروبات فقط.', description_en: '', description_ar: '', terms_en: '', branches: [{ name: 'فرع الزمالك', name_en: '', phone: '01000000002', address: 'الزمالك، القاهرة', hours: '8 صباحاً – 1 صباحاً' }] },
      { id: 'mv003', name_en: 'Nile Fashion', name_ar: 'نايل فاشن', category: 'fashion', discount: 30, price: 800, cover, status: 'active', validUntil, phone: '01000000003', socialLink: '', terms: 'الخصم على القطع الموسمية.', description_en: '', description_ar: '', terms_en: '', branches: [{ name: 'فرع مدينة نصر', name_en: '', phone: '01000000003', address: 'مدينة نصر، القاهرة', hours: '10 صباحاً – 11 مساءً' }] },
      { id: 'mv004', name_en: 'Green Market', name_ar: 'جرين ماركت', category: 'supermarkets', discount: 15, price: 500, cover, status: 'active', validUntil, phone: '01000000004', socialLink: '', terms: 'الخصم على إجمالي الفاتورة حتى 1000 ج.م.', description_en: '', description_ar: '', terms_en: '', branches: [{ name: 'فرع المعادي', name_en: '', phone: '01000000004', address: 'المعادي، القاهرة', hours: '24 ساعة' }] },
      { id: 'mv005', name_en: 'Tech Point', name_ar: 'تِك بوينت', category: 'electronics', discount: 18, price: 1500, cover, status: 'active', validUntil, phone: '01000000005', socialLink: '', terms: 'الخصم لا يشمل الأجهزة ذات العروض الترويجية.', description_en: '', description_ar: '', terms_en: '', branches: [{ name: 'فرع الدقي', name_en: '', phone: '01000000005', address: 'الدقي، الجيزة', hours: '10 صباحاً – 10 مساءً' }] },
      { id: 'mv006', name_en: 'Fresh Bites', name_ar: 'فريش بايتس', category: 'restaurants', discount: 20, price: 180, cover, status: 'active', validUntil, phone: '01000000006', socialLink: '', terms: 'الخصم على الوجبات فقط.', description_en: '', description_ar: '', terms_en: '', branches: [{ name: 'فرع الشيخ زايد', name_en: '', phone: '01000000006', address: 'الشيخ زايد، الجيزة', hours: '1 ظهراً – 12 منتصف الليل' }] },
    ];
    this.set(LS_VENDORS, vendors);
    return vendors;
  },

  /** Seed demo data (catalog + genesis admin). No-op when catalog already exists. */
  seedDefaults() {
    if (!this.getVendors().length) this._seedDemoCatalog();
    this.seedCategories();
    this.initGenesisAdmin();
  },

  /* ── Dynamic Categories (admin-managed) ───────────────────
     Categories are no longer hard-coded icons/emojis. The admin can add,
     rename (AR/EN) and assign a custom image to each one. */
  seedCategories() {
    if (this.get(LS_CATEGORIES)) return;
    const defaults = [
      { id: 'supermarkets', name_en: 'Supermarkets', name_ar: 'سوبر ماركت', image: 'assets/images/categories/supermarkets.svg' },
      { id: 'cafes', name_en: 'Cafes', name_ar: 'كافيهات', image: 'assets/images/categories/cafes.svg' },
      { id: 'restaurants', name_en: 'Restaurants', name_ar: 'مطاعم', image: 'assets/images/categories/restaurants.svg' },
      { id: 'services', name_en: 'Services', name_ar: 'خدمات', image: 'assets/images/categories/services.svg' },
      { id: 'fashion', name_en: 'Fashion', name_ar: 'أزياء', image: 'assets/images/categories/fashion.svg' },
      { id: 'electronics', name_en: 'Electronics', name_ar: 'إلكترونيات', image: 'assets/images/categories/electronics.svg' },
      { id: 'health', name_en: 'Health', name_ar: 'صحة وجمال', image: 'assets/images/categories/health.svg' },
      { id: 'sports', name_en: 'Sports', name_ar: 'رياضة', image: 'assets/images/categories/sports.svg' },
      { id: 'travel', name_en: 'Travel', name_ar: 'سفر', image: 'assets/images/categories/travel.svg' },
      { id: 'education', name_en: 'Education', name_ar: 'تعليم', image: 'assets/images/categories/education.svg' },
    ];
    this.set(LS_CATEGORIES, defaults);
  },

  /** @returns {Array} all categories (seeded if absent) */
  getCategories() {
    this.seedCategories();
    return this.get(LS_CATEGORIES) || [];
  },

  /** @returns {Object|null} a single category by id */
  getCategory(id) {
    return this.getCategories().find(c => c.id === id) || null;
  },

  /** Create or update a category (upsert by id) */
  saveCategory(cat) {
    if (!cat || !cat.id) return null;
    const list = this.getCategories();
    const idx = list.findIndex(c => c.id === cat.id);
    if (idx >= 0) list[idx] = { ...list[idx], ...cat };
    else list.push(cat);
    this.set(LS_CATEGORIES, list);
    return cat;
  },

  /** Delete a category by id (blocked if vendors still use it) */
  deleteCategory(id) {
    const used = (this.getVendors() || []).filter(v => v.category === id).length;
    if (used > 0) return { ok: false, used };
    this.set(LS_CATEGORIES, this.getCategories().filter(c => c.id !== id));
    return { ok: true, used: 0 };
  },

  /** Restore default demo data (admin "Reset Demo Data" action)
   * @deprecated – kept for compatibility; does a full localStorage wipe + re-seed
   */
  resetDemoData() {
    [LS_USERS_DATA, LS_SUBS_DATA, LS_USERS_REG, LS_REFERRALS, LS_VENDORS, LS_MERCHANT_REQUESTS].forEach(k => {
      this.remove(k);
    });
    this.seedDefaults();
  },


  /* ── Cashier Management ─────────────────────────────────── */

  /** @returns {Array} all cashier accounts */
  getCashiers() { return this.get(LS_CASHIERS) || []; },

  /** Create or update a cashier account */
  saveCashier(cashier) {
    if (!cashier) return null;
    const list = this.getCashiers();
    if (!cashier.id) cashier.id = `c${Date.now()}`;
    cashier.createdAt = cashier.createdAt || new Date().toISOString();
    const idx = list.findIndex(c => c.id === cashier.id);
    if (idx >= 0) list[idx] = { ...list[idx], ...cashier };
    else list.push(cashier);
    this.set(LS_CASHIERS, list);
    return cashier;
  },

  /** Delete a cashier by id */
  deleteCashier(id) {
    this.set(LS_CASHIERS, this.getCashiers().filter(c => c.id !== id));
  },

  /** Authenticate a cashier; returns the cashier object or null */
  // @API_HOOK – POST /api/cashiers/login
  authenticateCashier(email, password) {
    if (!email || !password) return null;
    return this.getCashiers().find(c => {
      if (c.email?.toLowerCase() !== email.toLowerCase()) return false;
      return X.cred.verify(c, password);
    }) || null;
  },

  /* ── Credentials & sessions (M5) ─────────────────────────── */

  /** Hash a single plaintext-password record (user or cashier) in place. */
  hashRecord(record) {
    return (typeof X !== 'undefined' && X.cred) ? X.cred.migrate(record) : record;
  },

  /**
   * One-time migration: convert any legacy plaintext `password` fields in
   * LS_USERS_DATA and LS_CASHIERS to `salt` + `passwordHash`. Idempotent.
   * @API_HOOK – backend runs on server bootstrap instead.
   */
  migrateCredentials() {
    try {
      if (typeof X === 'undefined' || !X.cred) return;
      let dirty = false;
      const usersData = this.get(LS_USERS_DATA) || {};
      Object.values(usersData).forEach(u => { if (this.hashRecord(u)) dirty = true; });
      if (dirty) this.set(LS_USERS_DATA, usersData);

      const cashiers = this.getCashiers();
      let cdirty = false;
      cashiers.forEach(c => { if (this.hashRecord(c)) cdirty = true; });
      if (cdirty) this.set(LS_CASHIERS, cashiers);
    } catch (e) {
      console.warn('[Store] migrateCredentials failed', e);
    }
  },

  /** Authenticate a customer account by email + password; returns user or null. */
  authenticateUser(email, password) {
    const usersData = this.get(LS_USERS_DATA) || {};
    const u = usersData[email];
    if (!u || !X.cred.verify(u, password)) return null;
    return u;
  },

  /** Create a session token for a user email. Returns the session record. */
  createUserSession(email) {
    const session = {
      token: X.token('XDX-', 16),
      email,
      exp: Date.now() + SESSION_TTL_MS,
    };
    this.set(LS_USER_SESSION, session);
    return session;
  },

  /** @returns {Object|null} the active user session record */
  userSession() { return this.get(LS_USER_SESSION) || null; },

  /**
   * A session is valid when a token exists, it has not expired, its email
   * still maps to a known account, and it belongs to the signed-in user.
   */
  sessionValid() {
    const s = this.userSession();
    const user = this.user();
    if (!s || !user) return false;
    if (!s.token || !s.email) return false;
    if (Date.now() > s.exp) return false;
    if (s.email.toLowerCase() !== (user.email || '').toLowerCase()) return false;
    const usersData = this.get(LS_USERS_DATA) || {};
    return !!usersData[s.email];
  },

  /** Create a session token for a cashier id. Returns the session record. */
  createCashierSession(id) {
    const session = {
      token: X.token('XDX-', 16),
      id,
      exp: Date.now() + SESSION_TTL_MS,
    };
    this.set(LS_CASHIER_SESSION, session);
    return session;
  },

  /* ── Transactions ───────────────────────────────────────── */

  /** @returns {Array} full transaction log (all vendors) */
  getTransactions() { return this.get(LS_TRANSACTIONS) || []; },

  /** @returns {Array} transactions filtered to one vendor */
  getVendorTransactions(vendorId) {
    return this.getTransactions().filter(t => t.vendorId === vendorId);
  },

  /**
   * Append a transaction record.
   * @param {Object} txn  Transaction object (see schema below)
   * txn = { vendorId, vendorName, customerId, customerName, customerEmail,
   *         isGuest, guestName, guestPhone, discountPct, originalPrice,
   *         savedAmount, method, cashierId, cashierName, timestamp }
   */
  // @API_HOOK – POST /api/transactions
  saveTransaction(txn) {
    if (!txn) return null;
    const list = this.getTransactions();
    txn.id = txn.id || `txn_${Date.now()}`;
    txn.timestamp = txn.timestamp || new Date().toISOString();
    // Revenue model: EGP 1 fee per transaction + 4% commission on the full deal value.
    txn.fee = TRANSACTION_FEE;
    txn.commission = Math.round(COMMISSION_RATE * (Number(txn.originalPrice) || 0) * 100) / 100;
    list.unshift(txn);            // newest first
    this.set(LS_TRANSACTIONS, list);
    this.logActivity({
      type: 'transaction',
      message: `Discount applied at ${txn.vendorName} — saved EGP ${txn.savedAmount} (${txn.method})`,
      vendorId: txn.vendorId,
      ref: txn.id,
      actor: (this.user() || {}).email || (txn.cashierName || 'cashier'),
    });
    return txn;
  },

  /**
   * Get top 3 popular vendors based on transactions in the last 7 days.
   */
  getPopularVendorsThisWeek() {
    const transactions = this.getTransactions();
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    
    // Filter transactions from last 7 days
    const recentTxns = transactions.filter(t => new Date(t.timestamp).getTime() >= sevenDaysAgo);
    
    // Group and count by vendorId
    const counts = {};
    recentTxns.forEach(t => {
      if (t.vendorId) {
        counts[t.vendorId] = (counts[t.vendorId] || 0) + 1;
      }
    });
    
    // Sort descending by count
    const sortedVendorIds = Object.keys(counts).sort((a, b) => counts[b] - counts[a]).slice(0, 3);
    
    // Retrieve full vendor objects
    const allVendors = this.getVendors();
    const popularVendors = [];
    sortedVendorIds.forEach(id => {
      const vendor = allVendors.find(v => v.id === id);
      if (vendor) {
        popularVendors.push({ ...vendor, transactionCount: counts[id] });
      }
    });
    
    return popularVendors;
  },

  /* ── Revenue (business plan) ──────────────────────────────── */

  /** @returns {number} count of currently active subscriptions */
  activeSubscriptionCount() {
    const subsData = this.get(LS_SUBS_DATA) || {};
    return Object.values(subsData).filter(s => s.status === 'active' || (s.endDate && new Date(s.endDate) > new Date()) || (s.expiryDate && new Date(s.expiryDate) > new Date())).length;
  },

  /**
   * Revenue breakdown over a period, from the live ledger (transactions + subs).
   * @param {number} [periodDays]  days to include; omit/0 for all time
   * @returns {{subscriptions:number, transactions:number, commissions:number, total:number, count:number}}
   *  subscriptions = active subs × SUBSCRIPTION_PRICE (monthly est.)
   *  transactions  = txns in period × TRANSACTION_FEE (EGP 1 / operation)
   *  commissions   = Σ COMMISSION_RATE × originalPrice (4% of the full deal)
   * @API_HOOK – backend computes from the real ledger with date filtering.
   */
  revenueBreakdown(periodDays) {
    const cutoff = periodDays ? Date.now() - periodDays * 24 * 60 * 60 * 1000 : 0;
    return this.revenueBreakdownRange(cutoff, Date.now());
  },

  /**
   * Revenue breakdown over an explicit [from, to] range (ms timestamps).
   * Same three sources as revenueBreakdown but honors a custom period.
   * @API_HOOK – backend computes from the real ledger with date filtering.
   */
  revenueBreakdownRange(fromMs, toMs) {
    fromMs = fromMs || 0;
    toMs = toMs || Date.now();
    const txns = this.getTransactions().filter(t => {
      const ts = new Date(t.timestamp).getTime();
      return ts >= fromMs && ts <= toMs;
    });
    const transactions = txns.length * TRANSACTION_FEE;
    const commissions = Math.round(txns.reduce((s, t) => s + (COMMISSION_RATE * (Number(t.originalPrice) || 0)), 0) * 100) / 100;
    const subscriptions = this.activeSubscriptionCount() * SUBSCRIPTION_PRICE;
    return {
      subscriptions,
      transactions,
      commissions,
      count: txns.length,
      total: Math.round((subscriptions + transactions + commissions) * 100) / 100,
    };
  },

  /* ── Temporary Codes (QR + Manual) ─────────────────────── */

  /** @returns {Array} all temp codes */
  getTempCodes() { return this.get(LS_TEMP_CODES) || []; },

  /**
   * Generate a short-lived code.
   * @param {string} vendorId
   * @param {'qr'|'manual'} type   qr = 2 min, manual = 5 min
   * @returns {Object} the new code record
   */
  // @API_HOOK – POST /api/codes/generate
  generateTempCode(vendorId, type = 'manual') {
    if (!vendorId) return null;
    const ttlMs = type === 'qr' ? 2 * 60 * 1000 : 5 * 60 * 1000;
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
    // Format as XX-XXXX
    code = code.slice(0, 2) + '-' + code.slice(2);
    const record = {
      code, vendorId, type,
      expiresAt: new Date(Date.now() + ttlMs).toISOString(),
      used: false,
      createdAt: new Date().toISOString(),
    };
    const list = this.getTempCodes();
    // Prune stale codes
    const now = Date.now();
    const fresh = list.filter(c => new Date(c.expiresAt).getTime() > now);
    fresh.push(record);
    this.set(LS_TEMP_CODES, fresh);
    return record;
  },

  /**
   * Validate a temp code.
   * @param {string} code
   * @returns {Object|null}  The code record, or null if invalid/expired/used
   */
  // @API_HOOK – POST /api/codes/validate
  validateTempCode(code) {
    if (!code) return null;
    const norm = code.toUpperCase().replace(/[^A-Z0-9\-]/g, '');
    if (!norm) return null;
    const record = this.getTempCodes().find(c => c && c.code === norm);
    if (!record) return null;
    if (record.used) return null;
    if (!record.expiresAt) return null;
    if (new Date(record.expiresAt).getTime() < Date.now()) return null;
    return record;
  },

  /** Mark a temp code as consumed */
  // @API_HOOK – POST /api/codes/consume
  consumeTempCode(code) {
    if (!code) return null;
    const norm = code.toUpperCase().replace(/[^A-Z0-9\-]/g, '');
    if (!norm) return null;
    const list = this.getTempCodes();
    const rec = list.find(c => c && c.code === norm);
    if (rec) { rec.used = true; this.set(LS_TEMP_CODES, list); }
  },

  /* ── Activity Log ───────────────────────────────────────── */

  /** @returns {Array} activity log entries, newest first */
  getActivityLog() { return this.get(LS_ACTIVITY_LOG) || []; },

  /** Append an entry to the activity log */
  logActivity(entry) {
    const list = this.getActivityLog();
    list.unshift({
      id: `al${Date.now()}`,
      timestamp: new Date().toISOString(),
      ...entry,
    });
    // Cap at 500 entries
    this.set(LS_ACTIVITY_LOG, list.slice(0, 500));
  },

  /* ── Compliance (M8): consent records + data retention ────── */

  /** @returns {Array} consent records, newest first */
  getConsents() { return this.get(LS_CONSENTS) || []; },

  /**
   * Record explicit user consent (GDPR-style). Audit-logged.
   * @param {Object} c { email, name, type, version, lang }
   * @API_HOOK – backend persists consent with user + timestamp + policy version.
   */
  addConsent(c) {
    if (!c || !c.email) return null;
    const record = {
      id: `cns${Date.now()}`,
      email: c.email,
      name: c.name || '',
      type: c.type || 'terms_privacy',
      version: c.version || '1.0',
      lang: c.lang || 'ar',
      timestamp: new Date().toISOString(),
    };
    const list = this.getConsents();
    list.unshift(record);
    this.set(LS_CONSENTS, list.slice(0, 2000));
    this.logActivity({
      type: 'consent',
      message: `Consent recorded for ${record.email} (${record.type} v${record.version})`,
      ref: record.id,
      actor: record.email,
    });
    return record;
  },

  /** @returns {Object|null} last retention run summary */
  getRetention() { return this.get(LS_RETENTION) || null; },

  /**
   * Data retention policy (M8). Prunes records past their retention window:
   *  - temp codes        → 24h
   *  - activity log      → 365 days (capped at 500)
   *  - debug log sink    → 30 days
   *  - transactions/orders/subscriptions kept (financial retention 5y, legal hold)
   * Records a summary + audit entry. Returns the removed counts.
   * @API_HOOK – backend runs a scheduled cron job (nightly UTC) instead.
   */
  applyRetentionPolicy() {
    const now = Date.now();
    const DAY = 24 * 60 * 60 * 1000;
    const removed = { tempCodes: 0, activity: 0, logs: 0 };

    const codes = this.get(LS_TEMP_CODES) || [];
    const keptCodes = codes.filter(c => c && c.createdAt && (now - new Date(c.createdAt).getTime()) < DAY);
    removed.tempCodes = codes.length - keptCodes.length;
    if (removed.tempCodes) this.set(LS_TEMP_CODES, keptCodes);

    const log = this.getActivityLog();
    const keptLog = log.filter(e => e && e.timestamp && (now - new Date(e.timestamp).getTime()) < 365 * DAY);
    removed.activity = log.length - keptLog.length;
    if (removed.activity) this.set(LS_ACTIVITY_LOG, keptLog);

    try {
      const logs = JSON.parse(localStorage.getItem('xdeal_logs') || '[]');
      if (Array.isArray(logs)) {
        const kept = logs.filter(l => l && l.ts && (now - l.ts) < 30 * DAY);
        removed.logs = logs.length - kept.length;
        if (removed.logs) localStorage.setItem('xdeal_logs', JSON.stringify(kept));
      }
    } catch (_) {}

    const summary = { lastRun: new Date().toISOString(), removed };
    this.set(LS_RETENTION, summary);
    this.logActivity({
      type: 'retention',
      message: `Retention run — removed ${removed.tempCodes} temp codes, ${removed.activity} log entries, ${removed.logs} debug logs`,
      ref: summary.lastRun,
      actor: 'system',
    });
    return summary;
  },

  /* ── Cashier Offers (per-cashier, not per-vendor) ──────────── */

  /** @returns {Array} offers for a specific cashier */
  getCashierOffers(cashierId) {
    const all = this.get('xdeal_cashier_offers') || {};
    return all[cashierId] || [];
  },

  /** Save a single offer (add/update) for a cashier */
  saveCashierOffer(cashierId, offer) {
    if (!offer) return null;
    const all = this.get('xdeal_cashier_offers') || {};
    if (!all[cashierId]) all[cashierId] = [];
    const idx = all[cashierId].findIndex(o => o && o.id === offer.id);
    if (idx >= 0) all[cashierId][idx] = offer;
    else all[cashierId].push(offer);
    this.set('xdeal_cashier_offers', all);
  },

  /** Delete an offer for a cashier */
  deleteCashierOffer(cashierId, offerId) {
    const all = this.get('xdeal_cashier_offers') || {};
    if (!all[cashierId]) return;
    all[cashierId] = all[cashierId].filter(o => o.id !== offerId);
    this.set('xdeal_cashier_offers', all);
  },

  /** Get all offers across all cashiers (for admin & customer offers) */
  getAllOffers() {
    const all = this.get('xdeal_cashier_offers') || {};
    const result = [];
    const cashiers = this.getCashiers();
    const vendors = this.getVendors();
    for (const cashierId in all) {
      const c = cashiers.find(x => x.id === cashierId);
      const vendorId = c ? c.vendorId : null;
      const v = vendorId ? vendors.find(x => x.id === vendorId) : null;
      all[cashierId].forEach(o => {
        if (!o) return;
        result.push({
          ...o,
          cashierId,
          cashierName: c ? c.name : cashierId,
          vendorId: o.vendorId || vendorId,
          vendor: v ? { id: v.id, name: v.name, name_en: v.name_en, name_ar: v.name_ar, cover: v.cover, category: v.category, branches: v.branches } : null
        });
      });
    }
    return result.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  },

  /** Get a single offer by ID across all cashiers */
  getOfferById(offerId) {
    if (!offerId) return null;
    return this.getAllOffers().find(o => o.id === offerId) || null;
  },

  /** Admin: approve an offer for customer publication. Logs audit. */
  approveOffer(offerId) {
    if (!offerId) return null;
    const all = this.get('xdeal_cashier_offers') || {};
    let updated = null;
    for (const cashierId in all) {
      const idx = all[cashierId].findIndex(o => o && o.id === offerId);
      if (idx >= 0) { all[cashierId][idx].adminStatus = 'approved'; updated = all[cashierId][idx]; }
    }
    this.set('xdeal_cashier_offers', all);
    const actor = (this.user() || {}).email || 'unknown';
    this.logActivity({ type: 'offer_approve', message: `Offer ${offerId} approved`, ref: offerId, actor });
    return updated;
  },

  /** Admin: reject an offer. Logs audit. */
  rejectOffer(offerId) {
    if (!offerId) return null;
    const all = this.get('xdeal_cashier_offers') || {};
    let updated = null;
    for (const cashierId in all) {
      const idx = all[cashierId].findIndex(o => o && o.id === offerId);
      if (idx >= 0) { all[cashierId][idx].adminStatus = 'rejected'; updated = all[cashierId][idx]; }
    }
    this.set('xdeal_cashier_offers', all);
    const actor = (this.user() || {}).email || 'unknown';
    this.logActivity({ type: 'offer_reject', message: `Offer ${offerId} rejected`, ref: offerId, actor });
    return updated;
  },

  /** Get active offers for customer browsing (only active + not expired) */
  getCustomerOffers() {
    const now = new Date();
    return this.getAllOffers().filter(o => {
      if (o.status && o.status !== 'active') return false;
      if (o.endDate && new Date(o.endDate) < now) return false;
      return true;
    });
  },

  /** Get active, non-expired offers for a specific vendor (cashier-created offers). */
  getOffersForVendor(vendorId) {
    if (!vendorId) return [];
    const now = new Date();
    return this.getAllOffers().filter(o => {
      const vid = o.vendorId || (o.vendor && o.vendor.id);
      if (vid !== vendorId) return false;
      if (o.status && o.status !== 'active') return false;
      if (o.endDate && new Date(o.endDate) < now) return false;
      return true;
    });
  },

  /* ── Legacy Vendor Offers (customer-facing, kept for compatibility) ── */

  /** @returns {Array} special offers for a vendor */
  getVendorOffers(vendorId) {
    const all = this.get('xdeal_vendor_offers') || {};
    return all[vendorId] || [];
  },

  /** Save a single offer (add/update) for a vendor */
  saveVendorOffer(vendorId, offer) {
    const all = this.get('xdeal_vendor_offers') || {};
    if (!all[vendorId]) all[vendorId] = [];
    const idx = all[vendorId].findIndex(o => o.id === offer.id);
    if (idx >= 0) all[vendorId][idx] = offer;
    else all[vendorId].push(offer);
    this.set('xdeal_vendor_offers', all);
  },

  /** Delete an offer for a vendor */
  deleteVendorOffer(vendorId, offerId) {
    const all = this.get('xdeal_vendor_offers') || {};
    if (!all[vendorId]) return;
    all[vendorId] = all[vendorId].filter(o => o.id !== offerId);
    this.set('xdeal_vendor_offers', all);
  },

  /* ── Favorites (per-user) ──────────────────────────────── */

  _favKey() {
    const u = this.user();
    return u && u.email ? 'xdeal_fav_' + u.email : 'xdeal_fav_default';
  },

  favorites() {
    return this.get(this._favKey()) || [];
  },

  toggleFavorite(vendorId) {
    let list = this.favorites();
    const idx = list.indexOf(vendorId);
    if (idx >= 0) { list.splice(idx, 1); this.set(this._favKey(), list); return false; }
    else { list.push(vendorId); this.set(this._favKey(), list); return true; }
  },

  isFavorite(vendorId) {
    return this.favorites().includes(vendorId);
  },

  /* ── Notifications ─────────────────────────────────────── */

  notifs() {
    return this.get('xdeal_notifs') || [];
  },

  saveNotifs(list) {
    this.set('xdeal_notifs', list);
  },

  unreadNotifCount() {
    return this.notifs().filter(n => !n.read).length;
  },

  markNotifRead(id) {
    const list = this.notifs();
    const n = list.find(x => x.id === id);
    if (n) { n.read = true; this.saveNotifs(list); }
  },

  clearNotifs() {
    this.saveNotifs([]);
  },

  /** Stub – demo notifications removed in production build */
  seedDemoNotifs() { /* no-op */ },
};


/* ============================================================
   LOCALE – i18n translations
   ============================================================ */
const Locale = {
  _lang: 'en',

  _strings: {
    ar: {
      'Home': 'الرئيسية', 'Offers': 'العروض', 'My Orders': 'طلباتي', 'Referral': 'الدعوة', 'Profile': 'الملف',
      'Notifications': 'الإشعارات', 'My QR': 'الكود', 'Continue browsing': 'تصفح بدون تسجيل',
      'Total Saved': 'إجمالي التوفير', 'This Month': 'هذا الشهر', 'Referrals': 'الدعوات', 'Earned': 'المكسب',
      'Top Offers': 'أفضل العروض', 'See All': 'عرض الكل', 'Categories': 'التصنيفات',
      'Popular This Week': 'الأكثر رواجاً', 'Manage': 'إدارة', 'Recent Activity': 'آخر النشاطات',
      'Search vendors...': 'ابحث...', 'All': 'الكل', 'Supermarkets': 'سوبر ماركت',
      'Cafes': 'كافيهات', 'Restaurants': 'مطاعم', 'Services': 'خدمات', 'Fashion': 'أزياء',
      'Electronics': 'إلكترونيات', 'Health': 'صحة وجمال', 'Sports': 'رياضة', 'Travel': 'سفر', 'Education': 'تعليم',
      'No vendors found': 'لا يوجد بائعين', 'Try a different category or search term.': 'جرب تصنيف أو كلمة بحث مختلفة.',
      'OFF': 'خصم',
      'Referral Program': 'برنامج الدعوة', 'How It Works': 'كيف يعمل', 'Share Your Code': 'شارك كودك',
      'Friend Subscribes': 'صديق يشترك', 'You Both Earn': 'كلاكما يربح', 'Referred Friends': 'الأصدقاء المدعوين',
      'Total Earnings': 'إجمالي الأرباح', 'Pending': 'معلق', 'Friends Referred': 'عدد المدعوين',
      'Copy': 'نسخ', 'Copied': 'تم النسخ', 'Referral code copied!': 'تم نسخ كود الدعوة!', 'Link copied!': 'تم نسخ الرابط!',
      'Settings': 'الإعدادات', 'Payment Methods': 'طرق الدفع', 'Help & Support': 'المساعدة', 'Privacy Policy': 'الخصوصية',
      'Terms of Service': 'شروط الاستخدام', 'Refund Policy': 'سياسة الاسترداد',
      'Language': 'اللغة', 'English': 'English', 'Arabic': 'العربية',
      'Account Details': 'بيانات الحساب', 'Edit': 'تعديل', 'Save': 'حفظ', 'Cancel': 'إلغاء',
      'Member since': 'عضو منذ', 'Member ID': 'رقم العضوية', 'Subscription': 'الاشتراك',
      'Premium Member': 'عضو مميز', 'No Active Plan': 'لا يوجد خطة', 'Active': 'نشط', 'Inactive': 'غير نشط',
      'Log Out': 'تسجيل الخروج',
      'Sign In': 'تسجيل الدخول', 'Create Account': 'إنشاء حساب',
      'Full Name': 'الاسم بالكامل', 'Email Address': 'البريد الإلكتروني',
      'Phone Number': 'رقم الهاتف', 'Password': 'كلمة المرور', 'Confirm': 'تأكيد', 'Remember me': 'تذكرني',
      "Forgot password?": 'نسيت كلمة المرور؟', "Don't have an account?": 'ليس لديك حساب؟',
      'Already have an account?': 'لديك حساب؟', 'Welcome back': 'مرحباً بعودتك',
      'Save More.Every Day.': 'وفر أكثر. كل يوم.', 'Subscribe Now': 'اشترك الآن',
      'Unlock Your Discounts': 'افتح خصوماتك', 'EGP': 'ج.م', '/ month': 'شهرياً',
      'No hidden fees · Cancel anytime': 'بدون رسوم خفية · ألغِ في أي وقت',
      'Present to cashier': 'اعرض للصراف', 'Your Discount QR': 'كود الخصم', 'Done': 'تم',
      'Subscription Expired': 'انتهى الاشتراك', 'Renew Subscription': 'تجديد الاشتراك',
      'Opening vendor offer...': 'جاري فتح العرض...', 'Account created! Welcome to X Deal.': 'تم إنشاء الحساب!',
      'No new notifications': 'لا توجد إشعارات جديدة', 'You have been logged out.': 'تم تسجيل الخروج.',
      'Notifications enabled': 'الإشعارات مفعلة', 'Notifications disabled': 'الإشعارات معطلة',
      "Up to 40% OFF at all partner vendors": 'خصم حتى 40٪ لدى جميع الشركاء',
      "Instant QR discount card — show & save instantly": 'بطاقة خصم فورية',
      "Earn EGP 100 for every friend you refer": 'اكسب 100 ج.م لكل صديق',
      "Full 30-day access from your subscription date": 'وصول كامل لمدة 30 يوم',
      'Good morning,': 'صباح الخير،', 'Good afternoon,': 'مساء الخير،', 'Good evening,': 'مساء الخير،',
      'Use Discount': 'استخدام الخصم', 'Back': 'رجوع', 'Description': 'الوصف', 'Terms': 'الشروط',
      'Valid Until': 'صالح حتى', 'All rights reserved.': 'جميع الحقوق محفوظة.',
      'Earn EGP 100': 'اكسب 100 ج.م', 'for every friend who subscribes': 'لكل صديق يشترك',
      'Slide to view referral': 'اسحب لعرض الدعوة',
      'Subscribe to access exclusive member-only deals at 500+ vendors across Egypt.':
        'اشترك للوصول لعروض حصرية لدى أكثر من 500 تاجر في مصر.',
      'Valid until –': 'صالح حتى –', 'Your savings companion': 'رفيق توفيرك',
      'Become a Vendor': 'كن تاجراً', 'Join as Merchant': 'انضم كتاجر',
      'Store Name (English)': 'اسم المتجر (إنجليزي)', 'Store Name (Arabic)': 'اسم المتجر (عربي)',
      'Category': 'التصنيف', 'Description (English)': 'الوصف (إنجليزي)', 'Description (Arabic)': 'الوصف (عربي)',
      'Cover Image URL': 'رابط صورة الغلاف', 'Discount %': 'نسبة الخصم %', 'Original Price (EGP)': 'السعر الأصلي (ج.م)',
      'Branches': 'الفروع', '+ Add Branch': '+ إضافة فرع', 'Terms & Conditions': 'الشروط والأحكام',
      'Submit Application': 'إرسال الطلب', 'Your application will be reviewed by our team.': 'سيتم مراجعة طلبك من فريقنا.',
      'Application submitted! Our team will review it shortly.': 'تم إرسال الطلب! سيقوم فريقنا بمراجعته قريباً.',
      'My Orders': 'طلباتي', 'Track your discount history': 'تتبع سجل الخصومات',
      'No orders yet': 'لا توجد طلبات بعد', 'You haven\'t made any purchases. Start saving with our exclusive offers!': 'لم تقم بأي مشتريات بعد. ابدأ التوفير مع عروضنا الحصرية!',
      'Browse Offers': 'تصفح العروض', 'Total Orders': 'إجمالي الطلبات', 'Recent Orders': 'الطلبات الأخيرة',
    }
  },

  init() {
    this._lang = localStorage.getItem(LS_LANG) || 'en';
    this._applyDir();
  },

  lang() { return this._lang; },

  get(key) {
    if (key == null) return key;
    const l = this._lang;
    let v;
    if (typeof LOCALES !== 'undefined' && LOCALES[l] && LOCALES[l][key] != null) v = LOCALES[l][key];
    else if (typeof LOCALES !== 'undefined' && LOCALES.en && LOCALES.en[key] != null) v = LOCALES.en[key];
    else if (this._strings && this._strings[l] && this._strings[l][key] != null) v = this._strings[l][key];
    else if (this._strings && this._strings.en && this._strings.en[key] != null) v = this._strings.en[key];
    if (v == null) {
      if (!this._missing) this._missing = {};
      if (!this._missing[key + '|' + l]) {
        this._missing[key + '|' + l] = true;
        if (typeof X !== 'undefined') X.log('i18n', 'missing key [' + l + ']: ' + key);
        else if (typeof console !== 'undefined') console.warn('[i18n] missing key [' + l + ']: ' + key);
      }
      return key;
    }
    return v;
  },

  /* Resolve a bilingual dynamic field: active locale <- EN <- AR <- raw. */
  field(obj, base) {
    if (!obj) return '';
    const l = this._lang;
    return obj[base + '_' + l] || obj[base + '_en'] || obj[base + '_ar'] || obj[base] || '';
  },

  /* Intl formatting — Latin numerals (nu:'latn'), Gregorian, EGP. */
  _loc() { return this._lang === 'ar' ? 'ar-EG' : 'en-EG'; },
  formatCurrency(n) {
    try { return new Intl.NumberFormat(this._loc(), { style: 'currency', currency: 'EGP', minimumFractionDigits: 0, maximumFractionDigits: 2, numberingSystem: 'latn' }).format(Number(n) || 0); }
    catch (e) { return 'EGP ' + (Number(n) || 0); }
  },
  formatNumber(n) {
    try { return new Intl.NumberFormat(this._loc(), { numberingSystem: 'latn' }).format(Number(n) || 0); }
    catch (e) { return '' + (Number(n) || 0); }
  },
  formatDate(d) {
    try { const dt = (d instanceof Date) ? d : new Date(d); return new Intl.DateTimeFormat(this._loc(), { day: '2-digit', month: 'short', year: 'numeric', numberingSystem: 'latn' }).format(dt); }
    catch (e) { return '' + d; }
  },
  /* Lightweight Arabic-aware plural: one / two / many (no diacritics). */
  plural(n, forms) {
    n = Number(n) || 0;
    if (n === 1) return forms.one;
    if (n === 2) return forms.two;
    return forms.many;
  },
  /* Simple {var} interpolation (no ICU). */
  tpl(str, vars) {
    return String(str == null ? '' : str).replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] != null) ? vars[k] : m);
  },
  /* Auto-translate user content (e.g. cashier store description) via free no-key
     API; offline/failure falls back to copying the source text to the target. */
  autoTranslate(text, from, to, cb) {
    if (!text || !cb) return cb && cb(text);
    const url = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(text) + '&langpair=' + from + '%7C' + to;
    try {
      fetch(url).then(r => r.json()).then(j => {
        const t = j && j.responseData && j.responseData.translatedText;
        cb(t && t !== text ? t : text);
      }).catch(() => cb(text));
    } catch (e) { cb(text); }
  },

  setLang(lang) {
    if (lang !== 'ar' && lang !== 'en') return;
    this._lang = lang;
    localStorage.setItem(LS_LANG, lang);
    this._applyDir();
    location.reload();
  },

  current() { return this._lang; },
  isAr() { return this._lang === 'ar'; },

  _applyDir() {
    const dir = this._lang === 'ar' ? 'rtl' : 'ltr';
    const lang = this._lang;
    document.documentElement.dir = dir;
    document.documentElement.lang = lang;
  },

  translatePage() {
    if (this._lang === 'en') return;
    document.querySelectorAll('[data-i18n]').forEach(el => {
      const key = el.dataset.i18n;
      const text = this.get(key);
      if (text === key) return;
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
        el.placeholder = text;
      } else {
        el.innerHTML = text;
      }
    });
  },
};


/* ============================================================
   CLOCK – live status-bar time
   ============================================================ */
const Clock = {
  el: null,
  init() {
    this.el = document.getElementById('statusTime');
    this.update();
    setInterval(() => this.update(), 30_000);
  },
  update() {
    if (!this.el) return;
    const now = new Date();
    this.el.textContent =
      `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  },
};


/* ============================================================
   TOAST – ephemeral notification
   ============================================================ */
const Toast = {
  _timer: null,
  show(msg, duration = 2800, type = 'success') {
    const el = document.getElementById('toast');
    const msg_el = document.getElementById('toastMessage');
    const icon_el = el?.querySelector('.toast-icon');
    if (!el || !msg_el) return;
    msg_el.textContent = msg;
    if (icon_el) {
      icon_el.className = type === 'error'
        ? 'fa-solid fa-circle-xmark toast-icon'
        : 'fa-solid fa-circle-check toast-icon';
      icon_el.style.color = type === 'error' ? 'var(--color-danger)' : 'var(--color-accent)';
    }
    el.classList.add('show');
    clearTimeout(this._timer);
    this._timer = setTimeout(() => el.classList.remove('show'), duration);
  },
};


/* ============================================================
   DATE UTILITIES
   ============================================================ */
const DateUtil = {
  format(d) {
    const date = (d instanceof Date) ? d : new Date(d);
    return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  },
  daysLeft(endDate) {
    const end = (endDate instanceof Date) ? endDate : new Date(endDate);
    const diff = end.getTime() - Date.now();
    return Math.ceil(diff / 86_400_000);
  },
  addDays(from, days) {
    const d = new Date(from);
    d.setDate(d.getDate() + days);
    return d;
  },
};


/* ============================================================
   COUNTER – animated number count-up
   ============================================================ */
const Counter = {
  /** Animate number in an element from 0 to target */
  animate(el, target, duration = 1000, prefix = '', suffix = '') {
    if (!el) return;
    const startTime = performance.now();
    const isFloat = String(target).includes('.');

    const tick = (now) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3); // ease-out cubic
      const current = target * eased;
      el.textContent = prefix + (isFloat ? current.toFixed(2) : Math.floor(current)) + suffix;
      if (progress < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  },

  /** Observe element and trigger animation when in view */
  observe(el, target, prefix = '', suffix = '') {
    if (!el) return;
    const obs = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          this.animate(el, target, 1200, prefix, suffix);
          obs.unobserve(el);
        }
      });
    }, { threshold: 0.3 });
    obs.observe(el);
  },
};


/* ============================================================
   AUTH CONTROLLER
   ============================================================ */
const AuthController = {
  _views: ['view-login', 'view-register'],

  init() {
    this._bindLoginForm();
    this._bindRegisterForm();
    this._bindSwitchLinks();
    this._bindPasswordToggles();
    this._bindCardNumberFormat();
    this._bindCardExpiryFormat();
  },

  showView(id) {
    this._views.forEach(v => {
      const el = document.getElementById(v);
      if (el) el.classList.remove('active');
    });
    const target = document.getElementById(id);
    if (target) target.classList.add('active');
  },

  _bindSwitchLinks() {
    document.getElementById('goToRegister')?.addEventListener('click', () => {
      window.location.href = 'register.html';
    });
    document.getElementById('goToLogin')?.addEventListener('click', () => {
      window.location.href = 'login.html';
    });
    document.getElementById('registerBackBtn')?.addEventListener('click', () => {
      window.location.href = 'login.html';
    });
  },

  _bindPasswordToggles() {
    document.querySelectorAll('.input-toggle-pass').forEach(btn => {
      btn.addEventListener('click', () => {
        const input = document.getElementById(btn.dataset.target);
        if (!input) return;
        const isPass = input.type === 'password';
        input.type = isPass ? 'text' : 'password';
        btn.querySelector('i').className = isPass ? 'fa-regular fa-eye-slash' : 'fa-regular fa-eye';
      });
    });
  },

  /* ── Login Form ── */
  _bindLoginForm() {
    const form = document.getElementById('loginForm');
    if (!form) return;
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (!this._validateLogin()) return;
      await this._simulateLogin();
    });
  },

  _validateLogin() {
    const email = document.getElementById('loginEmail');
    const pass = document.getElementById('loginPassword');
    let valid = true;
    this._clearError('loginEmailErr', 'loginEmailGroup');
    this._clearError('loginPassErr', 'loginPassGroup');

    if (!email?.value.trim() || !/\S+@\S+\.\S+/.test(email.value)) {
      this._showError(
        'loginEmailErr',
        'loginEmailGroup',
        email,
        'من فضلك أدخل بريداً إلكترونياً صحيحاً (مثال: name@domain.com)'
      );
      valid = false;
    }
    if ((pass?.value.length ?? 0) < 6) {
      this._showError(
        'loginPassErr',
        'loginPassGroup',
        pass,
        'كلمة المرور يجب أن تكون 6 أحرف على الأقل.'
      );
      valid = false;
    }
    return valid;
  },

  async _simulateLogin() {
    const btn = document.getElementById('loginSubmitBtn');
    const email = document.getElementById('loginEmail').value.trim();
    const pass = document.getElementById('loginPassword').value;
    this._setLoading(btn, true);
    // @API_HOOK - POST /api/auth/login
    await this._delay(1200);
    this._setLoading(btn, false);

    const existingUser = Store.authenticateUser(email, pass);

    if (!existingUser) {
      this._showError(
        'loginEmailErr',
        'loginEmailGroup',
        document.getElementById('loginEmail'),
        'البريد الإلكتروني أو كلمة المرور غير صحيحة.'
      );
      return;
    }

    // Restore full user session from database
    Store.set(LS_USER, existingUser);
    Store.createUserSession(existingUser.email);

    // Restore subscription if exists
    const subsData = Store.get(LS_SUBS_DATA) || {};
    if (subsData[email]) {
      Store.set(LS_SUB, subsData[email]);
    } else {
      Store.remove(LS_SUB);
    }

    window.location.href = 'index.html';
  },

  /* ── Register Form ── */
  _bindRegisterForm() {
    const form = document.getElementById('registerForm');
    if (!form) return;
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (!this._validateRegister()) return;
      await this._simulateRegister();
    });
  },

  _validateRegister() {
    let valid = true;
    const fields = [
      {
        id: 'regName',
        errId: 'regNameErr',
        grpId: 'regNameGroup',
        msg: 'الرجاء إدخال الاسم الكامل (حرفين على الأقل).',
        test: v => v.trim().length >= 2,
      },
      {
        id: 'regEmail',
        errId: 'regEmailErr',
        grpId: 'regEmailGroup',
        msg: 'الرجاء إدخال بريد إلكتروني صحيح (مثال: name@domain.com).',
        test: v => /\S+@\S+\.\S+/.test(v),
      },
      {
        id: 'regPhone',
        errId: 'regPhoneErr',
        grpId: 'regPhoneGroup',
        msg: 'الرجاء إدخال رقم هاتف صحيح مكون من 11 رقم ويبدأ بـ 0.',
        test: v => /^0[1-9]\d{9}$/.test(v.replace(/\s/g, '')),
      },
      {
        id: 'regPassword',
        errId: 'regPassErr',
        grpId: 'regPassGroup',
        msg: 'كلمة المرور يجب أن تحتوي على 6 أحرف على الأقل.',
        test: v => v.length >= 6,
      },
    ];

    fields.forEach(f => {
      const el = document.getElementById(f.id);
      this._clearError(f.errId, f.grpId);
      if (!el || !f.test(el.value)) {
        this._showError(f.errId, f.grpId, el, f.msg);
        valid = false;
      }
    });

    // Confirm password
    const pass = document.getElementById('regPassword');
    const confirm = document.getElementById('regConfirm');
    this._clearError('regConfirmErr', 'regConfirmGroup');
    if (confirm && pass && confirm.value !== pass.value) {
      this._showError('regConfirmErr', 'regConfirmGroup', confirm, 'كلمة المرور غير متطابقة.');
      valid = false;
    }

    // Legal consent (M8): must accept Terms + Privacy.
    const consent = document.getElementById('regConsent');
    this._clearError('regConsentErr', 'regConsentGroup');
    if (consent && !consent.checked) {
      const errEl = document.getElementById('regConsentErr');
      if (errEl) errEl.textContent = 'يجب الموافقة على شروط الاستخدام وسياسة الخصوصية.';
      valid = false;
    }

    // Referral code validation
    const refEl = document.getElementById('regReferral');
    this._clearError('regReferralErr', 'regReferralGroup');
    if (refEl?.value.trim()) {
      const code = refEl.value.trim().toUpperCase();
      const users = Store.registry();
      if (!users[code]) {
        this._showError('regReferralErr', 'regReferralGroup', refEl, 'كود الإحالة غير صحيح. حاول مرة أخرى.');
        valid = false;
      }
    }
    return valid;
  },

  async _simulateRegister() {
    const btn = document.getElementById('registerSubmitBtn');
    this._setLoading(btn, true);
    // @API_HOOK – POST /api/auth/register
    await this._delay(1400);
    this._setLoading(btn, false);

    const name = document.getElementById('regName').value.trim();
    const email = document.getElementById('regEmail').value.trim();
    const phone = document.getElementById('regPhone').value.trim();
    const pass = document.getElementById('regPassword').value.trim();

    const user = {
      id: `XD-${Date.now()}`,
      name,
      email,
      phone,
      createdAt: new Date().toISOString(),
      referralCode: `XDEAL-${name.split(' ')[0].toUpperCase().slice(0, 3)}${Math.floor(1000 + Math.random() * 9000)}`,
      discountHistory: [],
    };
    // Store only a salted hash of the password, never the plaintext.
    user.salt = X.token('', 8);
    user.passwordHash = X.hash(pass, user.salt);
    Store.set(LS_USER, user);
    Store.createUserSession(user.email);

    // Legal consent (M8): record explicit agreement with policy version + lang.
    Store.addConsent({
      email,
      name,
      type: 'terms_privacy',
      version: '1.0',
      lang: (typeof Locale !== 'undefined' ? Locale.current() : null) || 'ar',
    });

    // Register in global registry
    const reg = Store.registry();
    reg[user.referralCode] = { name, email, joined: user.createdAt };
    Store.set(LS_USERS_REG, reg);

    // Handle referral code
    const refEl = document.getElementById('regReferral');
    const refCode = refEl?.value.trim().toUpperCase();
    if (refCode) {
      const refs = Store.referrals();
      if (!refs[refCode]) refs[refCode] = [];
      // التحقق من عدم التكرار
      const exists = refs[refCode].some(f => f.email === email);
      if (!exists) {
        refs[refCode].push({
          name,
          email,
          initial: name.charAt(0).toUpperCase(),
          date: new Date().toLocaleDateString('en-GB', { month: 'short', day: 'numeric', year: 'numeric' }),
          status: 'pending',
        });
        Store.set(LS_REFERRALS, refs);
      }
    }

    Toast.show(Locale.get('Account created! Welcome to X Deal.'), 1800);
    setTimeout(() => {
      window.location.href = 'index.html';
    }, 900);
  },

  /* ── Form Helpers ── */
  _showError(errId, grpId, input, msg) {
    const errEl = document.getElementById(errId);
    const grpEl = document.getElementById(grpId);
    if (errEl) errEl.textContent = msg;
    if (input) input.classList.add('error');
    if (grpEl) grpEl.querySelector?.('.form-input')?.classList.add('error');
  },

  _clearError(errId, grpId) {
    const errEl = document.getElementById(errId);
    const grpEl = document.getElementById(grpId);
    if (errEl) errEl.textContent = '';
    if (grpEl) grpEl.querySelector?.('.form-input')?.classList.remove('error');
  },

  _setLoading(btn, on) {
    if (!btn) return;
    btn.disabled = on;
    btn.classList.toggle('loading', on);
  },

  _delay(ms) {
    return new Promise(r => setTimeout(r, ms));
  },

  _bindCardNumberFormat() {
    const input = document.getElementById('cardNumber');
    if (!input) return;
    input.addEventListener('input', () => {
      const digits = input.value.replace(/\D/g, '').slice(0, 16);
      input.value = digits.replace(/(.{4})/g, '$1 ').trim();
      const brand = document.querySelector('.card-brand-icon i');
      if (!brand) return;
      if (/^4/.test(digits)) brand.className = 'fa-brands fa-cc-visa';
      else if (/^5[1-5]/.test(digits)) brand.className = 'fa-brands fa-cc-mastercard';
      else brand.className = 'fa-regular fa-credit-card';
    });
  },

  _bindCardExpiryFormat() {
    const input = document.getElementById('cardExpiry');
    if (!input) return;
    input.addEventListener('input', () => {
      const digits = input.value.replace(/\D/g, '').slice(0, 4);
      input.value = digits.length >= 3 ? `${digits.slice(0, 2)} / ${digits.slice(2)}` : digits;
    });
  },
};


/* ============================================================
   SUBSCRIPTION CONTROLLER
   ============================================================ */
const SubController = {
  init() {
    this._bindPaymentForm();
    this._bindGoToDashboard();
    this._bindRenewBtns();
  },

  isActive() {
    const sub = Store.sub();
    return !!(sub && new Date(sub.endDate) > new Date());
  },

  getDaysLeft() {
    const sub = Store.sub();
    if (!sub) return 0;
    return Math.max(0, DateUtil.daysLeft(sub.endDate));
  },

  _bindPaymentForm() {
    const form = document.getElementById('paymentForm');
    if (!form) return;
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (!this._validatePayment()) return;
      await this._simulatePayment();
    });
  },

  _validatePayment() {
    let valid = true;
    const fields = [
      {
        id: 'cardName',
        errId: 'cardNameErr',
        grpId: 'cardNameGroup',
        msg: 'الرجاء إدخال اسم حامل البطاقة.',
        test: v => v.trim().length >= 2,
      },
      {
        id: 'cardNumber',
        errId: 'cardNumErr',
        grpId: 'cardNumGroup',
        msg: 'الرجاء إدخال رقم بطاقة صحيح (تحقق Luhn فشل).',
        test: v => X.val.luhn(v),
      },
      {
        id: 'cardExpiry',
        errId: 'cardExpiryErr',
        grpId: 'cardExpiryGroup',
        msg: 'تاريخ الانتهاء غير صالح أو منتهي.',
        test: v => X.val.expiry(v),
      },
      {
        id: 'cardCvv',
        errId: 'cardCvvErr',
        grpId: 'cardCvvGroup',
        msg: 'الرجاء إدخال رمز CVV الصحيح (3 أو 4 أرقام).',
        test: v => X.val.cvv(v),
      },
    ];
    fields.forEach(f => {
      const el = document.getElementById(f.id);
      AuthController._clearError(f.errId, f.grpId);
      if (!el || !f.test(el.value)) {
        AuthController._showError(f.errId, f.grpId, el, f.msg);
        valid = false;
      }
    });
    return valid;
  },

  async _simulatePayment() {
    const btn = document.getElementById('paySubmitBtn');
    AuthController._setLoading(btn, true);
    // @API_HOOK – POST /api/subscriptions (client-side gateway token; full PAN never persisted)
    await AuthController._delay(2000);
    AuthController._setLoading(btn, false);

    const cardInput = document.getElementById('cardNumber');
    const cardDigits = (cardInput ? cardInput.value : '').replace(/\D/g, '');
    const cardLast4 = cardDigits.slice(-4);
    const cardToken = 'tok_' + (typeof X !== 'undefined' && typeof X.token === 'function' ? X.token() : String(Date.now()));
    if (typeof X !== 'undefined') {
      X.log('info', 'payment', 'card submit last4=' + cardLast4 + ' token=' + cardToken);
    }

    const startDate = new Date();
    const endDate = DateUtil.addDays(startDate, SUBSCRIPTION_DAYS);
    const sub = {
      plan: 'monthly',
      amount: SUBSCRIPTION_PRICE,
      currency: 'EGP',
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
      status: 'active',
      txId: `TX-${Date.now()}`,
      renewal: false,
      paymentMethod: 'card',
      cardLast4: cardLast4,
      cardToken: cardToken,
    };
    Store.set(LS_SUB, sub);

    // تحديث إشعار انتهاء الاشتراك فوراً
    this.updateExpiryNotice(sub);

    // If user was referred, update referrer's status to 'paid'
    this._updateReferrerStatus();

    this._showSuccessState(sub);
  },

  _updateReferrerStatus() {
    // Find which referrer invited this user and mark them as paid
    const user = Store.user();
    if (!user) return;
    const refs = Store.referrals();
    Object.keys(refs).forEach(code => {
      refs[code].forEach(friend => {
        if (friend.email === user.email && friend.status === 'pending') {
          friend.status = 'paid';
        }
      });
    });
    Store.set(LS_REFERRALS, refs);
  },

  _showSuccessState(sub) {
    const payState = document.getElementById('subPayState');
    const successState = document.getElementById('subSuccessState');
    const validityEl = document.getElementById('successValidityText');

    if (payState) payState.classList.add('hidden');
    if (successState) successState.classList.remove('hidden');
    if (validityEl) {
      validityEl.innerHTML =
        `<i class="fa-solid fa-calendar-check" style="margin-right:.4rem;color:var(--color-success)"></i>` +
        `Active from <strong>${DateUtil.format(sub.startDate)}</strong> until <strong>${DateUtil.format(sub.endDate)}</strong>`;
    }
    // Auto redirect after 3s
    setTimeout(() => {
      window.location.href = 'index.html';
    }, 4000);
  },

  _bindGoToDashboard() {
    document.getElementById('goToDashboard')?.addEventListener('click', () => {
      window.location.href = 'index.html';
    });
  },

  _bindRenewBtns() {
    ['renewSubBtn', 'renewProfileBtn'].forEach(id => {
      document.getElementById(id)?.addEventListener('click', () => {
        window.location.href = 'checkout.html';
      });
    });
  },

  updateExpiryNotice(sub) {
    const notice = document.getElementById('subExpiryNotice');
    if (!notice) return;

    if (!sub) {
      notice.className = 'sub-expiry-notice notice--ok';
      notice.textContent = '';
      return;
    }

    const days = DateUtil.daysLeft(sub.endDate);
    if (days <= 0) {
      notice.className = 'sub-expiry-notice notice--danger';
      notice.innerHTML = `<i class="fa-solid fa-circle-exclamation"></i> Your subscription has expired. <a href="checkout.html" style="font-weight:800;text-decoration:underline;margin-left:.25rem;">Renew now</a>`;
    } else if (days <= 7) {
      notice.className = 'sub-expiry-notice notice--warn';
      notice.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> Your subscription expires in <strong>${days} day${days !== 1 ? 's' : ''}</strong>.`;
    } else {
      notice.className = 'sub-expiry-notice notice--ok';
      notice.textContent = '';
    }
  },
};


/* ============================================================
   APP SHELL – manage auth vs main shell
   ============================================================ */
const AppShell = {
  authEl: null,
  mainEl: null,

  init() {
    this.authEl = document.getElementById('authShell');
    this.mainEl = document.getElementById('mainShell');
  },

  showAuth() {
    this.authEl?.classList.remove('hidden');
    this.mainEl?.classList.add('hidden');
  },

  showMain(user, sub) {
    this.authEl?.classList.add('hidden');
    this.mainEl?.classList.remove('hidden');
    ProfileCtrl.populate(user, sub);
    SubController.updateExpiryNotice(sub);
  },
};


/* ============================================================
   TOP NAV SCROLL EFFECT
   ============================================================ */
const NavScroll = {
  init() {
    const nav = document.querySelector('.top-nav');
    if (!nav) return;
    window.addEventListener('scroll', () => {
      nav.classList.toggle('top-nav--scrolled', window.scrollY > 10);
    }, { passive: true });
  },
};


/* ============================================================
   NAV CONTROLLER
   ============================================================ */
const NavCtrl = {
  _pages: [
    { id: 'index.html', label: 'Home', icon: 'fa-solid fa-house' },
    { id: 'offers.html', label: 'Offers', icon: 'fa-solid fa-store' },
    { id: 'orders.html', label: 'My Orders', icon: 'fa-solid fa-box-open' },
    { id: 'referral.html', label: 'Referral', icon: 'fa-solid fa-gift' },
    { id: 'profile.html', label: 'Profile', icon: 'fa-regular fa-circle-user' },
  ],

  init() {
    this._renderTopNav();
    this._renderBottomNav();
    this._renderFooter();
    this._bindEvents();
    this.updateFavCount();
    if (typeof Store !== 'undefined') Store.seedDemoNotifs();
    this.updateNotifDot();
    NavScroll.init();
  },

  _current() {
    return window.location.pathname.split('/').pop() || 'index.html';
  },

  _L(key) { return Locale.get(key); },

  _renderTopNav() {
    const el = document.getElementById('navTop');
    if (!el) return;
    const current = this._current();

    const links = this._pages.map(p => `
      <a href="${p.id}" class="top-nav-link${current === p.id ? ' active' : ''}"
         role="listitem"${current === p.id ? ' aria-current="page"' : ''}>
        <i class="${p.icon}" aria-hidden="true"></i>
        <span>${this._L(p.label)}</span>
      </a>`).join('');

    el.innerHTML = `
      <nav class="top-nav" role="navigation" aria-label="Main navigation">
        <div class="top-nav__inner">
          <a href="index.html" class="top-nav__logo" aria-label="X Deal home">
            <span class="brand-x">X</span><span class="brand-deal">Deal</span>
          </a>
          <div class="top-nav__links" role="list">${links}</div>
          <div class="top-nav__right">
            <button class="top-nav__fav-btn" id="topNavFavBtn" aria-label="${this._L('Favorites')}">
              <i class="fa-regular fa-heart" aria-hidden="true"></i>
              <span class="top-nav__fav-count" id="topNavFavCount">0</span>
            </button>
            <div class="top-nav__notif-wrap">
              <button class="top-nav__notif-btn" id="topNavNotifBtn" aria-label="${this._L('Notifications')}">
                <i class="fa-regular fa-bell" aria-hidden="true"></i>
                <span class="top-nav__notif-dot" id="topNavNotifDot" aria-hidden="true"></span>
              </button>
              <div class="top-nav__notif-dropdown" id="topNavNotifDropdown" aria-hidden="true">
                <div class="top-nav__notif-head">
                  <span>Notifications</span>
                  <button class="top-nav__notif-clear" id="notifClearAll">Clear all</button>
                </div>
                <div class="top-nav__notif-list" id="notifList"></div>
              </div>
            </div>
            <button class="top-nav__qr-btn" id="topNavQrBtn" aria-label="${this._L('My QR')}">
              <i class="fa-solid fa-qrcode" aria-hidden="true"></i>
              <span>${this._L('My QR')}</span>
            </button>
          </div>
        </div>
      </nav>`;
  },

  _renderBottomNav() {
    const el = document.getElementById('navBottom');
    if (!el) return;
    const current = this._current();

    const links = this._pages.map(p => `
      <a href="${p.id}" class="nav-item${current === p.id ? ' active' : ''}"
         aria-label="${this._L(p.label)}"${current === p.id ? ' aria-current="page"' : ''}>
        <div class="nav-item__inner">
          <div class="nav-item__icon-wrapper">
            <i class="${p.icon}" aria-hidden="true"></i>
          </div>
          <span class="nav-item__label">${this._L(p.label)}</span>
        </div>
      </a>`);

    el.innerHTML = `
      <nav class="bottom-nav" role="navigation" aria-label="Main navigation">
        <div class="bottom-nav__inner">
          ${links.join('')}
        </div>
      </nav>`;
  },

  _renderFooter() {
    const el = document.getElementById('navFooter');
    if (!el) return;
    el.innerHTML = `
      <footer class="app-footer" role="contentinfo">
        <div class="app-footer__links">
          <a href="legal.html#privacy">${this._L('Privacy Policy')}</a>
          <a href="legal.html#terms">${this._L('Terms of Service')}</a>
          <a href="legal.html#refund">${this._L('Refund Policy')}</a>
        </div>
        <p>&copy; ${new Date().getFullYear()} X Deal. ${this._L('All rights reserved.')}</p>
      </footer>`;
  },

  _bindEvents() {
    document.getElementById('topNavQrBtn')?.addEventListener('click', () => QRModal.open());
    document.getElementById('navQrMobile')?.addEventListener('click', () => QRModal.open());
    document.getElementById('topNavNotifBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const dd = document.getElementById('topNavNotifDropdown');
      if (!dd) return;
      const open = dd.classList.toggle('open');
      dd.setAttribute('aria-hidden', String(!open));
      if (open) this._renderNotifs();
    });
    document.getElementById('notifClearAll')?.addEventListener('click', (e) => {
      e.stopPropagation();
      Store.clearNotifs();
      this.updateNotifDot();
      this._renderNotifs();
    });
    document.getElementById('topNavFavBtn')?.addEventListener('click', () => {
      window.location.href = 'fav.html';
    });
    // Close dropdown on outside click
    document.addEventListener('click', () => {
      const dd = document.getElementById('topNavNotifDropdown');
      if (dd && dd.classList.contains('open')) {
        dd.classList.remove('open');
        dd.setAttribute('aria-hidden', 'true');
      }
    });
  },

  _renderNotifs() {
    const list = document.getElementById('notifList');
    if (!list) return;
    const notifs = Store.notifs();
    if (!notifs.length) {
      list.innerHTML = '<div class="top-nav__notif-empty"><i class="fa-regular fa-bell-slash"></i><p>No notifications yet.</p></div>';
      return;
    }
    list.innerHTML = notifs.map(n => {
      const ago = DateUtil.timeAgo ? DateUtil.timeAgo(n.time) : this._timeAgo(n.time);
      return `<div class="top-nav__notif-item ${n.read ? '' : 'unread'}" data-id="${esc(n.id)}">
        <div class="top-nav__notif-dot-indicator"></div>
        <div class="top-nav__notif-body">
          <p class="top-nav__notif-item-title">${esc(n.title)}</p>
          <p class="top-nav__notif-item-body">${esc(n.body)}</p>
          <span class="top-nav__notif-item-time">${esc(ago)}</span>
        </div>
      </div>`;
    }).join('');
    // Mark as read on click
    list.querySelectorAll('.top-nav__notif-item').forEach(el => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = el.dataset.id;
        if (id) Store.markNotifRead(id);
        el.classList.remove('unread');
        this.updateNotifDot();
      });
    });
  },

  _timeAgo(ts) {
    const diff = Date.now() - ts;
    const mins = Math.floor(diff / 60_000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return mins + 'm ago';
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return hrs + 'h ago';
    const days = Math.floor(hrs / 24);
    return days + 'd ago';
  },

  updateNotifDot() {
    const dot = document.getElementById('topNavNotifDot');
    if (!dot) return;
    const count = Store.unreadNotifCount();
    dot.style.display = count > 0 ? '' : 'none';
  },

  updateFavCount() {
    const el = document.getElementById('topNavFavCount');
    if (!el) return;
    const count = Store.favorites().length;
    el.textContent = count;
    el.style.display = count > 0 ? '' : 'none';
  },
};


/* ============================================================
   SUBSCRIPTION PROMO MODAL
   ============================================================ */
const SubPromoModal = {
  overlay: null,

  init() {
    this.overlay = document.getElementById('subPromoModal');
    document.getElementById('closeSubPromoModal')?.addEventListener('click', () => this.close());
    document.getElementById('subPromoSubscribeBtn')?.addEventListener('click', () => {
      this.close();
      window.location.href = 'checkout.html';
    });
    this.overlay?.addEventListener('click', e => { if (e.target === this.overlay) this.close(); });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && this.overlay?.classList.contains('open')) this.close();
    });
  },

  open() {
    if (!this.overlay) return;
    this.overlay.classList.add('open');
    this.overlay.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => document.getElementById('closeSubPromoModal')?.focus());
  },

  close() {
    if (!this.overlay) return;
    this.overlay.classList.remove('open');
    this.overlay.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  },
};


/* ============================================================
   QR MODAL CONTROLLER (with cashier simulation)
   ============================================================ */
const QRModal = {
  overlay: null,
  _currentVendorId: null, // store vendor ID when opened from an offer
  _scanner: null,
  _cameraStarted: false,
  _decoding: false,

  init() {
    this.overlay = document.getElementById('qrModal');
    ['showQrBtn', 'topNavQrBtn', 'navQrMobile'].forEach(id => {
      document.getElementById(id)?.addEventListener('click', (e) => {
        e.preventDefault();
        this.open();
      });
    });
    ['closeQrModal', 'closeQrModalBtn'].forEach(id => {
      document.getElementById(id)?.addEventListener('click', () => this.close());
    });
    this.overlay?.addEventListener('click', e => { if (e.target === this.overlay) this.close(); });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && this.overlay?.classList.contains('open')) this.close();
    });

    // Bind the merchant QR scanner
    document.getElementById('scanMerchantBtn')?.addEventListener('click', () => this._openScanner());
    document.getElementById('qrScanCancelBtn')?.addEventListener('click', () => this._restoreModalView());
    document.getElementById('qrFileScan')?.addEventListener('change', (e) => {
      this._scanFile(e.target.files && e.target.files[0]);
    });
  },

  /**
   * Open QR modal. Optionally pass a vendor ID to show the "simulate scan" button.
   * @param {string|null} vendorId
   */
  open(vendorId, offerData) {
    if (!this.overlay) return;
    this._currentVendorId = vendorId || null;
    this._currentOffer = offerData || null;

    if (!SubController.isActive() && vendorId) {
      SubPromoModal.open();
      return;
    }

    const sub = Store.sub();
    const user = Store.user();

    // Populate user info
    const qrName = document.getElementById('qrUserName');
    const qrId = document.getElementById('qrMemberId');
    if (qrName && user) qrName.textContent = user.name;
    if (qrId && user) qrId.textContent = user.id || 'XD-0000';

    const isActive = sub && new Date(sub.endDate) > new Date();
    const activeD = document.getElementById('qrActiveDisplay');
    const expiredD = document.getElementById('qrExpiredDisplay');
    const userInfo = document.getElementById('qrUserInfo');
    const validity = document.getElementById('qrValidityRow');
    const closeBtn = document.getElementById('closeQrModalBtn');
    const validEl = document.getElementById('qrValidUntil');
    const scanMerchantBtn = document.getElementById('scanMerchantBtn');

    if (isActive) {
      activeD?.classList.remove('hidden');
      expiredD?.classList.add('hidden');
      if (userInfo) userInfo.style.display = '';
      if (validity) validity.style.display = '';
      if (closeBtn) closeBtn.style.display = '';
      if (validEl && sub) {
        const days = DateUtil.daysLeft(sub.endDate);
        validEl.textContent = `${DateUtil.format(sub.endDate)} (${days}d left)`;
      }
      // Render a REAL scannable QR carrying the offer + customer + subscription
      // status (this is what the cashier POS would read). Replaces the old
      // decorative SVG and the "simulate cashier" button.
      this._renderRealCode(user, sub, isActive);
      if (scanMerchantBtn) {
        scanMerchantBtn.style.display = 'block';
      }
    } else {
      activeD?.classList.add('hidden');
      expiredD?.classList.remove('hidden');
      if (userInfo) userInfo.style.display = 'none';
      if (validity) validity.style.display = 'none';
      if (closeBtn) closeBtn.style.display = 'none';
      if (scanMerchantBtn) scanMerchantBtn.style.display = 'none';
    }

    this.overlay.classList.add('open');
    this.overlay.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => this.overlay.querySelector('button')?.focus());
  },

  /**
   * Render a REAL scannable QR into the modal (replaces the decorative SVG).
   * Encodes the selected offer + customer identity + subscription status —
   * i.e. exactly what the cashier POS screen would read when the customer
   * presents their code.
   * @API_HOOK - POST /api/codes/generate (backend signs this payload)
   */
  _renderRealCode(user, sub, isActive) {
    const host = document.getElementById('qrActiveDisplay');
    if (!host || typeof qrcode === 'undefined') return;
    const frame = host.querySelector('.qr-frame');
    const svg = host.querySelector('.qr-svg');
    const beam = host.querySelector('.scan-beam');
    if (svg) svg.style.display = 'none';
    if (beam) beam.style.display = 'none';

    let real = host.querySelector('.qr-real');
    if (!real && frame) {
      real = document.createElement('div');
      real.className = 'qr-real';
      frame.appendChild(real);
    }
    if (!real) return;

    const offer = this._currentOffer;
    const vendorName = this._resolveVendorName(offer);
    const lines = [];
    lines.push('2X DEAL · ' + (offer ? 'عرض' : 'بطاقة العضو'));
    if (user) {
      lines.push('العميل: ' + (user.name || '—'));
      lines.push('العضوية: ' + (user.id || '—'));
    }
    if (isActive && sub) {
      lines.push('الاشتراك: نشط');
      try { lines.push('ينتهي: ' + DateUtil.format(sub.endDate)); } catch (e) {}
    } else {
      lines.push('الاشتراك: منتهٍ');
    }
    if (offer) {
      lines.push('العرض: ' + this._offerTitle(offer));
      lines.push('الخصم: ' + (offer.discount || 0) + '%');
      if (vendorName) lines.push('التاجر: ' + vendorName);
      lines.push('رمز العرض: ' + (offer.id || '—'));
    }
    const payload = lines.join('\n');
    try {
      const qr = qrcode(0, 'M');
      qr.addData(payload);
      qr.make();
      real.innerHTML = qr.createImgTag(4, 10);
    } catch (e) {
      real.innerHTML = '';
      if (typeof X !== 'undefined') X.log('error', 'QRModal', 'real QR render failed: ' + (e && e.message));
    }
  },

  _resolveVendorName(offer) {
    if (!offer) return null;
    if (offer.vendor && (Locale.field(offer.vendor,'name'))) {
      return Locale.field(offer.vendor,'name');
    }
    if (offer.vendorId && typeof Store !== 'undefined') {
      const v = Store.getVendors().find(function (x) { return x.id === offer.vendorId; });
      if (v) return Locale.field(v,'name') || v.name || null;
    }
    return offer.vendorName || null;
  },

  _offerTitle(offer) {
    if (!offer) return '—';
    return offer.title || offer.title_ar || offer.title_en ||
      ('خصم ' + (offer.discount || 0) + '%');
  },

  /* ── Merchant QR scanner (M3) ───────────────────────────── */

  _setScanStatus(msg) {
    const el = document.getElementById('qrScanStatus');
    if (el) el.textContent = msg;
  },

  _openScanner() {
    ['qrActiveDisplay', 'qrExpiredDisplay', 'qrUserInfo', 'qrValidityRow',
      'closeQrModalBtn', 'scanMerchantBtn'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    });
    const section = document.getElementById('qrScannerSection');
    if (section) section.classList.remove('hidden');
    this._setScanStatus('تشغيل الكاميرا…');
    this._startCamera();
  },

  _startCamera() {
    if (typeof Html5Qrcode === 'undefined') {
      this._setScanStatus('مكتبة المسح غير متاحة — استخدم رفع صورة QR');
      return;
    }
    const host = document.getElementById('qrScannerHost');
    if (!host) return;
    host.innerHTML = '';
    if (!this._scanner) this._scanner = new Html5Qrcode('qrScannerHost');
    this._cameraStarted = true;
    try {
      this._scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText) => this._onDecoded(decodedText),
        () => {}
      ).then(() => {
        if (!this._cameraStarted) {
          this._scanner.stop().then(() => this._scanner.clear()).catch(() => {});
        } else {
          this._setScanStatus('وجّه الكاميرا نحو رمز QR الخاص بالتاجر');
        }
      }).catch(() => {
        this._cameraStarted = false;
        this._setScanStatus('تعذر تشغيل الكاميرا — استخدم رفع صورة QR');
      });
    } catch (err) {
      this._cameraStarted = false;
      if (typeof X !== 'undefined') X.log('warn', 'qr', 'camera start failed: ' + err.message);
      this._setScanStatus('تعذر تشغيل الكاميرا — استخدم رفع صورة QR');
    }
  },

  _stopCamera() {
    if (!this._scanner || !this._cameraStarted) return;
    this._cameraStarted = false;
    const s = this._scanner;
    s.stop().then(() => s.clear()).catch(() => {});
  },

  _scanFile(file) {
    const input = document.getElementById('qrFileScan');
    const reset = () => { if (input) input.value = ''; };
    if (!file) { reset(); return; }
    this._stopCamera();
    if (typeof Html5Qrcode === 'undefined') {
      this._setScanStatus('مكتبة المسح غير متاحة');
      reset();
      return;
    }
    this._setScanStatus('جارٍ فك ترميز الصورة…');
    const scanner = new Html5Qrcode('qrScannerHost');
    scanner.scanFile(file, true)
      .then((text) => this._onDecoded(text))
      .catch(() => this._setScanStatus('تعذر قراءة الصورة — جرّب صورة أوضح'))
      .finally(reset);
  },

  _onDecoded(decodedText) {
    if (!decodedText || this._decoding) return;
    this._decoding = true;
    const res = (typeof EMVQR !== 'undefined' && typeof EMVQR.parse === 'function')
      ? EMVQR.parse(decodedText)
      : null;
    if (!res || !res.valid || !res.crcOk) {
      this._decoding = false;
      this._setScanStatus('رمز QR غير صالح أو تالف — حاول مرة أخرى');
      return;
    }
    this._stopCamera();
    this._setScanStatus('');
    this._showDecodeView(res);
    this._decoding = false;
  },

  _showDecodeView(res) {
    const f = res.fields || {};
    const section = document.getElementById('qrScannerSection');
    if (section) section.classList.add('hidden');
    const expired = f.expiryEpoch ? Date.now() > f.expiryEpoch : false;
    const vendor = f.merchantId ? Store.getVendors().find(v => v.id === f.merchantId) : null;
    const esc = (v) => (typeof X !== 'undefined' ? X.esc(v) : String(v || ''));

    const resultEl = document.createElement('div');
    resultEl.id = 'qrDecodeResult';
    resultEl.className = 'qr-decode-card';

    resultEl.innerHTML = `
      <div class="qr-decode-icon ${expired ? 'qr-decode-icon--warn' : ''}">
        <i class="fa-solid ${expired ? 'fa-clock' : 'fa-circle-check'}"></i>
      </div>
      <h3 class="qr-decode-merchant">${esc(f.name || '—')}</h3>
      <div class="qr-decode-rows">
        ${f.city ? `<div class="qr-decode-row"><span class="qr-decode-label">المدينة</span><span class="qr-decode-value">${esc(f.city)}</span></div>` : ''}
        <div class="qr-decode-row"><span class="qr-decode-label">رقم العملية</span><span class="qr-decode-value">${esc(f.txnRef || '—')}</span></div>
        <div class="qr-decode-row"><span class="qr-decode-label">المبلغ</span><span class="qr-decode-value">${f.amount !== null && f.amount !== undefined ? 'EGP ' + esc(String(f.amount)) : 'يحدد عند الدفع'}</span></div>
        ${f.expiryEpoch ? `<div class="qr-decode-row"><span class="qr-decode-label">الصلاحية</span><span class="qr-decode-value">${esc(new Date(f.expiryEpoch).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }))}</span></div>` : ''}
      </div>
      <p class="qr-decode-status ${expired ? 'qr-decode-status--err' : 'qr-decode-status--ok'}">
        ${expired ? 'انتهت صلاحية رمز QR' : 'تم التحقق من الرمز بنجاح'}
      </p>
      ${!expired && vendor && SubController.isActive() ? `
        <button class="modal-action-btn qr-decode-apply" id="qrDecodeApply" style="margin-bottom: var(--sp-2);">
          <i class="fa-solid fa-scissors"></i> تطبيق الخصم
        </button>
      ` : ''}
      ${!expired && !vendor ? '<p style="font-size:var(--font-sm);color:var(--color-text-muted);margin-bottom:var(--sp-3)">هذا التاجر غير مسجل في النظام.</p>' : ''}
      <button class="modal-action-btn modal-action-btn--ghost qr-decode-back" id="qrDecodeBack" style="margin-bottom: var(--sp-2);">
        <i class="fa-solid fa-arrow-left"></i> رجوع
      </button>
      <button class="modal-action-btn" id="qrDecodeDone">تم</button>
    `;

    const modal = document.getElementById('qrModalContent') || document.querySelector('#qrModal .modal');
    if (modal) modal.appendChild(resultEl);

    document.getElementById('qrDecodeApply')?.addEventListener('click', () => {
      this._restoreModalView();
      this.recordDiscount(f.merchantId);
    });
    document.getElementById('qrDecodeBack')?.addEventListener('click', () => this._restoreModalView());
    document.getElementById('qrDecodeDone')?.addEventListener('click', () => this.close());
  },

  _restoreModalView() {
    this._stopCamera();
    const section = document.getElementById('qrScannerSection');
    if (section) section.classList.add('hidden');
    const statusEl = document.getElementById('qrScanStatus');
    if (statusEl) statusEl.textContent = '';
    const el = document.getElementById('qrDecodeResult') || document.getElementById('qrScanResult');
    if (el) el.remove();
    const vendorId = this._currentVendorId;
    const offer = this._currentOffer;
    this._currentVendorId = null; // reset so open() re-evaluates
    this.open(vendorId, offer);
  },

  close() {
    if (!this.overlay) return;
    if (this.overlay.contains(document.activeElement)) document.activeElement.blur();
    this.overlay.classList.remove('open');
    this.overlay.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    this._currentVendorId = null;
    this._stopCamera();
    const section = document.getElementById('qrScannerSection');
    if (section) section.classList.add('hidden');
    // Clean up scan result if visible
    const resultEl = document.getElementById('qrScanResult');
    if (resultEl) resultEl.remove();
    const decodeEl = document.getElementById('qrDecodeResult');
    if (decodeEl) decodeEl.remove();
  },

  /**
   * Record a discount usage (simulate cashier scan).
   * @param {string|null} vendorId
   */
  recordDiscount(vendorId) {
    if (!vendorId) {
      Toast.show('لا يوجد تاجر محدد.', 2500, 'error');
      return;
    }
    if (!SubController.isActive()) {
      Toast.show('اشتراكك غير نشط.', 2500, 'error');
      SubPromoModal.open();
      return;
    }

    let vendor = Store.getVendors().find(v => v.id === vendorId);
    if (!vendor) {
      Toast.show('التاجر غير موجود.', 2500, 'error');
      return;
    }

    const offer = this._currentOffer;

    const vName = vendor.name || vendor.name_ar || vendor.name_en || 'متجر';
    const vCat = vendor.category || 'general';
    const pct = offer?.discountPct || offer?.discount || vendor.discount || 20;
    const originalPrice = offer?.price || vendor.price || 300;
    const savedAmount = offer?.type === 'item'
      ? Math.round(offer.price - offer.discountedPrice)
      : Math.round(originalPrice * (pct / 100));
    const date = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

    // Append to discount history
    const history = Store.discountHistory();
    history.push({
      id: `dh${Date.now()}`,
      vendorId: vendor.id,
      offerId: offer?.offerId || offer?.id || null,
      vendor: vName,
      vendorAr: vendor.name_ar || vendor.name || null,
      category: vCat,
      date: date,
      originalPrice: originalPrice,
      discountPct: pct,
      savedAmount: savedAmount,
      cover: offer?.image || vendor.cover,
      offerTitle: offer?.title || null,
      offerImage: offer?.image || null,
    });
    Store.setDiscountHistory(history);

    // Record the usage so the vendor counts toward "Popular This Week".
    const user = Store.user();
    Store.saveTransaction({
      vendorId: vendor.id,
      vendorName: vName,
      customerId: user?.id || null,
      customerName: user?.name || null,
      customerEmail: user?.email || null,
      isGuest: false,
      discountPct: pct,
      originalPrice,
      savedAmount,
      method: 'qr',
      cashierId: null,
      cashierName: null,
      offerId: offer?.offerId || offer?.id || null,
    });

    // Refresh profile stats (if on profile page or dashboard)
    const sub = Store.sub();
    if (user) ProfileCtrl.populate(user, sub);

    const label = offer?.title ? ` (${offer.title})` : '';
    Toast.show(`تم استخدام خصم ${pct}% في ${vName}${label}، وفرت EGP ${savedAmount}`, 3000);
    this.close();
  }
};


/* ============================================================
   VENDOR CONTROLLER (SOFT MINIMALIST & PREMIUM UI)
   ============================================================ */
const VendorCtrl = {
  _q: '',
  _swipers: [],

  ADMIN_CHOSEN_CATEGORIES: ['restaurants', 'fashion', 'supermarkets', 'cafes', 'electronics'],

  CAT_META: {
    supermarkets: { icon: 'fa-cart-shopping', img: 'supermarket', hook: 'تسوق احتياجاتك اليومية بأفضل الأسعار والتخفيضات الحصرية' },
    cafes: { icon: 'fa-mug-hot', img: 'cafe-shop', hook: 'روق مزاجك مع أفضل الكافيهات والقهوة المختصة حولك' },
    restaurants: { icon: 'fa-utensils', img: 'restaurant', hook: 'أشهى المأكولات من أفضل المطاعم لتجربة طعام لا تُنسى' },
    services: { icon: 'fa-scissors', img: 'services', hook: 'خدمات احترافية تريح بالك من صيانة وتجميل وغيرها' },
    fashion: { icon: 'fa-shirt', img: 'fashion', hook: 'أحدث صيحات الموضة والأزياء بتخفيضات لا تقاوم' },
    electronics: { icon: 'fa-laptop', img: 'electronics', hook: 'أحدث الأجهزة والإلكترونيات بضمان وتوفير كبير' },
    health: { icon: 'fa-heart-pulse', img: 'health-beauty', hook: 'عناية فائقة بصحتك وجمالك من أفضل المراكز والصيدليات' },
    sports: { icon: 'fa-dumbbell', img: 'sports', hook: 'حافظ على لياقتك ونشاطك مع أندية الجيم والمراكز الرياضية' },
    travel: { icon: 'fa-plane', img: 'travel', hook: 'اكتشف العالم ومصر بأفضل عروض الرحلات والسفاري' },
    education: { icon: 'fa-graduation-cap', img: 'education', hook: 'استثمر في مستقبلك وتعليمك مع أفضل المنصات والمراكز' }
  },

  /* Keep the Locale strings in sync with the (admin-editable) category names so
     every existing Locale.get('Supermarkets') call site reflects custom names. */
  _syncCategoryLocale() {
    if (typeof Locale === 'undefined' || !Locale._strings) return;
    const cats = (typeof Store !== 'undefined' && Store.getCategories) ? Store.getCategories() : [];
    if (!Locale._strings.en) Locale._strings.en = {};
    cats.forEach(c => {
      const key = c.id.charAt(0).toUpperCase() + c.id.slice(1);
      Locale._strings.en[key] = c.name_en;
      if (Locale._strings.ar) Locale._strings.ar[key] = c.name_ar;
    });
  },

  _catName(id) {
    return Locale.get(id.charAt(0).toUpperCase() + id.slice(1));
  },

  _catImage(id) {
    const c = (typeof Store !== 'undefined' && Store.getCategory) ? Store.getCategory(id) : null;
    return (c && c.image) ? c.image : ('assets/images/categories/' + id + '.svg');
  },

  _catMeta(id) {
    const c = (typeof Store !== 'undefined' && Store.getCategory) ? Store.getCategory(id) : null;
    const def = this.CAT_META[id] || this.CAT_META['supermarkets'];
    return {
      icon: (c && c.icon) || def.icon,
      hook: (c && c.hook) || def.hook,
      img: this._catImage(id),
    };
  },

  _normArabic(s) {
    const map = { أ:'ا', إ:'ا', آ:'ا', ة:'ه', ى:'ي', ئ:'ي', ؤ:'و' };
    let r = '';
    for (const ch of s.toLowerCase()) {
      if (/[ًٌٍَُِّْ]/.test(ch)) continue;
      r += map[ch] || ch;
    }
    return r;
  },

  _isSubseq(a, b) {
    let i = 0;
    for (const ch of b) { if (a[i] === ch) i++; if (i === a.length) return true; }
    return i === a.length;
  },

  _smartMatch(q, t) {
    if (!q || !t) return false;
    const nq = this._normArabic(q), nt = this._normArabic(t);
    return nt.includes(nq) || nq.includes(nt) || this._isSubseq(nq, nt) || this._isSubseq(nt, nq);
  },

  init() {
    this._bindSearch();
    // عرض الـ Skeleton ثم البيانات الحقيقية
    this._showSkeleton();
    setTimeout(() => {
      this.render();
    }, 400);
  },

  render() {
    this._destroySwipers();
    this._syncCategoryLocale();
    const urlParams = new URLSearchParams(window.location.search);
    const currentCat = urlParams.get('cat');

    this._renderCategoriesBar(currentCat);

    let filteredVendors = Store.getVendors().filter(v => {
      if (!this._q) return true;
      if (this._smartMatch(this._q, v.name_en) || this._smartMatch(this._q, v.name_ar) || this._smartMatch(this._q, v.name)) return true;
      if (this._smartMatch(this._q, v.category)) return true;
      const offers = Store.getVendorOffers(v.id);
      if (offers && offers.some(o => this._smartMatch(this._q, o.title))) return true;
      return false;
    });

    const contentWrap = document.getElementById('offersDynamicContent');
    if (!contentWrap) return;

    if (this._q) {
      contentWrap.innerHTML = `
        <h2 class="dash-section__title" style="padding:0 var(--page-pad); margin-bottom:var(--sp-4);">نتائج البحث</h2>
        ${this._buildGridHTML(filteredVendors)}`;
    } else if (currentCat) {
      const catVendors = filteredVendors.filter(v => v.category === currentCat);
      const catTitle = this._catName(currentCat);

      contentWrap.innerHTML = `
        <div class="category-title-head">
          <h1 class="category-title-head__name">${esc(catTitle)}</h1>
        </div>
        <div style="margin-top:var(--sp-2);">
          ${this._buildGridHTML(catVendors)}
        </div>
      `;
    } else {
      contentWrap.innerHTML = '';

      // 1. أقسام الأدمن (بالخلفيات والبوكس الأبيض)
      this.ADMIN_CHOSEN_CATEGORIES.filter(cat => Store.getCategory(cat)).forEach(cat => {
        const catVendors = filteredVendors.filter(v => v.category === cat);
        if (catVendors.length) contentWrap.appendChild(this._buildSwiperSection(cat, catVendors));
      });

      // 2. أفضل المتاجر (Swiper)
      contentWrap.appendChild(this._buildTopVendorsSection());

      this._initSwipers();
    }

    this._bindOfferClicks();
  },

  // عرض Skeleton بدلاً من المحتوى
  _showSkeleton() {
    const contentWrap = document.getElementById('offersDynamicContent');
    if (!contentWrap) return;
    // نضع هيكل عظمي بسيط
    contentWrap.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:var(--sp-4);padding:0 var(--page-pad);">
        <div style="display:flex;gap:var(--sp-2);overflow-x:auto;padding-bottom:var(--sp-2);">
          ${Array.from({ length: 6 }, () => `<div class="skeleton-shimmer" style="width:5.5rem;height:5.5rem;border-radius:var(--r-xl);flex-shrink:0;"></div>`).join('')}
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:var(--sp-3);">
          ${Array.from({ length: 6 }, () => `<div class="skeleton-shimmer" style="height:12rem;border-radius:var(--r-xl);"></div>`).join('')}
        </div>
      </div>
    `;
  },

  _renderCategoriesBar(currentCat) {
    const bar = document.getElementById('offersCatBar');
    if (!bar) return;

    let html = `<div class="cat-scroll" style="padding-bottom:var(--sp-2);">`;

    const isAll = !currentCat && !this._q;
    html += `
      <a href="offers.html" class="cat-card cat-card--all" style="border: ${isAll ? '2px solid var(--color-primary)' : 'none'};">
        <div class="cat-card__overlay" style="background: ${isAll ? 'linear-gradient(180deg, rgba(26,86,219,.6) 0%, rgba(10,22,40,.8) 100%)' : ''}"></div>
        <div class="cat-card__content">
          <i class="fa-solid fa-border-all"></i>
          <span>${Locale.get('All')}</span>
        </div>
      </a>
    `;

    const cats = (typeof Store !== 'undefined' && Store.getCategories) ? Store.getCategories() : [];
    cats.forEach(cat => {
      const title = this._catName(cat.id);
      const isActive = currentCat === cat.id;
      const img = this._catImage(cat.id);

      html += `
        <a href="offers.html?cat=${esc(cat.id)}" class="cat-card" style="background-image:url('${esc(img)}'); border: ${isActive ? '2px solid var(--color-primary)' : 'none'};">
          <div class="cat-card__overlay" style="background: ${isActive ? 'linear-gradient(180deg, rgba(26,86,219,.6) 0%, rgba(10,22,40,.8) 100%)' : ''}"></div>
          <div class="cat-card__content">
            <span>${esc(title)}</span>
          </div>
        </a>
      `;
    });

    html += `</div>`;
    bar.innerHTML = html;
  },

  _buildFavSection(vendors) {
    const section = document.createElement('div');
    section.innerHTML = `
      <div class="carousel-header" style="padding: 0 var(--page-pad); margin-bottom: var(--sp-3);">
        <h2 class="dash-section__title" style="font-size: var(--font-xl);">
          <i class="fa-solid fa-heart" style="color:var(--color-danger);margin-right:var(--sp-2);"></i> ${Locale.get('Favorites')}
        </h2>
        <a href="fav.html" class="dash-section__link">${Locale.get('See All')} <i class="fa-solid fa-arrow-left" style="margin-right:4px;"></i></a>
      </div>
      <div class="fav-strip" style="display:flex;gap:var(--sp-3);overflow-x:auto;padding:0 var(--page-pad);padding-bottom:var(--sp-3);scroll-snap-type:x mandatory;-webkit-overflow-scrolling:touch;">
        ${vendors.map(v => `
          <div style="min-width:220px;scroll-snap-align:start;flex-shrink:0;height:100%;">
            ${this._buildOfferCardHTML(v)}
          </div>
        `).join('')}
      </div>`;
    return section;
  },

  _buildOfferCardHTML(v) {
    const catTitle = esc(this._catName(v.category));
    const img = v.cover || this._catImage(v.category);
    const badge = v.discount > 0 ? `<div class="oc-card__badge">${esc(v.discount)}% OFF</div>` : '';
    const offers = (typeof Store !== 'undefined' && Store.getOffersForVendor) ? Store.getOffersForVendor(v.id) : [];
    const offersCount = offers.length;
    const ratingHTML = (typeof v.rating === 'number') ? `<span><i class="fa-solid fa-star"></i> ${v.rating.toFixed(1)}</span>` : '';
    const blurb = (offers[0] && (offers[0].title_en || offers[0].title_ar || offers[0].title)) ? esc(Locale.field(offers[0],'title')) : (v.terms ? esc(Locale.field(v,'terms')) : '');
    const fav = typeof Store !== 'undefined' ? Store.isFavorite(v.id) : false;
    const name = v.name || Locale.field(v,'name') || '';
    return `
      <div class="oc-card" data-vendor-id="${esc(v.id)}" tabindex="0" role="listitem" aria-label="${esc(name)}">
        <div class="oc-card__img" style="background-image:url('${esc(img)}');">
          <button class="premium-offer__fav ${fav ? 'is-favorited' : ''}" data-vendor-id="${esc(v.id)}" aria-label="Toggle favorite">
            <i class="fa-solid fa-heart"></i>
          </button>
          ${badge}
        </div>
        <div class="oc-card__body">
          <h3 class="oc-card__title" dir="auto" lang="${Locale.lang()}">${esc(name)}</h3>
          <p class="oc-card__vendor" dir="auto" lang="${Locale.lang()}"><i class="fa-regular fa-store"></i> ${catTitle}</p>
          ${blurb ? `<p class="oc-card__terms" dir="auto" lang="${Locale.lang()}">${blurb}</p>` : ''}
          <div class="oc-card__footer">
            <span class="oc-card__pct"><i class="fa-solid fa-tags"></i> ${esc(offersCount)} ${Locale.get('Offers')}</span>
            ${ratingHTML}
          </div>
        </div>
      </div>
    `;
  },

  // بناء قسم الكاتيجوري الجديد بالخلفية الملونة والصندوق الأبيض
  _buildSwiperSection(cat, vendors) {
    const section = document.createElement('div');
    // إضافة كلاس اللون المخصص للكاتيجوري
    section.className = `admin-section admin-section--${cat}`;
    const title = this._catName(cat);
    const meta = this._catMeta(cat);

    section.innerHTML = `
      <div class="admin-section__inner">
        <div class="admin-section__header">
          <h2 class="admin-section__title">${title}</h2>
          <a href="offers.html?cat=${cat}" class="dash-section__link">${Locale.get('See All')}</a>
          <p class="admin-section__hook">${meta.hook}</p>
        </div>
        <div class="admin-section__white-box">
          <div class="swiper row-swiper swiper-${cat}" style="padding: 0 var(--sp-4);">
            <div class="swiper-wrapper">
              ${vendors.map(v => `
                <div class="swiper-slide">
                  ${this._buildOfferCardHTML(v)}
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      </div>
    `;
    return section;
  },

  // تحويل أفضل المتاجر لـ Swiper بدلاً من Grid
  _buildTopVendorsSection() {
    const section = document.createElement('div');
    section.style.marginTop = 'var(--sp-8)';
    section.style.marginBottom = 'var(--sp-6)';
    const topVendorsData = Store.getVendors().slice(0, 10);

    section.innerHTML = `
      <div class="carousel-header" style="padding: 0 var(--page-pad); margin-bottom: var(--sp-4);">
        <h2 class="dash-section__title" style="font-size: var(--font-xl);">${Locale.get('Top Vendors')}</h2>
      </div>
      <div class="swiper top-vendors-swiper">
        <div class="swiper-wrapper">
          ${topVendorsData.map(v => `
            <div class="swiper-slide">
              <div class="top-vendor-item" data-vendor-id="${esc(v.id)}" style="background-image:url(${esc(v.cover)});" title="${esc(Locale.field(v,'name'))}"></div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
    return section;
  },

  _buildGridHTML(vendors) {
    if (!vendors.length) {
      return `
        <div style="text-align:center; padding:4rem 1rem; color:var(--color-text-muted);">
          <i class="fa-solid fa-store-slash" style="font-size:2.5rem; opacity:.35; margin-bottom:1rem;"></i>
          <p style="font-weight:700;">${Locale.get('No results found')}</p>
        </div>`;
    }
    return `
      <div class="cat-detail-grid">
        ${vendors.map(v => this._buildOfferCardHTML(v)).join('')}
      </div>
    `;
  },

  _initSwipers() {
    // تفعيل سلايدرات الأقسام
    this.ADMIN_CHOSEN_CATEGORIES.forEach(cat => {
      const selector = `.swiper-${cat}`;
      if (document.querySelector(selector)) {
        const swiper = new Swiper(selector, {
          slidesPerView: 'auto',
          spaceBetween: 16,
          freeMode: true,
        });
        this._swipers.push(swiper);
      }
    });

    // تفعيل سلايدر المتاجر الأفضل
    if (document.querySelector('.top-vendors-swiper')) {
      const topSwiper = new Swiper('.top-vendors-swiper', {
        slidesPerView: 'auto',
        spaceBetween: 14,
        freeMode: true,
      });
      this._swipers.push(topSwiper);
    }
  },

  _bindSearch() {
    const input = document.getElementById('vendorSearchInput');
    if (input) {
      input.addEventListener('input', (e) => {
        this._q = e.target.value.trim();
        if (this._q) {
          window.history.replaceState({}, '', 'offers.html');
        }
        this.render();
      });
    }
  },

  _bindOfferClicks() {
    document.querySelectorAll('.oc-card[data-vendor-id], .top-vendor-item').forEach(card => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('.premium-offer__fav')) return;
        if (!SubController.isActive()) {
          Toast.show('اشتراكك غير نشط. يرجى التجديد أولاً.', 3000, 'error');
          SubPromoModal.open();
          return;
        }
        const vid = card.dataset.vendorId;
        if (vid) window.location.href = `vendor-details.html?id=${vid}`;
      });
    });
    document.querySelectorAll('.premium-offer__fav').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const vid = btn.dataset.vendorId;
        if (!vid) return;
        const nowFav = Store.toggleFavorite(vid);
        btn.classList.toggle('is-favorited', nowFav);
        btn.classList.add('premium-offer__fav--pop');
        setTimeout(() => btn.classList.remove('premium-offer__fav--pop'), 400);
        NavCtrl.updateFavCount();
        Toast.show(nowFav ? 'Added to favorites!' : 'Removed from favorites.', 1500);
      });
    });
  },

  _destroySwipers() {
    this._swipers.forEach(s => {
      if (s && typeof s.destroy === 'function') s.destroy(true, true);
    });
    this._swipers = [];
  }
};

/* ============================================================
   ORDERS CONTROLLER
   ============================================================ */
const OrdersCtrl = {
  init() {
    this._renderOrders();
  },

  _renderOrders() {
    const history = Store.discountHistory();
    const emptyState = document.getElementById('ordersEmptyState');
    const ordersContainer = document.getElementById('ordersContainer');
    const ordersList = document.getElementById('ordersList');
    const ordersCountEl = document.getElementById('ordersCount');
    const totalSavedEl = document.getElementById('totalSaved');
    const totalOrdersEl = document.getElementById('totalOrders');

    const totalSaved = history.reduce((sum, order) => sum + (order.savedAmount || 0), 0);
    const totalOrders = history.length;

    if (totalSavedEl) totalSavedEl.textContent = `EGP ${totalSaved}`;
    if (totalOrdersEl) totalOrdersEl.textContent = totalOrders;
    if (ordersCountEl) {
      const ordersText = totalOrders === 1 ? '1 order' : `${totalOrders} orders`;
      ordersCountEl.textContent = Locale.isAr() ? (totalOrders === 1 ? 'طلب واحد' : `${totalOrders} طلبات`) : ordersText;
    }

    if (!history || history.length === 0) {
      if (emptyState) emptyState.style.display = 'flex';
      if (ordersContainer) ordersContainer.style.display = 'none';
      return;
    }

    if (emptyState) emptyState.style.display = 'none';
    if (ordersContainer) ordersContainer.style.display = 'block';

    ordersList.innerHTML = history.map((order, index) => this._buildOrderCard(order, index)).join('');
  },

  _resolveOrderHref(order) {
    if (order.offerId) return `offer-detail.html?offerId=${order.offerId}`;
    let vid = order.vendorId;
    if (!vid && order.vendor) {
      const matchedVendor = Store.getVendors().find(v =>
        v.id === order.vendor ||
        v.name === order.vendor ||
        v.name_en === order.vendor ||
        v.name_ar === order.vendor
      );
      if (matchedVendor) vid = matchedVendor.id;
    }
    return vid ? `offer-detail.html?id=${vid}` : null;
  },

  _buildOrderCard(order, index) {
    const href = this._resolveOrderHref(order);
    const vendorName = Locale.isAr() ? (order.vendorAr || order.vendor) : order.vendor;
    const category = Locale.get(order.category.charAt(0).toUpperCase() + order.category.slice(1));
    const date = order.date || new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

    const coverImg = order.offerImage || order.cover || 'assets/images/placeholder-image.png';
    const offerTitle = order.offerTitle || '';

    const cardContent = `
      <div class="order-card__node" aria-hidden="true">
        <div class="order-card__dot"></div>
        <span class="order-card__date">${date}</span>
      </div>
      <div class="order-card__body">
        <div class="order-card__cover" style="background-image: url('${coverImg}')"></div>
        <div class="order-card__content">
          <h3 class="order-card__vendor">${offerTitle ? `${vendorName} — ${offerTitle}` : vendorName}</h3>
          <p class="order-card__category">${category}</p>
          <div class="order-card__prices">
            <span class="order-card__original">EGP ${order.originalPrice || 0}</span>
            <span class="order-card__badge">${order.discountPct || 20}% OFF</span>
            <span class="order-card__saved">-EGP ${order.savedAmount || 0}</span>
          </div>
        </div>
      </div>
    `;

    if (href) {
      return `
        <a href="${href}" class="order-card animate-fade-in" style="animation-delay: ${index * 0.05}s">
          ${cardContent}
        </a>
      `;
    }

    return `
      <div class="order-card animate-fade-in" style="animation-delay: ${index * 0.05}s">
        ${cardContent}
      </div>
    `;
  }
};

/* ============================================================
   REFERRAL CONTROLLER
   ============================================================ */
const ReferralCtrl = {
  init() {
    this._populateCode();
    this._renderFriends();
    this._renderEarnings();
    this._bindCopy();
    this._bindShareBtns();
  },

  _populateCode() {
    const user = Store.user();
    ['referralCode', 'heroReferralCode'].forEach(id => {
      const el = document.getElementById(id);
      if (el && user?.referralCode) el.textContent = user.referralCode;
    });
  },

  _renderEarnings() {
    const friends = Store.myReferrals();
    const paid = friends.filter(f => f.status === 'paid');
    const pending = friends.filter(f => f.status === 'pending');
    const totalEarn = paid.length * REFERRAL_BONUS;
    const pendEarn = pending.length * REFERRAL_BONUS;
    const pct = Math.min(100, Math.round((friends.length / MILESTONE_COUNT) * 100));

    const $ = id => document.getElementById(id);

    const totalEl = $('totalEarnings');
    const friendsEl = $('friendsReferred');
    const pendingEl = $('pendingEarnings');
    const fillEl = document.querySelector('.earnings-progress .progress-fill');
    const progHeader = document.querySelector('.earnings-progress .progress-header');

    if (totalEl) Counter.observe(totalEl, totalEarn, 'EGP ');
    if (friendsEl) Counter.observe(friendsEl, friends.length);
    if (pendingEl) Counter.observe(pendingEl, pendEarn, 'EGP ');
    if (fillEl) {
      setTimeout(() => { fillEl.style.width = pct + '%'; }, 300);
    }
    if (progHeader) {
      const nextMilestone = Math.ceil(friends.length / MILESTONE_COUNT) * MILESTONE_COUNT || MILESTONE_COUNT;
      progHeader.children[0].textContent = `Next milestone: ${nextMilestone} referrals`;
      progHeader.children[1].textContent = `${friends.length} / ${nextMilestone}`;
    }
  },

  _renderFriends() {
    const listEl = document.getElementById('referredList');
    if (!listEl) return;
    const friends = Store.myReferrals();
    listEl.innerHTML = '';

    if (!friends.length) {
      listEl.innerHTML = `
        <div class="referred-empty" style="text-align:center;padding:3rem 1rem;">
          <i class="fa-solid fa-user-plus" style="font-size:2rem;color:var(--color-text-muted);opacity:.4;display:block;margin-bottom:.75rem;"></i>
          <p>${Locale.get('No referrals yet. Share your code to earn rewards!')}</p>
        </div>`;
      return;
    }

    const frag = document.createDocumentFragment();
    const sortedFriends = [...friends].sort((a, b) => new Date(b.date) - new Date(a.date));
    sortedFriends.forEach((f, i) => {
      const el = document.createElement('div');
      el.className = 'referred-item animate-fade-in';
      el.style.animationDelay = `${i * 0.06}s`;
      el.setAttribute('role', 'listitem');
      el.innerHTML = `
        <div class="referred-avatar" aria-hidden="true">${esc(f.initial)}</div>
        <div class="referred-info">
          <p class="referred-name">${esc(f.name)}</p>
          <p class="referred-date">${esc(f.date)}</p>
        </div>
        <span class="referred-status referred-status--${esc(f.status)}">
          ${f.status === 'paid' ? '+EGP ' + esc(REFERRAL_BONUS) : esc(Locale.get('Pending'))}
        </span>`;
      frag.appendChild(el);
    });
    listEl.appendChild(frag);
  },

  _copyToClipboard(text) {
    return navigator.clipboard.writeText(text).catch(() => {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.cssText = 'position:fixed;opacity:0;';
      document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); document.body.removeChild(ta);
    });
  },

  _bindCopy() {
    const bind = (btnId, codeId, iconId, labelId) => {
      const btn = document.getElementById(btnId);
      const codeEl = document.getElementById(codeId);
      if (!btn || !codeEl) return;
      btn.addEventListener('click', () => {
        const code = codeEl.textContent.trim();
        this._copyToClipboard(code);
        const iconEl = document.getElementById(iconId);
        const labelEl = document.getElementById(labelId);
        if (iconEl) iconEl.className = 'fa-solid fa-check';
        if (labelEl) labelEl.textContent = 'Copied!';
        Toast.show(Locale.get('Referral code copied!'));
        setTimeout(() => {
          if (iconEl) iconEl.className = 'fa-regular fa-copy';
          if (labelEl) labelEl.textContent = 'Copy';
        }, 2000);
      });
    };
    bind('copyCodeBtn', 'referralCode', 'copyIcon', 'copyLabel');
  },

  _bindShareBtns() {
    const user = Store.user();
    const code = user?.referralCode || 'XDEAL-DEMO';
    const msg = `Join X Deal and save on everything! Use code ${code} at signup: https://xdeal.app/register?ref=${code}`;

    document.querySelectorAll('.share-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.classList.contains('share-btn--whatsapp')) {
          window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
        } else if (btn.classList.contains('share-btn--sms')) {
          window.open(`sms:?body=${encodeURIComponent(msg)}`, '_self');
        } else if (btn.classList.contains('share-btn--link')) {
          this._copyToClipboard(msg).then(() => Toast.show(Locale.get('Link copied!')));
        }
      });
    });
  },
};


/* ============================================================
   PROFILE CONTROLLER
   ============================================================ */
const ProfileCtrl = {
  _editMode: false,
  _notifEnabled: true,

  populate(user, sub) {
    if (!user) return;
    const initial = user.name.charAt(0).toUpperCase();
    const $ = id => document.getElementById(id);
    const $t = (id, val) => { const el = $(id); if (el) el.textContent = val; };

    /* Avatar + greeting */
    ['topNavAvatar', 'profileAvatar'].forEach(id => $t(id, initial));
    $t('heroUsername', user.name.split(' ')[0]);
    const heroAv = $('heroAvatar');
    if (heroAv) { const sp = heroAv.querySelector('span'); if (sp) sp.textContent = initial; }
    const heroGreet = $('heroGreeting');
    if (heroGreet) heroGreet.textContent = this._greeting();

    /* Profile hero */
    $t('profileName', user.name);
    $t('profileEmail', user.email);
    $t('profilePhone', user.phone || 'Not set');
    $t('viewName', user.name);
    $t('viewEmail', user.email);
    $t('viewPhone', user.phone || 'Not set');
    if (user.createdAt) {
      $t('viewMemberSince', new Date(user.createdAt).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }));
    }
    $t('viewMemberId', user.id || '–');

    /* Subscription status */
    const isActive = sub && new Date(sub.endDate) > new Date();
    const days = isActive ? DateUtil.daysLeft(sub.endDate) : 0;
    const totalDays = sub ? Math.ceil((new Date(sub.endDate) - new Date(sub.startDate)) / 86400000) || 30 : 30;
    const used = totalDays - days;
    const pct = Math.min(100, Math.max(0, Math.round((used / totalDays) * 100)));

    if (isActive) {
      $t('profileSubText', 'Premium Member');
      $t('profileSubExpiry', `Expires ${DateUtil.format(sub.endDate)} · ${days}d left`);
      const pill = $('profileSubPill');
      if (pill) { pill.textContent = '✓ Active'; pill.className = 'sub-status-pill sub-status-pill--active'; }
      const bar = $('membBarFill');
      if (bar) { setTimeout(() => { bar.style.width = pct + '%'; }, 500); }
      $t('membPlan', 'Premium Member');
      $t('membDays', `${days} days remaining`);
      const st = $('membStatus');
      if (st) st.innerHTML = '<i class="fa-solid fa-circle-check"></i> <span>Active</span>';
    } else {
      $t('profileSubText', 'No Active Plan');
      $t('profileSubExpiry', 'Subscribe to unlock discounts');
      const pill = $('profileSubPill');
      if (pill) { pill.textContent = '✕ Inactive'; pill.className = 'sub-status-pill sub-status-pill--inactive'; }
      $t('membPlan', 'No Active Plan');
      $t('membDays', 'Subscribe to unlock');
      const st = $('membStatus');
      if (st) st.innerHTML = '<i class="fa-solid fa-circle-xmark" style="color:var(--color-danger)"></i> <span>Inactive</span>';
    }

    /* Dashboard stats with animated counters */
    const discHistory = Store.discountHistory();
    const myRefs = Store.myReferrals();
    const totalSaved = discHistory.reduce((s, d) => s + d.savedAmount, 0);
    const monthSaved = discHistory.filter(d => {
      try { return new Date(d.date).getMonth() === new Date().getMonth(); } catch { return false; }
    }).reduce((s, d) => s + d.savedAmount, 0);
    const referrals = myRefs.length;
    const earned = myRefs.filter(f => f.status === 'paid').length * REFERRAL_BONUS;

    const statTotalSaved = $('statTotalSaved');
    const statThisMonth = $('statThisMonth');
    const statReferrals = $('statReferrals');
    const statEarned = $('statEarned');

    if (statTotalSaved) Counter.observe(statTotalSaved, totalSaved, 'EGP ');
    if (statThisMonth) Counter.observe(statThisMonth, monthSaved, 'EGP ');
    if (statReferrals) Counter.observe(statReferrals, referrals);
    if (statEarned) Counter.observe(statEarned, earned, 'EGP ');

    const actBadge = $('activityBadge');
    if (actBadge) actBadge.textContent = `${discHistory.length + myRefs.filter(f => f.status === 'paid').length} items`;

    /* Referral code */
    ['referralCode', 'heroReferralCode'].forEach(id => {
      const el = $(id);
      if (el && user.referralCode) el.textContent = user.referralCode;
    });

    /* Sub expiry notice */
    SubController.updateExpiryNotice(sub);

    /* Sub info block and history */
    this._renderSubInfo(sub);
    this._renderDiscountHistory();
    this._renderRecentActivity();
    this._bindEditToggle(user);
    this._bindNotifToggle();

    /* Stats quad on profile */
    const statSaved = $('statSaved');
    const statVisit = $('statVisits');
    const statRefEarn = $('statRefEarnings');
    const statRefCount = $('statRefCount');
    if (statSaved) Counter.observe(statSaved, totalSaved, 'EGP ');
    if (statVisit) Counter.observe(statVisit, discHistory.length);
    if (statRefEarn) Counter.observe(statRefEarn, earned, 'EGP ');
    if (statRefCount) Counter.observe(statRefCount, referrals);
  },

  _renderSubInfo(sub) {
    const infoBlock = document.getElementById('profileSubInfoBlock');
    const progWrap = document.getElementById('profileSubProgress');
    const histWrap = document.getElementById('subHistoryItems');
    const isActive = sub && new Date(sub.endDate) > new Date();

    if (infoBlock) {
      if (isActive) {
        const days = DateUtil.daysLeft(sub.endDate);
        const elapsed = SUBSCRIPTION_DAYS - days;
        const pct = Math.min(100, Math.round((elapsed / SUBSCRIPTION_DAYS) * 100));
        infoBlock.innerHTML = `
          <div class="sub-info-row">
            <div class="sub-info-item"><span class="sub-info-label">Plan</span><span class="sub-info-val">Premium Monthly</span></div>
            <div class="sub-info-item"><span class="sub-info-label">Amount Paid</span><span class="sub-info-val">EGP ${sub.amount}</span></div>
          </div>
          <div class="sub-info-row">
            <div class="sub-info-item"><span class="sub-info-label">Start Date</span><span class="sub-info-val">${DateUtil.format(sub.startDate)}</span></div>
            <div class="sub-info-item"><span class="sub-info-label">Expiry Date</span><span class="sub-info-val">${DateUtil.format(sub.endDate)}</span></div>
          </div>`;
        if (progWrap) {
          progWrap.innerHTML = `
            <div class="sub-progress-wrap">
              <div class="sub-progress-label">
                <span>${elapsed} of ${SUBSCRIPTION_DAYS} days used</span>
                <span class="sub-days-left">${days} days remaining</span>
              </div>
              <div class="progress-bar sub-prog-bar" role="progressbar"
                   aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
                <div class="progress-fill" style="width:${pct}%;"></div>
              </div>
            </div>`;
        }
      } else {
        infoBlock.innerHTML = `
          <div class="sub-no-plan">
            <i class="fa-solid fa-circle-xmark"></i>
            <p>No active subscription</p>
            <small>Subscribe to access discounts at 500+ vendors.</small>
          </div>`;
        if (progWrap) progWrap.innerHTML = '';
      }
    }

    if (histWrap) {
      if (isActive) {
        histWrap.innerHTML = `
          <div class="sub-hist-item">
            <div class="sub-hist-dot"></div>
            <div class="sub-hist-info">
              <p class="sub-hist-date">${DateUtil.format(sub.startDate)} – ${DateUtil.format(sub.endDate)}</p>
              <p class="sub-hist-plan">Premium Monthly · EGP ${sub.amount}</p>
            </div>
            <span class="sub-hist-status">Current</span>
          </div>
          <div class="sub-hist-item">
            <div class="sub-hist-dot sub-hist-dot--old"></div>
            <div class="sub-hist-info">
              <p class="sub-hist-date">May 22, 2024 – Jun 21, 2024</p>
              <p class="sub-hist-plan">Premium Monthly · EGP ${sub.amount}</p>
            </div>
            <span class="sub-hist-status sub-hist-status--expired">Expired</span>
          </div>`;
      } else {
        histWrap.innerHTML = '<p class="sub-hist-empty" style="color:var(--color-text-muted);padding:1rem 0;font-size:.875rem;">No subscription history yet.</p>';
      }
    }
  },

  _renderDiscountHistory() {
    const list = document.getElementById('discountHistoryList');
    const totalEl = document.getElementById('historyTotalSaved');
    const countEl = document.getElementById('historyBadgeCount');
    if (!list) return;

    const history = Store.discountHistory();
    const total = history.reduce((s, d) => s + d.savedAmount, 0);
    if (totalEl) totalEl.textContent = `EGP ${total}`;
    if (countEl) countEl.textContent = `${history.length} visits`;

    const frag = document.createDocumentFragment();
    const sortedHistory = [...history].sort((a, b) => new Date(b.date) - new Date(a.date));
    sortedHistory.forEach(d => {
      const el = document.createElement('div');
      el.className = 'dh-item';
      el.setAttribute('role', 'listitem');
        const dhCover = esc(d.offerImage || d.cover || '');
        el.innerHTML = `
        <div class="dh-icon" aria-hidden="true" style="background-image:url(${dhCover})"></div>
        <div class="dh-info">
          <p class="dh-vendor">${esc(d.offerTitle ? `${d.vendor} — ${d.offerTitle}` : d.vendor)}</p>
          <p class="dh-meta">${esc(d.date)} &middot; ${esc(d.discountPct)}% off &middot; EGP ${esc(d.originalPrice)}</p>
        </div>
        <div class="dh-saved">
          <span class="dh-saved-amount">-EGP ${esc(d.savedAmount)}</span>
          <span class="dh-saved-label">saved</span>
        </div>`;
      const dlBtn = document.createElement('button');
      dlBtn.type = 'button';
      dlBtn.className = 'dh-dl';
      dlBtn.title = 'تحميل الفاتورة PDF';
      dlBtn.setAttribute('aria-label', 'تحميل الفاتورة');
      dlBtn.innerHTML = '<i class="fa-solid fa-file-pdf" aria-hidden="true"></i>';
      dlBtn.addEventListener('click', () => this._downloadOrderPdf(d));
      el.appendChild(dlBtn);
      frag.appendChild(el);
    });
    list.innerHTML = '';
    list.appendChild(frag);
  },

  /** Build + download a PDF invoice for one order entry (M6). */
  _downloadOrderPdf(d) {
    if (typeof PdfCtrl === 'undefined' || !PdfCtrl.invoice) {
      Toast.show('مكوّن الفواتير غير متاح.', 3000, 'error');
      return;
    }
    const txn = Store.getTransactions().find(t => t.id === d.id) || null;
    const vendor = txn ? Store.getVendors().find(x => x.id === txn.vendorId) : null;
    const branchName = (vendor && vendor.branches && vendor.branches[0] && vendor.branches[0].name) || '';
    const user = Store.user();
    const net = (Number(txn?.originalPrice ?? d.originalPrice) || 0) - (Number(txn?.savedAmount ?? d.savedAmount) || 0);
    const methodLabels = { customer_scan: 'مسح QR', guest: 'زائر', qr: 'مسح QR' };

    let qrText = d.id || 'XDeal';
    if (vendor && typeof EMVQR !== 'undefined' && typeof EMVQR.build === 'function') {
      qrText = EMVQR.build({
        merchantId: vendor.id,
        merchantName: vendor.name_en || vendor.name_ar || 'Store',
        city: branchName,
        amount: net,
        txnRef: d.id,
        storeLabel: branchName,
      });
    }

    const ok = PdfCtrl.invoice({
      invoiceNo: d.id || '—',
      filename: 'XDeal-Invoice-' + (d.id || 'order'),
      date: d.date,
      vendorName: d.vendor,
      branchName,
      customerLine: user ? `${user.name || '—'} (${user.email || '—'})` : '—',
      methodLabel: txn ? (methodLabels[txn.method] || txn.method) : 'مسح QR',
      cashierName: txn?.cashierName || '—',
      originalPrice: txn?.originalPrice ?? d.originalPrice,
      discountPct: txn?.discountPct ?? d.discountPct,
      savedAmount: txn?.savedAmount ?? d.savedAmount,
      offerTitle: d.offerTitle || null,
      qrText,
    });
    if (!ok) Toast.show('تعذر توليد ملف PDF.', 3000, 'error');
  },

  _renderRecentActivity() {
    const listEl = document.querySelector('.activity-list');
    if (!listEl) return;

    const discHistory = Store.discountHistory();
    const myRefs = Store.myReferrals().filter(f => f.status === 'paid');

    let activities = [];
    discHistory.forEach(d => {
      activities.push({
        type: 'discount',
        name: d.vendor,
        date: d.date,
        rawDate: new Date(d.date),
        amount: d.savedAmount,
        icon: 'fa-scissors',
        color: 'purple'
      });
    });

    myRefs.forEach(f => {
      activities.push({
        type: 'referral',
        name: 'Referral Bonus',
        date: f.date,
        rawDate: new Date(f.date),
        amount: REFERRAL_BONUS,
        icon: 'fa-user-plus',
        color: 'blue'
      });
    });

    activities.sort((a, b) => b.rawDate - a.rawDate);

    listEl.innerHTML = '';
    if (activities.length === 0) {
      listEl.innerHTML = '<p style="text-align:center;color:var(--color-text-muted);padding:1rem;">No recent activity.</p>';
      return;
    }

    const frag = document.createDocumentFragment();
    activities.slice(0, 5).forEach((act, i) => {
      const el = document.createElement('div');
      el.className = 'activity-item animate-fade-in';
      el.setAttribute('role', 'listitem');
      el.style.animationDelay = `${i * 0.06}s`;

      const amountCls = act.type === 'discount' ? 'activity-amount--saved' : 'activity-amount--earned';
      const sign = act.type === 'discount' ? '-' : '+';

      el.innerHTML = `
        <div class="activity-icon activity-icon--${esc(act.color)}" aria-hidden="true"><i class="fa-solid ${esc(act.icon)}"></i></div>
        <div class="activity-info">
          <p class="activity-name">${esc(act.name)}</p>
          <p class="activity-date">${esc(act.date)}</p>
        </div>
        <p class="activity-amount ${amountCls}">${sign}EGP ${esc(act.amount)}</p>
      `;
      frag.appendChild(el);
    });
    listEl.appendChild(frag);
  },


  _bindEditToggle(user) {
    const toggleBtn = document.getElementById('editToggleBtn');
    const viewMode = document.getElementById('accountViewMode');
    const editForm = document.getElementById('editAccountForm');
    const cancelBtn = document.getElementById('cancelEditBtn');
    const toggleIcon = document.getElementById('editToggleIcon');
    const toggleLbl = document.getElementById('editToggleLabel');
    if (!toggleBtn) return;

    const enterEdit = () => {
      viewMode?.classList.add('hidden');
      editForm?.classList.remove('hidden');
      if (toggleIcon) toggleIcon.className = 'fa-solid fa-xmark';
      if (toggleLbl) toggleLbl.textContent = 'Cancel';
      const u = Store.user() || user;
      const ni = document.getElementById('editName'); if (ni) ni.value = u.name || '';
      const pi = document.getElementById('editPhone'); if (pi) pi.value = u.phone || '';
      editForm?.querySelector('input')?.focus();
    };

    const exitEdit = () => {
      viewMode?.classList.remove('hidden');
      editForm?.classList.add('hidden');
      if (toggleIcon) toggleIcon.className = 'fa-regular fa-pen-to-square';
      if (toggleLbl) toggleLbl.textContent = 'Edit';
      this._editMode = false;
    };

    toggleBtn.addEventListener('click', () => {
      this._editMode = !this._editMode;
      this._editMode ? enterEdit() : exitEdit();
    });
    cancelBtn?.addEventListener('click', exitEdit);

    editForm?.addEventListener('submit', async e => {
      e.preventDefault();
      const saveBtn = document.getElementById('saveAccountBtn');
      const nameVal = document.getElementById('editName')?.value.trim();
      const phoneVal = document.getElementById('editPhone')?.value.trim();
      if (!nameVal || nameVal.length < 2) { Toast.show('Please enter a valid name.', 2500, 'error'); return; }
      AuthController._setLoading(saveBtn, true);
      // @API_HOOK – PATCH /api/users/:id
      await AuthController._delay(900);
      const u = Store.user() || {};
      u.name = nameVal;
      u.phone = phoneVal || u.phone;
      Store.set(LS_USER, u);
      AuthController._setLoading(saveBtn, false);
      this.populate(u, Store.sub());
      exitEdit();
      Toast.show('Account updated successfully!');
    });
  },

  _bindNotifToggle() {
    const toggle = document.getElementById('notifToggle');
    if (!toggle) return;
    toggle.classList.add('toggle--on');
    toggle.setAttribute('aria-checked', 'true');
    const doToggle = () => {
      this._notifEnabled = !this._notifEnabled;
      toggle.classList.toggle('toggle--on', this._notifEnabled);
      toggle.classList.toggle('toggle--off', !this._notifEnabled);
      toggle.setAttribute('aria-checked', String(this._notifEnabled));
      Toast.show(Locale.get(this._notifEnabled ? 'Notifications enabled' : 'Notifications disabled'), 1800);
    };
    toggle.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); doToggle(); });
    toggle.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); doToggle(); } });
  },

  _greeting() {
    const h = new Date().getHours();
    const key = h < 12 ? 'Good morning,' : (h < 18 ? 'Good afternoon,' : 'Good evening,');
    return Locale.get(key);
  },
};


/* ============================================================
   OFFER DETAIL CONTROLLER (with coupon usage)
   ============================================================ */
const OfferDetailCtrl = {
  _currentOffer: null,
  _currentVendor: null,

  init() {
    const params = new URLSearchParams(window.location.search);
    const offerId = params.get('offerId');
    const vendorId = params.get('id');



    if (offerId) {
      const offer = Store.getOfferById(offerId);
      if (!offer) { this._notFound(); return; }
      this._currentOffer = offer;
      this._currentVendor = offer.vendor ? Store.getVendors().find(v => v.id === offer.vendorId) : null;
      if (!this._currentVendor && offer.vendor) {
        this._currentVendor = offer.vendor;
      }
      this._renderOffer(offer);
    } else if (vendorId) {
      const vendor = Store.getVendors().find(v => v.id === vendorId);
      if (!vendor) { this._notFound(); return; }
      this._currentVendor = vendor;
      this._renderVendor(vendor);
    } else {
      this._notFound();
      return;
    }

    this._bindTabs();
    this._bindUseCTA();
    this._bindShareFav();
  },

  _esc(s) {
    if (s == null) return '';
    const d = document.createElement('div');
    d.appendChild(document.createTextNode(String(s)));
    return d.innerHTML;
  },

  _bindShareFav() {
    const v = this._currentVendor;
    if (!v) return;
    const shareBtn = document.getElementById('offerDetailShareBtn');
    if (shareBtn) {
      shareBtn.addEventListener('click', () => {
        const url = window.location.href;
        if (navigator.share) {
          navigator.share({ title: v.name, url }).catch(() => {});
        } else {
          navigator.clipboard?.writeText(url).then(() => Toast.show('تم نسخ الرابط!')).catch(() => {});
        }
      });
    }
    const favBtn = document.getElementById('offerDetailFavBtn');
    if (favBtn) {
      const updateFav = () => {
        const isFav = Store.isFavorite(v.id);
        favBtn.innerHTML = isFav ? '<i class="fa-solid fa-heart" style="color:var(--color-danger);"></i>' : '<i class="fa-regular fa-heart"></i>';
      };
      updateFav();
      favBtn.addEventListener('click', () => {
        Store.toggleFavorite(v.id);
        updateFav();
        favBtn.classList.add('premium-offer__fav--pop');
        setTimeout(() => favBtn.classList.remove('premium-offer__fav--pop'), 400);
        NavCtrl.updateFavCount();
      });
    }
  },

  _notFound() {
    const body = document.getElementById('offerDetailBody');
    if (body) body.innerHTML = `
      <div style="text-align:center;padding:6rem 1rem;">
        <i class="fa-solid fa-circle-exclamation" style="font-size:3rem;color:var(--color-danger);display:block;margin-bottom:1rem;"></i>
        <h2>العرض غير متوفر</h2>
        <p style="margin:.75rem 0 1.5rem;color:var(--color-text-muted);">هذا العرض غير موجود أو تم إزالته.</p>
        <a href="offers.html" style="color:var(--color-primary);font-weight:700;">&rarr; العودة للعروض</a>
      </div>`;
  },

  _renderOffer(o) {
    const v = o.vendor || this._currentVendor;
    if (!v) { this._notFound(); return; }

    const heroEl = document.getElementById('offerDetailHero');
    const img = o.image || v.cover || 'assets/images/placeholder-image.png';
    if (heroEl) heroEl.style.backgroundImage = `url(${String(img).replace(/["']/g, '')})`;

    const $t = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };

    const pct = o.discount || (o.tiers && o.tiers.length ? o.tiers[0].discount : 0);
    $t('offerDetailBadgeVal', pct);
    $t('offerDetailName', o.title);
    $t('offerDetailCat', v.name);
    $t('offerDetailValidity', o.endDate ? `ينتهي في: ${o.endDate}` : 'ساري حتى إشعار آخر');

    const branchesEl = document.getElementById('offerDetailBranches');
    if (branchesEl) {
      if (v.branches && v.branches.length > 0) {
        const filtered = o.branchIds && o.branchIds.length
          ? v.branches.filter((b, i) => o.branchIds.includes(String(i)) || o.branchIds.includes(i))
          : v.branches;
        if (filtered.length) {
          branchesEl.innerHTML = filtered.map(b => `
            <div class="branch-item">
              <h4>${this._esc(b.name || 'فرع')}</h4>
              <p>${this._esc(b.address || '')}</p>
              ${b.phone ? `<p><i class="fa-solid fa-phone"></i> ${this._esc(b.phone)}</p>` : ''}
              ${b.hours ? `<p><i class="fa-solid fa-clock"></i> ${this._esc(b.hours)}</p>` : ''}
            </div>
          `).join('');
        } else {
          branchesEl.innerHTML = '<p style="padding:var(--sp-4);text-align:center;color:var(--color-text-muted);">لا توجد فروع متاحة لهذا العرض.</p>';
        }
      } else {
        branchesEl.innerHTML = '<p style="padding:var(--sp-4);text-align:center;color:var(--color-text-muted);">لا توجد فروع متاحة.</p>';
      }
    }

    const termsEl = document.getElementById('offerDetailTerms');
    if (termsEl) {
      if (o.terms && o.terms.trim()) {
        termsEl.innerHTML = o.terms.split('\n').map(t => `<li>${this._esc(t)}</li>`).join('');
      } else {
        termsEl.innerHTML = `
          <li>العرض ساري للطلبات داخل الفروع المحددة فقط.</li>
          <li>يجب إظهار الـ QR Code قبل طلب الفاتورة.</li>
          <li>لا يمكن دمج هذا العرض مع عروض أخرى.</li>`;
      }
    }

    const infoEl = document.getElementById('offerDetailInfo');
    if (infoEl) {
      infoEl.innerHTML = `
        <div class="od-info-card">
          <div class="od-info-name" dir="auto" lang="${Locale.lang()}">${this._esc(Locale.field(v, 'name') || '—')}</div>
          ${v.name_ar ? `<div class="od-info-name-ar" dir="auto">${this._esc(v.name_ar)}</div>` : ''}
          ${v.phone ? `<div class="od-info-row"><i class="fa-solid fa-phone"></i> ${this._esc(v.phone)}</div>` : ''}
          ${v.socialLink ? `<div class="od-info-row"><i class="fa-solid fa-link"></i> <a href="${this._esc(v.socialLink)}" target="_blank" rel="noopener">${this._esc(v.socialLink)}</a></div>` : ''}
          <div class="od-info-row"><i class="fa-regular fa-tag"></i> ${this._esc(v.category || '—')}</div>
        </div>`;
    }

    this._renderOfferCoupons(o, v);
    document.title = `${this._esc(Locale.field(o, 'title'))} – X Deal`;
  },

  _renderOfferCoupons(o, v) {
    const container = document.getElementById('couponsList');
    if (!container) return;

    const pct = o.discount || (o.tiers && o.tiers.length ? o.tiers[0].discount : 0);
    const expiry = o.endDate || 'ساري';

    let html = '';
    if (o.tiers && o.tiers.length > 1) {
      o.tiers.sort((a, b) => a.minAmount - b.minAmount).forEach((tier, idx) => {
        html += `
        <div class="coupon-card coupon-card--special" data-vendor-id="${esc(v.id)}" data-offer-id="${esc(o.id)}">
          <div class="coupon-action-side">
            <button class="coupon-add-btn use-discount-trigger" aria-label="Use Coupon">
              <i class="fa-solid fa-plus"></i>
            </button>
          </div>
          <div class="coupon-content">
            <h3 class="coupon-title">المستوى ${idx + 1}: خصم ${esc(tier.discount)}%</h3>
            <p class="coupon-desc">للطلبات التي تبدأ من ${esc(tier.minAmount)} ج.م</p>
            <div class="coupon-meta">
              <span class="coupon-expiry">الانتهاء: ${esc(expiry)}</span>
            </div>
          </div>
        </div>`;
      });
    } else {
      html = `
      <div class="coupon-card" data-vendor-id="${esc(v.id)}" data-offer-id="${esc(o.id)}">
        <div class="coupon-action-side">
          <button class="coupon-add-btn use-discount-trigger" aria-label="Use Coupon">
            <i class="fa-solid fa-plus"></i>
          </button>
        </div>
        <div class="coupon-content">
          <h3 class="coupon-title">خصم ${esc(pct)}%</h3>
          <p class="coupon-desc" dir="auto">خصم مباشر على إجمالي الفاتورة داخل فروع ${esc(Locale.field(v, 'name'))}.</p>
          <div class="coupon-meta">
            <span class="coupon-expiry">الانتهاء: ${esc(expiry)}</span>
          </div>
        </div>
      </div>`;
    }

    container.innerHTML = html;
  },

  _renderVendor(v) {
    const heroEl = document.getElementById('offerDetailHero');
    if (heroEl) heroEl.style.backgroundImage = `url(${String(v.cover || '').replace(/["']/g, '')})`;

    const $t = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };

    $t('offerDetailBadgeVal', v.discount);
    $t('offerDetailName', `عروض وتخفيضات ${Locale.field(v, 'name')} بخصم حتى ${v.discount}%`);
    $t('offerDetailCat', Locale.field(v, 'name'));
    $t('offerDetailValidity', `الانتهاء: ${DateUtil.format(v.validUntil || '2026-07-31')}`);

    const branchesEl = document.getElementById('offerDetailBranches');
    if (branchesEl) {
      if (v.branches && v.branches.length > 0) {
        branchesEl.innerHTML = v.branches.map(b => `
          <div class="branch-item">
            <h4>${this._esc(b.name || 'فرع')}</h4>
            <p>${this._esc(b.address || '')}</p>
            ${b.phone ? `<p><i class="fa-solid fa-phone"></i> ${this._esc(b.phone)}</p>` : ''}
            ${b.hours ? `<p><i class="fa-solid fa-clock"></i> ${this._esc(b.hours)}</p>` : ''}
          </div>
        `).join('');
      } else {
        branchesEl.innerHTML = '<p style="padding:var(--sp-4);text-align:center;color:var(--color-text-muted);">لا توجد فروع متاحة.</p>';
      }
    }

    const termsEl = document.getElementById('offerDetailTerms');
    if (termsEl) {
      if (v.terms && v.terms.trim()) {
        termsEl.innerHTML = v.terms.split('\n').map(t => `<li>${this._esc(t)}</li>`).join('');
      } else {
        termsEl.innerHTML = `
          <li>العرض ساري للطلبات داخل الفروع فقط.</li>
          <li>يجب إظهار الـ QR Code قبل طلب الفاتورة.</li>
          <li>لا يمكن دمج هذا العرض مع عروض أخرى.</li>`;
      }
    }

    const infoEl = document.getElementById('offerDetailInfo');
    if (infoEl) {
      infoEl.innerHTML = `
        <div class="od-info-card">
          <div class="od-info-name" dir="auto" lang="${Locale.lang()}">${this._esc(Locale.field(v, 'name') || '—')}</div>
          ${v.name_ar ? `<div class="od-info-name-ar" dir="auto">${this._esc(v.name_ar)}</div>` : ''}
          ${v.phone ? `<div class="od-info-row"><i class="fa-solid fa-phone"></i> ${this._esc(v.phone)}</div>` : ''}
          ${v.socialLink ? `<div class="od-info-row"><i class="fa-solid fa-link"></i> <a href="${this._esc(v.socialLink)}" target="_blank" rel="noopener">${this._esc(v.socialLink)}</a></div>` : ''}
          <div class="od-info-row"><i class="fa-regular fa-tag"></i> ${this._esc(v.category || '—')}</div>
          <div class="od-info-row"><i class="fa-regular fa-calendar"></i> ${v.validUntil ? 'صالح حتى: ' + DateUtil.format(v.validUntil) : 'مستمر'}</div>
        </div>`;
    }

    this._renderVendorCoupons(v);
    document.title = `${this._esc(Locale.field(v, 'name'))} – X Deal`;
  },

  _renderVendorCoupons(v) {
    const container = document.getElementById('couponsList');
    if (!container) return;

    const expiry = DateUtil.format(v.validUntil || '2026-12-31');

    const specialOffers = Store.getOffersForVendor(v.id);
    if (!specialOffers.length) {
      container.innerHTML = '<p class="coupon-empty" style="text-align:center;color:var(--color-text-muted);padding:1rem;">لا توجد عروض متاحة حالياً لهذا المتجر.</p>';
      return;
    }

    let html = '';
    specialOffers.forEach(o => {
      const specialPrice = v.price || 300;
      const specialDisc = Math.floor(specialPrice - (specialPrice * (o.discount / 100)));
      const oExpiry = o.endDate ? DateUtil.format(o.endDate) : expiry;
      html += `
      <div class="coupon-card coupon-card--special" data-offer-id="${esc(o.id)}">
         <div class="coupon-action-side">
            <button class="coupon-add-btn use-discount-trigger" aria-label="Use Coupon">
              <i class="fa-solid fa-plus"></i>
            </button>
         </div>
         <div class="coupon-content">
            <h3 class="coupon-title">${esc(o.title)} – خصم ${esc(o.discount)}%</h3>
            <p class="coupon-desc">${esc(o.terms || 'عرض خاص لفترة محدودة')}</p>
            <div class="coupon-meta">
               <span class="coupon-expiry">الانتهاء: ${esc(oExpiry)}</span>
               <div class="coupon-prices">
                  <span class="c-price-old">${esc(specialPrice)} ج.م</span>
                  <span class="c-price-new">${esc(specialDisc)} ج.م</span>
               </div>
            </div>
         </div>
      </div>`;
    });

    container.innerHTML = html;
  },

  _bindTabs() {
    const tabs = document.querySelectorAll('.od-tab');
    const panes = document.querySelectorAll('.od-tab-pane');

    tabs.forEach(tab => {
      tab.addEventListener('click', () => {
        tabs.forEach(t => t.classList.remove('active'));
        panes.forEach(p => p.classList.remove('active'));
        tab.classList.add('active');
        const targetId = tab.dataset.target;
        const targetPane = document.getElementById(targetId);
        if (targetPane) targetPane.classList.add('active');
      });
    });
  },

  _bindUseCTA() {
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('.use-discount-trigger');
      if (!btn) return;

      if (!SubController.isActive()) {
        Toast.show('اشتراكك غير نشط. يرجى التجديد أولاً.', 3000, 'error');
        SubPromoModal.open();
        return;
      }

      const card = btn.closest('.coupon-card');
      const vendorId = card?.dataset.vendorId;
      const offerId = card?.dataset.offerId;
      let offer = null;
      if (offerId) {
        offer = Store.getOfferById(offerId);
      }
      // Fallback: if no specific offer on card, find first active offer for this vendor
      if (!offer && vendorId) {
        const vendorOffers = Store.getAllOffers().filter(o =>
          o.vendorId === vendorId && (!o.status || o.status === 'active')
        );
        if (vendorOffers.length) offer = vendorOffers[0];
      }
      // Ultimate fallback: build virtual offer from vendor data (for VENDORS[] vendors with no cashier offers)
      if (!offer && vendorId) {
        const v = Store.getVendors().find(x => x.id === vendorId);
        if (v) {
          offer = {
            id: 'virtual-' + vendorId + '-' + Date.now(),
            type: 'bill',
            discount: v.discount || 20,
            price: v.price || 300,
            discountedPrice: Math.round((v.price || 300) * (1 - (v.discount || 20) / 100)),
            title: 'خصم ' + (v.discount || 20) + '%',
            image: v.cover || '',
            vendorId: v.id,
            vendor: v,
          };
        }
      }
      if (vendorId) {
        QRModal.open(vendorId, offer);
      } else {
        QRModal.open();
      }
    });
  }
};


/* ============================================================
   NOTIFICATION BUTTON
   ============================================================ */
const NotifCtrl = {
  init() {
    ['notifBtn', 'notifBtnDesktop', 'topNavNotifBtn'].forEach(id => {
      document.getElementById(id)?.addEventListener('click', () => {
        Toast.show(Locale.get('No new notifications'), 2000);
        document.querySelectorAll('.notif-dot, .top-nav__notif-dot').forEach(d => d.style.display = 'none');
      });
    });
  },
};


/* ============================================================
   LOGOUT
   ============================================================ */
const LogoutCtrl = {
  init() {
    document.getElementById('logoutBtn')?.addEventListener('click', () => {
      Store.remove(LS_USER);
      Store.remove(LS_SUB);
      Store.remove(LS_USER_SESSION);
      Toast.show(Locale.get('You have been logged out.'));
      setTimeout(() => { window.location.href = 'login.html'; }, 800);
    });
  },
};


/* ============================================================
   LANGUAGE PICKER MODAL
   ============================================================ */
const LangPicker = {
  overlay: null,

  init() {
    this.overlay = document.getElementById('langModal');
    if (!this.overlay) return;

    document.getElementById('langSettingItem')?.addEventListener('click', e => {
      e.preventDefault(); this.open();
    });
    document.getElementById('closeLangModal')?.addEventListener('click', () => this.close());
    this.overlay.addEventListener('click', e => { if (e.target === this.overlay) this.close(); });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && this.overlay?.classList.contains('open')) this.close();
    });

    this.overlay.querySelectorAll('.lang-option').forEach(opt => {
      opt.addEventListener('click', () => {
        const lang = opt.dataset.lang;
        if (lang && lang !== Locale.current()) Locale.setLang(lang);
        else this.close();
      });
    });

    this._syncLabel();
  },

  _syncLabel() {
    const val = document.getElementById('langValue');
    if (val) val.textContent = Locale.current() === 'ar' ? 'العربية' : 'English';
    this.overlay?.querySelectorAll('.lang-option').forEach(opt => {
      const isActive = opt.dataset.lang === Locale.current();
      opt.classList.toggle('lang-option--active', isActive);
      opt.setAttribute('aria-checked', String(isActive));
      opt.querySelector('.lang-radio')?.classList.toggle('lang-radio--active', isActive);
    });
  },

  open() {
    if (!this.overlay) return;
    this._syncLabel();
    this.overlay.classList.add('open');
    this.overlay.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  },

  close() {
    if (!this.overlay) return;
    this.overlay.classList.remove('open');
    this.overlay.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  },
};




/* ============================================================
   SWIPER CTRL – offers carousel only (Swiper.js)
   ============================================================ */
const SwiperCtrl = {
  _offersSwiper: null,

  /* ---------- shared config ---------- */
  _common(navNext, navPrev, paginationEl) {
    const isRTL = document.documentElement.dir === 'rtl';
    return {
      dir: isRTL ? 'rtl' : 'ltr',
      loop: true,
      speed: 500,
      grabCursor: true,
      observer: true,
      observeParents: true,
      autoplay: { delay: 2000, disableOnInteraction: false, pauseOnMouseEnter: true },
      pagination: { el: paginationEl, clickable: true },
      navigation: { nextEl: navNext, prevEl: navPrev },
      a11y: { prevSlideMessage: 'Previous slide', nextSlideMessage: 'Next slide' },
    };
  },

  /* ---------- build offer slides ---------- */
  _buildOfferSlides() {
    const wrapper = document.getElementById('offersScroll');
    if (!wrapper) return;
    wrapper.innerHTML = '';

    const offers = Store.getCustomerOffers();
    if (typeof X !== 'undefined' && X.log) X.log('info', 'home', 'Top Offers rendering ' + offers.length + ' offers');

    if (!offers.length) {
      wrapper.innerHTML = '<div class="offers-empty" style="padding:2rem;text-align:center;color:var(--color-text-muted);">لا توجد عروض متاحة حالياً.</div>';
      return;
    }

    offers.slice(0, 10).forEach(o => {
      const v = o.vendor;
      const img = o.image || (v ? v.cover : '') || 'assets/images/placeholder-image.png';
      const pct = o.discount || (o.tiers && o.tiers.length ? o.tiers[0].discount : 0);
    const vendorName = v ? Locale.field(v, 'name') : 'متجر';
      const slide = document.createElement('div');
      slide.className = 'swiper-slide';
      slide.innerHTML = `
        <article class="oc-card" data-offer-id="${esc(o.id)}" tabindex="0" role="listitem"
                 aria-label="${esc(o.title || '')} – ${esc(pct)}%">
          <div class="oc-card__img" style="background-image:url('${esc(img)}');">
            <div class="oc-card__badge">${esc(pct)}%</div>
          </div>
          <div class="oc-card__body">
            <h3 class="oc-card__title">${esc(o.title || '')}</h3>
            <p class="oc-card__vendor"><i class="fa-regular fa-store"></i> ${esc(vendorName)}</p>
          </div>
        </article>`;
      wrapper.appendChild(slide);
    });
  },

  /* ---------- bind offer card clicks ---------- */
  _bindOfferClicks() {
    document.querySelectorAll('#offersScroll .oc-card').forEach(card => {
      card.addEventListener('click', () => {
        if (!SubController.isActive()) {
          Toast.show('اشتراكك غير نشط. يرجى التجديد أولاً.', 3000, 'error');
          SubPromoModal.open();
          return;
        }
        const oid = card.dataset.offerId;
        if (oid) window.location.href = `offer-detail.html?offerId=${oid}`;
      });
    });
  },

  /* ---------- init ---------- */
  init() {
    const offersWrapper = document.getElementById('offersScroll');
    if (!offersWrapper) return;
    if (typeof Swiper === 'undefined') { console.warn('[SwiperCtrl] Swiper.js not loaded.'); return; }

    this._buildOfferSlides();
    this._bindOfferClicks();

    this._offersSwiper = new Swiper('.offers-swiper', {
      ...this._common('.offers-next', '.offers-prev', '.offers-pagination'),
      breakpoints: {
        0: { slidesPerView: 1.2, spaceBetween: 10 },
        600: { slidesPerView: 2.4, spaceBetween: 14 },
        900: { slidesPerView: 3.5, spaceBetween: 18 },
      },
    });
  },
};

/* ============================================================
   TICKER CTRL – continuous billboard ticker for categories
   ============================================================ */
const TickerCtrl = {
  _el: null,        // .cat-ticker DOM element
  _x: 0,           // current translateX in px
  _speed: 0.85,    // slightly faster auto-scroll px per frame
  _paused: false,  // user-paused flag
  _resumeTimer: null,
  _setWidth: 0,    // pixel width of ONE complete set of cards

  // drag state
  _drag: { active: false, startX: 0, startScrollX: 0 },

  /* build 2 identical copies – seamless infinite loop:
     when we've scrolled exactly one full set, snap back to 0.
     Since copy 1 and copy 2 are identical, the snap is invisible. */
  _build() {
    const wrap = document.getElementById('catTicker');
    if (!wrap) return false;
    this._el = wrap;
    if (typeof VendorCtrl !== 'undefined' && VendorCtrl._syncCategoryLocale) VendorCtrl._syncCategoryLocale();
    const cats = (typeof Store !== 'undefined' && Store.getCategories) ? Store.getCategories() : [];
    const makeFrag = () => {
      const frag = document.createDocumentFragment();
      cats.forEach(c => {
        const a = document.createElement('a');
        a.href = `offers.html?cat=${c.id}`;
        a.className = 'cat-card';
        a.role = 'listitem';
        a.setAttribute('aria-label', c.name_en);
        a.style.backgroundImage = `url('${VendorCtrl._catImage(c.id)}')`;
        a.style.backgroundSize = 'cover';
        a.style.backgroundPosition = 'center';
        a.innerHTML = `
          <div class="cat-card__overlay"></div>
          <div class="cat-card__content">
            <span>${VendorCtrl._catName(c.id)}</span>
          </div>`;
        frag.appendChild(a);
      });
      return frag;
    };
    // 2 copies is enough for seamless loop
    wrap.appendChild(makeFrag());
    wrap.appendChild(makeFrag());
    return true;
  },

  _measure() {
    // width of exactly ONE set
    this._setWidth = this._el.scrollWidth / 2;
  },

  /* rAF animation loop – truly seamless:
     Move by _speed px each frame.
     When |x| reaches _setWidth, silently reset to 0.
     Since copy 1 = copy 2 visually, the reset is invisible. */
  _tick() {
    if (!this._paused) {
      const isRTL = document.documentElement.dir === 'rtl';
      if (isRTL) {
        // في العربي: نتحرك لليمين (زيادة القيمة بالموجب)
        this._x += this._speed;
        // عندما يكتمل عرض السلايدر، نعود للصفر بسلاسة
        if (this._x >= this._setWidth) this._x -= this._setWidth;
      } else {
        // في الإنجليزي: نتحرك لليسار (تقليل القيمة بالسالب)
        this._x -= this._speed;
        // عندما يكتمل عرض السلايدر، نعود للصفر بسلاسة
        if (this._x <= -this._setWidth) this._x += this._setWidth;
      }
    }
    this._el.style.transform = `translateX(${this._x}px)`;
    requestAnimationFrame(() => this._tick());
  },

  _pause() {
    this._paused = true;
    clearTimeout(this._resumeTimer);
  },

  _scheduleResume() {
    clearTimeout(this._resumeTimer);
    this._resumeTimer = setTimeout(() => { this._paused = false; }, 2000);
  },

  _bindEvents() {
    const el = this._el;

    const onStart = (clientX) => {
      this._pause();
      this._drag.active = true;
      this._drag.startX = clientX;
      this._drag.startScrollX = this._x;
    };

    const onMove = (clientX) => {
      if (!this._drag.active) return;
      const delta = clientX - this._drag.startX;
      this._x = this._drag.startScrollX + delta;

      const isRTL = document.documentElement.dir === 'rtl';
      // الحفاظ على السلايدر داخل الإطار السلس أثناء السحب يدوياً
      if (isRTL) {
        if (this._x >= this._setWidth) this._x -= this._setWidth;
        if (this._x < 0) this._x += this._setWidth;
      } else {
        if (this._x > 0) this._x -= this._setWidth;
        if (this._x <= -this._setWidth) this._x += this._setWidth;
      }
    };

    const onEnd = () => {
      if (!this._drag.active) return;
      this._drag.active = false;
      this._scheduleResume();
    };

    /* mouse */
    el.addEventListener('mousedown', e => { e.preventDefault(); onStart(e.clientX); });
    window.addEventListener('mousemove', e => { if (this._drag.active) onMove(e.clientX); });
    window.addEventListener('mouseup', onEnd);

    /* touch */
    el.addEventListener('touchstart', e => onStart(e.touches[0].clientX), { passive: true });
    el.addEventListener('touchmove', e => onMove(e.touches[0].clientX), { passive: true });
    el.addEventListener('touchend', onEnd, { passive: true });

    /* hover pause (desktop) */
    el.addEventListener('mouseenter', () => this._pause());
    el.addEventListener('mouseleave', () => this._scheduleResume());

    /* prevent navigation click when dragging */
    el.addEventListener('click', e => {
      if (Math.abs(this._x - this._drag.startScrollX) > 6) e.preventDefault();
    });
  },

  init() {
    if (!this._build()) return;
    // double rAF to ensure DOM layout is done so scrollWidth is accurate
    requestAnimationFrame(() => requestAnimationFrame(() => {
      this._measure();
      this._x = 0;
      this._bindEvents();
      this._tick();
    }));
  },
};

/* ============================================================
   REF BANNER CTRL – slide arrow to navigate
   ============================================================ */
/* ============================================================
   REF BANNER CTRL – high-fidelity slide-to-action (mobile)
   ============================================================ */
const RefBannerCtrl = {
  /* ── Config ── */
  THRESHOLD: 0.85,
  SNAP_DURATION: 320,
  SUCCESS_DURATION: 380,
  REDIRECT_DELAY: 720,

  /* ── DOM refs ── */
  _root: null,
  _track: null,
  _thumb: null,
  _href: 'referral.html',

  /* ── Runtime state ── */
  _progress: 0,       // 0 → 1 normalised slide position
  _travel: 0,         // max thumb travel in px
  _dragging: false,
  _locked: false,     // true after success — blocks further input
  _rafId: null,
  _startX: 0,
  _startProgress: 0,

  /* ── Direction helpers ── */
  _isRTL() {
    return document.documentElement.dir === 'rtl';
  },

  _isMobile() {
    return window.matchMedia('(max-width: 900px)').matches;
  },

  /* ── Easing (ease-out cubic) ── */
  _easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  },

  /* ── Cancel any in-flight rAF animation ── */
  _cancelAnim() {
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  },

  /* ── rAF tween: animate _progress toward `target` over `duration` ms ── */
  _animateTo(target, duration, onDone) {
    this._cancelAnim();
    const from = this._progress;
    const start = performance.now();

    const step = (now) => {
      const t = Math.min(1, (now - start) / duration);
      this._progress = from + (target - from) * this._easeOutCubic(t);
      this._render();
      if (t < 1) {
        this._rafId = requestAnimationFrame(step);
      } else {
        this._rafId = null;
        this._progress = target;
        this._render();
        onDone?.();
      }
    };

    this._rafId = requestAnimationFrame(step);
  },

  /* ── Push progress to CSS custom properties (60 fps during drag too) ── */
  _render() {
    this._root.style.setProperty('--ref-progress', String(this._progress));
    const pct = Math.round(this._progress * 100);
    this._thumb.setAttribute('aria-valuenow', String(pct));
  },

  /* ── Measure track width and compute travel distance ── */
  _measure() {
    if (!this._track || !this._thumb) return;
    const trackW = this._track.getBoundingClientRect().width;
    const thumbW = this._thumb.getBoundingClientRect().width;
    const pad = 4; // 2px inset each side
    this._travel = Math.max(0, trackW - thumbW - pad);
    this._root.style.setProperty('--ref-travel', `${this._travel}px`);
    this._render();
  },

  /* ── Map pointer X coordinate → normalised progress (0–1) ── */
  _progressFromPointer(clientX) {
    const rect = this._track.getBoundingClientRect();
    const thumbHalf = this._thumb.getBoundingClientRect().width / 2;
    const pad = 2;

    let raw;
    if (this._isRTL()) {
      raw = (rect.right - pad - thumbHalf - clientX) / this._travel;
    } else {
      raw = (clientX - rect.left - pad - thumbHalf) / this._travel;
    }
    return Math.max(0, Math.min(1, raw));
  },

  /* ── Pointer: drag start ── */
  _onPointerDown(e) {
    if (this._locked || !this._isMobile()) return;
    if (e.button !== undefined && e.button !== 0) return;

    e.preventDefault();
    this._cancelAnim();
    this._dragging = true;
    this._startX = e.clientX;
    this._startProgress = this._progress;
    this._root.classList.add('ref-slider--dragging');
    this._thumb.classList.add('ref-slider__thumb--dragging');
    this._thumb.setPointerCapture(e.pointerId);
  },

  /* ── Pointer: drag move (direct update — no rAF needed, _render is cheap) ── */
  _onPointerMove(e) {
    if (!this._dragging) return;
    const delta = e.clientX - this._startX;
    const sign = this._isRTL() ? -1 : 1;
    const deltaProgress = (delta * sign) / this._travel;
    this._progress = Math.max(0, Math.min(1, this._startProgress + deltaProgress));
    this._render();
  },

  /* ── Pointer: drag end — snap-back or success ── */
  _onPointerEnd(e) {
    if (!this._dragging) return;
    this._dragging = false;
    this._root.classList.remove('ref-slider--dragging');
    this._thumb.classList.remove('ref-slider__thumb--dragging');

    if (this._thumb.hasPointerCapture(e.pointerId)) {
      this._thumb.releasePointerCapture(e.pointerId);
    }

    if (this._progress >= this.THRESHOLD) {
      this._triggerSuccess();
    } else {
      this._snapBack();
    }
  },

  /* ── Animate thumb back to start ── */
  _snapBack() {
    this._animateTo(0, this.SNAP_DURATION);
  },

  /* ── Success: slide to end → checkmark + spinner → redirect ── */
  _triggerSuccess() {
    this._locked = true;
    this._thumb.setAttribute('aria-busy', 'true');

    this._animateTo(1, this.SUCCESS_DURATION, () => {
      this._root.classList.add('ref-slider--success');
      this._thumb.classList.add('ref-slider__thumb--success');
      this._thumb.setAttribute('aria-valuenow', '100');

      window.setTimeout(() => {
        window.location.href = this._href;
      }, this.REDIRECT_DELAY);
    });
  },

  /* ── Keyboard accessibility (Arrow keys + Enter) ── */
  _onKeyDown(e) {
    if (this._locked || !this._isMobile()) return;

    const forward = this._isRTL()
      ? ['ArrowLeft', 'ArrowDown']
      : ['ArrowRight', 'ArrowDown'];
    const backward = this._isRTL()
      ? ['ArrowRight', 'ArrowUp']
      : ['ArrowLeft', 'ArrowUp'];

    if (forward.includes(e.key)) {
      e.preventDefault();
      this._progress = Math.min(1, this._progress + 0.08);
      this._render();
      if (this._progress >= this.THRESHOLD) this._triggerSuccess();
    } else if (backward.includes(e.key)) {
      e.preventDefault();
      this._progress = Math.max(0, this._progress - 0.08);
      this._render();
    } else if (e.key === 'Enter' && this._progress >= this.THRESHOLD) {
      e.preventDefault();
      this._triggerSuccess();
    }
  },

  _onKeyUp(e) {
    if (this._locked || this._dragging) return;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) && this._progress < this.THRESHOLD) {
      this._snapBack();
    }
  },

  /* ── Bind all interaction events ── */
  _bindEvents() {
    this._thumb.addEventListener('pointerdown', e => this._onPointerDown(e));
    this._thumb.addEventListener('pointermove', e => this._onPointerMove(e));
    this._thumb.addEventListener('pointerup', e => this._onPointerEnd(e));
    this._thumb.addEventListener('pointercancel', e => this._onPointerEnd(e));
    this._thumb.addEventListener('keydown', e => this._onKeyDown(e));
    this._thumb.addEventListener('keyup', e => this._onKeyUp(e));

    this._root.addEventListener('click', () => {
      if (!this._isMobile()) {
        window.location.href = this._href;
      }
    });

    window.addEventListener('resize', () => {
      if (this._isMobile()) this._measure();
    });
  },

  /* ── Entry point ── */
  init() {
    this._root = document.getElementById('refBanner');
    if (!this._root) return;

    this._track = document.getElementById('refSliderTrack');
    this._thumb = document.getElementById('refSliderThumb');
    if (!this._track || !this._thumb) return;

    this._href = this._root.dataset.href || 'referral.html';
    this._bindEvents();

    /* Double rAF ensures layout is settled before measuring */
    requestAnimationFrame(() => requestAnimationFrame(() => this._measure()));
  },
};

/* ============================================================
   APP BOOTSTRAP
   ============================================================ */
/* ============================================================
   ROLE / DEMO MODE SWITCHER (floating, all logged-in pages)
   ============================================================ */
const RoleSwitcher = {
  _roles: [
    { id: 'customer', label: 'Customer View', icon: 'fa-solid fa-user', href: 'index.html' },
    { id: 'admin', label: 'Admin View', icon: 'fa-solid fa-gauge', href: 'admin.html' },
    { id: 'cashier', label: 'Cashier View', icon: 'fa-solid fa-cash-register', href: 'cashier.html' },
  ],

  init(activeRole) {
    if (document.getElementById('demoRoleSwitcher')) return;
    const wrap = document.createElement('div');
    wrap.id = 'demoRoleSwitcher';
    wrap.className = 'demo-role-switcher';
    wrap.innerHTML = `
      <button class="demo-role-switcher__btn" id="demoRoleBtn" aria-haspopup="true" aria-expanded="false" aria-label="Switch demo role">
        <i class="fa-solid fa-sliders" aria-hidden="true"></i>
      </button>
      <div class="demo-role-switcher__menu" id="demoRoleMenu" role="menu" aria-hidden="true">
        <p class="demo-role-switcher__title">Demo Mode</p>
        ${this._roles.map(r => `
          <button class="demo-role-switcher__item${r.id === activeRole ? ' active' : ''}" role="menuitem" data-role="${r.id}" data-href="${r.href}">
            <i class="${r.icon}" aria-hidden="true"></i>
            <span>${r.label}</span>
            ${r.id === activeRole ? '<i class="fa-solid fa-check demo-role-switcher__check" aria-hidden="true"></i>' : ''}
          </button>`).join('')}
      </div>`;
    document.body.appendChild(wrap);

    const btn = document.getElementById('demoRoleBtn');
    const menu = document.getElementById('demoRoleMenu');
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = menu.classList.toggle('open');
      btn.setAttribute('aria-expanded', String(open));
      menu.setAttribute('aria-hidden', String(!open));
    });
    document.addEventListener('click', (e) => {
      if (!wrap.contains(e.target)) {
        menu.classList.remove('open');
        btn.setAttribute('aria-expanded', 'false');
        menu.setAttribute('aria-hidden', 'true');
      }
    });
    menu.querySelectorAll('.demo-role-switcher__item').forEach(item => {
      item.addEventListener('click', () => {
        const role = item.dataset.role;
        try { localStorage.setItem(LS_DEMO_ROLE, role); } catch (e) { }
        window.location.href = item.dataset.href;
      });
    });
  },
};


/* ============================================================
   MERCHANT CONTROLLER ("Become a Vendor" form on Profile page)
   ============================================================ */
const MerchantCtrl = {
  init() {
    const modal = document.getElementById('merchantModal');
    if (!modal) return;
    document.getElementById('becomeVendorItem')?.addEventListener('click', () => this.open());
    document.getElementById('closeMerchantModal')?.addEventListener('click', () => this.close());
    modal.addEventListener('click', e => { if (e.target === modal) this.close(); });
    document.getElementById('merchantForm')?.addEventListener('submit', e => {
      e.preventDefault();
      this._submit();
    });
    this._notifyIfApproved();
  },

  open() {
    const modal = document.getElementById('merchantModal');
    const user = Store.user();
    const nameInput = document.getElementById('mUserName');
    const emailInput = document.getElementById('mEmail');
    if (user && nameInput && !nameInput.value) nameInput.value = user.name || '';
    if (user && emailInput && !emailInput.value) emailInput.value = user.email || '';
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  },

  close() {
    const modal = document.getElementById('merchantModal');
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  },

  _submit() {
    const user = Store.user();
    if (!user) return;

    const userName = document.getElementById('mUserName')?.value.trim();
    const email = document.getElementById('mEmail')?.value.trim();
    const companyName = document.getElementById('mCompanyName')?.value.trim();
    const branchesCount = Number(document.getElementById('mBranchesCount')?.value) || 1;
    const phone = document.getElementById('mPhone')?.value.trim();
    const commercialReg = document.getElementById('mCommercialReg')?.value.trim() || '';
    const taxId = document.getElementById('mTaxId')?.value.trim() || '';
    const socialLink = document.getElementById('mSocialLink')?.value.trim();

    if (!userName || !email || !companyName || !phone) {
      Toast.show(Locale.get('Please fill in all required fields.'), 2500, 'error');
      return;
    }
    if (taxId && !X.val.egyptTaxId(taxId)) {
      Toast.show(Locale.get('Invalid Tax ID – must be 9 digits.'), 2500, 'error');
      return;
    }

    // Build placeholder branches based on the requested branch count.
    // The admin can refine/edit branch details, category, discount, price,
    // cover image and terms once the application is approved.
    const branches = Array.from({ length: Math.max(1, branchesCount) }, (_, i) => ({
      name: `${companyName} – Branch ${i + 1}`,
      phone, address: '', hours: '',
    }));

    const vendorData = {
      name_en: companyName,
      name_ar: companyName,
      category: 'services',
      discount: 0,
      price: 0,
      cover: '',
      branches,
      terms: '',
      validUntil: '',
      phone,
      socialLink,
      commercialReg,
      taxId,
      kycStatus: 'pending',
    };

    Store.saveMerchantRequest({
      userId: user.id,
      userName,
      userEmail: email,
      vendorData,
      kycStatus: 'pending',
    });

    Toast.show(Locale.get('Application submitted! Our team will review it shortly.'), 3000);
    document.getElementById('merchantForm')?.reset();
    this.close();
  },

  /** Show a toast on next login if a merchant application was approved. */
  _notifyIfApproved() {
    const user = Store.user();
    if (user?.pendingNotification) {
      Toast.show(user.pendingNotification, 4000);
      delete user.pendingNotification;
      Store.set(LS_USER, user);
    }
  },
};



const VendorDetailCtrl = {
  init() {
    const params = new URLSearchParams(window.location.search);
    const vendorId = params.get('id');
    if (!vendorId) { window.location.href = 'offers.html'; return; }
    const vendor = Store.getVendors().find(v => v.id === vendorId);
    if (!vendor) { window.location.href = 'offers.html'; return; }
    if (typeof X !== 'undefined' && X.log) X.log('info', 'vendor', 'vendor-details open ' + vendorId);
    this._render(vendor);
  },

  _render(v) {
    const heroImg = document.getElementById('vdHeroImg');
    const nameEl = document.getElementById('vdName');
    const catEl = document.getElementById('vdCat');
    const discEl = document.getElementById('vdDisc');
    const offersWrap = document.getElementById('vdOffers');

    if (heroImg) heroImg.style.backgroundImage = `url('${esc(v.cover || ('assets/images/categories/' + v.category + '.svg'))}')`;
    if (nameEl) { nameEl.textContent = Locale.field(v, 'name') || ''; nameEl.dir = 'auto'; nameEl.lang = Locale.lang(); }
    if (catEl) catEl.textContent = Locale.get(v.category);
    if (discEl) discEl.textContent = v.discount > 0 ? (v.discount + '% OFF') : '';

    if (!offersWrap) return;
    const offers = Store.getOffersForVendor(v.id);
    if (!offers.length) {
      offersWrap.innerHTML = '<div class="offers-empty-state"><i class="fa-solid fa-tag"></i><p>لا توجد عروض حالياً</p></div>';
      return;
    }
    offersWrap.innerHTML = '<div class="cat-detail-grid">' + offers.map(o => this._buildOfferCard(o, v)).join('') + '</div>';
    offersWrap.querySelectorAll('.oc-card').forEach(card => {
      card.addEventListener('click', () => {
        const oid = card.dataset.offerId;
        if (oid) window.location.href = `offer-detail.html?offerId=${oid}`;
      });
    });
  },

  _buildOfferCard(o, v) {
    const img = o.image || (v ? v.cover : '') || 'assets/images/placeholder-image.png';
    const pct = o.discount || (o.tiers && o.tiers.length ? o.tiers[0].discount : 0);
    const vendorName = v ? v.name : 'متجر';
    const isItem = o.type === 'item';
    const priceHTML = isItem && o.price && o.discountedPrice
      ? `<div class="oc-card__price"><span class="oc-card__price-old">EGP ${o.price}</span><span class="oc-card__price-new">EGP ${o.discountedPrice}</span></div>`
      : '';
    const footerLabel = isItem ? `${pct}% خصم` : `خصم حتى ${pct}%`;
    return `<div class="oc-card" data-offer-id="${esc(o.id)}">
      <div class="oc-card__img" style="background-image:url('${esc(img)}');">
        <div class="oc-card__badge">${esc(pct)}%</div>
      </div>
      <div class="oc-card__body">
        <h3 class="oc-card__title">${esc(o.title)}</h3>
        <p class="oc-card__vendor"><i class="fa-regular fa-store"></i> ${esc(vendorName)}</p>
        ${priceHTML}
        ${o.terms ? `<p class="oc-card__terms">${esc(o.terms)}</p>` : ''}
        <div class="oc-card__footer">
          <span class="oc-card__pct">${esc(footerLabel)}</span>
          ${o.endDate ? `<span class="oc-card__date">← ${esc(o.endDate)}</span>` : ''}
        </div>
      </div>
    </div>`;
  }
};

const App = {
  init() {
    Locale.init();
    Clock.init();
    AppShell.init();

    // Auth controllers
    AuthController.init();
    SubController.init();
    SubPromoModal.init();
    LangPicker.init();

    // Detect current page
    const page = window.location.pathname.split('/').pop() || 'index.html';

    if (page === 'login.html' || page === 'register.html') {
      // Auth pages – skip main app init
      Locale.translatePage();
      return;
    }

    if (page === 'checkout.html') {
      Locale.translatePage();
      return;
    }

    if (page === 'legal.html') {
      // Public static page: render chrome + translate, but skip the main-app
      // controllers and the auth redirect in _restoreSession().
      NavCtrl.init();
      Locale.translatePage();
      return;
    }

    if (page === 'admin.html' || page === 'cashier.html') {
      // These pages bootstrap their own controllers (admin.js / cashier.js).
      // No Store.user() check needed — they have their own auth.
      Store.seedDefaults();
      Locale.translatePage();
      RoleSwitcher.init(page === 'admin.html' ? 'admin' : 'cashier');
      return;
    }

    // Seed demo data and sync runtime vendors early!
    Store.seedDefaults();

    // Main app pages
    NavCtrl.init();
    QRModal.init();
    VendorCtrl.init();
    ReferralCtrl.init();
    NotifCtrl.init();
    LogoutCtrl.init();
    MerchantCtrl.init();

    // Orders page
    if (page === 'orders.html') {
      OrdersCtrl.init();
    }

    // Offer detail page
    if (page === 'offer-detail.html') {
      OfferDetailCtrl.init();
    }

    // Vendor detail page
    if (page === 'vendor-details.html') {
      VendorDetailCtrl.init();
    }

    // Home page – offers carousel (Swiper) + categories ticker
    SwiperCtrl.init();
    TickerCtrl.init();
    RefBannerCtrl.init();

    // Home offer card clicks (for static cards outside swiper if any)
    document.querySelectorAll('.oc-card:not([data-swiper-bound]), .offer-card:not([data-swiper-bound])').forEach(card => {
      card.addEventListener('click', () => {
        if (!SubController.isActive()) {
          Toast.show('اشتراكك غير نشط. يرجى التجديد أولاً.', 3000, 'error');
          SubPromoModal.open();
          return;
        }
        const offerId = card.dataset.offerId;
        if (offerId) { window.location.href = `offer-detail.html?offerId=${offerId}`; return; }
        const vendorId = card.dataset.vendorId;
        if (vendorId) window.location.href = `offer-detail.html?id=${vendorId}`;
        else Toast.show(Locale.get('Opening vendor offer...'));
      });
    });
    Locale.translatePage();

    // Restore session
    this._restoreSession();

    this._renderPopularThisWeek();
    this._renderHomeActivity();

    // Top nav scroll effect
    NavScroll.init();

    // Demo Mode role switcher
    RoleSwitcher.init('customer');

    console.info('[X Deal] App v2.0 initialised.');
  },

  _restoreSession() {
    // One-time migration of any legacy plaintext passwords (idempotent).
    Store.migrateCredentials();

    const user = Store.user();
    const sub = Store.sub();
    const page = window.location.pathname.split('/').pop() || 'index.html';

    if (user) {
      if (Store.sessionValid()) {
        AppShell.showMain(user, sub);
        return;
      }
      // Expired / missing / mismatched session – sign out and require login.
      Store.remove(LS_USER);
      Store.remove(LS_SUB);
      Store.remove(LS_USER_SESSION);
    }

    // Redirect to login for protected pages
    if (!['login.html', 'register.html'].includes(page)) {
      window.location.href = 'login.html';
    }
  },

  _renderPopularThisWeek() {
    const container = document.getElementById('popularThisWeekList');
    if (!container) return; // Not on the home dashboard

    const popularVendors = Store.getPopularVendorsThisWeek();
    
    if (!popularVendors || popularVendors.length === 0) {
      container.innerHTML = `
        <div style="text-align: center; padding: 2rem; color: var(--color-text-muted); font-size: 0.9rem;" data-i18n="No popular vendors this week yet. Start exploring offers!">
          No popular vendors this week yet. Start exploring offers!
        </div>
      `;
      return;
    }

    container.innerHTML = popularVendors.map((vendor, idx) => {
      const catLabel = esc(Locale.get(vendor.category));
      const discLabel = vendor.discount > 0 ? ` · <span class="pop-item__disc">${esc(vendor.discount)}% OFF</span>` : '';
      const catImg = 'assets/images/categories/' + vendor.category + '.svg';
      return `
      <div class="pop-item" role="button" tabindex="0" onclick="window.location.href='offer-detail.html?id=${esc(vendor.id)}'">
        <div class="pop-item__img" style="background-image:url(${esc(vendor.cover || catImg)});"></div>
        <div class="pop-item__info">
          <p class="pop-item__name">${esc(Locale.get(vendor.name_en || vendor.name))}</p>
          <p class="pop-item__meta">${catLabel}${discLabel}</p>
        </div>
        <span class="pop-item__rank">#${idx + 1}</span>
      </div>
      `;
    }).join('');
  },
  _renderHomeActivity() {
    const listEl = document.getElementById('homeActivityList');
    if (!listEl) return;
    const user = Store.user();
    const activities = [];

    Store.discountHistory().forEach(d => {
      activities.push({
        type: 'discount',
        name: d.vendor,
        date: d.date,
        rawDate: new Date(d.date),
        amount: d.savedAmount,
        icon: 'fa-scissors',
        color: 'purple',
        img: d.offerImage || d.cover
      });
    });

    Store.myReferrals().filter(f => f.status === 'paid').forEach(f => {
      activities.push({
        type: 'referral',
        name: 'Referral Bonus',
        date: f.date,
        rawDate: new Date(f.date),
        amount: REFERRAL_BONUS,
        icon: 'fa-user-plus',
        color: 'blue'
      });
    });

    const sub = Store.sub();
    const subActive = !!sub && (sub.status === 'active' ||
      (sub.endDate && new Date(sub.endDate) > new Date()) ||
      (sub.expiryDate && new Date(sub.expiryDate) > new Date()));
    if (subActive) {
      const sDate = sub.startDate || sub.endDate || sub.expiryDate;
      activities.push({
        type: 'subscription',
        name: 'XDeal Subscription',
        date: sDate ? new Date(sDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—',
        rawDate: new Date(sDate || Date.now()),
        amount: 0,
        icon: 'fa-crown',
        color: 'gold'
      });
    }

    activities.sort((a, b) => b.rawDate - a.rawDate);

    const badge = document.getElementById('activityBadge');
    if (badge) badge.textContent = activities.length + ' items';

    listEl.innerHTML = '';
    if (activities.length === 0) {
      listEl.innerHTML = '<p style="text-align:center;color:var(--color-text-muted);padding:1rem;">لا توجد نشاطات حديثة بعد.</p>';
      return;
    }

    const frag = document.createDocumentFragment();
    activities.slice(0, 6).forEach((act, i) => {
      const el = document.createElement('div');
      el.className = 'activity-item animate-fade-in';
      el.setAttribute('role', 'listitem');
      el.style.animationDelay = `${i * 0.06}s`;

      const amountCls = act.type === 'discount' ? 'activity-amount--saved' : 'activity-amount--earned';
      const sign = act.type === 'discount' ? '-' : '+';
      const thumb = act.img
        ? `<div class="activity-thumb" style="background-image:url('${esc(act.img)}');"></div>`
        : `<div class="activity-icon activity-icon--${esc(act.color)}" aria-hidden="true"><i class="fa-solid ${esc(act.icon)}"></i></div>`;
      const amountHtml = act.amount ? `<p class="activity-amount ${amountCls}">${sign}EGP ${esc(act.amount)}</p>` : '';

      el.innerHTML = `
        ${thumb}
        <div class="activity-info">
          <p class="activity-name">${esc(act.name)}</p>
          <p class="activity-date">${esc(act.date)}</p>
        </div>
        ${amountHtml}
      `;
      frag.appendChild(el);
    });
    listEl.appendChild(frag);
    if (typeof X !== 'undefined' && X.log) X.log('info', 'home', 'Recent Activity rendered ' + activities.length + ' items');
  },
};


// Cross-tab sync: when the cashier (another tab) records a transaction or
// updates a customer's discount history, refresh the customer's active view so
// the applied discount is reflected on the customer screen.
window.addEventListener('storage', (e) => {
  if (!e.key) return;
  if (e.key === LS_USERS_DATA || e.key === LS_TRANSACTIONS || e.key === LS_SUBS_DATA) {
    try {
      if (typeof OrdersCtrl !== 'undefined' && OrdersCtrl._renderOrders) OrdersCtrl._renderOrders();
    } catch (_) {}
    try {
      const history = Store.discountHistory();
      const total = history.reduce(function (s, d) { return s + (d.savedAmount || 0); }, 0);
      document.querySelectorAll('#totalSaved').forEach(function (el) { el.textContent = 'EGP ' + total; });
    } catch (_) {}
  }
});

// Boot
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => App.init());
} else {
  App.init();
}