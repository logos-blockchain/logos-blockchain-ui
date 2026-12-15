// Bridge's amount, Channel Deposit's max fee and the auto-claim threshold as their views wire
// them (#140): "." and "," are both the decimal mark, a figure that reads either way is asked
// about, and the review writes the amount as the rest of the app does. Units.js itself is
// tests/units; Transfer's field is in tests/transfer.mjs. No node is started.
// Run with `nix run .#ui-tests`.
import { resolve } from "node:path";

const root = process.env.LOGOS_QT_MCP || new URL("../result-mcp", import.meta.url).pathname;
const { test, run } = await import(resolve(root, "test-framework/framework.mjs"));

// base58 of 01 00 00 + a 32-byte key commitment: a public LEZ account.
const DEPOSIT_CODE = "6nfWqVZUo1ur9fime3E12qnG6bkkhYGrodCKfwSmJYcNUv7";
const ACCOUNT = "ab".repeat(32);

// Evaluated in the context of the object, so that file's ids resolve. The view's root
// is found by its own property: it sets no objectName.
async function evalOn(app, property, value, expression) {
  const res0 = value === undefined ? await app.findByProperty(property)
                                   : await app.inspector.send("findByProperty", { property, value });
  const match = (res0.matches ?? [])[0];
  if (!match) throw new Error(`no object with ${property}${value === undefined ? "" : "=" + value}`);
  const res = await app.inspector.send("evaluate", { objectId: match.id, expression });
  if (res.error) throw new Error(res.error);
  return res.result;
}
const onView = (app, expression) => evalOn(app, "everReady", undefined, expression);
const onNamed = (app, name, expression) => evalOn(app, "objectName", name, expression);

