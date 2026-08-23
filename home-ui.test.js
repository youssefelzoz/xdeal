/* Zero-dependency node test for the Home & Offers UI surgery (M10).
   Run: node tests/home-ui.test.js
   Mirrors tests/revenue.test.js: reads sources as text + asserts the surgical
   end-state, plus verifies the generated category SVGs exist on disk. */
'use strict';

const fs = require('fs');
const path = require('path');

let failures = 0;
function ok(cond, label) {
  if (cond) { console.log('  ok  - ' + label); }
  else { failures++; console.error('  FAIL- ' + label); }
}

const root = path.join(__dirname, '..');
const appSrc = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');
const offersSrc = fs.readFileSync(path.join(root, 'js', 'offers.js'), 'utf8');
const adminSrc = fs.readFileSync(path.join(root, 'js', 'admin.js'), 'utf8');
const adminHtml = fs.readFileSync(path.join(root, 'admin.html'), 'utf8');
const indexSrc = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const vdHtml = fs.readFileSync(path.join(root, 'vendor-details.html'), 'utf8');

// Helper: extract a function body by name from source.
function fnBody(src, name) {
  const re = new RegExp('\\n\\s*' + name + '\\s*\\([^)]*\\)\\s*\\{', 'g');
  const m = re.exec(src);
  if (!m) return null;
  let i = m.index + m[0].length, depth = 1;
  while (i < src.length && depth > 0) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') depth--;
    i++;
  }
  return src.slice(m.index, i);
}

/* 1. Top Offers -> real offers (not vendors) */
const buildOfferSlides = fnBody(appSrc, '_buildOfferSlides');
ok(!!buildOfferSlides, '_buildOfferSlides present');
ok(buildOfferSlides.includes('Store.getCustomerOffers()'), 'Top Offers sources getCustomerOffers (real offers)');
ok(buildOfferSlides.includes('data-offer-id'), 'Top Offers renders offer cards with data-offer-id');
ok(appSrc.includes('offer-detail.html?offerId=${oid}'), 'Top Offers click handler links to offer-detail?offerId=');

/* 2. Dynamic categories API (admin-managed, image instead of icon/emoji) */
const cats = ['supermarkets', 'cafes', 'restaurants', 'services', 'fashion', 'electronics', 'health', 'sports', 'travel', 'education'];
ok(appSrc.includes('seedCategories()'), 'seedCategories seeds default categories');
ok(appSrc.includes('getCategories()'), 'Store.getCategories defined');
ok(appSrc.includes('saveCategory(cat)'), 'Store.saveCategory defined');
ok(appSrc.includes('deleteCategory(id)'), 'Store.deleteCategory defined');
ok(appSrc.includes('_catImage(id)'), 'VendorCtrl._catImage resolves custom image w/ svg fallback');
ok(appSrc.includes('_syncCategoryLocale()'), 'VendorCtrl syncs category names into Locale');
ok(appSrc.includes("LS_CATEGORIES = 'xdeal_categories'"), 'LS_CATEGORIES key defined');
cats.forEach(slug => {
  const file = path.join(root, 'assets', 'images', 'categories', slug + '.svg');
  ok(fs.existsSync(file), 'category SVG exists: ' + slug + '.svg');
  const txt = fs.readFileSync(file, 'utf8');
  ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(txt), 'category SVG is vector (no emoji): ' + slug);
});

/* 3. Offers tab filters by CATEGORY, branch machinery removed */
ok(offersSrc.includes('this._currentCat'), 'offers tab tracks _currentCat');
ok(offersSrc.includes('o.vendor && o.vendor.category'), 'offers tab filters by vendor category');
ok(!offersSrc.includes('_currentBranch'), 'branch state removed from offers.js');
ok(!offersSrc.includes('_renderBranchTabs'), 'branch tab renderer removed');
ok(!offersSrc.includes('_collectBranches'), 'branch collector removed');
ok(!offersSrc.includes('branch-tab'), 'no branch-tab markup/class');

/* 4. Fake coupons removed from vendor view */
ok(!appSrc.includes('عرض التوفير العائلي'), 'family-saving fake coupon removed');
ok(!appSrc.includes('كوبون خصم مباشر'), 'direct-discount fake coupon removed');
ok(appSrc.includes('Store.getOffersForVendor'), 'vendor coupons use real getOffersForVendor');

/* 5. Orders link to the OFFER, not the store */
ok(appSrc.includes('_resolveOrderHref'), '_resolveOrderHref helper exists');
ok(appSrc.includes("offer-detail.html?offerId=${order.offerId}"), 'order with offerId routes to offer');
ok(appSrc.includes('offerId: offer?.offerId || offer?.id || null'), 'discountHistory records offerId');

