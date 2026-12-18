// "Real structure" fixtures — the markup SHAPES recorded from the live site on
// 2026-10-02 (structure only: tags, class names, attributes, sizes — no
// content). They exist because the synthetic pages in fixtures.mjs were
// guesses, and the live site turned out to differ in ways that mattered:
//
//   home / catalog  new Angular app, custom elements, `selenium-id` hooks,
//                   ~19 hero <main>s on the home page and none on the catalog,
//                   vertical tiles whose cover spans the full tile width
//   game page       still AngularJS; prices are a bare "2.99" with the symbol
//                   printed by CSS and the currency named only on <body>; the
//                   page's single <main> is a hidden modal; JSON-LD quotes a
//                   DIFFERENT currency than the one displayed

const cover = (hue) =>
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="255" height="118"><rect width="255" height="118" fill="hsl(${hue} 60% 40%)"/></svg>`
  );

const baseCss = `
  body{margin:0;background:rgb(24,24,32);color:rgb(232,232,240);font-family:Inter,Arial,sans-serif}
  header{position:fixed;top:0;left:0;right:0;height:60px;box-sizing:border-box;padding:14px 24px;background:rgb(16,16,22);z-index:100}
  a{color:inherit;text-decoration:none}
  img{display:block;width:100%;height:100%;object-fit:cover}
  button.buy{padding:10px 22px;border:0;border-radius:4px;background:rgb(120,60,230);color:#fff}
  store-picture, picture { display: contents }
  .app__container { max-width: 1100px; margin: 0 auto; padding: 76px 16px 16px }
  .product-tile { display: block; width: 255px; color: inherit; text-decoration: none }
  .product-tile__image-wrapper { width: 255px; height: 118px; overflow: hidden }
  .product-tile__info { padding: 8px 0 }
  .grid { display: grid; grid-template-columns: repeat(3, 255px); gap: 18px; padding: 0 }
  price-value, product-price, price-discount { display: inline-block }
  .base-value { text-decoration: line-through; margin-right: 6px; opacity: .7 }
  main.big-spot-v2__content { display: block; height: 70px; margin: 8px 0; background: rgb(40,40,52) }
`;

const tile = (slug, title, hue, base, final) => `
  <product-tile class="ng-star-inserted">
    <a class="product-tile product-tile--grid" href="https://www.gog.com/en/game/${slug}">
      <div class="product-tile__image-wrapper">
        <store-picture><picture><img alt="" src="${cover(hue)}"></picture></store-picture>
      </div>
      <div class="product-tile__info">
        <div class="product-tile__title"><product-title class="small"><span>${title}</span></product-title></div>
        <div class="product-tile__footer"><div class="product-tile__price-info">
          <product-price selenium-id="productPrice">
            ${base ? `<price-discount selenium-id="productPriceDiscount">-${Math.round((1 - final / base) * 100)}%</price-discount>` : ""}
            <price-value selenium-id="productPriceValue">${base ? `<span class="base-value">$${base}</span>` : ""}<span class="final-value">$${final}</span></price-value>
          </product-price>
        </div></div>
      </div>
    </a>
  </product-tile>`;

export const REAL_TILES = [
  ["gris", "GRIS", 200, "14.99", "2.99"],
  ["hades", "Hades", 340, null, "24.99"],
  ["cuphead", "Cuphead", 20, "19.99", "9.99"],
];

export const realTile = tile;

export function homeReal() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Welcome to GOG.com</title><style>${baseCss}</style></head>
  <body><header><span id="clock">00:00</span> GOG.COM</header>
  <app-root ng-version="17.3.0"><div class="wrapper"><div class="app__container"><router-outlet></router-outlet>
    <app-page>
      <main class="big-spot-v2__content"><h2>Hero one</h2></main>
      <main class="big-spot-v2__content"><h2>Hero two</h2></main>
      <main class="big-spot-v2__content"><h2>Hero three</h2></main>
      <products-section><div id="slot" class="grid">${REAL_TILES.map((t) => tile(...t)).join("")}</div></products-section>
    </app-page></div></div></app-root></body></html>`;
}

