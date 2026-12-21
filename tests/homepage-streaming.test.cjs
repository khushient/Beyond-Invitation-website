const test = require("node:test");
const assert = require("node:assert/strict");
const { PassThrough } = require("node:stream");
const React = require("react");
const {
  renderToPipeableStream,
  renderToStaticMarkup,
} = require("react-dom/server");
const { JSDOM } = require("jsdom");
const { load } = require("./channels/helper.cjs");
const { PHASE_PRODUCTION_SERVER } = require("next/constants");
const { imageConfigDefault } = require("next/dist/shared/lib/image-config");
const {
  ImageConfigContext,
} = require("next/dist/shared/lib/image-config-context.shared-runtime");
const imageConfig = {
  ...imageConfigDefault,
  ...require("../next.config.js")(PHASE_PRODUCTION_SERVER).images,
};

const emptyPage = { products: [], nextOffset: null, total: 0 };
const { default: HomeProducts, HomeProductsSkeleton } = load(
  "components/home/HomeProducts.tsx",
  {
    "@/lib/catalog": {
      fetchErpProductsBySlugs: async () => [],
      fetchErpProductPage: async () => emptyPage,
    },
    "@/lib/catalog-item-category": {
      fetchItemCategoryProductPage: async () => emptyPage,
    },
  },
);

test("homepage loading placeholders have one accessible status and no content headings", () => {
  const dom = new JSDOM(
    renderToStaticMarkup(React.createElement(HomeProductsSkeleton)),
  );
  try {
    const document = dom.window.document;
    assert.equal(document.body.textContent.trim(), "Loading products");
    assert.equal(document.querySelectorAll('[role="status"]').length, 1);
    assert.equal(
      document.querySelector('[role="status"]').closest('[aria-hidden="true"]'),
      null,
    );
    assert.equal(
      document.querySelectorAll("h1,h2,h3,h4,h5,h6,section,a,button").length,
      0,
    );
    assert.equal(document.querySelectorAll('[aria-hidden="true"]').length, 5);
  } finally {
    dom.window.close();
  }
});

test("raw streamed homepage HTML contains collection and invitation step copy only once", async () => {
  const html = await new Promise((resolve, reject) => {
    const output = new PassThrough();
    const chunks = [];
    output.on("data", (chunk) => chunks.push(chunk));
    output.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    output.on("error", reject);
    let products;
    let release;
    const pending = new Promise((done) => {
      release = done;
    });
    function DelayedProducts() {
      if (!products) throw pending;
      return React.createElement(
        ImageConfigContext.Provider,
        { value: imageConfig },
        products,
      );
    }
    const stream = renderToPipeableStream(
      React.createElement(
        "main",
        null,
        React.createElement("h1", null, "Wedding invitations"),
        React.createElement(
          React.Suspense,
          { fallback: React.createElement(HomeProductsSkeleton) },
          React.createElement(DelayedProducts),
        ),
      ),
      {
        onShellReady() {
          stream.pipe(output);
          // Resolve only after the fallback has been written to the response.
          HomeProducts({ description: "Wedding invitations" }).then(
            (result) => {
              products = result;
              release();
            },
            reject,
          );
        },
        onError: reject,
      },
    );
  });
  const dom = new JSDOM(html);
  try {
    const document = dom.window.document;
    assert.ok(
      [...document.querySelectorAll('[role="status"]')].some(
        (node) => node.textContent === "Loading products",
      ),
      "the test response must include the streamed fallback",
    );
    const copy = [...document.querySelectorAll("p,h2,h3")].map((node) =>
      node.textContent.trim(),
    );
    for (const text of [
      "Sale Collection",
      "Curated for Grand Celebrations",
      "Luxury Invitation Box",
      "Fresh from our catalogue",
      "Trendy Collection",
      "Exclusive & elegant",
      "Your Invitation In Just Five Steps",
      "From consultation to delivery, we craft your dream wedding",
      "Choose Invitation",
    ]) {
      assert.equal(copy.filter((value) => value === text).length, 1, text);
    }
    assert.equal(
      copy.filter((value) => value === "Premium Invitations").length,
      2,
    );
    const covers = document.querySelectorAll(
      'section[aria-labelledby="grand-celebrations-heading"] img',
    );
    assert.equal(
      covers.length,
      2,
      "both covers render even with an empty catalogue",
    );
    for (const cover of covers) {
      assert.equal(new URL(cover.src).hostname, "res.cloudinary.com");
      assert.ok(cover.alt.trim());
      assert.ok(cover.srcset);
    }
  } finally {
    dom.window.close();
  }
});
