const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { join } = require("node:path");
const test = require("node:test");
const { load } = require("./channels/helper.cjs");
const { leadDatabase } = require("./enquiry-lead-fixture.cjs");

// The local dev server supplies only the page and assets. All admin API requests
// are intercepted and run against actual handlers backed by an in-memory database.
test(
  "desktop and mobile inbox, conditional forms, retry, confirmation, history and conflict recovery",
  {
    skip:
      process.env.LEAD_BROWSER_PORT &&
      process.env.LEAD_PLAYWRIGHT_PATH &&
      process.env.ADMIN_PGLITE_PATH
        ? false
        : "See supabase/ENQUIRY_LEADS_SETUP.md for the isolated browser test",
    timeout: 120000,
  },
  async (t) => {
    const actor = randomUUID(),
      owner = randomUUID();
    const { db, install, client } = await leadDatabase(t, actor, owner);
    await db.exec(`
    insert into website_contact_enquiries(name,mobile,requirement,created_at)
    select 'Historical '||i,'9000000000','Sagun Envelopes',now()-i*interval '1 day' from generate_series(1,30) i;
  `);
    await install();
    await db.exec(`
    insert into website_contact_enquiries(name,mobile,email,requirement,message,created_at)
    select (array['Meera Shah','Arjun Roy','Neha Kapoor','Kabir Das','Anika Singh'])[i], '9000000000', 'test@example.test',
      case when i in (1,4) then 'Design Consultation' else 'Sagun Envelopes' end,
      case when i=1 then 'Looking for a custom floral design for 300 invitations.' else 'Please share available designs and pricing.' end,
      now()-i*interval '10 minutes' from generate_series(1,5) i;
    set role service_role;
  `);
    const rows = (
      await db.query(
        "select id from website_contact_enquiries order by created_at desc",
      )
    ).rows;
    const update = (i, status, version = 0) =>
      client.rpc("website_enquiry_change_status", {
        p_enquiry: rows[i].id,
        p_actor: owner,
        p_operation: randomUUID(),
        p_version: version,
        p_status: status,
        p_details: {},
      });
    await update(0, "interested");
    await update(2, "quotation_sent");
    await update(3, "contacted");
    const mocks = {
      "@/lib/supabase/auth-server": {
        getSupabaseAuthServerClient: async () => ({
          auth: {
            getUser: async () => ({
              data: { user: { id: actor, app_metadata: { role: "admin" } } },
            }),
          },
        }),
      },
      "@/lib/supabase/admin": { getSupabaseAdminClient: () => client },
    };
    const route = (suffix) =>
      load("app/api/admin/contact-enquiries/" + suffix + "route.ts", mocks);
    const list = route(""),
      summary = route("summary/"),
      save = route("[id]/status/"),
      history = route("[id]/status-history/");
    const { chromium } = require(process.env.LEAD_PLAYWRIGHT_PATH);
    const browser = await chromium.launch({
      executablePath: process.env.LEAD_CHROMIUM_PATH,
      headless: true,
    });
    t.after(() => browser.close());
    const page = await browser.newPage({
      timezoneId: "America/Los_Angeles",
      serviceWorkers: "block",
      deviceScaleFactor: 1,
    });
    const base = "http://localhost:" + Number(process.env.LEAD_BROWSER_PORT);
    const operations = [];
    const errors = [];
    let loseResponse = true;
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", async (intercepted) => {
      const req = intercepted.request(),
        url = new URL(req.url());
      if (url.origin !== base) return intercepted.abort();
      if (!url.pathname.startsWith("/api/")) {
        return req.method() === "GET"
          ? intercepted.continue()
          : intercepted.abort();
      }
      if (!url.pathname.startsWith("/api/admin/contact-enquiries"))
        return intercepted.abort();
      const request = new Request(req.url(), {
        method: req.method(),
        headers: req.headers(),
        body: req.postData(),
      });
      const params = Promise.resolve({ id: url.pathname.split("/")[4] });
      const action = url.pathname.split("/").at(-1);
      const response =
        action === "status"
          ? await save.PATCH(request, { params })
          : action === "status-history"
            ? await history.GET(request, { params })
            : action === "summary"
              ? await summary.GET(request)
              : await list.GET(request);
      if (action === "status") {
        operations.push(req.postDataJSON().operationId);
        if (loseResponse) {
          loseResponse = false;
          return intercepted.abort();
        }
      }
      await intercepted.fulfill({
        status: response.status,
        json: await response.json(),
      });
    });
    const editor = page.getByRole("region", { name: "Lead Management" });
    const button = (name) => editor.getByRole("button", { name, exact: true });
    const status = editor.getByLabel("Change Status");
    const saveButton = button("Save Changes");
    const checkWidth = async (width) => {
      await page.setViewportSize({ width, height: 1300 });
      const fits = await editor.evaluate(
        (el) =>
          document.documentElement.scrollWidth <= innerWidth &&
          [...el.querySelectorAll("select,input,textarea,button")].every(
            (node) => {
              const rect = node.getBoundingClientRect();
              return (
                rect.width === 0 ||
                (rect.left >= 0 &&
                  rect.right <= innerWidth &&
                  rect.height >= 40)
              );
            },
          ),
      );
      assert.equal(fits, true, "Controls should fit at " + width);
    };
    const capture = async (name, height) => {
      if (process.env.LEAD_SCREENSHOTS)
        await page.screenshot({
          path: join(process.env.LEAD_SCREENSHOTS, name + ".png"),
          animations: "disabled",
          clip: { x: 0, y: 0, width: page.viewportSize().width, height },
        });
    };
    await page.goto(base + "/admin/contact-enquiries", {
      waitUntil: "domcontentloaded",
    });
    await status.waitFor();
    page.setDefaultTimeout(8000);
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await saveButton.isDisabled(), true);
    await status.selectOption("quotation_sent");
    await editor.getByLabel("Quotation amount").fill("-1");
    assert.equal(await saveButton.isDisabled(), true);
    await editor.getByLabel("Quotation amount").fill("125000.50");
    await editor.getByLabel("Quotation reference").fill("BI-2048");
    await editor.getByLabel("Quotation date").fill("2026-01-15");
    await editor
      .getByLabel("Status remarks")
      .fill("Shared pricing for 300 custom invitations.");
    assert.equal(operations.length, 0);
    for (const width of [1024, 1280, 1440]) await checkWidth(width);
    await editor.getByLabel("Status remarks").blur();
    await page.evaluate(() => window.scrollTo(0, 0));
    await capture("desktop", 1200);
    await saveButton.click();
    await editor.getByRole("alert").waitFor();
    assert.equal(
      await editor.getByLabel("Quotation reference").inputValue(),
      "BI-2048",
    );
    await saveButton.click();
    await editor.getByText("₹1,25,000.50").waitFor();
    assert.equal(operations[0], operations[1]);
    assert.equal(
      (
        await client.rpc("website_enquiry_history", {
          p_enquiry: rows[0].id,
          p_before: null,
        })
      ).data.entries.length,
      2,
    );
    await status.selectOption("converted");
    assert.equal(await saveButton.isDisabled(), true);
    await editor.getByLabel("Conversion channel").selectOption("showroom");
    await editor.getByLabel("Final order value").fill("125000");
    for (const width of [768, 390, 320, 375]) await checkWidth(width);
    await editor.getByLabel("Final order value").blur();
    const panel = page.getByRole("region", { name: "Selected enquiry details" });
    await panel.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 12));
    await capture(
      "mobile",
      Math.ceil((await editor.boundingBox()).height + (await editor.boundingBox()).y) + 15,
    );
    await saveButton.click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Cancel" })
      .click();
    assert.equal(operations.length, 2);
    await saveButton.click();
    await button("Confirm Converted").click();
    await button("Reopen Lead").click();
    await editor.getByLabel("Reopen Lead as").selectOption("contacted");
    assert.equal(await saveButton.isDisabled(), true);
    await editor
      .getByLabel("Reason for reopening")
      .fill("Customer requested a new design");
    await saveButton.click();
    await status.selectOption("lost");
    await editor.getByLabel("Loss reason").selectOption("other");
    assert.equal(await saveButton.isDisabled(), true);
    await editor
      .getByLabel("Status remarks")
      .fill("Celebration moved overseas");
    await checkWidth(375);
    await saveButton.click();
    await button("Confirm Lost").click();
    await button("Reopen Lead").waitFor();
    await editor.locator("summary").click();
    await editor.locator("li").nth(4).waitFor();
    assert.match(
      await editor.locator("li").first().innerText(),
      /Celebration moved overseas/,
    );
    assert.match(
      await editor.locator("li").nth(2).innerText(),
      /Showroom Visit/,
    );
    await page.getByRole("combobox", { name: "Lead Status" }).selectOption("new");
    await page.getByText("2 enquiries", { exact: true }).waitFor();
    await status.selectOption("contacted");
    await update(1, "interested");
    await saveButton.click();
    await button("Reload latest").click();
    await page.getByText("1 enquiry", { exact: true }).waitFor();
    await status.selectOption("interested");
    await saveButton.click();
    await page.getByText("No matching enquiries").waitFor();
    await page.getByRole("button", { name: "Clear Filters" }).click();
    await page.getByText("35 enquiries", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Load more enquiries" }).click();
    await page.getByRole("button", { name: /Historical 30/ }).waitFor();
    assert.deepEqual(errors, []);
  },
);