export function catalogReal() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Best Video games, DRM-free | GOG.COM</title><style>${baseCss}</style></head>
  <body><header><span id="clock">00:00</span> GOG.COM</header>
  <app-root ng-version="17.3.0"><div class="wrapper"><div class="app__container"><router-outlet></router-outlet>
    <app-page><h1 class="page-header">PC games / All Games</h1>
      <catalog><catalog-content id="Catalog"><div class="catalog__content"><paginated-products-grid>
        <div class="paginated-products-grid grid">${REAL_TILES.map((t) => tile(...t)).join("")}</div>
      </paginated-products-grid></div></catalog-content></catalog>
    </app-page></div></div></app-root></body></html>`;
}

export function gameReal() {
  return `<!doctype html><html lang="en" id="pageTop" ng-app="gog" class="ng-scope"><head><meta charset="utf-8"><title>GRIS 80% off | GOG.COM</title>
  <meta property="og:title" content="GRIS 80% off | GOG.COM">
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"GRIS","offers":{"@type":"Offer","price":"2.95","priceCurrency":"EUR"}}</script>
  <style>${baseCss}
    ._price::before { content: "$ " }
    ._price::after { content: " $"; display: none }
    .gog-patrons-modal { display: none }
    .layout-container { max-width: 1100px; margin: 0 auto }
  </style></head>
  <body class="productcard _prices-in-usd _price-currency-symbol-before user-logged-in">
  <header><span id="clock">00:00</span> GOG.COM</header>
  <div class="gog-patrons-modal"><main class="gog-patrons-modal__patrons-container"><h2>Patrons</h2></main></div>
  <div class="layout ng-scope"><div class="layout-container">
    <div class="productcard-basics hide-when-content-is-expanded">
      <h1 class="productcard-basics__title" selenium-id="ProductTitle">GRIS</h1>
      <aside><div id="buybox" class="product-actions-price product-actions-price--discounted" selenium-id="ProductActionsBody">
        <span class="product-actions-price__discount ng-binding" selenium-id="ProductPriceDiscount">-80%</span>
        <span class="product-actions-price__base-amount _price ng-binding" selenium-id="ProductBasePrice">14.99</span>
        <span class="product-actions-price__final-amount _price ng-binding" selenium-id="ProductFinalPrice">2.99</span>
      </div><button class="buy add-to-cart-button" selenium-id="AddToCartButton">Add to cart</button></aside>
    </div>
    <div class="details"><div selenium-id="ProductGenres"><span>Genre:</span> <a href="/en/games?genres=role-playing">Role-playing</a></div></div>
    <div class="content-summary-section"><div class="title"><div class="title__underline-text">System requirements</div></div>
      <div class="system-requirements table"><div class="table-header">
        <div class="system-requirements__minimum-header">Minimum system requirements:</div>
        <div class="system-requirements__recommended-header">Recommended system requirements:</div></div>
        <div class="table__row"><div class="table__row-label system-requirements__label">System:</div><div class="table__row-content system-requirements__minimum">Windows 7</div><div class="table__row-content system-requirements__recommended">Windows 10</div></div>
        <div class="table__row"><div class="table__row-label system-requirements__label">Memory:</div><div class="table__row-content system-requirements__minimum">4 GB RAM</div><div class="table__row-content system-requirements__recommended">16 GB RAM</div></div>
      </div>
      <div class="system-requirements table show-on-small-screens ng-hide" style="display:none"><div class="table__row"><div class="system-requirements__label">Memory:</div><div class="system-requirements__minimum">99 GB RAM</div></div></div>
    </div>
  </div></div></body></html>`;
}

// ---- v4: shapes recorded on 2026-10-03 from a signed-in session -----------
// (structure only). What they add to the ones above:
//   catalog tile   `.product-label--owned` ("IN LIBRARY") inside an owned tile
//   game page      `PromoEndDate[timer]`, `LowestPriceBeforeDiscount`,
//                  `DetailsLanguages`, `ProductTags`, `CriticsReviews`, the
//                  HowLongToBeat section, `.owned-status`, review articles
//   wishlist       legacy rows `.product-row--wishlist` with ALWAYS-present
//                  state flags hidden by CSS, plus the header's own
//                  wishlist-looking menu tiles that must not be counted

const ownedLabel =
  '<product-label class="product-tile__release-label--grid"><div class="product-label product-label--owned"><span class="product-label__text">IN LIBRARY</span></div></product-label>';

const tileV4 = (slug, title, hue, base, final, owned) =>
  tile(slug, title, hue, base, final).replace("</store-picture>", `</store-picture>${owned ? ownedLabel : ""}`);

export const V4_TILES = [
  ["alpha_game", "Alpha Game", 200, "40.00", "20.00", false],
  ["beta_game", "Beta Game", 340, null, "5.00", false],
  ["gamma_game", "Gamma Game", 20, "32.00", "8.00", true],
  ["delta_game", "Delta Game", 100, "20.00", "15.00", false],
];

/** A catalog page with `n` tiles (a long list, or a home page's many carousels), for the performance budget. */
export function catalogBig(n) {
  const tiles = Array.from({ length: n }, (_, i) => tileV4(`big_game_${i}`, `Big Game ${i}`, (i * 37) % 360, i % 3 ? "40.00" : null, "20.00", i % 7 === 0)).join("");
  return catalogV4().replace(/<div class="paginated-products-grid grid">[\s\S]*?<\/div>\s*<\/paginated-products-grid>/, `<div class="paginated-products-grid grid">${tiles}</div></paginated-products-grid>`);
}

export function catalogV4() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Best Video games, DRM-free | GOG.COM</title><style>${baseCss}</style></head>
  <body><header><span id="clock">00:00</span> GOG.COM</header>
  <app-root ng-version="17.3.0"><div class="wrapper"><div class="app__container"><router-outlet></router-outlet>
    <app-page><h1 class="page-header">PC games / All Games</h1>
      <catalog><catalog-content id="Catalog"><div class="catalog__content"><paginated-products-grid>
        <div class="paginated-products-grid grid">${V4_TILES.map((t) => tileV4(...t)).join("")}</div>
      </paginated-products-grid></div></catalog-content></catalog>
    </app-page></div></div></app-root></body></html>`;
}

