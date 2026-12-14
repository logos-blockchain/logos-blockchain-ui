// Bridge to LEZ and blockchain.receive_address, driven through the view's own functions:
// what another app can and can't make this app do. No node is started, so the bridge's
// form is fed its inputs directly where a test needs a ready one.
// Run with `nix run .#ui-tests`.
import { resolve } from "node:path";

const root = process.env.LOGOS_QT_MCP || new URL("../result-mcp", import.meta.url).pathname;
const { test, run } = await import(resolve(root, "test-framework/framework.mjs"));

// This build's LEZ channel (metadata lez_channel_id) and one it doesn't know.
const CHANNEL = "04".repeat(32);
const OTHER_CHANNEL = "01".repeat(32);
// base58 of 01 00 00 + a 32-byte key commitment: a public LEZ account.
const DEPOSIT_CODE = "6nfWqVZUo1ur9fime3E12qnG6bkkhYGrodCKfwSmJYcNUv7";
// base58 of 01 00 + 32 bytes: the pre-key-rotation shape LEZ v0.4.1 no longer credits.
const OLD_SHAPE_CODE = "2K7GpVJfuEHRr9Xmr4QJt8c7CHtSux3vLeG6dCLfjTkbi4";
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

async function viewReady(app) {
  await app.waitFor(async () => {
    if (await onView(app, "root.backend !== null && bridge.channel.length === 64") !== true)
      throw new Error("backend not up yet");
  }, { timeout: 60000, interval: 500, description: "the view and its backend" });
  expectEqual(await onView(app, "bridge.channel"), CHANNEL, "this build's LEZ channel");
}