/* 6. vendor-details page + controller */
ok(fs.existsSync(path.join(root, 'vendor-details.html')), 'vendor-details.html created');
ok(appSrc.includes('const VendorDetailCtrl'), 'VendorDetailCtrl defined');
ok(appSrc.includes("page === 'vendor-details.html'"), 'App.init routes vendor-details page');
ok(appSrc.includes("vendor-details.html?id=${vid}"), 'stores tab navigates to vendor-details.html');

/* 7. Recent Activity dynamic on home */
ok(appSrc.includes('_renderHomeActivity'), '_renderHomeActivity defined');
ok(indexSrc.includes('id="homeActivityList"'), 'home Recent Activity container present in index.html');
ok(!/class="activity-list"[^>]*>\s*<div class="activity-item/.test(indexSrc), 'home Recent Activity is not static HTML');

/* 8. Offers page category bar uses dynamic categories + custom images */
const renderCatBar = fnBody(appSrc, '_renderCategoriesBar');
ok(!!renderCatBar, '_renderCategoriesBar present');
ok(renderCatBar.includes('Store.getCategories()'), 'offers category bar iterates dynamic Store.getCategories()');
ok(renderCatBar.includes('_catImage(cat.id)'), 'offers category bar uses custom image (with svg fallback)');
ok(!renderCatBar.includes('placeholder-image.png'), 'offers category bar no longer uses placeholder image');
ok(renderCatBar.includes('offersCatBar'), 'offers category bar targets #offersCatBar');

/* 9. Stores look like OFFERS (oc-card): image top, name + blurb bottom, 0% OFF hidden */
const buildOffer = fnBody(appSrc, '_buildOfferCardHTML');
ok(!!buildOffer, '_buildOfferCardHTML present');
ok(buildOffer.includes('class="oc-card"'), 'store card uses oc-card (offers) design');
ok(!buildOffer.includes('premium-offer-card'), 'store card no longer uses premium-offer-card');
ok(buildOffer.includes('v.discount > 0'), 'store card hides badge when discount is 0');
ok(buildOffer.includes('_catImage(v.category)'), 'store card falls back to category image');
ok(buildOffer.includes('oc-card__vendor'), 'store card shows category as vendor line');
const popWeek = fnBody(appSrc, '_renderPopularThisWeek');
ok(popWeek.includes('vendor.discount > 0'), 'Popular This Week hides 0% OFF');
ok(appSrc.includes("v.discount > 0 ? (v.discount + '% OFF') : ''"), 'vendor-details hero hides 0% OFF');
ok(appSrc.includes("v.discount > 0 ? `<div class=\"oc-card__badge\">"), 'store card hides 0% OFF badge');

/* 10. Category bar persists across Offers/Stores tabs (moved outside panels in offers.html) */
const offersHtmlSrc = fs.readFileSync(path.join(root, 'offers.html'), 'utf8');
const catBarIdx = offersHtmlSrc.indexOf('id="offersCatBar"');
const panelsIdx = offersHtmlSrc.indexOf('id="offersViewPanels"');
ok(catBarIdx > -1 && panelsIdx > -1 && catBarIdx < panelsIdx, 'category bar sits outside the tab panels (visible on both tabs)');

/* 11. Selected-category hero IMAGE replaced by a category NAME heading */
const renderBody = fnBody(appSrc, 'render()');
ok(!!renderBody, 'VendorCtrl.render present');
ok(!renderBody.includes('category-hook-hero'), 'category hero image removed from render');
ok(renderBody.includes('category-title-head'), 'selected category shows a name heading instead of hero image');

/* 12. Admin can manage categories (add/delete, AR/EN name, custom image) */
ok(adminSrc.includes('_renderCategories()'), 'AdminApp._renderCategories defined');
ok(adminSrc.includes('saveCategoryForm(e)'), 'AdminApp.saveCategoryForm defined');
ok(adminSrc.includes('deleteCategory(id)'), 'AdminApp.deleteCategory defined');
ok(adminSrc.includes('openCategoryForm(id)'), 'AdminApp.openCategoryForm defined');
ok(adminSrc.includes("categories: this._renderCategories"), 'admin renders categories view');
ok(adminSrc.includes("categories: 'Categories'"), 'admin nav title for categories');
ok(adminHtml.includes('id="categoryFormModal"'), 'category form modal present in admin.html');
ok(adminHtml.includes('data-view="categories"'), 'admin nav has a Categories entry');
ok(adminHtml.includes('id="cNameEn"') && adminHtml.includes('id="cNameAr"') && adminHtml.includes('id="cImage"'), 'category form has AR/EN name + image fields');

console.log(failures ? ('\nFAIL (' + failures + ')') : '\nALL PASS');
process.exit(failures ? 1 : 0);