const rowV4 = (slug, title, price, discount, owned) => `
  <div class="product-row-wrapper">
    <div class="product-state-holder product-row product-row--wishlist product-row--has-card" gog-product="1">
      <div class="product-row__price"><div class="price-btn"><span class="price-btn__text">
        <span class="price-btn__text--owned product-state__is-owned" style="display:${owned ? "inline" : "none"}">Owned</span>
        <span class="product-state__is-tba" style="display:none">TBA</span>
        <span class="product-state__is-free" style="display:none">Free</span>
        ${price ? `<span class="_price product-state__price">${price}</span>` : ""}
      </span></div></div>
      <a class="product-row__link" href="/en/game/${slug}" style="display:block">
        ${discount ? `<div class="product-row__discount product-state__discount"><span class="price-text--discount"><span>${discount}</span></span></div>` : ""}
        <div class="product-row__title">${title}</div>
      </a>
    </div>
  </div>`;

export function wishlistV4() {
  return `<!doctype html><html lang="en" ng-app="gog" class="ng-scope"><head><meta charset="utf-8"><title>Wishlist | GOG.COM</title>
  <style>${baseCss}
    ._price::before { content: "$ " }
    .product-row-wrapper { display: block; padding: 6px 0; border-bottom: 1px solid #333 }
  </style></head>
  <body class="_prices-in-usd user-logged-in">
  <header><span id="clock">00:00</span> GOG.COM
    <div class="menu-v3__games-grid">
      <a class="menu-v3__games-tile" href="/en/game/menu_one">menu one</a>
      <a class="menu-v3__games-tile" href="/en/game/menu_two">menu two</a>
    </div>
  </header>
  <div class="layout ng-scope"><div class="layout-container" style="padding-top:70px">
    <div class="list cf account__products list--rows"><div class="list-inner">
      ${rowV4("slow_game", "Slow Game", "20.00", 0, false)}
      ${rowV4("deal_game", "Deal Game", "8.00", 75, false)}
      ${rowV4("mine_game", "Mine Game", null, 0, true)}
      ${rowV4("cheap_game", "Cheap Game", "5.00", 50, false)}
    </div></div>
  </div></div></body></html>`;
}