test("bridge: a request naming another channel is refused", async (app) => {
  await viewReady(app);
  const r = JSON.parse(await onView(app, `(function () {
      root.openBridge("test-foreign", { deposit_code: "${DEPOSIT_CODE}", channel_id: "${OTHER_CHANNEL}" }, "test_app")
      return JSON.stringify({ target: bridge.target, note: bridge.note, section: walletView.currentIndex })
  })()`));
  expectEqual(r.target, null, "the recipient");
  if (!/test_app asked to deposit into a channel this version doesn't know/.test(r.note))
    throw new Error(`no refusal shown: ${r.note}`);
  expectEqual(r.section, 2, "the open wallet section (Bridge)");
});

test("bridge: a malformed or outdated deposit code is refused", async (app) => {
  await viewReady(app);
  for (const code of ["3QJmnh", OLD_SHAPE_CODE, "0OIl", ""]) {
    const why = await onView(app, `bridge.accept({ deposit_code: "${code}" }, "test_app")`);
    if (!/isn't a LEZ deposit code/.test(why)) throw new Error(`code ${JSON.stringify(code)} accepted: ${why}`);
  }
});

test("bridge: an accepted request is marked with the app that sent it", async (app) => {
  await viewReady(app);
  const r = JSON.parse(await onView(app, `(function () {
      root.openBridge("test-ok", { deposit_code: "${DEPOSIT_CODE}", channel_id: "${CHANNEL}", account_id: "acct" }, "test_app")
      return JSON.stringify({ target: bridge.target, note: bridge.note })
  })()`));
  expectEqual(r.note, "", "the refusal note");
  expectEqual(r.target && r.target.source, "test_app", "who named the recipient");
  expectEqual(r.target && r.target.depositCode, DEPOSIT_CODE, "the deposit code");
  // The channel is never taken from the request: a request without one uses this build's.
  expectEqual(await onView(app, `bridge.accept({ deposit_code: "${DEPOSIT_CODE}" }, "")`), "", "a request without a channel");
  const help = await onNamed(app, "bridgeToField", "help");
  if (!/^Named by the app you picked\./.test(help)) throw new Error(`To help: ${help}`);
});

// The form fed what a running, caught-up node gives it, so only the channel check differs.
test("bridge: Review waits for the channel check", async (app) => {
  await viewReady(app);
  // Evaluated on an item declared in BridgeView.qml, so root and d are BridgeView's.
  const states = JSON.parse(await onNamed(app, "bridgeAmount", `(function () {
      root.nodeRunning = true
      root.nodeOffReason = ""
      root.accountRows = [{ address: "${ACCOUNT}", label: "Test" }]
      root.accountBalances = ({ "${ACCOUNT}": "5000000000" })
      root.target = { accountId: "acct", label: "", depositCode: "${DEPOSIT_CODE}", source: "test_app" }
      root.targetNote = ""
      d.pickedFrom = "${ACCOUNT}"
      amountField.text = "1"
      const out = {}
      for (const check of ["", "checking", "error", "missing", "ok"]) {
          root.channelCheck = check
          out[check || "none"] = d.canReview
      }
      return JSON.stringify(out)
  })()`));
  expectEqual(states.none, false, "Review before any check");
  expectEqual(states.checking, false, "Review while checking");
  expectEqual(states.error, false, "Review after a failed check");
  expectEqual(states.missing, false, "Review when the channel isn't on this network");
  expectEqual(states.ok, true, "Review once the channel is found");
});

// A LEZ account sent without a label shows as its id: one long word, which word wrap can't
// break. Beside Retry (a failed channel check) it used to run on under the button.
test("bridge: an unnamed LEZ account's id wraps beside Retry", async (app) => {
  await viewReady(app);
  // On screen: the Wallet tab's Bridge section, as a request opens it. A fresh user dir has
  // no node config, so setup covers the tabs: closed as its Exit does.
  await onView(app, `(function () {
      root.closeSetup()
      root.openBridge("test-layout", { deposit_code: "${DEPOSIT_CODE}", channel_id: "${CHANNEL}" }, "test_app")
      return true
  })()`);
  await app.waitFor(async () => {
    if (await onNamed(app, "bridgeView", "visible") !== true) throw new Error("Bridge not on screen yet");
  }, { timeout: 30000, interval: 300, description: "the Bridge section on screen" });
  await onNamed(app, "bridgeAmount", `(function () {
      root.nodeRunning = true
      root.nodeOffReason = ""
      root.target = { accountId: "${"ef".repeat(48)}", label: "", depositCode: "${DEPOSIT_CODE}", source: "test_app" }
      root.targetNote = ""
      root.channelCheck = "error"
      return true
  })()`);
  await app.waitFor(async () => {
    if (await onNamed(app, "bridgeRecheckChannel", "visible && width > 0") !== true) throw new Error("no Retry yet");
  }, { timeout: 10000, interval: 200, description: "Retry beside the account" });
  const name = JSON.parse(await onNamed(app, "bridgeToName", `JSON.stringify({ width: width,
      natural: implicitWidth, painted: contentWidth, right: mapToItem(null, width, 0).x })`));
  const retryLeft = await onNamed(app, "bridgeRecheckChannel", "mapToItem(null, 0, 0).x");
  // The id must not fit on one line here, or this case proves nothing.
  if (!(name.natural > name.width)) throw new Error(`the id fits on one line (${name.natural} of ${name.width} px)`);
  if (name.painted > name.width + 0.5) throw new Error(`the id runs ${name.painted - name.width} px past its slot`);
  if (name.right > retryLeft + 0.5) throw new Error(`the id's slot ends at ${name.right}, Retry starts at ${retryLeft}`);
});

// A running bridge on a short page: the progress under the form used to sit past the page's
// bottom edge, out of reach, in a 1280x800 Basecamp window (#134).
test("bridge: the progress stays on the page when the form is taller than it", async (app) => {
  await viewReady(app);
  await onView(app, `(function () {
      root.closeSetup()
      root.openBridge("test-short", { deposit_code: "${DEPOSIT_CODE}", channel_id: "${CHANNEL}" }, "test_app")
      return true
  })()`);
  await app.waitFor(async () => {
    if (await onNamed(app, "bridgeView", "visible") !== true) throw new Error("Bridge not on screen yet");
  }, { timeout: 30000, interval: 300, description: "the Bridge section on screen" });
  // The test host can't resize its window, so the section is made as short as the page in
  // a 1280x800 Basecamp window: 460 px.
  const margin = await onNamed(app, "bridgeView", `(function () {
      const before = parent.anchors.bottomMargin
      parent.anchors.bottomMargin += parent.height - 460
      return before
  })()`);
  // What the page showed there: a balance in many small notes (the limit line and Combine)
  // and a LEZ account named by its id.
  const LEZ_ID = "FjTMPsBPsV5J82mDf3XJQizFAcvb7mJz6qdfRGXZbj9e";
  await onNamed(app, "bridgeAmount", `(function () {
      root.nodeRunning = true
      root.nodeOffReason = ""
      root.accountRows = [{ address: "${ACCOUNT}", label: "Test" }]
      root.accountBalances = ({ "${ACCOUNT}": "6686692654" })
      root.noteLimits = ({ "${ACCOUNT}": { limited: true, noteCount: 645, maxOneTxLepta: "5472444612",
                                         limitsByRound: ["5472444612", "6686692654"], planComplete: true } })
      root.target = { accountId: "${LEZ_ID}", label: "", depositCode: "${DEPOSIT_CODE}", source: "" }
      root.targetNote = ""
      root.channelCheck = "ok"
      d.pickedFrom = "${ACCOUNT}"
      amountField.text = "0.01"
      root.bridgeState = { active: true, step: "waiting", amountLepta: "10000000", to: "${LEZ_ID}" }
      return true
  })()`);
  await app.waitFor(async () => {
    if (await onNamed(app, "bridgeProgress", "visible && height > 0") !== true) throw new Error("no progress yet");
  }, { timeout: 10000, interval: 200, description: "the progress notice" });
  await new Promise((r) => setTimeout(r, 500)); // a frame for the layout to settle
  const page = JSON.parse(await onNamed(app, "bridgeView", `JSON.stringify({ top: parent.mapToItem(null, 0, 0).y,
      bottom: parent.mapToItem(null, 0, parent.height).y, content: implicitHeight })`));
  const p = JSON.parse(await onNamed(app, "bridgeProgress", `JSON.stringify({ top: mapToItem(null, 0, 0).y,
      bottom: mapToItem(null, 0, height).y, message: message })`));
  await onNamed(app, "bridgeView", `(function () { parent.anchors.bottomMargin = ${margin}; return true })()`);
  // The page's content must not fit, or this case proves nothing.
  if (!(page.content > page.bottom - page.top)) throw new Error(`the content fits the ${page.bottom - page.top} px page`);
  if (!/^Step 1 of 2: waiting for that note to reach a block/.test(p.message)) throw new Error(`progress: ${p.message}`);
  if (p.top < page.top - 0.5 || p.bottom > page.bottom + 0.5)
    throw new Error(`the progress spans ${p.top}..${p.bottom} px, the page ${page.top}..${page.bottom} px`);
});

// LEZ credits a deposit once it sees it in a block, before L1 finality (logos-docs#753), so
// the outcome doesn't promise a 10-hour wait (#134).
test("bridge: a submitted deposit says LEZ usually credits it within minutes", async (app) => {
  await viewReady(app);
  const title = await onNamed(app, "bridgeAmount", `(function () {
      root.bridgeState = { active: false, step: "done", amountLepta: "10000000", to: "acct", hash: "${"12".repeat(32)}" }
      return resultNotice.title
  })()`);
  if (!/LEZ usually credits it within minutes; it's final after about 10 hours\./.test(title)) throw new Error(`outcome: ${title}`);
});

const PICK = "cd".repeat(32);

async function askForAddress(app, requestId, requester) {
  await onView(app, `(function () {
      receiveAddressDialog.accountRows = [{ address: "${PICK}", name: "Picked", label: "Picked · cdcdcdcd…cdcdcd" }]
      receiveAddress.receive("${requestId}", "${requester}")
      return true
  })()`);
}

test("receive address: the dialog names the requester; Cancel answers that request", async (app) => {
  await viewReady(app);
  await askForAddress(app, "test-r1", "app_one");
  expectEqual(await onView(app, "receiveAddressDialog.visible"), true, "the dialog is open");
  const line = await onNamed(app, "receiveAddressRequester", "text");
  if (!line.startsWith("app_one asks for one of your Logos Blockchain accounts")) throw new Error(`requester line: ${line}`);
  await onNamed(app, "receiveAddressCancel", "(function () { clicked(); return true })()");
  await app.waitFor(async () => {
    if (await onView(app, "receiveAddressDialog.visible") !== false) throw new Error("still open");
  }, { timeout: 5000, interval: 100, description: "the dialog to close" });
  expectEqual(await onView(app, "receiveAddress.requestId"), "", "the waiting request (answered)");
});

test("receive address: a newer request takes over and gets the answer", async (app) => {
  await viewReady(app);
  await askForAddress(app, "test-r2", "app_one");
  await onNamed(app, "receiveAddressAccount", `(function () { picked("${PICK}"); return true })()`);
  expectEqual(await onNamed(app, "receiveAddressChoose", "enabled"), true, "Use this account, with a pick");
  // A second request while the dialog is open: the first is cancelled, the pick is cleared.
  await askForAddress(app, "test-r3", "app_two");
  expectEqual(await onView(app, "receiveAddress.requestId"), "test-r3", "the waiting request");
  expectEqual(await onView(app, "receiveAddressDialog.visible"), true, "the dialog stays open");
  expectEqual(await onNamed(app, "receiveAddressChoose", "enabled"), false, "Use this account, pick cleared");
  const line = await onNamed(app, "receiveAddressRequester", "text");
  if (!line.startsWith("app_two asks")) throw new Error(`requester line: ${line}`);
  // Answering now answers test-r3.
  await onNamed(app, "receiveAddressAccount", `(function () { picked("${PICK}"); return true })()`);
  await onNamed(app, "receiveAddressChoose", "(function () { clicked(); return true })()");
  expectEqual(await onView(app, "receiveAddress.requestId"), "", "the waiting request (answered)");
});

run();
