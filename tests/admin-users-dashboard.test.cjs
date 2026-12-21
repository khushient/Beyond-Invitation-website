const test = require("node:test");
const assert = require("node:assert/strict");
const React = require("react");
const { JSDOM } = require("jsdom");
const { load } = require("./channels/helper.cjs");

test("Admin Users previews verification, confirms grant and revoke, and refreshes the list and history", async (t) => {
  const dom = new JSDOM("<div id='root'></div>", {
    url: "https://example.test/admin/users",
  });
  const { window } = dom;
  const { document } = window;
  window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  const owner = {
    id: "owner",
    email: "owner@example.test",
    role: "super_admin",
    verified: true,
  };
  const person = {
    id: "person",
    email: "staff@example.test",
    name: "Fixture Person",
    role: "customer",
    verified: false,
  };
  const changes = [];
  const original = new Map();
  const fetch = async (url, options) => {
    assert.equal(options.cache, "no-store");
    if (url.endsWith("/search")) return Response.json(person);
    if (options.method === "PATCH") {
      const { id, email, action } = JSON.parse(options.body);
      assert.equal(id, person.id);
      assert.equal(email, person.email);
      changes.push(action);
      person.role = action === "grant" ? "admin" : "customer";
      return Response.json({ changed: true });
    }
    const users = person.role === "admin" ? [owner, person] : [owner];
    return Response.json({
      total: users.length,
      superAdmins: 1,
      users,
      matching: users.length,
      history: changes.map((action) => ({
        requestedAt: "2026-12-19T12:00:00Z", actorId: owner.id,
        targetId: person.id,
        action,
        result: "succeeded",
        previousRole: action === "grant" ? "customer" : "admin",
        newRole: action === "grant" ? "admin" : "customer",
      })),
    });
  };
  for (const [key, value] of Object.entries({
    window,
    document,
    fetch,
    IS_REACT_ACT_ENVIRONMENT: true,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    HTMLInputElement: window.HTMLInputElement,
  })) {
    original.set(key, Object.getOwnPropertyDescriptor(global, key));
    Object.defineProperty(global, key, {
      configurable: true,
      writable: true,
      value,
    });
  }
  const root = require("react-dom/client").createRoot(
    document.getElementById("root"),
  );
  t.after(async () => {
    await React.act(async () => root.unmount());
    window.close();
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(global, key, descriptor);
      else delete global[key];
    }
  });
  const Page = load("components/admin/AdminUsersDashboard.tsx", {
    "./AdminWorkspace": ({ children }) => children,
  }).default;
  const button = (label, within = document) =>
    [...within.querySelectorAll("button")].find((b) => b.textContent === label);
  const click = (label, within) =>
    React.act(async () => button(label, within).click());
  const settle = () =>
    React.act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  await React.act(async () => root.render(React.createElement(Page)));
  await settle();
  assert.ok(!button("Revoke Admin Access"));
  await click("View Details");
  assert.match(
    document.querySelector("dialog").textContent,
    /owner@example.test/,
  );
  await click("Close");
  await React.act(async () => {
    const input = document.querySelector("input[type=email]");
    Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    ).set.call(input, person.email);
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await click("Search User");
  assert.match(document.body.textContent, /Unverified/);
  assert.ok(!button("Grant Admin Access"));
  person.verified = true;
  await click("Search User");
  await click("Grant Admin Access");
  await click("Cancel");
  assert.deepEqual(changes, []);
  for (const label of ["Grant Admin Access", "Revoke Admin Access"]) {
    await click(label);
    const dialog = document.querySelector("dialog[open]");
    assert.match(dialog.textContent, /Fixture Person/);
    assert.match(dialog.textContent, /staff@example.test/);
    if (label.startsWith("Revoke"))
      assert.match(dialog.textContent, /customer account/);
    await click(label, dialog);
    await settle();
    assert.match(
      document.querySelector("[role=status]").textContent,
      /staff@example.test/,
    );
    assert.match(document.querySelector("ol").textContent, /succeeded/);
  }
  assert.deepEqual(changes, ["grant", "revoke"]);
  assert.ok(!button("Revoke Admin Access"));
});