export function gameV4({ productId = null, title = "Alpha Game", bundle = null } = {}) {
  const ends = new Date(Date.now() + 2 * 86400e3);
  const timer = `${ends.toISOString().slice(0, 19).replace("T", " ")}.000000+00:00`;
  const tick = '<svg class="ic-svg details__languages-icon details__languages-icon--tick"><use xlink:href="#check_tick"></use></svg>';
  return `<!doctype html><html lang="en" id="pageTop" ng-app="gog" class="ng-scope"><head><meta charset="utf-8"><title>Alpha Game 50% off | GOG.COM</title>
  <meta property="og:title" content="Alpha Game 50% off | GOG.COM">
  <script type="application/ld+json">${JSON.stringify({ "@type": "Product", name: title, ...(productId ? { sku: productId } : {}), releaseDate: "2015-05-19T00:00:00+02:00" })}</script>
  <style>${baseCss}
    ._price::before { content: "$ " }
    .gog-patrons-modal { display: none }
    .layout-container { max-width: 1100px; margin: 0 auto }
  </style></head>
  <body class="productcard _prices-in-usd _price-currency-symbol-before user-logged-in">
  <header><span id="clock">00:00</span> GOG.COM</header>
  <div class="layout ng-scope"><div class="layout-container">
    ${productId ? `<div card-product="${productId}"></div>` : ""}
    ${bundle ? `<div class="bundle-covers" selenium-id="BundleCovers">${bundle.map(([slug, t]) => `<a class="bundle-covers__item" href="/en/game/${slug}" title="${t}" selenium-id="BundleCoverItem"><img alt=""></a>`).join("")}</div>` : ""}
    <div class="productcard-basics hide-when-content-is-expanded">
      <h1 class="productcard-basics__title" selenium-id="ProductTitle">${title}</h1>
      <div class="productcard-rating"><p class="rating productcard-rating__score--version-a">4.8/5</p><p class="rating productcard-rating__details">( 2848 Reviews )</p></div>
      <aside><div id="ProductActionsBody" class="product-actions-body" selenium-id="ProductActionsBody">
        <div class="product-actions-price product-actions-price--discounted">
          <span class="product-actions-price__base-amount _price" selenium-id="ProductBasePrice">49.99</span>
          <span class="product-actions-price__final-amount _price" selenium-id="ProductFinalPrice">24.99</span>
        </div>
        <div class="product-actions__lowest-price-before-discount" selenium-id="LowestPriceBeforeDiscount"> Lowest price in the last 30 days before discount: <span class="_price">24.99</span></div>
        <div class="product-actions__promo-end-date" selenium-id="PromoEndDate" timer="${timer}"><span class="product-actions__time">soon</span></div>
      </div><button class="buy add-to-cart-button" selenium-id="AddToCartButton">Add to cart</button></aside>
    </div>
    <div class="owned-status" style="display:none"><span class="owned-status__label">in library</span></div>
    <div class="details">
      <div selenium-id="ProductGenres"><span>Genre:</span> <a href="/en/games?genres=role-playing">Role-playing</a></div>
      <div class="table__row details__row" selenium-id="ProductTags"><div class="details__category">Tags:</div><div class="details__content">
        <a href="/games/x" class="details__link details__link--tag"><span class="details__link-text">Adventure</span><span>, </span></a>
        <a href="/games/y" class="details__link details__link--tag"><span class="details__link-text">Fantasy</span><span>, </span></a></div></div>
      <div class="table__row details__row details__row--first" selenium-id="DetailsLanguages"><div class="details__category">Languages</div><div class="details__content details__languages-row">
        <div class="details__languages-row--cell details__languages-row--language-name">English</div>
        <div class="details__languages-row--cell details__languages-row--audio-support">${tick}</div>
        <div class="details__languages-row--cell details__languages-row--text-support">${tick}</div>
      </div></div>
      <div class="table__row details__row details__row--without-label" selenium-id="DetailsLanguages"><div class="details__category"></div><div class="details__content details__languages-row">
        <div class="details__languages-row--cell details__languages-row--language-name">polski</div>
        <div class="details__languages-row--cell details__languages-row--audio-support">${tick}</div>
        <div class="details__languages-row--cell details__languages-row--text-support">${tick}</div>
      </div></div>
      <div class="table__row details__rating details__row "><div class="details__category table__row-label"> Works on: </div><div class="details__content table__row-content"> Windows, Linux, Mac OS X </div></div>
      <div class="table__row details__rating details__row details__row--first "><div class="details__category table__row-label"> Game features </div><div class="details__content table__row-content"><a href="/games?features=achievements" class="details__feature"><svg class="details__feature-icon details__feature-icon--achievements"><use xlink:href="#achievements"></use></svg> Achievements <svg class="details__feature-chevron-icon"><use xlink:href="#chevron-right"></use></svg></a></div></div>
      <div class="table__row details__rating details__row "><div class="details__category table__row-label"></div><div class="details__content table__row-content"><a href="/games?features=cloud_saves" class="details__feature"><svg class="details__feature-icon details__feature-icon--cloud-saves"><use xlink:href="#cloud-saves"></use></svg> Cloud saves <svg class="details__feature-chevron-icon"><use xlink:href="#chevron-right"></use></svg></a></div></div>
    </div>
    <!-- The edition picker as the live Cyberpunk 2077 page had it on 2026-12-18 (trimmed). -->
    <div gog-dropdown-two="" gog-dropdown-disable="" class="dropdown dropdown--bottom-left edition-picker ng-scope"><span class="dropdown__trigger " ng-click="dropdown.toggle()"><div class="edition-picker__trigger ng-scope"><div class="edition-picker__label">Edition:</div><div class="edition-picker__selected-edition"> Standard Edition </div><svg class="edition-picker__trigger-icon icon-svg"><use xlink:href="#gdsx-chevron-down"></use></svg></div></span><div class="dropdown__layer "><div class="edition-picker-list"><a href="/en/game/alpha_game" class="edition-picker-list__item is-selected ng-scope"><span class="edition-picker-list__checkbox"></span><div class="edition-picker-list__edition-name">Standard Edition</div><div class="edition-picker-list__includes">Includes: soundtrack (MP3), artworks</div><span class="edition-picker-list__price ng-scope" edition-price="1"><span class="edition-picker-list__price-discount ng-binding" ng-show="editionPrice.priceData.discountPercentage &gt; 0">-50%</span><span class="edition-picker-list__price-final _price ng-binding" ng-bind="editionPrice.priceData.finalAmount|money">24.99</span></span></a><a href="/en/game/alpha_game_deluxe_edition" class="edition-picker-list__item ng-scope"><span class="edition-picker-list__checkbox"></span><div class="edition-picker-list__edition-name">Deluxe Edition</div><div class="edition-picker-list__includes">Includes: Alpha Game: The Expansion, soundtrack (MP3), artworks, artbook</div><span class="edition-picker-list__price ng-scope" edition-price="2"><span class="edition-picker-list__price-discount ng-binding" ng-show="editionPrice.priceData.discountPercentage &gt; 0">-40%</span><span class="edition-picker-list__price-final _price ng-binding" ng-bind="editionPrice.priceData.finalAmount|money">35.99</span></span></a></div></div></div>
    <div class="productcard-os-support" selenium-id="SupportedOperatingSystems"><svg class="ic-svg productcard-os-support__system productcard-os-support__system--windows"><use xlink:href="#windows"></use></svg><svg class="ic-svg productcard-os-support__system productcard-os-support__system--osx"><use xlink:href="#osx"></use></svg><svg class="ic-svg productcard-os-support__system productcard-os-support__system--linux"><use xlink:href="#linux"></use></svg></div>
    <div class="goodies goodies--inline"><span class="goodies__item"><svg class="ic-svg goodies__icon goodies__icon--description"><use xlink:href="#audio"></use></svg><span class="goodies__description-text">
                    soundtrack (MP3)
                    </span></span><span class="goodies__item"><svg class="ic-svg goodies__icon goodies__icon--description"><use xlink:href="#artworks"></use></svg><span class="goodies__description-text">
                    artworks
                    </span></span></div>
    <div class="content-summary-item" id="HowLongToBeatSection"><div class="howlongtobeat-section"><div class="howlongtobeat-wrapper">
      <div class="howlongtobeat-box"><span class="howlongtobeat-box__time">100 h</span><span class="howlongtobeat-box__name">Main</span></div>
    </div></div></div>
    <div selenium-id="ReviewsList"><div class="reviews__main-col">
      <article class="review__item"><span class="review__stars"><span class="rati__star is-full"></span><span class="rati__star is-full"></span><span class="rati__star is-full"></span><span class="rati__star is-full"></span><span class="rati__star is-full"></span></span><span class="review__profile-verified-owner">Verified owner</span></article>
      <article class="review__item"><span class="review__stars"><span class="rati__star is-full"></span><span class="rati__star is-empty"></span></span></article>
    </div></div>
  </div></div></body></html>`;
}
