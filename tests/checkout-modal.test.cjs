const test = require("node:test");
const assert = require("node:assert/strict");
const React = require("react");
const { JSDOM, VirtualConsole } = require("jsdom");
const { load } = require("./channels/helper.cjs");

const product = { slug: "cream-card", name: "Cream wedding invitation", price: 20, mrp: 25, images: [], emoji: "", itemCode: "CARD01", subject: "Wedding Card" };
const draft = {
  name: "Test Customer", email: "customer@example.test", contact: "9999999999",
  addressLine1: "Test address", addressLine2: "", city: "Kolkata", state: "West Bengal",
  pincode: "700001", country: "India", notes: "Please call before dispatch.",
};

async function mount(t, { strictMode = false, realPayment = false, onOrder, currency = "INR", exchangeRate = 1, checkoutDraft = draft } = {}) {
  const virtualConsole = new VirtualConsole();
  virtualConsole.sendTo(console, { omitJSDOMErrors: true });
  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", {
    url: "https://example.test/wedding-cards", pretendToBeVisual: true, virtualConsole,
  });
  const document = dom.window.document;
  dom.window.localStorage.setItem("beyond-invitation-cart-v2", JSON.stringify([{ ...product, quantity: 50 }]));
  dom.window.sessionStorage.setItem("beyond-checkout-draft", JSON.stringify({ expiresAt: Date.now() + 60000, form: checkoutDraft }));
  dom.window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
  dom.window.scrollTo = () => {};
  // jsdom cannot verify the browser top layer or native focus trapping. These
  // methods emulate open/close event ordering, including queued close events.
  dom.window.HTMLDialogElement.prototype.showModal = function () {
    this._returnFocus = document.activeElement;
    this.setAttribute("open", "");
  };
  dom.window.HTMLDialogElement.prototype.close = function () {
    if (!this.open) return;
    this.removeAttribute("open");
    const dialog = this;
    dom.window.setTimeout(() => dialog.dispatchEvent(new dom.window.Event("close")), 0);
    this._returnFocus?.focus();
  };
  const requests = [];
  const gatewayInstances = [];
  if (realPayment) {
    dom.window.Razorpay = class MockRazorpay {
      constructor(options) { this.options = options; this.events = {}; gatewayInstances.push(this); }
      on(name, callback) { this.events[name] = callback; }
      open() {
        this.opened = true;
        assert.equal(document.querySelector("dialog[open]"), null, "onGatewayOpen must remove the native modal before Razorpay.open");
        this.overflowAtOpen = document.body.style.overflow;
        this.paddingAtOpen = document.body.style.paddingRight;
        document.body.style.overflow = "hidden";
      }
      close() {
        this.closeCalls = (this.closeCalls ?? 0) + 1;
        document.body.style.overflow = this.overflowAtOpen;
        this.options.modal.ondismiss();
      }
    };
  }
  const globals = {
    window: dom.window, document, navigator: dom.window.navigator,
    localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage,
    HTMLElement: dom.window.HTMLElement, HTMLDialogElement: dom.window.HTMLDialogElement,
    Node: dom.window.Node, Element: dom.window.Element, Event: dom.window.Event,
    HTMLInputElement: dom.window.HTMLInputElement, HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
    MutationObserver: dom.window.MutationObserver, IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    fetch: async (url, init) => {
      const path = String(url);
      requests.push(path);
      if (path === "/api/catalog/products?pricedOnly=true") return Response.json({ products: [] });
      if (path === "/api/locations/states") return Response.json({ states: ["West Bengal"] });
      if (path.startsWith("/api/locations/cities?")) return Response.json({ cities: ["Kolkata"] });
      if (realPayment && path === "/api/razorpay/order") {
        return onOrder?.(JSON.parse(init.body)) ?? Response.json({ keyId: "test-key", orderId: "test-order", websiteOrderId: "test-website-order", amount: 115000, currency: "INR" });
      }
      throw new Error(`Unexpected request: ${path}`);
    },
  };
  const originals = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const root = require("react-dom/client").createRoot(document.getElementById("root"));
  t.after(async () => {
    await React.act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  const provider = load("components/CartProvider.tsx");
  const scrollLock = load("lib/body-scroll-lock.ts");
  const shipping = {
    quote: { subtotalPaise: 110000, amountPaise: 5000, totalPaise: 115000, estimatedDeliveryDays: 3, expiresAt: Date.now() + 60000 },
    loading: false, error: "", validPincode: true, refreshes: 0,
    refresh() { shipping.refreshes += 1; },
  };
  const payments = [];
  const shippingCalls = [];
  const navigations = [];
  let setPaymentLoading;
  let api;
  function Probe() { api = provider.useCart(); return null; }
  const mocks = {
    "@/components/CartProvider": provider,
    "@/lib/body-scroll-lock": scrollLock,
    "@/components/AuthProvider": { useAuth: () => ({ user: null }) },
    "@/components/CurrencyProvider": { useCurrency: () => ({
      currency,
      formatPrice: amount => new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(amount * exchangeRate),
    }) },
    "@/components/CurrencySelector": () => React.createElement("span", null, currency),
    "@/components/ProductPrice": () => null,
    "@/components/ProductImage": ({ storageTransform, ...props }) => React.createElement("img", props),
    "next/link": ({ children, href, prefetch, ...props }) => React.createElement("a", { ...props, href }, children),
    "next/navigation": { useRouter: () => ({ push: url => navigations.push(url) }) },
    "@/components/useShippingQuote": { useShippingQuote: (items, pincode, selection) => { shippingCalls.push({ pincode, selection }); return { ...shipping }; } },
    "@/components/useRazorpayCheckout": {
      useRazorpayCheckout() {
        const [loading, setLoading] = React.useState(false);
        setPaymentLoading = setLoading;
        return { loading, startCheckout: args => { payments.push(args); setLoading(true); } };
      },
    },
  };
  const CartDrawer = load("components/cart/CartDrawer.tsx", mocks).default;
  if (realPayment) delete mocks["@/components/useRazorpayCheckout"];
  const CheckoutModal = load("components/checkout/CheckoutModal.tsx", mocks).default;
  function Modals() {
    const { isCheckoutOpen } = provider.useCart();
    return React.createElement(React.Fragment, null, React.createElement(CartDrawer), isCheckoutOpen && React.createElement(CheckoutModal));
  }
  const render = () => React.act(async () => root.render(
    React.createElement(strictMode ? React.StrictMode : React.Fragment, null,
      React.createElement(provider.CartProvider, null, React.createElement(Probe), React.createElement(Modals))),
  ));
  await render();
  const act = callback => React.act(async () => callback(api));
  const click = element => { assert.ok(element, "expected an actionable element"); return act(() => element.click()); };
  const settle = () => React.act(async () => new Promise(resolve => setTimeout(resolve, 70)));
  const button = (text, scope = document) => [...scope.querySelectorAll("button")].find(node => node.textContent.trim() === text);
  // The Web Crypto digest can finish after React has flushed the click.
  const pay = () => act(async () => {
    const before = requests.filter(path => path === "/api/razorpay/order").length;
    button("Pay Now").click();
    const deadline = Date.now() + 2000;
    while (requests.filter(path => path === "/api/razorpay/order").length === before) {
      if (Date.now() >= deadline) assert.fail("Checkout did not submit the order");
      await new Promise(resolve => setTimeout(resolve, 5));
    }
  });
  const change = (element, text) => act(() => {
    const proto = element.tagName === "SELECT" ? dom.window.HTMLSelectElement.prototype : element.tagName === "TEXTAREA" ? dom.window.HTMLTextAreaElement.prototype : dom.window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(element, text);
    element.dispatchEvent(new dom.window.Event(element.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  });
  return {
    dom, document, act, click, change, button, settle, render, shipping, shippingCalls, payments, navigations, requests, gatewayInstances, pay,
    get api() { return api; },
    setPaymentLoading: value => setPaymentLoading(value),
    checkout: () => document.querySelector('dialog[aria-labelledby="checkout-modal-title"]'),
    open: () => act(cart => cart.openCheckout()),
  };
}

test("cart checkout opens one popup on the same page and preserves scroll locking through back and close", async t => {
  const h = await mount(t, { strictMode: true });
  h.document.body.style.overflow = "scroll";
  h.document.body.style.paddingRight = "7px";
  const originalUrl = h.dom.window.location.href;
  await h.act(cart => cart.openCart());
  await h.click(h.button("Checkout", h.document.getElementById("shopping-cart-drawer")));
  await h.settle();
  assert.equal(h.api.isCartOpen, false);
  assert.equal(h.api.isCheckoutOpen, true);
  assert.equal(h.document.querySelectorAll("dialog[open]").length, 1);
  assert.equal(h.checkout().open, true);
  assert.ok(h.document.getElementById(h.checkout().getAttribute("aria-labelledby"))?.textContent.trim());
  assert.equal(h.document.body.style.overflow, "hidden");
  assert.equal(h.dom.window.location.href, originalUrl);
  assert.deepEqual(h.navigations, []);
  const back = [...h.checkout().querySelectorAll("button")].find(node => /Back to Cart/i.test(node.textContent));
  await h.click(back);
  await h.settle();
  assert.equal(h.api.isCheckoutOpen, false);
  assert.equal(h.api.isCartOpen, true);
  assert.equal(h.document.querySelectorAll("dialog[open]").length, 1);
  assert.equal(h.document.body.style.overflow, "hidden");
  await h.click(h.document.querySelector('[aria-label="Close cart"]'));
  await h.settle();
  assert.equal(h.document.querySelectorAll("dialog[open]").length, 0);
  assert.equal(h.document.body.style.overflow, "scroll");
  assert.equal(h.document.body.style.paddingRight, "7px");
});

test("closing and reopening checkout preserves edited customer fields and shared order notes", async t => {
  const h = await mount(t);
  await h.open();
  assert.equal(h.document.querySelector('input[name="pincode"]').value, draft.pincode, "saved checkout PIN fills an empty cart PIN");
  await h.change(h.document.querySelector('input[placeholder="Full name"]'), "Updated customer");
  await h.change(h.document.querySelector('input[name="contact"]'), "8888888888");
  await h.change(h.document.querySelector('input[name="addressLine1"]'), "Updated delivery address");
  await h.change(h.document.querySelector("textarea"), "Latest delivery instructions");
  await h.click(h.document.querySelector('[aria-label="Close checkout"]'));
  await h.settle();
  assert.equal(h.api.isCheckoutOpen, false);
  assert.equal(h.document.querySelectorAll("dialog[open]").length, 0);
  await h.act(cart => cart.setDeliveryPincode("700002"));
  await h.open();
  assert.equal(h.document.querySelector('input[placeholder="Full name"]').value, "Updated customer");
  assert.equal(h.document.querySelector('input[name="contact"]').value, "8888888888");
  assert.equal(h.document.querySelector('input[name="addressLine1"]').value, "Updated delivery address");
  assert.equal(h.document.querySelector("textarea").value, "Latest delivery instructions");
  assert.equal(h.document.querySelector('input[name="pincode"]').value, "700002", "a newer cart PIN must override the older checkout draft");
  await h.act(() => h.checkout().dispatchEvent(new h.dom.window.Event("cancel", { cancelable: true })));
  await h.settle();
  assert.equal(h.api.isCheckoutOpen, false, "Escape dismisses an idle popup");
  await h.open();
  await h.act(() => h.checkout().dispatchEvent(new h.dom.window.MouseEvent("click", { bubbles: true })));
  await h.settle();
  assert.equal(h.api.isCheckoutOpen, false, "backdrop dismisses an idle popup");
});

test("converted checkout totals disclose the INR charge and preserve authoritative paise for payment", async t => {
  const h = await mount(t, { currency: "USD", exchangeRate: 0.01 });
  await h.open();
  const summary = h.checkout().querySelector('aside[aria-labelledby="checkout-summary-title"]');
  assert.match(summary.textContent, /\$11\.00/, "subtotal uses the selected currency");
  assert.match(summary.textContent, /\$0\.50/, "shipping uses the same exchange rate");
  assert.match(summary.textContent, /\$11\.50/, "total uses the selected currency");
  assert.match(summary.textContent, /Prices in USD are estimates/);
  assert.match(summary.textContent, /charged ₹1,150\.00 INR/);
  await h.click(h.button("Pay Now"));
  assert.equal(h.payments.length, 1);
  assert.equal(h.payments[0].expectedAmountPaise, 115000);
  assert.equal(h.payments[0].expectedShippingAmountPaise, 5000);
  assert.deepEqual(h.payments[0].items, [{ itemCode: "CARD01", slug: "cream-card", quantity: 50 }]);
});

test("payment busy state blocks dismissal and suspends the native popup before the gateway opens", async t => {
  const h = await mount(t);
  h.document.body.style.overflow = "auto";
  await h.open();
  await h.click(h.button("Pay Now"));
  assert.equal(h.payments.length, 1);
  const payment = h.payments[0];
  assert.equal(payment.expectedAmountPaise, 115000, "payment must use the current server quote, including repriced items");
  assert.equal(payment.expectedShippingAmountPaise, 5000);
  assert.equal(h.document.querySelector('[aria-label="Close checkout"]').disabled, true);
  const back = [...h.checkout().querySelectorAll("button")].find(node => /Back to cart/i.test(node.textContent));
  assert.equal(back.disabled, true);
  await h.act(() => h.checkout().dispatchEvent(new h.dom.window.Event("cancel", { cancelable: true })));
  await h.act(() => h.checkout().dispatchEvent(new h.dom.window.MouseEvent("click", { bubbles: true })));
  assert.equal(h.api.isCheckoutOpen, true);
  await h.act(() => {
    payment.onGatewayOpen();
    assert.equal(h.checkout().open, false, "native dialog must leave the top layer synchronously before gateway.open()");
    assert.equal(h.document.body.style.overflow, "auto", "release the native scroll lock before the gateway snapshots body styles");
  });
  await h.settle();
  assert.equal(h.api.isCheckoutOpen, true, "gateway suspension must not dismiss checkout or clear the draft");
  await h.act(() => { payment.onDismiss(); h.setPaymentLoading(false); });
  await h.settle();
  assert.equal(h.checkout().open, true);
  assert.equal(h.document.body.style.overflow, "hidden");
  assert.equal(h.document.querySelector('input[placeholder="Full name"]').value, draft.name);
  assert.equal(h.document.querySelector('[aria-label="Close checkout"]').disabled, false);
  await h.click(h.document.querySelector('[aria-label="Close checkout"]'));
  await h.settle();
  assert.equal(h.document.body.style.overflow, "auto");
});

test("the real payment hook removes the popup before gateway.open and restores it after cancellation", async t => {
  const h = await mount(t, { realPayment: true });
  h.document.body.style.overflow = "auto";
  h.document.body.style.paddingRight = "7px";
  await h.open();
  await h.pay();
  assert.equal(h.gatewayInstances.length, 1);
  assert.equal(h.gatewayInstances[0].opened, true);
  assert.equal(h.gatewayInstances[0].overflowAtOpen, "auto");
  assert.equal(h.gatewayInstances[0].paddingAtOpen, "7px");
  assert.equal(h.checkout().open, false);
  assert.equal(h.api.isCheckoutOpen, true);
  assert.equal(h.requests.filter(url => url === "/api/razorpay/order").length, 1);
  await h.act(() => h.gatewayInstances[0].close());
  await h.settle();
  assert.equal(h.checkout().open, true);
  assert.equal(h.document.body.style.overflow, "hidden", "checkout reacquires its own lock after gateway cancellation");
  assert.equal(h.document.querySelector('[aria-label="Close checkout"]').disabled, false);
  assert.equal(h.button("Pay Now").disabled, false);
  assert.equal(h.api.items.length, 1);
  assert.deepEqual(h.navigations, []);
  await h.click(h.document.querySelector('[aria-label="Close checkout"]'));
  await h.settle();
  assert.equal(h.document.body.style.overflow, "auto");
  assert.equal(h.document.body.style.paddingRight, "7px");
});

test("the payment hook reuses the attempt after a lost response, pending checkout and dismissal", async t => {
  const ids = [];
  const h = await mount(t, {
    realPayment: true,
    onOrder({ checkoutAttemptId }) {
      ids.push(checkoutAttemptId);
      if (ids.length === 1) throw new Error("Lost response");
      if (ids.length === 2) return Response.json({ code: "CHECKOUT_IN_PROGRESS" }, { status: 409 });
      if (ids.length === 4) return Response.json({ code: "CHECKOUT_EXPIRED" }, { status: 410 });
    },
  });
  await h.open();
  await h.pay();
  await h.pay();
  assert.equal(h.shipping.refreshes, 0);
  await h.pay();
  await h.act(() => h.gatewayInstances[0].close());
  await h.settle();
  await h.pay();
  assert.equal(h.shipping.refreshes, 1);
  assert.equal(h.gatewayInstances.length, 1, "expiry must never auto-submit a new payment");
  await h.pay();
  assert.match(ids[0], /^[0-9a-f]{64}$/);
  assert.equal(new Set(ids.slice(0, 4)).size, 1);
  assert.notEqual(ids[4], ids[0]);
  assert.equal(h.gatewayInstances.length, 2);
});

test("unmounting checkout closes an active payment gateway without reopening checkout", async t => {
  const h = await mount(t, { realPayment: true });
  h.document.body.style.overflow = "auto";
  await h.open();
  await h.pay();
  const gateway = h.gatewayInstances[0];
  assert.equal(gateway.opened, true);
  assert.equal(gateway.overflowAtOpen, "auto");
  // StorefrontShell closes checkout when the user changes routes. Exercise that
  // same conditional unmount while the external gateway still owns the display.
  await h.act(cart => cart.closeCheckout());
  await h.settle();
  assert.equal(gateway.closeCalls, 1);
  assert.equal(h.api.isCheckoutOpen, false);
  assert.equal(h.checkout(), null);
  assert.equal(h.document.querySelectorAll("dialog[open]").length, 0);
  assert.equal(h.document.body.style.overflow, "auto");
  assert.equal(h.api.items.length, 1);
  assert.deepEqual(h.navigations, [], "cleanup dismissal must not trigger a result route or reopen the abandoned popup");
});

test("expired shipping estimates block payment and a completed payment closes checkout", async t => {
  const h = await mount(t);
  h.shipping.quote.expiresAt = Date.now() - 1;
  await h.open();
  await h.click(h.button("Pay Now"));
  assert.equal(h.payments.length, 0);
  assert.equal(h.shipping.refreshes, 1);
  assert.match(h.checkout().textContent, /current shipping estimate/i);
  h.shipping.quote.expiresAt = Date.now() + 60000;
  await h.render();
  await h.click(h.button("Pay Now"));
  assert.equal(h.payments.length, 1);
  await h.act(() => h.payments[0].onSuccess({ paymentId: "payment-test", websiteOrderId: "order-test", paymentPending: false }));
  await h.settle();
  assert.equal(h.api.isCheckoutOpen, false);
  assert.equal(h.document.querySelectorAll("dialog[open]").length, 0);
  assert.equal(h.api.items.length, 0);
  assert.equal(h.dom.window.sessionStorage.getItem("beyond-checkout-draft"), null);
  assert.equal(h.navigations.length, 1);
  assert.match(h.navigations[0], /payment-test/);
});

test("checkout accepts international postal codes and uses the selected country for shipping", async t => {
  const h = await mount(t);
  await h.open();
  const country = h.document.querySelector('select[name="country"]');
  const priorLocationRequests = h.requests.filter(url => url.startsWith("/api/locations/")).length;
  await h.change(country, "GB");
  const postal = h.document.querySelector('input[name="pincode"]');
  assert.equal(postal.value, "", "changing country clears the old destination postcode");
  assert.equal(postal.inputMode, "text");
  assert.equal(h.document.querySelector('input[name="state"]').required, false);
  assert.equal(h.document.querySelector('input[name="city"]').value, "");
  await h.change(h.document.querySelector('input[name="city"]'), "London");
  await h.change(h.document.querySelector('input[name="contact"]'), "+44 20 7946 0000");
  await h.change(postal, "SW1A ");
  assert.equal(postal.value, "SW1A ", "spaces remain typeable between postcode sections");
  await h.click(h.button("Pay Now"));
  assert.equal(h.payments.length, 0);
  assert.equal(postal.getAttribute("aria-invalid"), "true");
  await h.change(postal, "sw1a 1aa");
  assert.equal(postal.value, "SW1A 1AA");
  assert.equal(h.api.deliveryCountry, "GB");
  assert.equal(h.api.deliveryPincode, "SW1A 1AA");
  assert.ok(h.shippingCalls.some(call => call.pincode === "SW1A 1AA" && call.selection?.country === "GB"));
  assert.equal(h.requests.filter(url => url.startsWith("/api/locations/")).length, priorLocationRequests, "international addresses do not fetch Indian states or cities");
  await h.click(h.button("Pay Now"));
  assert.equal(h.payments.length, 1);
  assert.equal(h.payments[0].customer.country, "United Kingdom");
  assert.equal(h.payments[0].customer.pincode, "SW1A 1AA");
  assert.equal(h.payments[0].customer.city, "London");
});

test("checkout restores international destinations together and allows countries without postal codes", async t => {
  const h = await mount(t, { checkoutDraft: { ...draft, country: "Canada", pincode: "K1A 0B1", state: "Ontario", city: "Ottawa" } });
  await h.open();
  assert.equal(h.document.querySelector('select[name="country"]').value, "CA");
  assert.equal(h.document.querySelector('input[name="pincode"]').value, "K1A 0B1");
  assert.equal(h.api.deliveryCountry, "CA");
  assert.equal(h.api.deliveryPincode, "K1A 0B1");
  assert.equal(h.requests.some(url => url.startsWith("/api/locations/")), false);
  await h.change(h.document.querySelector('select[name="country"]'), "AE");
  const postal = h.document.querySelector('input[name="pincode"]');
  assert.equal(postal.required, false);
  assert.equal(postal.value, "");
  await h.change(h.document.querySelector('input[name="city"]'), "Dubai");
  await h.click(h.document.querySelector('[aria-label="Close checkout"]'));
  await h.settle();
  await h.open();
  assert.equal(h.document.querySelector('select[name="country"]').value, "AE");
  assert.equal(h.document.querySelector('input[name="city"]').value, "Dubai");
  assert.equal(h.document.querySelector('input[name="pincode"]').value, "");
  await h.click(h.button("Pay Now"));
  assert.equal(h.payments.length, 1);
  assert.equal(h.payments[0].customer.country, "United Arab Emirates");
  assert.equal(h.payments[0].customer.pincode, "");
});

test("an explicitly cleared cart destination overrides an older international checkout draft", async t => {
  const h = await mount(t, { checkoutDraft: { ...draft, country: "United Kingdom", pincode: "SW1A 1AA", city: "London" } });
  await h.act(cart => cart.setDeliveryDestination("IN", ""));
  await h.open();
  assert.equal(h.document.querySelector('select[name="country"]').value, "IN");
  assert.equal(h.document.querySelector('input[name="pincode"]').value, "");
  assert.equal(h.document.querySelector('input[name="pincode"]').required, true);
});

test("country-level international estimates require confirmation and cannot initiate payment", async t => {
  const h = await mount(t, { checkoutDraft: { ...draft, country: "United Kingdom", pincode: "SW1A 1AA", city: "London" } });
  Object.assign(h.shipping.quote, { country: "GB", pincode: "SW1A 1AA", quoteScope: "country", checkoutAvailable: false });
  await h.open();
  const summary = h.checkout().querySelector("aside");
  assert.match(summary.textContent, /Shipping estimate for United Kingdom/);
  assert.match(summary.textContent, /Availability for your full address must be confirmed/);
  assert.match(summary.textContent, /International shipping needs confirmation before payment/);
  assert.equal(summary.querySelector('a[href="/contact"]').textContent, "Contact us to arrange delivery.");
  assert.equal(h.button("Pay Now").disabled, true);
  await h.act(() => h.checkout().querySelector("form").dispatchEvent(new h.dom.window.Event("submit", { bubbles: true, cancelable: true })));
  assert.equal(h.payments.length, 0, "programmatic submission also respects the server's checkout availability");
  assert.match(h.checkout().querySelector('[role="alert"]').textContent, /needs confirmation before payment/);
});
