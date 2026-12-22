const assert = require("node:assert/strict");
const test = require("node:test");
const React = require("react");
const { JSDOM } = require("jsdom");
const { load } = require("./channels/helper.cjs");

const listPath = "/api/admin/contact-enquiries";
const summaryPath = listPath + "/summary";
const summary = {
  total: 123456, today: 4, todayChange: 33.3, lastSevenDays: 9, lastSevenDaysChange: -18.2,
  designConsultations: 12346, consultationShare: 10, upcomingEvents: 3, updatedAt: "2026-12-31T19:00:00Z",
};
const enquiry = n => ({
  lead: { status: "new", version: 0, updatedBy: null, updatedAt: "2026-12-31T18:30:00Z", details: {} },
  id: "00000000-0000-4000-8000-" + String(n).padStart(12, "0"), name: "Test " + n, email: "",
  mobile: "9000000000", source: "Website", requirement: n === 26 ? "Design Consultation" : "Sagun Envelopes",
  subRequirement: "", quantity: null, eventDate: "", budgetPerUnit: null, totalBudget: null,
  message: "", createdAt: "2026-12-31T18:30:00Z",
});
const page = { total: 26, enquiries: Array.from({ length: 25 }, (_, i) => enquiry(i + 1)), nextCursor: "next" };

async function mount(t) {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://example.test/admin/contact-enquiries" });
  const originals = new Map();
  const calls = [];
  for (const [key, value] of Object.entries({
    window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true,
    fetch: (path, options) => new Promise(resolve => calls.push({ path, options, resolve })),
  })) {
    originals.set(key, Object.getOwnPropertyDescriptor(global, key));
    Object.defineProperty(global, key, { value, writable: true, configurable: true });
  }
  const Dashboard = load("components/admin/ContactEnquiriesDashboard.tsx", {
    "next/link": ({ children, ...props }) => React.createElement("a", props, children),
    "next/image": props => React.createElement("img", props),
  }).default;
  const root = require("react-dom/client").createRoot(document.getElementById("root"));
  t.after(async () => {
    await React.act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(global, key, descriptor);
      else delete global[key];
    }
  });
  await React.act(async () => root.render(React.createElement(React.StrictMode, null, React.createElement(Dashboard))));
  const cards = document.querySelector('[aria-labelledby="enquiry-summary-title"]');
  const button = label => [...document.querySelectorAll("button")].find(el => el.textContent === label);
  const click = label => React.act(async () => button(label).click());
  const reply = (index, body, status = 200) => React.act(async () => {
    calls[index].resolve(Response.json(body, { status }));
  });
  return { cards, calls, button, click, reply };
}

test("summary is independent of pagination, server search and filters, and retries only its own failures", async t => {
  const { cards, calls, click, reply, button } = await mount(t);
  assert.deepEqual(calls.map(c => c.path), [listPath, summaryPath]);
  assert.ok(calls.every(c => c.options.cache === "no-store" && c.options.credentials === "same-origin"));
  await reply(0, page);
  assert.equal(cards.getAttribute("aria-busy"), "true");
  assert.equal(cards.querySelectorAll("dt").length, 5);
  assert.equal(cards.querySelector("strong"), null);
  await reply(1, { error: "Unavailable" }, 503);
  assert.ok(cards.querySelector('[role="alert"]'));
  assert.equal(document.querySelectorAll("button[aria-pressed]").length, 25);
  await click("Retry");
  assert.equal(calls[2].path, summaryPath);
  await reply(2, summary);
  assert.equal(cards.querySelector('[role="alert"]'), null);
  assert.match(cards.textContent, /1,23,456/);
  assert.match(cards.textContent, /Up 33\.3%/);
  assert.match(cards.textContent, /Down 18\.2%/);
  assert.match(cards.textContent, /10\.0% of all enquiries/);
  assert.match(cards.querySelector("time").textContent, /1 Jan.*12:30\s*am IST/i);
  const previous = cards.textContent;
  await click("Load more enquiries");
  assert.equal(calls[3].path, listPath + "?cursor=next");
  await reply(3, { total: 26, enquiries: [enquiry(26)], nextCursor: null });
  assert.equal(document.querySelectorAll("button[aria-pressed]").length, 26);
  await React.act(async () => {
    const input = document.querySelector("input");
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(input, "Test 26");
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await React.act(async () => new Promise(resolve => setTimeout(resolve, 350)));
  assert.equal(calls[4].path, listPath + "?q=Test+26");
  await reply(4, { total: 1, enquiries: [enquiry(26)], nextCursor: null });
  assert.equal(document.querySelectorAll("button[aria-pressed]").length, 1);
  await React.act(async () => {
    const filter = document.querySelector("select");
    filter.value = "Sagun Envelopes";
    filter.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  assert.equal(calls[5].path, listPath + "?q=Test+26&requirement=Sagun+Envelopes");
  await reply(5, { total: 0, enquiries: [], nextCursor: null });
  assert.match(document.body.textContent, /No matching enquiries/);
  assert.equal(cards.textContent, previous);
  assert.equal(calls.length, 6);
  await click("Clear Filters");
  assert.equal(calls[6].path, listPath);
  await reply(6, page);

  await click("Refresh");
  assert.ok(button("Refresh").disabled);
  assert.deepEqual(calls.slice(7).map(c => c.path), [listPath, summaryPath]);
  await reply(7, page);
  assert.ok(button("Refresh").disabled);
  assert.match(cards.textContent, /1,23,456/);
  await reply(8, { total: 0 }); // A partial response must not replace the last good summary.
  assert.match(cards.textContent, /Showing the last available figures/);
  assert.equal(cards.querySelector("time").dateTime, summary.updatedAt);
  assert.match(cards.textContent, /1,23,456/);
  await click("Retry");
  await reply(9, { ...summary, total: 123457, updatedAt: "2026-12-31T19:15:00Z" });
  assert.match(cards.textContent, /1,23,457/);
  assert.equal(cards.querySelector('[role="alert"]'), null);
  assert.equal(calls.length, 10);
});

test("an expired response cannot replace a successful retry with genuine zero counts", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { cards, calls, click, reply } = await mount(t);
  await reply(0, { total: 0, enquiries: [], nextCursor: null });
  await React.act(async () => t.mock.timers.tick(30000));
  assert.ok(calls[1].options.signal.aborted);
  assert.ok(cards.querySelector('[role="alert"]'));
  await click("Retry");
  await reply(2, {
    total: 0, today: 0, todayChange: null, lastSevenDays: 0, lastSevenDaysChange: null,
    designConsultations: 0, consultationShare: null, upcomingEvents: 0, updatedAt: summary.updatedAt,
  });
  await reply(1, summary);
  assert.deepEqual([...cards.querySelectorAll("strong")].map(el => el.textContent), Array(5).fill("0"));
  assert.match(cards.textContent, /No comparison available/);
  assert.doesNotMatch(cards.textContent, /NaN|Infinity|%|1,23,456/);
  assert.match(document.body.textContent, /No enquiries yet/);
});