function expectEqual(actual, expected, what) {
  if (actual !== expected) throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

// The locale's decimal mark, and the other of "." and ",": the one that makes "1,000" (en) a
// question.
async function marks(app) {
  await app.waitFor(async () => {
    if (await onView(app, "root.backend !== null") !== true) throw new Error("backend not up yet");
  }, { timeout: 60000, interval: 500, description: "the view and its backend" });
  const point = await onView(app, "Qt.locale().decimalPoint");
  return { point, other: point === "," ? "." : "," };
}
const asked = (text, decimal, whole) => `${text} could be ${decimal} or ${whole}. Type the one you mean.`;
const GROUPING = "Use one decimal mark, with no digit grouping.";

test("amounts: Bridge reads either mark, asks about a figure that reads either way, and reviews it as the app writes amounts", async (app) => {
  const { point, other } = await marks(app);
  const typed = async (text) => {
    const form = JSON.parse(await onNamed(app, "bridgeAmount", `(function () {
        root.nodeRunning = true
        root.nodeOffReason = ""
        root.accountRows = [{ address: "${ACCOUNT}", label: "Test" }]
        root.accountBalances = ({ "${ACCOUNT}": "5000000000000" })
        root.target = { accountId: "acct", label: "", depositCode: "${DEPOSIT_CODE}", source: "test_app" }
        root.targetNote = ""
        root.channelCheck = "ok"
        d.pickedFrom = "${ACCOUNT}"
        amountField.text = ${JSON.stringify(text)}
        return JSON.stringify({ lepta: d.amountLepta, wire: d.amountText, review: d.canReview,
                                written: Units.format(d.amountLepta) })
    })()`));
    form.error = await onNamed(app, "bridgeAmountBlock", "error");
    const rows = JSON.parse(await onNamed(app, "bridgeReviewBody",
      "JSON.stringify(children.filter(c => c.modelData !== undefined).map(c => c.modelData))"));
    form.reviewed = (rows.find((r) => r[0] === "Amount") ?? [])[1];
    return form;
  };

  for (const text of ["0.01", "0,01"]) {
    const r = await typed(text);
    expectEqual(r.lepta, "10000000", `the amount for ${text}`);
    expectEqual(r.wire, "0.01", `what the backend gets for ${text}`);
    expectEqual(r.error, "", `the error for ${text}`);
    expectEqual(r.review, true, `Review for ${text}`);
  }

  const q = await typed(`1${other}000`);
  expectEqual(q.error, asked(`1${other}000`, "1", "1000"), `the error for 1${other}000`);
  expectEqual(q.lepta, "", `the amount for 1${other}000`);
  expectEqual(q.review, false, `Review for 1${other}000`);

  const g = await typed(`1${other}000${point}5`);
  expectEqual(g.error, GROUPING, `the error for 1${other}000${point}5`);
  expectEqual(g.review, false, `Review for 1${other}000${point}5`);

  // The review writes it as balances are written, not as the backend gets it.
  const w = await typed(`1234${other}5`);
  expectEqual(w.lepta, "1234500000000", `the amount for 1234${other}5`);
  expectEqual(w.wire, "1234.5", `what the backend gets for 1234${other}5`);
  if (w.written === "1234.5 TestToken") throw new Error("this locale writes amounts as the backend gets them: nothing to tell apart");
  expectEqual(w.reviewed, w.written, "the review's amount");
});

test("amounts: Channel Deposit's max fee reads either mark, asks about a figure that reads either way, and reviews it as the app writes amounts", async (app) => {
  const { point, other } = await marks(app);
  const typed = async (text) => {
    const form = JSON.parse(await onNamed(app, "depositMaxFeeField", `(function () {
        maxFeeField.text = ${JSON.stringify(text)}
        const line = d.summaryLines().filter(l => l.k === "Max tx fee")[0]
        return JSON.stringify({ lepta: d.maxFeeLepta(), reviewed: line.v, written: Units.format(d.maxFeeLepta()) })
    })()`));
    form.error = await onNamed(app, "depositMaxFeeError", "text");
    return form;
  };

  for (const text of ["0.5", "0,5"]) {
    const r = await typed(text);
    expectEqual(r.lepta, "500000000", `the fee for ${text}`);
    expectEqual(r.error, "", `the error for ${text}`);
    expectEqual(r.reviewed, r.written, `the review's fee for ${text}`);
  }

  const q = await typed(`2${other}500`);
  expectEqual(q.error, asked(`2${other}500`, `2${point}5`, "2500"), `the error for 2${other}500`);
  expectEqual(q.lepta, "", `the fee for 2${other}500`);
  expectEqual(q.reviewed, "", `the review's fee for 2${other}500`);

  expectEqual((await typed(`1${other}000${point}5`)).error, GROUPING, `the error for 1${other}000${point}5`);
  expectEqual((await typed("")).error, "", "the error for an empty field");
});

test("amounts: the auto-claim threshold reads either mark, asks about a figure that reads either way, and is prefilled so it reads back", async (app) => {
  const { point, other } = await marks(app);
  const r = JSON.parse(await onNamed(app, "setupPowThresholdField", `(function () {
      const out = {}
      const at = (text) => {
          thresholdField.text = text
          return { error: thresholdError.text, lepta: d.typedThreshold, valid: d.typedThresholdValid }
      }
      out.dot = at("0.5")
      out.comma = at("0,5")
      out.asked = at("1${other}000")
      out.grouped = at("1${other}000${point}5")
      // A default a thousand tokens and up is where a grouped prefill reads either way.
      const before = root.defaultThreshold
      root.defaultThreshold = "1000000000000"
      root.reset()
      out.prefill = { text: thresholdField.text, error: thresholdError.text, lepta: d.typedThreshold }
      root.defaultThreshold = before
      root.reset()
      return JSON.stringify(out)
  })()`));
  for (const k of ["dot", "comma"]) {
    expectEqual(r[k].lepta, "500000000", `the threshold for ${k}`);
    expectEqual(r[k].valid, true, `Add for ${k}`);
    expectEqual(r[k].error, "", `the error for ${k}`);
  }
  expectEqual(r.asked.error, asked(`1${other}000`, "1", "1000"), `the error for 1${other}000`);
  expectEqual(r.asked.valid, false, `Add for 1${other}000`);
  expectEqual(r.grouped.error, GROUPING, `the error for 1${other}000${point}5`);
  expectEqual(r.grouped.valid, false, `Add for 1${other}000${point}5`);
  expectEqual(r.prefill.text, "1000", "the prefilled threshold");
  expectEqual(r.prefill.error, "", "the error for the prefilled threshold");
  expectEqual(r.prefill.lepta, "1000000000000", "the prefilled threshold read back");
});

await run();
