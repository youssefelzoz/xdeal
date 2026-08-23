'use strict';

const OffersCtrl = {
  _q: '',
  _currentCat: null,
  _touchStartX: 0,
  _touchStartY: 0,
  _swiping: false,

  init() {
    this._bindTabs();
    this._bindSearch();
    this._bindTouchSwipe();
    this._q = '';
    const urlParams = new URLSearchParams(window.location.search);
    this._currentCat = urlParams.get('cat');

    const saved = this._savedTab();
    if (saved === 'offers') {
      this._switchTo('offers');
    }
  },

  _savedTab() {
    try { return localStorage.getItem('xdeal_offers_tab') || 'stores'; } catch (e) { return 'stores'; }
  },

  _saveTab(view) {
    try { localStorage.setItem('xdeal_offers_tab', view); } catch (e) {}
  },

  _switchTo(view) {
    const tabs = document.querySelectorAll('.offers-view-tab');
    const storesView = document.getElementById('offersStoresView');
    const offersView = document.getElementById('offersOffersView');
    if (!storesView || !offersView) return;

    const current = document.querySelector('.offers-view-tab.active');
    if (current && current.dataset.view === view) return;

    tabs.forEach(t => t.classList.remove('active'));
    const next = [...tabs].find(t => t.dataset.view === view);
    if (next) next.classList.add('active');

    storesView.classList.toggle('hidden', view !== 'stores');
    offersView.classList.toggle('hidden', view !== 'offers');

    this._saveTab(view);

    if (view === 'offers') this._renderOffers();
  },

  _bindTabs() {
    document.querySelectorAll('.offers-view-tab').forEach(tab => {
      tab.addEventListener('click', () => this._switchTo(tab.dataset.view));
    });
  },

  _bindTouchSwipe() {
    const panels = document.getElementById('offersViewPanels');
    if (!panels) return;
    panels.addEventListener('touchstart', (e) => {
      this._touchStartX = e.changedTouches[0].screenX;
      this._touchStartY = e.changedTouches[0].screenY;
      this._swiping = false;
    }, { passive: true });
    panels.addEventListener('touchmove', (e) => {
      if (this._swiping) return;
      const dx = Math.abs(e.changedTouches[0].screenX - this._touchStartX);
      const dy = Math.abs(e.changedTouches[0].screenY - this._touchStartY);
      if (dx > 30 && dx > dy * 1.2) this._swiping = true;
    }, { passive: true });
    panels.addEventListener('touchend', (e) => {
      if (!this._swiping) return;
      const dx = e.changedTouches[0].screenX - this._touchStartX;
      const active = document.querySelector('.offers-view-tab.active');
      if (!active) return;
      if (dx < -60 && active.dataset.view === 'stores') this._switchTo('offers');
      else if (dx > 60 && active.dataset.view === 'offers') this._switchTo('stores');
      this._swiping = false;
    }, { passive: true });
  },

  _bindSearch() {
    const input = document.getElementById('vendorSearchInput');
    if (!input) return;
    input.addEventListener('input', (e) => {
      const tab = document.querySelector('.offers-view-tab.active');
      if (!tab || tab.dataset.view !== 'offers') return;
      this._q = e.target.value.trim();
      this._renderOffers();
    });
  },

  _renderOffers() {
    const container = document.getElementById('offersOffersContent');
    if (!container) return;

    let offers = Store.getCustomerOffers();

    if (this._q) {
      offers = offers.filter(o => {
        const v = o.vendor;
        if (!v) return this._smartMatch(this._q, o.title);
      return this._smartMatch(this._q, o.title) ||
        this._smartMatch(this._q, Locale.field(v, 'name')) ||
        this._smartMatch(this._q, v.category);
      });
    }

    if (this._currentCat) {
      offers = offers.filter(o => {
        const c = o.vendor && o.vendor.category;
        return c === this._currentCat;
      });
    }

    container.innerHTML = this._buildGridHTML(offers);
    this._bindOfferClicks(container);
  },

  _buildGridHTML(offers) {
    if (!offers.length) {
      return `<div class="offers-empty-state"><i class="fa-solid fa-tag"></i><p>لا توجد عروض حالياً</p></div>`;
    }
    return `<div class="cat-detail-grid">${offers.map(o => this._buildOfferCard(o)).join('')}</div>`;
  },

  _buildOfferCard(o) {
    const v = o.vendor;
    const img = o.image || (v ? v.cover : '') || 'assets/images/placeholder-image.png';
    const pct = o.discount || (o.tiers && o.tiers.length ? o.tiers[0].discount : 0);
    const vendorName = v ? Locale.field(v, 'name') : 'متجر';
    const isItem = o.type === 'item';
    const priceHTML = isItem && o.price && o.discountedPrice
      ? `<div class="oc-card__price"><span class="oc-card__price-old">EGP ${o.price}</span><span class="oc-card__price-new">EGP ${o.discountedPrice}</span></div>`
      : '';
    const footerLabel = isItem ? `${pct}% خصم` : `خصم حتى ${pct}%`;
    return `<div class="oc-card" data-offer-id="${o.id}">
      <div class="oc-card__img" style="background-image:url('${img}');">
        <div class="oc-card__badge">${pct}%</div>
      </div>
      <div class="oc-card__body">
        <h3 class="oc-card__title" dir="auto" lang="${Locale.lang()}">${this._esc(Locale.field(o, 'title'))}</h3>
        <p class="oc-card__vendor" dir="auto" lang="${Locale.lang()}"><i class="fa-regular fa-store"></i> ${this._esc(vendorName)}</p>
        ${priceHTML}
        ${Locale.field(o, 'terms') ? `<p class="oc-card__terms" dir="auto" lang="${Locale.lang()}">${this._esc(Locale.field(o, 'terms'))}</p>` : ''}
        <div class="oc-card__footer">
          <span class="oc-card__pct">${footerLabel}</span>
          ${o.endDate ? `<span class="oc-card__date">← ${o.endDate}</span>` : ''}
        </div>
      </div>
    </div>`;
  },

  _smartMatch(q, t) {
    if (!q || !t) return false;
    const nq = this._normArabic(q), nt = this._normArabic(t);
    return nt.includes(nq) || nq.includes(nt) || this._isSubseq(nq, nt) || this._isSubseq(nt, nq);
  },

  _normArabic(s) {
    const map = { أ:'ا', إ:'ا', آ:'ا', ة:'ه', ى:'ي', ئ:'ي', ؤ:'و' };
    let r = '';
    for (const ch of String(s).toLowerCase()) {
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

  _esc(s) {
    if (s == null) return '';
    const d = document.createElement('div');
    d.appendChild(document.createTextNode(String(s)));
    return d.innerHTML;
  },

  _bindOfferClicks(container) {
    container.querySelectorAll('.oc-card').forEach(card => {
      card.addEventListener('click', () => {
        const oid = card.dataset.offerId;
        if (!oid) return;
        if (typeof SubController !== 'undefined' && !SubController.isActive()) {
          if (typeof Toast !== 'undefined') Toast.show('اشتراكك غير نشط. يرجى التجديد أولاً.', 3000, 'error');
          if (typeof SubPromoModal !== 'undefined') SubPromoModal.open();
          return;
        }
        window.location.href = `offer-detail.html?offerId=${oid}`;
      });
    });
  },
};

window.OffersCtrl = OffersCtrl;
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => OffersCtrl.init());
} else {
  OffersCtrl.init();
}
