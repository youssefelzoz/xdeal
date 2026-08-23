/**
 * X Deal â€“ Admin Dashboard Controller
 * Relies on shared globals from app.js: Store, Locale, Toast, DateUtil, LS_* keys.
 */
'use strict';

const AdminApp = {
  _view: 'dashboard',
  _categories: ['supermarkets', 'cafes', 'restaurants', 'services', 'fashion', 'electronics', 'health', 'sports', 'travel', 'education'],

  $ (id) { return document.getElementById(id); },
  _val (id) { const e = this.$(id); return e ? e.value : ''; },
  _setText (id, v) { const e = this.$(id); if (e) e.textContent = v; },
  _setVal (id, v) { const e = this.$(id); if (e) e.value = v; },
  _setHtml (id, v) { const e = this.$(id); if (e) e.innerHTML = v; },
  _vis (id, show) { const e = this.$(id); if (e) e.classList.toggle('hidden', !show); },
  _disable (id, v) { const e = this.$(id); if (e) e.disabled = v; },
  _esc (s) { const d = document.createElement('div'); d.appendChild(document.createTextNode(s ?? '')); return d.innerHTML; },

  init() {
    const user = Store.user();
    if (!user || user.role !== 'admin') {
      window.location.href = 'login.html';
      return;
    }
    this._setText('adminUserName', user?.name || 'Admin');

    this._bindNav();
    this._bindModals();
    this.$('adminLogoutBtn')?.addEventListener('click', () => {
      Store.remove(LS_USER);
      Store.remove(LS_SUB);
      window.location.href = 'login.html';
    });

    // M8: run retention policy automatically at most once per day.
    try {
      const ret = Store.getRetention();
      const DAY = 24 * 60 * 60 * 1000;
      if (!ret || (Date.now() - new Date(ret.lastRun).getTime()) > DAY) Store.applyRetentionPolicy();
    } catch (_) {}

    this.render();

    // Live revenue: re-render current view when another tab performs an operation.
    window.addEventListener('storage', (e) => {
      if (e.key === LS_TRANSACTIONS || e.key === LS_SUBS_DATA || e.key === LS_USER) {
        this.render();
      }
    });
    // In-tab refresh heartbeat (visibility focus).
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.render(); });
  },

  _bindNav() {
    document.querySelectorAll('#adminNav .admin-nav-item, #adminBottomNav .admin-bottom-item').forEach(btn => {
      btn.addEventListener('click', () => this.switchView(btn.dataset.view));
    });
  },

  switchView(view) {
    this._view = view;
    document.querySelectorAll('.admin-nav-item, .admin-bottom-item').forEach(b => {
      b.classList.toggle('active', b.dataset.view === view);
    });
    this.$('adminShell')?.classList.remove('sidebar-open');
    const titles = { dashboard: 'Dashboard', users: 'Users', vendors: 'Vendors', requests: 'Merchant Requests', subscriptions: 'Subscriptions', reports: 'Reports', compliance: 'Compliance', audit: 'Audit Log', categories: 'Categories' };
    this._setText('adminViewTitle', titles[view] || 'Dashboard');
    this.render();
  },

  render() {
    this._updateBadge();
    const body = { dashboard: this._renderDashboard, users: this._renderUsers, vendors: this._renderVendors, requests: this._renderRequests, subscriptions: this._renderSubscriptions, reports: this._renderReports, compliance: this._renderCompliance, audit: this._renderAudit, categories: this._renderCategories }[this._view];
    this._setHtml('adminContent', body.call(this));
    this._bindViewEvents();
  },

  _updateBadge() {
    const pending = Store.getMerchantRequests().filter(r => r.status === 'pending').length;
    const badge = this.$('reqBadge');
    if (badge) { badge.hidden = pending === 0; badge.textContent = pending; }
  },

  /* â”€â”€ Dashboard â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  _renderDashboard() {
    const usersData = Store.get(LS_USERS_DATA) || {};
    const users = Object.values(usersData);
    const vendors = Store.getVendors();
    const requests = Store.getMerchantRequests();
    const revenue = Store.revenueBreakdown(0);
    const subsCount = Store.activeSubscriptionCount();
    let totalDiscountsUsed = 0, totalSaved = 0;
    users.forEach(u => { (u.discountHistory || []).forEach(h => { totalDiscountsUsed++; totalSaved += h.savedAmount || 0; }); });
    const pendingReq = requests.filter(r => r.status === 'pending').length;

    const cards = [
      { icon: 'fa-users', label: 'Total Users', value: users.length, color: 'var(--color-primary)' },
      { icon: 'fa-store', label: 'Total Vendors', value: vendors.length, color: 'var(--color-success)' },
      { icon: 'fa-tags', label: 'Total Offers', value: vendors.length, color: 'var(--color-accent)' },
      { icon: 'fa-sack-dollar', label: 'Company Revenue', value: `EGP ${revenue.total.toLocaleString()}`, color: 'var(--color-primary)' },
      { icon: 'fa-receipt', label: 'Discounts Used', value: totalDiscountsUsed, color: 'var(--color-success)' },
      { icon: 'fa-file-circle-question', label: 'Pending Requests', value: pendingReq, color: '#e0524a' },
    ];

    const topVendors = [...vendors].slice(0, 5);

    return `
      <div class="admin-stat-grid">
        ${cards.map(c => `
          <div class="admin-stat-card">
            <div class="admin-stat-card__icon" style="background:${c.color}1a;color:${c.color}"><i class="fa-solid ${c.icon}"></i></div>
            <div><p class="admin-stat-card__value">${c.value}</p><p class="admin-stat-card__label">${c.label}</p></div>
          </div>`).join('')}
      </div>

      <div class="admin-panel">
        <h2 class="admin-panel__title"><i class="fa-solid fa-chart-line" style="margin-right:.4rem;"></i>Revenue Plan — Live <span id="revenueLive" class="admin-badge admin-badge--active" style="margin-left:.5rem;">Live</span></h2>
        <div class="admin-stat-grid admin-stat-grid--cols4">
          <div class="admin-stat-card">
            <div class="admin-stat-card__icon" style="background:#6b21a8 1a;color:#6b21a8"><i class="fa-solid fa-crown"></i></div>
            <div><p class="admin-stat-card__value">EGP ${revenue.subscriptions.toLocaleString()}</p><p class="admin-stat-card__label">Subscriptions · EGP ${SUBSCRIPTION_PRICE}/mo · ${subsCount} active</p></div>
          </div>
          <div class="admin-stat-card">
            <div class="admin-stat-card__icon" style="background:#0f766e 1a;color:#0f766e"><i class="fa-solid fa-bolt"></i></div>
            <div><p class="admin-stat-card__value">EGP ${revenue.transactions.toLocaleString()}</p><p class="admin-stat-card__label">Operations · EGP ${TRANSACTION_FEE}/op · ${revenue.count} ops</p></div>
          </div>
          <div class="admin-stat-card">
            <div class="admin-stat-card__icon" style="background:#b45309 1a;color:#b45309"><i class="fa-solid fa-handshake"></i></div>
            <div><p class="admin-stat-card__value">EGP ${revenue.commissions.toLocaleString()}</p><p class="admin-stat-card__label">Deal commissions · ${Math.round(COMMISSION_RATE * 100)}% of deal</p></div>
          </div>
          <div class="admin-stat-card">
            <div class="admin-stat-card__icon" style="background:#0f172a 1a;color:#0f172a"><i class="fa-solid fa-calculator"></i></div>
            <div><p class="admin-stat-card__value">EGP ${revenue.total.toLocaleString()}</p><p class="admin-stat-card__label">Total Revenue</p></div>
          </div>
        </div>
      </div>

      <div class="admin-panel">
        <h2 class="admin-panel__title">Top Vendors</h2>
        ${topVendors.length ? `
          <table class="admin-table">
            <thead><tr><th>Vendor</th><th>Category</th><th>Discount</th><th>Status</th></tr></thead>
            <tbody>
              ${topVendors.map(v => `<tr><td>${v.name_en || v.name_ar}</td><td>${v.category}</td><td>${v.discount}%</td><td><span class="admin-badge admin-badge--${v.status}">${v.status}</span></td></tr>`).join('')}
            </tbody>
          </table>` : '<p class="admin-empty">No vendors yet.</p>'}
      </div>

      <div class="admin-panel">
        <h2 class="admin-panel__title">Recent Merchant Requests</h2>
        ${requests.slice(0, 5).map(r => `
          <div class="admin-list-row">
            <div><strong>${r.vendorData?.name_en || r.vendorData?.name_ar}</strong><div class="admin-list-row__sub">by ${r.userName}</div></div>
            <span class="admin-badge admin-badge--${r.status}">${r.status}</span>
          </div>`).join('') || '<p class="admin-empty">No merchant requests.</p>'}
      </div>`;
  },

  /* â”€â”€ Users â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  _renderUsers() {
    const usersData = Store.get(LS_USERS_DATA) || {};
    const subsData = Store.get(LS_SUBS_DATA) || {};
    let users = Object.values(usersData);

    return `
      <div class="admin-toolbar">
        <div class="admin-search"><i class="fa-solid fa-magnifying-glass"></i><input type="search" id="userSearchInput" placeholder="Search users by name or email..." /></div>
        <select id="userStatusFilter" class="admin-select">
          <option value="">All statuses</option><option value="active">Active</option><option value="expired">Expired</option><option value="none">No subscription</option>
        </select>
      </div>
      <div class="admin-panel">
        <div class="admin-table-container">
          <table class="admin-table" id="usersTable">
            <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Role</th><th>Subscription</th><th>Referral Code</th><th></th></tr></thead>
            <tbody id="usersTableBody">${this._usersRows(users, subsData)}</tbody>
          </table>
        </div>
      </div>`;
  },

  _usersRows(users, subsData) {
    if (!users.length) return `<tr><td colspan="7" class="admin-empty">No users found.</td></tr>`;
    return users.map(u => {
      const sub = subsData[u.email];
      const status = sub ? ((sub.status === 'active' || new Date(sub.endDate || sub.expiryDate) > new Date()) ? 'active' : 'expired') : 'none';
      return `
        <tr data-email="${this._esc(u.email)}" data-status="${status}" data-search="${this._esc((u.name + ' ' + u.email).toLowerCase())}">
          <td>${this._esc(u.name)}</td><td>${this._esc(u.email)}</td><td>${this._esc(u.phone || '-')}</td>
          <td><span class="admin-badge">${this._esc(u.role || 'customer')}</span></td>
          <td><span class="admin-badge admin-badge--${status === 'active' ? 'active' : status === 'expired' ? 'rejected' : 'pending'}">${status}</span></td>
          <td>${this._esc(u.referralCode || '-')}</td>
          <td>
            <button class="admin-icon-btn" data-action="view-user" data-email="${this._esc(u.email)}" title="View"><i class="fa-solid fa-eye"></i></button>
            ${status === 'active'
              ? `<button class="admin-icon-btn" data-action="deactivate-sub" data-email="${this._esc(u.email)}" title="Deactivate"><i class="fa-solid fa-ban"></i></button>`
              : `<button class="admin-icon-btn" data-action="activate-sub" data-email="${this._esc(u.email)}" title="Activate"><i class="fa-solid fa-circle-check"></i></button>`}
          </td>
        </tr>`;
    }).join('');
  },

  /* â”€â”€ Vendors â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  _renderVendors() {
    const vendors = Store.getVendors();
    return `
      <div class="admin-toolbar">
        <div class="admin-search"><i class="fa-solid fa-magnifying-glass"></i><input type="search" id="vendorSearchInputAdmin" placeholder="Search vendors..." /></div>
        <button class="admin-btn-primary" id="addVendorBtn"><i class="fa-solid fa-plus"></i> Add Vendor</button>
      </div>
      <div class="admin-panel">
        <div class="admin-table-container">
          <table class="admin-table" id="vendorsTable">
            <thead><tr><th>Cover</th><th>Name</th><th>Category</th><th>Discount</th><th>Branches</th><th>Status</th><th></th></tr></thead>
            <tbody id="vendorsTableBody">${this._vendorRows(vendors)}</tbody>
          </table>
        </div>
      </div>`;
  },

  _vendorRows(vendors) {
    if (!vendors.length) return `<tr><td colspan="7" class="admin-empty">No vendors yet. Click "Add Vendor" to create one.</td></tr>`;
    return vendors.map(v => `
      <tr data-id="${this._esc(v.id)}" data-search="${this._esc((v.name_en + ' ' + v.name_ar).toLowerCase())}">
        <td><img src="${this._esc(v.cover)}" alt="" class="admin-thumb" /></td>
        <td>${this._esc(v.name_en || '')}${v.name_ar ? ' / ' + this._esc(v.name_ar) : ''}
          ${v.kycStatus === 'verified' ? `<i class="fa-solid fa-circle-check" style="color:var(--color-success)" title="KYC verified"></i>` : ''}</td>
        <td>${this._esc(v.category)}</td><td>${this._esc(v.discount)}%</td><td>${(v.branches || []).length}</td>
        <td><span class="admin-badge admin-badge--${this._esc(v.status)}">${this._esc(v.status)}</span></td>
        <td>
          <button class="admin-icon-btn" data-action="edit-vendor" data-id="${this._esc(v.id)}" title="Edit"><i class="fa-solid fa-pen"></i></button>
          <button class="admin-icon-btn" data-action="delete-vendor" data-id="${this._esc(v.id)}" title="Delete"><i class="fa-solid fa-trash"></i></button>
        </td>
      </tr>`).join('');
  },

  /* â”€â”€ Merchant Requests & Offer Approvals â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  _renderRequests() {
    return `<div class="admin-panel">
      <div class="admin-tabs">
        <button class="admin-tab active" data-tab="merchant-apps">Merchant Applications</button>
        <button class="admin-tab" data-tab="offer-approvals">Offer Approvals</button>
      </div>
      <div class="admin-tab-content active" id="tab-merchant-apps">
        ${this._renderMerchantApps()}
      </div>
      <div class="admin-tab-content" id="tab-offer-approvals">
        ${this._renderOfferApprovals()}
      </div>
    </div>`;
  },

  _renderMerchantApps() {
    const requests = Store.getMerchantRequests();
    if (!requests.length) return `<p class="admin-empty">No merchant requests.</p>`;
    return requests.map(r => `
      <div class="admin-request-card" data-id="${this._esc(r.id)}">
        <div class="admin-request-card__main">
          <img src="${this._esc(r.vendorData?.cover || '')}" alt="" class="admin-thumb admin-thumb--lg" onerror="this.style.display='none'" />
          <div>
            <h3>${this._esc(r.vendorData?.name_en || '')} ${r.vendorData?.name_ar ? '/ ' + this._esc(r.vendorData.name_ar) : ''}</h3>
            <p class="admin-list-row__sub">Applicant: ${this._esc(r.userName)} (${this._esc(r.userEmail)})</p>
            <p class="admin-list-row__sub">Category: ${this._esc(r.vendorData?.category)} Â· Discount: ${this._esc(r.vendorData?.discount)}% Â· Branches: ${(r.vendorData?.branches || []).length}</p>
            ${r.vendorData?.commercialReg || r.vendorData?.taxId ? `
              <p class="admin-list-row__sub">KYC: Commercial Reg ${this._esc(r.vendorData?.commercialReg || 'â€”')} Â· Tax ID ${this._esc(r.vendorData?.taxId || 'â€”')}</p>` : ''}
            ${r.vendorData?.terms ? `<p class="admin-list-row__sub">Terms: ${this._esc(r.vendorData.terms)}</p>` : ''}
            ${r.adminNote ? `<p class="admin-list-row__sub"><em>Admin note: ${this._esc(r.adminNote)}</em></p>` : ''}
          </div>
        </div>
        <div class="admin-request-card__actions">
          <span class="admin-badge admin-badge--${this._esc(r.status)}">${this._esc(r.status)}</span>
          <span class="admin-badge ${r.kycStatus === 'verified' ? 'admin-badge--active' : 'admin-badge--pending'}">KYC: ${this._esc(r.kycStatus || 'pending')}</span>
          ${r.status === 'pending' ? `
            <button class="admin-btn-sm admin-btn-sm--success" data-action="approve-request" data-id="${this._esc(r.id)}"><i class="fa-solid fa-check"></i> Approve</button>
            <button class="admin-btn-sm admin-btn-sm--danger" data-action="reject-request" data-id="${this._esc(r.id)}"><i class="fa-solid fa-xmark"></i> Reject</button>
          ` : ''}
        </div>
      </div>`).join('') || `<p class="admin-empty">No merchant requests.</p>`;
  },

  _renderOfferApprovals() {
    const offers = Store.getAllOffers();
    const pending = offers.filter(o => o.adminStatus === 'pending');
    const others = offers.filter(o => o.adminStatus !== 'pending');
    if (!offers.length) return `<p class="admin-empty">No offers have been created yet.</p>`;
    let html = '';
    if (pending.length) {
      html += `<h3 class="admin-panel__subtitle">Pending Approval</h3>`;
      html += pending.map(o => this._offerApprovalCard(o)).join('');
    }
    if (others.length) {
      html += `<h3 class="admin-panel__subtitle" style="margin-top:var(--sp-4)">Reviewed</h3>`;
      html += others.map(o => this._offerApprovalCard(o)).join('');
    }
    return html;
  },

  _offerApprovalCard(o) {
    const v = Store.getVendors().find(x => x.id === o.vendorId);
    return `<div class="admin-request-card" data-offer-id="${this._esc(o.id)}">
      <div class="admin-request-card__main">
        <div class="admin-thumb admin-thumb--lg" style="background:var(--gradient-primary);color:#fff;display:flex;align-items:center;justify-content:center;font-size:1.2rem;flex-shrink:0">
          <i class="fa-solid fa-tag"></i>
        </div>
        <div>
          <h3>${this._esc(o.title)}</h3>
          <p class="admin-list-row__sub">${v ? this._esc(v.name_en || v.name_ar) : this._esc(o.vendorId)} Â· ${this._esc(o.discount)}% OFF${o.type === 'item' ? ' Â· Item: EGP ' + this._esc(o.originalPrice || 0) + ' â†’ EGP ' + this._esc(o.finalPrice || 0) : ''}</p>
          <p class="admin-list-row__sub">${this._esc(o.terms || 'â€”')} ${o.startDate ? 'Â· ' + this._esc(o.startDate) : ''}${o.endDate ? ' â†’ ' + this._esc(o.endDate) : ''}</p>
        </div>
      </div>
      <div class="admin-request-card__actions">
        <span class="admin-badge admin-badge--${o.adminStatus === 'pending' ? 'pending' : (o.adminStatus === 'approved' ? 'active' : 'rejected')}">${this._esc(o.adminStatus || 'approved')}</span>
        ${o.adminStatus === 'pending' ? `
          <button class="admin-btn-sm admin-btn-sm--success" data-action="approve-offer" data-id="${this._esc(o.id)}"><i class="fa-solid fa-check"></i> Approve</button>
          <button class="admin-btn-sm admin-btn-sm--danger" data-action="reject-offer" data-id="${this._esc(o.id)}"><i class="fa-solid fa-xmark"></i> Reject</button>
        ` : ''}
      </div>
    </div>`;
  },

  /* â”€â”€ Subscriptions â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  _renderSubscriptions() {
    const usersData = Store.get(LS_USERS_DATA) || {};
    const subsData = Store.get(LS_SUBS_DATA) || {};
    const rows = Object.keys(usersData).map(email => {
      const u = usersData[email];
      const sub = subsData[email];
      const expiry = sub?.endDate || sub?.expiryDate;
      const isActive = sub && (sub.status === 'active' || (expiry && new Date(expiry) > new Date()));
      return { email, name: u.name, sub, isActive, expiry };
    });

    return `<div class="admin-panel">
      <div class="admin-table-container">
        <table class="admin-table">
          <thead><tr><th>User</th><th>Plan</th><th>Status</th><th>Expiry</th><th></th></tr></thead>
          <tbody>
            ${rows.map(r => `
              <tr>
                <td>${this._esc(r.name)}<div class="admin-list-row__sub">${this._esc(r.email)}</div></td>
                <td>${this._esc(r.sub?.plan || '-')}</td>
                <td><span class="admin-badge admin-badge--${r.isActive ? 'active' : 'rejected'}">${r.isActive ? 'active' : (r.sub ? 'expired' : 'none')}</span></td>
                <td>${r.expiry ? DateUtil.format(r.expiry) : '-'}</td>
                <td>
                  ${r.isActive
                    ? `<button class="admin-btn-sm admin-btn-sm--danger" data-action="cancel-sub" data-email="${this._esc(r.email)}">Cancel</button>`
                    : `<button class="admin-btn-sm admin-btn-sm--success" data-action="renew-sub" data-email="${this._esc(r.email)}">Renew (30d)</button>`}
                </td>
              </tr>`).join('') || `<tr><td colspan="5" class="admin-empty">No subscriptions yet.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>`;
  },

  /* â”€â”€ Reports (M7) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  _reportPeriod() { return this._rp || '30'; },

  /** @returns {{fromMs:number, toMs:number}} inclusive range for reports. */
  _range() {
    const from = this._from; // 'YYYY-MM-DD'
    const to = this._to;
    const fromMs = from ? new Date(from + 'T00:00:00').getTime() : Date.now() - 30 * 24 * 60 * 60 * 1000;
    const toMs = to ? new Date(to + 'T23:59:59.999').getTime() : Date.now();
    return { fromMs, toMs, label: (from || '—') + ' → ' + (to || 'today') };
  },

  _cutoff() {
    return this._range().fromMs;
  },

  _inRange(ts) {
    const { fromMs, toMs } = this._range();
    const t = new Date(ts).getTime();
    return t >= fromMs && t <= toMs;
  },

  _renderReports() {
    const { fromMs, toMs } = this._range();
    const txns = Store.getTransactions().filter(t => this._inRange(t.timestamp));
    const usersData = Store.get(LS_USERS_DATA) || {};
    const users = Object.values(usersData);
    const newUsers = users.filter(u => new Date(u.createdAt || 0).getTime() >= fromMs);
    const revenue = Store.revenueBreakdownRange(fromMs, toMs);
    const savings = txns.reduce((s, t) => s + (Number(t.savedAmount) || 0), 0);
    const discountCount = txns.length;

    // Last 14 days transaction counts (CSS bar chart)
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i);
      const next = new Date(d); next.setDate(d.getDate() + 1);
      days.push({ label: d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }), count: txns.filter(t => { const ts = new Date(t.timestamp); return ts >= d && ts < next; }).length });
    }
    const maxDay = Math.max(1, ...days.map(d => d.count));

    // Top vendors by period transactions
    const byVendor = {};
    txns.forEach(t => {
      const key = t.vendorId || t.vendorName || 'unknown';
      byVendor[key] = byVendor[key] || { id: t.vendorId, name: t.vendorName || key, count: 0, saved: 0 };
      byVendor[key].count++;
      byVendor[key].saved += Number(t.savedAmount) || 0;
    });
    const topVendors = Object.values(byVendor).sort((a, b) => b.count - a.count).slice(0, 5);

    const cards = [
      { icon: 'fa-user-plus', label: 'New Users', value: newUsers.length },
      { icon: 'fa-receipt', label: 'Discounts Used', value: discountCount },
      { icon: 'fa-sack-dollar', label: 'Savings Distributed', value: 'EGP ' + savings.toLocaleString() },
      { icon: 'fa-coins', label: 'Company Revenue', value: 'EGP ' + revenue.total.toLocaleString() },
    ];

    return `
      <div class="admin-toolbar admin-toolbar--range">
        <div class="admin-search admin-range-field">
          <i class="fa-solid fa-calendar"></i>
          <input type="date" id="reportFrom" class="admin-select" style="border:none;background:transparent;" value="${this._esc(this._from || '')}" />
        </div>
        <div class="admin-search admin-range-field">
          <i class="fa-solid fa-arrow-right"></i>
          <input type="date" id="reportTo" class="admin-select" style="border:none;background:transparent;" value="${this._esc(this._to || '')}" />
        </div>
        <span class="admin-subtitle admin-range-label">${this._esc(this._range().label)}</span>
        <button class="admin-btn-primary" id="exportReportBtn"><i class="fa-solid fa-file-export"></i> Export PDF</button>
      </div>

      <div class="admin-stat-grid">
        ${cards.map(c => `
          <div class="admin-stat-card">
            <div class="admin-stat-card__icon" style="background:var(--color-primary)1a;color:var(--color-primary)"><i class="fa-solid ${c.icon}"></i></div>
            <div><p class="admin-stat-card__value">${c.value}</p><p class="admin-stat-card__label">${c.label}</p></div>
          </div>`).join('')}
      </div>

      <div class="admin-panel">
        <h2 class="admin-panel__title">Revenue Breakdown â€” 3 Sources</h2>
        <div class="admin-stat-grid admin-stat-grid--cols4">
          <div class="admin-stat-card">
            <div class="admin-stat-card__icon" style="background:#6b21a8 1a;color:#6b21a8"><i class="fa-solid fa-crown"></i></div>
            <div><p class="admin-stat-card__value">EGP ${revenue.subscriptions.toLocaleString()}</p><p class="admin-stat-card__label">Subscriptions Â· EGP ${SUBSCRIPTION_PRICE}/mo</p></div>
          </div>
          <div class="admin-stat-card">
            <div class="admin-stat-card__icon" style="background:#0f766e 1a;color:#0f766e"><i class="fa-solid fa-bolt"></i></div>
            <div><p class="admin-stat-card__value">EGP ${revenue.transactions.toLocaleString()}</p><p class="admin-stat-card__label">Transactions Â· EGP ${TRANSACTION_FEE}/op</p></div>
          </div>
          <div class="admin-stat-card">
            <div class="admin-stat-card__icon" style="background:#b45309 1a;color:#b45309"><i class="fa-solid fa-handshake"></i></div>
            <div><p class="admin-stat-card__value">EGP ${revenue.commissions.toLocaleString()}</p><p class="admin-stat-card__label">Deals Â· ${Math.round(COMMISSION_RATE * 100)}% of deal</p></div>
          </div>
          <div class="admin-stat-card">
            <div class="admin-stat-card__icon" style="background:#0f172a 1a;color:#0f172a"><i class="fa-solid fa-calculator"></i></div>
            <div><p class="admin-stat-card__value">EGP ${revenue.total.toLocaleString()}</p><p class="admin-stat-card__label">Total Revenue</p></div>
          </div>
        </div>
      </div>

      <div class="admin-panel">
        <h2 class="admin-panel__title">Daily Transactions (last 14 days)</h2>
        <div class="admin-chart">
          ${days.map(d => `
            <div class="admin-chart__col">
              <div class="admin-chart__bar" style="height:${Math.round((d.count / maxDay) * 100)}%"><span>${d.count}</span></div>
              <div class="admin-chart__label">${d.label}</div>
            </div>`).join('')}
        </div>
      </div>

      <div class="admin-panel">
        <h2 class="admin-panel__title">Top Vendors (period)</h2>
        ${topVendors.length ? `
          <table class="admin-table">
            <thead><tr><th>Vendor</th><th>Transactions</th><th>Savings Distributed</th></tr></thead>
            <tbody>
              ${topVendors.map(v => `<tr><td>${this._esc(v.name)}</td><td>${v.count}</td><td>EGP ${v.saved.toLocaleString()}</td></tr>`).join('')}
            </tbody>
          </table>` : '<p class="admin-empty">No transactions in this period.</p>'}
      </div>

      <div class="admin-panel">
        <h2 class="admin-panel__title">Recent Transactions (period)</h2>
        <div class="admin-table-container">
          <table class="admin-table">
            <thead><tr><th>Date</th><th>Vendor</th><th>Customer</th><th>Method</th><th>Deal</th><th>Fee (1)</th><th>Commission (4%)</th></tr></thead>
            <tbody>
              ${txns.slice(0, 15).map(t => `<tr>
                <td>${this._esc(new Date(t.timestamp).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }))}</td>
                <td>${this._esc(t.vendorName || t.vendorId)}</td>
                <td>${this._esc(t.isGuest ? (t.guestName || 'Guest') : (t.customerName || t.customerEmail || 'â€”'))}</td>
                <td>${this._esc(t.method || 'â€”')}</td>
                <td>EGP ${this._esc((Number(t.originalPrice) || 0).toLocaleString())}</td>
                <td>EGP ${TRANSACTION_FEE}</td>
                <td>EGP ${this._esc((Math.round((COMMISSION_RATE * (Number(t.originalPrice) || 0)) * 100) / 100).toLocaleString())}</td>
              </tr>`).join('') || '<tr><td colspan="7" class="admin-empty">No transactions in this period.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>`;
  },

  _exportReportPdf() {
    if (typeof PdfCtrl === 'undefined' || !PdfCtrl.report) {
      Toast.show('Ù…ÙƒÙˆÙ‘Ù† Ø§Ù„ÙÙˆØ§ØªÙŠØ± ØºÙŠØ± Ù…ØªØ§Ø­.', 3000, 'error');
      return;
    }
    const { fromMs, toMs, label } = this._range();
    const txns = Store.getTransactions().filter(t => this._inRange(t.timestamp));
    const usersData = Store.get(LS_USERS_DATA) || {};
    const newUsers = Object.values(usersData).filter(u => new Date(u.createdAt || 0).getTime() >= fromMs);
    const savings = txns.reduce((s, t) => s + (Number(t.savedAmount) || 0), 0);
    const periodLabel = 'Period: ' + label;
    const rows = txns.slice(0, 100).map(t => [
      new Date(t.timestamp).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      t.vendorName || t.vendorId || '—',
      t.isGuest ? (t.guestName || 'Guest') : (t.customerName || t.customerEmail || '—'),
      t.method || '—',
      'EGP ' + ((Number(t.savedAmount) || 0).toFixed(2)),
    ]);
    const ok = PdfCtrl.report({
      title: 'Transaction Report',
      subtitle: periodLabel + ' — New users: ' + newUsers.length + ' — Savings: EGP ' + savings.toLocaleString(),
      head: ['Date', 'Vendor', 'Customer', 'Method', 'Saved'],
      rows,
      footer: 'X Deal — generated ' + new Date().toLocaleString(),
      filename: 'XDeal-Report-' + (this._from || 'start') + '_to_' + (this._to || 'now'),
    });
    if (!ok) Toast.show('تعذر توليد ملف PDF.', 3000, 'error');
  },

  /* â”€â”€ Compliance (M8) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */

  _renderCompliance() {
    const consents = Store.getConsents();
    const retention = Store.getRetention();
    const lastRun = retention ? DateUtil.format(retention.lastRun) : '—';
    const removed = retention ? retention.removed : { tempCodes: 0, activity: 0, logs: 0 };
    const rows = consents.slice(0, 100).map(c => {
      const d = new Date(c.timestamp);
      const when = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) +
        ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
      return `<tr>
        <td>${this._esc(c.email)}</td>
        <td>${this._esc(c.name || '—')}</td>
        <td><span class="admin-badge admin-badge--active">${this._esc(c.type)}</span></td>
        <td>${this._esc(c.version || '1.0')}</td>
        <td>${this._esc(c.lang || 'ar')}</td>
        <td>${this._esc(when)}</td>
      </tr>`;
    }).join('') || '<tr><td colspan="6" class="admin-empty">No consent records yet.</td></tr>';

    return `
      <div class="admin-toolbar">
        <p class="admin-subtitle">Consent records &amp; data-retention controls (M8).</p>
      </div>

      <div class="admin-panel">
        <h2 class="admin-panel__title">Data Retention</h2>
        <div class="admin-stat-grid" style="grid-template-columns:repeat(4,1fr)">
          <div class="admin-stat-card">
            <div class="admin-stat-card__icon" style="background:#0f766e 1a;color:#0f766e"><i class="fa-solid fa-clock-rotate-left"></i></div>
            <div><p class="admin-stat-card__value">${this._esc(lastRun)}</p><p class="admin-stat-card__label">Last retention run</p></div>
          </div>
          <div class="admin-stat-card">
            <div class="admin-stat-card__icon" style="background:#b45309 1a;color:#b45309"><i class="fa-solid fa-key"></i></div>
            <div><p class="admin-stat-card__value">${removed.tempCodes}</p><p class="admin-stat-card__label">Temp codes purged</p></div>
          </div>
          <div class="admin-stat-card">
            <div class="admin-stat-card__icon" style="background:#6b21a8 1a;color:#6b21a8"><i class="fa-solid fa-list"></i></div>
            <div><p class="admin-stat-card__value">${removed.activity}</p><p class="admin-stat-card__label">Activity logs purged</p></div>
          </div>
          <div class="admin-stat-card">
            <div class="admin-stat-card__icon" style="background:#0f172a 1a;color:#0f172a"><i class="fa-solid fa-bug"></i></div>
            <div><p class="admin-stat-card__value">${removed.logs}</p><p class="admin-stat-card__label">Debug logs purged</p></div>
          </div>
        </div>
        <p class="admin-panel__subtitle" style="margin-top:var(--sp-3)">
          Policy: temp codes 24h · activity log 365d · debug logs 30d · financial records kept (legal hold).
        </p>
        <button class="admin-btn-primary" id="runRetentionBtn"><i class="fa-solid fa-broom"></i> Run retention now</button>
      </div>

      <div class="admin-panel">
        <h2 class="admin-panel__title">Consent Records (${consents.length})</h2>
        <div class="admin-table-container">
          <table class="admin-table">
            <thead><tr><th>Email</th><th>Name</th><th>Type</th><th>Version</th><th>Lang</th><th>Timestamp</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>`;
  },

  /* â”€â”€ Audit Log (M7) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”â”€â”â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  _renderAudit() {
    const log = Store.getActivityLog();
    const types = [...new Set(log.map(e => e.type || 'other'))];
    return `
      <div class="admin-toolbar">
        <div class="admin-search" style="max-width:420px;">
          <i class="fa-solid fa-filter"></i>
          <select id="auditTypeFilter" class="admin-select" style="border:none;background:transparent;">
            <option value="">All event types</option>
            ${types.map(t => `<option value="${this._esc(t)}">${this._esc(t)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="admin-panel">
        <div class="admin-table-container">
          <table class="admin-table" id="auditTable">
            <thead><tr><th>When</th><th>Type</th><th>Message</th><th>Actor</th></tr></thead>
            <tbody id="auditTableBody">
              ${this._auditRows(log)}
            </tbody>
          </table>
        </div>
      </div>`;
  },

  _auditRows(log) {
    if (!log.length) return `<tr><td colspan="4" class="admin-empty">No activity recorded yet.</td></tr>`;
    return log.map(e => `
      <tr data-type="${this._esc(e.type || 'other')}">
        <td>${this._esc(new Date(e.timestamp).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }))}</td>
        <td><span class="admin-badge">${this._esc(e.type || 'other')}</span></td>
        <td>${this._esc(e.message || 'â€”')}</td>
        <td>${this._esc(e.actor || 'â€”')}</td>
      </tr>`).join('');
  },

  _filterAudit() {
    const type = this.$('auditTypeFilter')?.value || '';
    document.querySelectorAll('#auditTableBody tr').forEach(tr => {
      tr.style.display = (!type || tr.dataset.type === type) ? '' : 'none';
    });
  },

  /* â”€â”€ Shared event delegation for dynamic content â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  _bindViewEvents() {
    const content = this.$('adminContent');

    content.querySelector('#userSearchInput')?.addEventListener('input', () => this._filterUsers());
    content.querySelector('#userStatusFilter')?.addEventListener('change', () => this._filterUsers());
    content.querySelector('#vendorSearchInputAdmin')?.addEventListener('input', (e) => this._filterVendors(e.target.value));
    content.querySelector('#addVendorBtn')?.addEventListener('click', () => this.openVendorForm());
    content.querySelector('#addCategoryBtn')?.addEventListener('click', () => this.openCategoryForm());
    content.querySelector('#reportFrom')?.addEventListener('change', (e) => { this._from = e.target.value || undefined; this.render(); });
    content.querySelector('#reportTo')?.addEventListener('change', (e) => { this._to = e.target.value || undefined; this.render(); });
    content.querySelector('#exportReportBtn')?.addEventListener('click', () => this._exportReportPdf());
    content.querySelector('#auditTypeFilter')?.addEventListener('change', () => this._filterAudit());
    content.querySelector('#saveRoleBtn')?.addEventListener('click', () => this._saveRole());
    content.querySelector('#runRetentionBtn')?.addEventListener('click', () => {
      const summary = Store.applyRetentionPolicy();
      Toast.show('Retention run complete — removed ' + (summary.removed.tempCodes + summary.removed.activity + summary.removed.logs) + ' records.', 2500, 'success');
      this.render();
    });

    // Tab switching
    content.querySelectorAll('.admin-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        content.querySelectorAll('.admin-tab').forEach(t => t.classList.remove('active'));
        content.querySelectorAll('.admin-tab-content').forEach(tc => tc.classList.remove('active'));
        tab.classList.add('active');
        const target = this.$('tab-' + tab.dataset.tab);
        if (target) target.classList.add('active');
      });
    });

    content.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      const email = btn.dataset.email;
      const id = btn.dataset.id;

      if (action === 'view-user') this.viewUser(email);
      if (action === 'activate-sub') this.setSubStatus(email, true);
      if (action === 'deactivate-sub') this.setSubStatus(email, false);
      if (action === 'edit-vendor') this.openVendorForm(id);
      if (action === 'delete-vendor') this.deleteVendor(id);
      if (action === 'edit-category') this.openCategoryForm(id);
      if (action === 'delete-category') this.deleteCategory(id);
      if (action === 'approve-request') this.approveRequest(id);
      if (action === 'reject-request') this.openRejectModal(id);
      if (action === 'renew-sub') this.renewSub(email);
      if (action === 'cancel-sub') this.cancelSub(email);
      if (action === 'approve-offer') this.approveOffer(id);
      if (action === 'reject-offer') this.rejectOffer(id);
    });
  },

  _filterUsers() {
    const q = (this.$('userSearchInput')?.value || '').toLowerCase();
    const status = this.$('userStatusFilter')?.value || '';
    document.querySelectorAll('#usersTableBody tr').forEach(tr => {
      const matchQ = !q || (tr.dataset.search || '').includes(q);
      const matchS = !status || tr.dataset.status === status;
      tr.style.display = (matchQ && matchS) ? '' : 'none';
    });
  },

  _filterVendors(q) {
    q = (q || '').toLowerCase();
    document.querySelectorAll('#vendorsTableBody tr').forEach(tr => {
      tr.style.display = (!q || (tr.dataset.search || '').includes(q)) ? '' : 'none';
    });
  },

  /* â”€â”€ User actions â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  viewUser(email) {
    const usersData = Store.get(LS_USERS_DATA) || {};
    const subsData = Store.get(LS_SUBS_DATA) || {};
    const u = usersData[email];
    if (!u) return;
    const sub = subsData[email];
    const history = u.discountHistory || [];
    const totalSaved = history.reduce((s, h) => s + (h.savedAmount || 0), 0);

    this.$('userDetailBody').innerHTML = `
      <div class="admin-userdetail">
        <p><strong>${this._esc(u.name)}</strong> &middot; ${this._esc(u.role || 'customer')}</p>
        <p>${this._esc(u.email)} &middot; ${this._esc(u.phone || '-')}</p>
        <p>Referral code: ${this._esc(u.referralCode || '-')}</p>
        <p>Subscription: ${sub ? `${this._esc(sub.plan || '')} â€” ${(sub.status === 'active' || new Date(sub.endDate || sub.expiryDate) > new Date()) ? 'Active' : 'Expired'}` : 'None'}</p>
        <p>Total saved: EGP ${totalSaved.toLocaleString()} &middot; Visits: ${history.length}</p>
        <div style="display:flex;align-items:center;gap:.5rem;margin-top:1rem;">
          <label class="admin-list-row__sub">Role (RBAC):</label>
          <select id="userRoleSelect" class="admin-select">
            ${['customer', 'merchant', 'admin'].map(r => `<option value="${r}" ${(u.role || 'customer') === r ? 'selected' : ''}>${r}</option>`).join('')}
          </select>
          <button class="admin-btn-sm admin-btn-sm--success" id="saveRoleBtn"><i class="fa-solid fa-floppy-disk"></i> Save Role</button>
        </div>
        <h3 style="margin-top:1rem;">Discount History</h3>
        ${history.length ? `<ul class="admin-history-list">${history.slice(-5).reverse().map(h => `<li>${this._esc(h.vendor)} â€” ${this._esc(h.date)} â€” saved EGP ${h.savedAmount.toLocaleString()}</li>`).join('')}</ul>` : '<p class="admin-empty">No discount history.</p>'}
      </div>`;
    this._userDetailEmail = email;
    this.$('saveRoleBtn')?.addEventListener('click', () => this._saveRole());
    this._openModal('userDetailModal');
  },

  /** RBAC (M7): persist a role change with audit + self-demotion guard. */
  _saveRole() {
    const email = this._userDetailEmail;
    const role = this.$('userRoleSelect')?.value;
    if (!email || !role) return;
    const me = Store.user();
    if (me && me.email === email && role !== 'admin') {
      Toast.show('Ù„Ø§ ÙŠÙ…ÙƒÙ†Ùƒ ØªØºÙŠÙŠØ± Ø¯ÙˆØ±Ùƒ ÙƒØ£Ø¯Ù…Ù† Ù…Ù† Ù‡Ù†Ø§.', 3000, 'error');
      return;
    }
    Store.setUserRole(email, role);
    Toast.show('ØªÙ… ØªØ­Ø¯ÙŠØ« Ø§Ù„Ø¯ÙˆØ±.');
    this.render();
  },

  setSubStatus(email, active) {
    if (!email) return;
    const subsData = Store.get(LS_SUBS_DATA) || {};
    if (active) {
      const expiry = new Date(); expiry.setDate(expiry.getDate() + 30);
      subsData[email] = { plan: subsData[email]?.plan || 'monthly', status: 'active', expiryDate: expiry.toISOString() };
    } else if (subsData[email]) {
      subsData[email].status = 'expired';
    }
    Store.set(LS_SUBS_DATA, subsData);
    Store.logActivity({
      type: 'subscription',
      message: `Subscription of ${email} ${active ? 'activated (30d)' : 'deactivated'}`,
      ref: email,
      actor: (Store.user() || {}).email || 'unknown',
    });
    Toast.show(active ? 'ØªÙ… ØªÙØ¹ÙŠÙ„ Ø§Ù„Ø§Ø´ØªØ±Ø§Ùƒ.' : 'ØªÙ… Ø¥Ù„ØºØ§Ø¡ Ø§Ù„Ø§Ø´ØªØ±Ø§Ùƒ.');
    this.render();
  },

  /* â”€â”€ Vendor actions â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  openVendorForm(id) {
    const vendor = id ? Store.getVendors().find(v => v.id === id) : null;
    this._setText('vendorFormTitle', vendor ? 'Edit Vendor' : 'Add Vendor');
    this._setVal('vId', vendor?.id || '');
    this._setVal('vName_en', vendor?.name_en || '');
    this._setVal('vName_ar', vendor?.name_ar || '');

    const catSelect = this.$('vCategory');
    if (catSelect) {
      const cats = (typeof Store !== 'undefined' && Store.getCategories) ? Store.getCategories() : [];
      catSelect.innerHTML = cats.map(c => `<option value="${this._esc(c.id)}">${this._esc(c.name_en || c.id)}</option>`).join('');
      catSelect.value = vendor?.category || (cats[0] && cats[0].id) || 'cafes';
    }
    this._setVal('vStatus', vendor?.status || 'active');
    this._setVal('vDiscount', vendor?.discount ?? '');
    this._setVal('vPrice', vendor?.price ?? '');
    this._setVal('vCover', vendor?.cover || '');
    this._setVal('vValidUntil', vendor?.validUntil || '');
    this._setVal('vDesc_en', vendor?.description_en || '');
    this._setVal('vDesc_ar', vendor?.description_ar || '');
    this._setVal('vTerms_en', vendor?.terms_en || '');
    this._setVal('vTerms_ar', vendor?.terms_ar || vendor?.terms || '');

    const list = this.$('vBranchesList');
    list.innerHTML = '';
    const branches = (vendor?.branches?.length ? vendor.branches : [{}]);
    branches.forEach(b => this._addVendorBranchRow(b));

    this._openModal('vendorFormModal');
  },

  _addVendorBranchRow(b = {}) {
    const list = this.$('vBranchesList');
    const row = document.createElement('div');
    row.className = 'merchant-branch-row';
    row.innerHTML = `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:.5rem;margin-bottom:.5rem;">
        <input type="text" class="form-input vBranchName" placeholder="Branch name" value="${this._esc(b.name || '')}" dir="auto" />
        <input type="text" class="form-input vBranchNameEn" placeholder="Branch name (English)" value="${this._esc(b.name_en || '')}" dir="auto" />
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:.5rem;margin-bottom:.5rem;">
        <input type="text" class="form-input vBranchPhone" placeholder="Phone" value="${this._esc(b.phone || '')}" />
        <input type="text" class="form-input vBranchAddress" placeholder="Address" value="${this._esc(b.address || '')}" />
      </div>
      <div style="display:grid;grid-template-columns:1fr;gap:.5rem;margin-bottom:.5rem;">
        <input type="text" class="form-input vBranchHours" placeholder="Working hours" value="${this._esc(b.hours || '')}" />
      </div>`;
    list.appendChild(row);
  },

  saveVendorForm(e) {
    e.preventDefault();
    const branches = Array.from(document.querySelectorAll('#vBranchesList .merchant-branch-row')).map(row => ({
      name: row.querySelector('.vBranchName').value.trim(),
      name_en: row.querySelector('.vBranchNameEn').value.trim(),
      phone: row.querySelector('.vBranchPhone').value.trim(),
      address: row.querySelector('.vBranchAddress').value.trim(),
      hours: row.querySelector('.vBranchHours').value.trim(),
    })).filter(b => b.name || b.name_en || b.address);

    const id = this.$('vId').value || undefined;
    const name_en = this.$('vName_en').value.trim();
    const name_ar = this.$('vName_ar').value.trim();
    if (!name_en && !name_ar) { Toast.show('Ø§Ù„Ø±Ø¬Ø§Ø¡ Ø¥Ø¯Ø®Ø§Ù„ Ø§Ø³Ù… Ø§Ù„ØªØ§Ø¬Ø±.', 2500, 'error'); return; }

    const desc_en = this.$('vDesc_en').value.trim();
    const desc_ar = this.$('vDesc_ar').value.trim();
    const terms_en = this.$('vTerms_en').value.trim();
    const terms_ar = this.$('vTerms_ar').value.trim();

    Store.saveVendor({
      id, name_en, name_ar,
      category: this.$('vCategory').value,
      status: this.$('vStatus').value,
      discount: Number(this.$('vDiscount').value) || 0,
      price: Number(this.$('vPrice').value) || 0,
      cover: this.$('vCover').value.trim(),
      validUntil: this.$('vValidUntil').value,
      description_en: desc_en,
      description_ar: desc_ar,
      terms_en: terms_en,
      terms_ar: terms_ar,
      terms: terms_ar || terms_en,
      branches,
    });

    Toast.show('ØªÙ… Ø­ÙØ¸ Ø§Ù„ØªØ§Ø¬Ø±.');
    Store.logActivity({
      type: 'vendor_save',
      message: `Vendor ${name_en || name_ar || id} ${id ? 'updated' : 'created'}`,
      ref: id || 'new',
      actor: (Store.user() || {}).email || 'unknown',
    });
    this._closeModal('vendorFormModal');
    this.render();
  },

  deleteVendor(id) {
    if (!confirm('Ø­Ø°Ù Ù‡Ø°Ø§ Ø§Ù„ØªØ§Ø¬Ø±ØŸ')) return;
    Store.deleteVendor(id);
    Toast.show('ØªÙ… Ø­Ø°Ù Ø§Ù„ØªØ§Ø¬Ø±.');
    this.render();
  },

  /* Auto-translate AR vendor fields -> EN via free no-key API (MyMemory). */
  _autoTranslateVendor() {
    const btn = this.$('vAutoTranslateBtn');
    const pairs = [['vName_ar', 'vName_en'], ['vTerms_ar', 'vTerms_en'], ['vDesc_ar', 'vDesc_en']];
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> جارٍ الترجمة...'; }
    let pending = pairs.length;
    const finish = () => {
      pending--;
      if (pending <= 0 && btn) {
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-language"></i> ترجمة تلقائية (عربي ← إنجليزي)';
        Toast.show('تمت الترجمة التلقائية.', 2000, 'success');
      }
    };
    pairs.forEach(([fromId, toId]) => {
      const srcEl = this.$(fromId), toEl = this.$(toId);
      if (!srcEl || !toEl) { finish(); return; }
      const text = srcEl.value.trim();
      if (!text) { finish(); return; }
      Locale.autoTranslate(text, 'ar', 'en', (translated) => { toEl.value = translated; finish(); });
    });
  },

  /* â”€â”€ Merchant request actions â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  /* ── Categories (admin-managed, replace icons/emojis) ───── */
  _renderCategories() {
    const cats = (typeof Store !== 'undefined' && Store.getCategories) ? Store.getCategories() : [];
    const rows = cats.map(c => `
      <tr data-id="${this._esc(c.id)}">
        <td><span class="cat-thumb" style="background-image:url('${this._esc(c.image || ('assets/images/categories/' + c.id + '.svg'))}')"></span></td>
        <td>${this._esc(c.name_en || '')}</td>
        <td>${this._esc(c.name_ar || '')}</td>
        <td><code>${this._esc(c.id)}</code></td>
        <td class="admin-table__actions">
          <button class="admin-btn-sm" data-action="edit-category" data-id="${this._esc(c.id)}" aria-label="Edit"><i class="fa-solid fa-pen"></i></button>
          <button class="admin-btn-sm admin-btn-sm--danger" data-action="delete-category" data-id="${this._esc(c.id)}" aria-label="Delete"><i class="fa-solid fa-trash"></i></button>
        </td>
      </tr>`).join('');
    return `
      <div class="admin-toolbar">
        <button class="admin-btn-primary" id="addCategoryBtn"><i class="fa-solid fa-plus"></i> Add Category</button>
      </div>
      <div class="admin-panel">
        <h2 class="admin-panel__title">Categories (${cats.length})</h2>
        <div class="admin-table-container">
          <table class="admin-table">
            <thead><tr><th>Image</th><th>Name (EN)</th><th>Name (AR)</th><th>Slug</th><th></th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        <p class="admin-panel__subtitle">Each category is shown on the Offers page with its own image (no icons/emojis). Names are localized in English &amp; Arabic.</p>
      </div>`;
  },

  openCategoryForm(id) {
    const cat = id ? Store.getCategory(id) : null;
    this._setText('categoryFormTitle', cat ? 'Edit Category' : 'Add Category');
    this._setVal('cId', cat?.id || '');
    this._setVal('cNameEn', cat?.name_en || '');
    this._setVal('cNameAr', cat?.name_ar || '');
    this._setVal('cSlug', cat?.id || '');
    this._setVal('cImage', cat?.image || '');
    if (this.$('cSlug')) this.$('cSlug').disabled = !!cat;
    this._updateCatPreview();
    this._openModal('categoryFormModal');
  },

  _updateCatPreview() {
    const img = this.$('cImage')?.value.trim();
    const prev = this.$('cImagePreview');
    if (prev) prev.style.backgroundImage = img ? `url('${img}')` : '';
  },

  saveCategoryForm(e) {
    e.preventDefault();
    const id = this.$('cId').value || (this.$('cSlug').value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-'));
    const name_en = this.$('cNameEn').value.trim();
    const name_ar = this.$('cNameAr').value.trim();
    const image = this.$('cImage').value.trim();
    if (!id) { Toast.show('Slug is required.', 2500, 'error'); return; }
    if (!name_en && !name_ar) { Toast.show('Please enter at least one name.', 2500, 'error'); return; }
    const existing = Store.getCategory(id);
    Store.saveCategory({ id, name_en, name_ar, image });
    if (typeof VendorCtrl !== 'undefined' && VendorCtrl._syncCategoryLocale) VendorCtrl._syncCategoryLocale();
    Toast.show('Category saved.');
    Store.logActivity({
      type: 'category_save',
      message: `Category ${name_en || name_ar} ${existing ? 'updated' : 'created'}`,
      ref: id, actor: (Store.user() || {}).email || 'unknown',
    });
    this._closeModal('categoryFormModal');
    this.render();
  },

  deleteCategory(id) {
    if (!id) return;
    if (!confirm('Delete this category?')) return;
    const res = Store.deleteCategory(id);
    if (!res.ok) { Toast.show('Cannot delete: ' + res.used + ' vendor(s) use this category.', 3000, 'error'); return; }
    Toast.show('Category deleted.');
    if (typeof VendorCtrl !== 'undefined' && VendorCtrl._syncCategoryLocale) VendorCtrl._syncCategoryLocale();
    this.render();
  },

  approveRequest(id) {
    Store.approveMerchantRequest(id);
    Toast.show('ØªÙ… Ø§Ù„Ù…ÙˆØ§ÙÙ‚Ø© Ø¹Ù„Ù‰ Ø§Ù„Ø·Ù„Ø¨ â€” Ø§Ù„ØªØ§Ø¬Ø± Ù†Ø´Ø· Ø§Ù„Ø¢Ù†.');
    this.render();
  },

  openRejectModal(id) {
    this._rejectId = id;
    this._setVal('rejectReason', '');
    this._openModal('rejectModal');
  },

  confirmReject() {
    if (!this._rejectId) return;
    Store.rejectMerchantRequest(this._rejectId, this._val('rejectReason').trim());
    Toast.show('ØªÙ… Ø±ÙØ¶ Ø§Ù„Ø·Ù„Ø¨.');
    this._closeModal('rejectModal');
    this.render();
  },

  /* â”€â”€ Offer approval â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  approveOffer(id) {
    Store.approveOffer(id);
    Toast.show('ØªÙ… Ø§Ù„Ù…ÙˆØ§ÙÙ‚Ø© Ø¹Ù„Ù‰ Ø§Ù„Ø¹Ø±Ø¶ â€” Ù…ØªØ§Ø­ Ù„Ù„Ø¹Ù…Ù„Ø§Ø¡ Ø§Ù„Ø¢Ù†.');
    this.render();
  },

  rejectOffer(id) {
    Store.rejectOffer(id);
    Toast.show('ØªÙ… Ø±ÙØ¶ Ø§Ù„Ø¹Ø±Ø¶.');
    this.render();
  },

  /* â”€â”€ Subscription actions â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  renewSub(email) { this.setSubStatus(email, true); },
  cancelSub(email) { this.setSubStatus(email, false); },

  /* â”€â”€ Modal helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  _bindModals() {
    this.$('closeVendorFormModal')?.addEventListener('click', () => this._closeModal('vendorFormModal'));
    this.$('vendorForm')?.addEventListener('submit', (e) => this.saveVendorForm(e));
    this.$('vAutoTranslateBtn')?.addEventListener('click', () => this._autoTranslateVendor());
    this.$('vAddBranchBtn')?.addEventListener('click', () => this._addVendorBranchRow());
    this.$('closeCategoryFormModal')?.addEventListener('click', () => this._closeModal('categoryFormModal'));
    this.$('categoryForm')?.addEventListener('submit', (e) => this.saveCategoryForm(e));
    this.$('cImage')?.addEventListener('input', () => this._updateCatPreview());
    this.$('closeUserDetailModal')?.addEventListener('click', () => this._closeModal('userDetailModal'));
    this.$('closeRejectModal')?.addEventListener('click', () => this._closeModal('rejectModal'));
    this.$('confirmRejectBtn')?.addEventListener('click', () => this.confirmReject());

    ['vendorFormModal', 'userDetailModal', 'rejectModal', 'categoryFormModal'].forEach(id => {
      this.$(id)?.addEventListener('click', (e) => {
        if (e.target.id === id) this._closeModal(id);
      });
    });
  },

  _openModal(id) {
    const m = this.$(id);
    m.classList.add('open');
    m.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  },

  _closeModal(id) {
    const m = this.$(id);
    m.classList.remove('open');
    m.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  },
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => AdminApp.init());
} else {
  AdminApp.init();
}
