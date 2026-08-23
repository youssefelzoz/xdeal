(function () {
  'use strict';

  function esc(v) {
    return (typeof X !== 'undefined' ? X.esc(v) : String(v ?? ''));
  }

  function render() {
    const container = document.getElementById('favContent');
    if (!container) return;

    const favIds = Store.favorites();
    if (!favIds.length) {
      container.innerHTML = `
        <div class="fav-page__empty">
          <i class="fa-regular fa-heart"></i>
          <p>No favorites yet. Start adding your favorite offers!</p>
          <a href="offers.html" class="cpos-btn cpos-btn--primary" style="display:inline-flex;margin-top:var(--sp-4);text-decoration:none;">
            <i class="fa-solid fa-magnifying-glass"></i> Browse Offers
          </a>
        </div>`;
      return;
    }

    const vendors = Store.getVendors().filter(v => favIds.includes(v.id));

    container.innerHTML = `
      <div class="fav-page__grid">
        ${vendors.map(v => {
          const catTitle = v.category ? esc(Locale.get(v.category.charAt(0).toUpperCase() + v.category.slice(1))) : '';
          const discPrice = v.price && v.price > 0 ? Math.floor(v.price - (v.price * (v.discount / 100))) : null;
          return `
            <div class="premium-offer-card" data-vendor-id="${esc(v.id)}">
              <div class="premium-offer__img" style="background-image:url(${esc(v.cover)});">
                <button class="premium-offer__fav is-favorited" data-vendor-id="${esc(v.id)}" aria-label="Remove from favorites">
                  <i class="fa-solid fa-heart"></i>
                </button>
                <div class="premium-offer__badge">${esc(v.discount)}% OFF</div>
              </div>
              <div class="premium-offer__body">
                <span class="premium-offer__cat">${catTitle}</span>
                <h3 class="premium-offer__name">${esc(v.name)}</h3>
                <div class="premium-offer__price">
                  ${discPrice !== null
                    ? `<span class="price-old">EGP ${esc(v.price)}</span><span class="price-new">EGP ${esc(discPrice)}</span>`
                    : `<span class="price-new" style="font-size:0.85rem;">الخصم يطبق على الفاتورة</span>`}
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>`;

    // Heart toggle
    document.querySelectorAll('.premium-offer__fav').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const vid = btn.dataset.vendorId;
        if (!vid) return;
        Store.toggleFavorite(vid);
        btn.classList.remove('is-favorited');
        btn.classList.add('premium-offer__fav--pop');
        setTimeout(() => btn.classList.remove('premium-offer__fav--pop'), 400);
        NavCtrl.updateFavCount();
        // Re-render after a short delay
        setTimeout(render, 300);
      });
    });

    // Card click
    document.querySelectorAll('.premium-offer-card').forEach(card => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('.premium-offer__fav')) return;
        const vid = card.dataset.vendorId;
        if (vid) window.location.href = `offer-detail.html?id=${vid}`;
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      // Wait for Store/Locale/NavCtrl to be ready
      const check = setInterval(() => {
        if (typeof Store !== 'undefined' && typeof Locale !== 'undefined' && typeof NavCtrl !== 'undefined') {
          clearInterval(check);
          render();
        }
      }, 50);
    });
  } else {
    render();
  }
})();
