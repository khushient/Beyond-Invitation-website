const assert = require("node:assert/strict");
const test = require("node:test");
const React = require("react");
const { CookieJar, JSDOM } = require("jsdom");
const { load } = require("./channels/helper.cjs");

async function harness(t, initialPath = "/", { blockLocalStorage = false, blockCookies = false } = {}) {
  let pathname = initialPath;
  const cookieJar = new CookieJar();
  const originals = new Map();
  function loadPage(storedItems = []) {
    const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", {
      url: new URL(pathname, "https://example.test/").href, cookieJar,
    });
    if (blockLocalStorage) {
      Object.defineProperty(dom.window, "localStorage", {
        get() { throw new dom.window.DOMException("Storage is blocked", "SecurityError"); },
      });
    } else {
      for (const [key, value] of storedItems) dom.window.localStorage.setItem(key, value);
    }
    if (blockCookies) {
      Object.defineProperty(dom.window.document, "cookie", { get: () => "", set: () => {} });
    }
    for (const [name, value] of Object.entries({
      window: dom.window, document: dom.window.document,
      HTMLElement: dom.window.HTMLElement, Node: dom.window.Node,
      navigator: dom.window.navigator, IS_REACT_ACT_ENVIRONMENT: true,
      fetch: () => { throw new Error("Shell integration tests must not use the network."); },
    })) {
      if (!originals.has(name)) originals.set(name, Object.getOwnPropertyDescriptor(global, name));
      Object.defineProperty(global, name, { configurable: true, writable: true, value });
    }
    return dom;
  }
  let dom = loadPage();
  const Empty = () => null;
  const Provider = ({ children }) => children;
  const closeCart = () => {};
  const closeCheckout = () => {};
  const loadShell = () => load("components/StorefrontShell.tsx", {
    "next/dynamic": () => Empty,
    "next/navigation": { usePathname: () => pathname },
    "./Navbar": Empty,
    "./Footer": Empty,
    "./GoogleTracking": Empty,
    "./ShoppingActivityTracker": Empty,
    "./enquiry-chat/EnquiryChatLoader": Empty,
    "./CookiesConsent": () => React.createElement("div", { "data-testid": "cookies" }, "Cookie preferences"),
    "./CurrencyProvider": { CurrencyProvider: Provider },
    "./AuthProvider": { AuthProvider: Provider },
    "./WishlistProvider": { WishlistProvider: Provider },
    "./CartProvider": {
      CartProvider: Provider,
      useCart: () => ({ isCartOpen: false, isCheckoutOpen: false, closeCart, closeCheckout }),
    },
    // The real dialog's accessibility and submission behavior are covered separately.
    "./contact/WelcomeEnquiry": ({ isOpen, onOpenChange }) => isOpen
      ? React.createElement("div", { role: "dialog", "aria-label": "Welcome enquiry" },
        React.createElement("button", { onClick: () => onOpenChange(false) }, "Continue browsing"))
      : null,
  }).default;
  let Shell = loadShell();
  const { createRoot } = require("react-dom/client");
  let root = createRoot(document.getElementById("root"));
  const render = () => root.render(React.createElement(React.StrictMode, null,
    React.createElement(Shell, null, React.createElement("p", { "data-testid": "page" }, "Page content"))));
  t.after(async () => {
    await React.act(async () => root.unmount());
    dom.window.close();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(global, name, descriptor);
      else delete global[name];
    }
  });
  await React.act(async () => render());
  return {
    get document() { return dom.window.document; },
    dialog: () => document.querySelector('[role="dialog"]'),
    cookies: () => document.querySelector('[data-testid="cookies"]'),
    dismiss: () => React.act(async () => document.querySelector('[role="dialog"] button').click()),
    navigate: nextPath => React.act(async () => {
      pathname = nextPath;
      dom.reconfigure({ url: new URL(pathname, dom.window.location.href).href });
      render();
    }),
    reload: async () => {
      await React.act(async () => root.unmount());
      const storedItems = blockLocalStorage ? [] : Object.entries(dom.window.localStorage);
      dom.window.close();
      dom = loadPage(storedItems);
      Shell = loadShell();
      root = createRoot(document.getElementById("root"));
      await React.act(async () => render());
    },
  };
}

test("the first storefront visit shows the enquiry and returning home keeps it dismissed", async t => {
  const h = await harness(t);
  assert.ok(h.dialog(), "A fresh storefront load must show the enquiry");
  assert.equal(h.cookies(), null, "Cookie consent must not obscure the enquiry");
  await h.dismiss();
  assert.equal(h.dialog(), null);
  assert.ok(h.cookies(), "Cookie consent becomes available after dismissal");
  await h.navigate("/wedding-cards");
  assert.equal(h.dialog(), null, "Client navigation must preserve dismissal");
  assert.ok(h.cookies());
  await h.navigate("/");
  assert.equal(h.dialog(), null);
  await h.reload();
  assert.ok(!h.dialog(), "A new homepage load must remember the enquiry was shown");
  assert.ok(h.cookies());
});

test("reloading before dismissing the enquiry still counts as having seen it", async t => {
  const h = await harness(t);
  assert.ok(h.dialog());
  await h.reload();
  assert.ok(!h.dialog(), "The reload must remember the first display");
  assert.ok(h.cookies());
});

test("the enquiry stays dismissed on a new homepage load when local storage is blocked", async t => {
  const h = await harness(t, "/wedding-cards", { blockLocalStorage: true });
  assert.ok(h.dialog());
  await h.dismiss();
  await h.navigate("/");
  await h.reload();
  assert.ok(!h.dialog(), "A cookie must preserve the first display on reload");
  assert.ok(h.cookies());
});

test("local storage remembers the first display when cookies are blocked", async t => {
  const h = await harness(t, "/", { blockCookies: true });
  assert.ok(h.dialog());
  await h.reload();
  assert.ok(!h.dialog());
  assert.ok(h.cookies());
});

test("visitors who block all persistent storage can browse without repeated enquiry prompts", async t => {
  const h = await harness(t, "/", { blockLocalStorage: true, blockCookies: true });
  assert.ok(!h.dialog());
  assert.ok(h.cookies());
  await h.reload();
  assert.ok(!h.dialog());
  assert.ok(h.cookies());
});

test("admin routes leave the enquiry for the visitor's first storefront page", async t => {
  const h = await harness(t, "/admin");
  assert.ok(h.document.querySelector('[data-testid="page"]'));
  assert.equal(h.dialog(), null);
  assert.equal(h.cookies(), null);
  await h.navigate("/admin/contact-enquiries");
  assert.ok(h.document.querySelector('[data-testid="page"]'));
  assert.equal(h.dialog(), null);
  assert.equal(h.cookies(), null);
  await h.navigate("/");
  assert.ok(h.dialog());
  assert.equal(h.cookies(), null);
});
