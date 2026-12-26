import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer as httpServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, preview } from "vite";
import { createServer } from "../../TrustGate-backend/src/server.js";
import { configuredGeneralChatProvider } from "../../TrustGate-backend/src/general-chat-provider.js";
const { TRUSTGATE_PLAYWRIGHT_MODULE, TRUSTGATE_CHROME } = process.env;
if (!TRUSTGATE_PLAYWRIGHT_MODULE || !TRUSTGATE_CHROME) {
  throw new Error(
    "Set TRUSTGATE_PLAYWRIGHT_MODULE and TRUSTGATE_CHROME to local executable paths.",
  );
}
const { chromium } = await import(pathToFileURL(TRUSTGATE_PLAYWRIGHT_MODULE));
const seen = [];
let fail = false;
const generateGeneral = configuredGeneralChatProvider(
  {
    TRUSTGATE_GENERAL_CHAT_PROVIDER: "openai",
    TRUSTGATE_GENERAL_CHAT_API_KEY: "fixture-key",
  },
  {
    integrated: true,
    async fetchImpl(url, options) {
      const prompt = JSON.parse(JSON.parse(options.body).input);
      seen.push(prompt);
      await new Promise((resolve) => setTimeout(resolve, 800));
      if (fail) {
        fail = false;
        return Response.json(
          { detail: "private upstream fixture" },
          { status: 429 },
        );
      }
      return Response.json({
        status: "completed",
        output: [
          {
            type: "message",
            role: "assistant",
            content: [
              {
                type: "output_text",
                text: "Solar panels turn sunlight into electricity.",
              },
            ],
          },
        ],
      });
    },
  },
);
const probe = httpServer();
probe.listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const origin = `http://127.0.0.1:${port}`;
let searches = 0;
const api = createServer({
  accountSource: "postgres",
  organization: "default",
  allowedOrigins: [origin],
  authenticate: async (e, p) =>
    e === "employee@example.invalid" && p === "fixture-password"
      ? { email: e, role: "employee" }
      : null,
  mfa: {
    verify: async (_account, { otp }) => ({
      status: otp === "012345" ? "ok" : otp ? "invalid" : "required",
    }),
  },
  knowledge: {
    isChatPaused: async () => false,
    search: async () => {
      searches++;
      return [];
    },
  },
  scanPrompt: async (text) => ({
    decision: "ALLOW",
    masked_prompt: text,
    threats: [],
  }),
  generateGeneral,
});
api.listen(0, "127.0.0.1");
await once(api, "listening");
let vite, browser;
const outDir = await mkdtemp(join(tmpdir(), "trustgate-browser-"));
try {
  const config = {
    root: fileURLToPath(new URL("..", import.meta.url)),
    define: { "import.meta.env.VITE_API_BASE_URL": '""' },
    build: { outDir, emptyOutDir: true },
    preview: {
      host: "127.0.0.1",
      port,
      strictPort: true,
      proxy: { "/api": `http://127.0.0.1:${api.address().port}` },
    },
    logLevel: "error",
  };
  await build(config);
  vite = await preview(config);
  browser = await chromium.launch({
    executablePath: TRUSTGATE_CHROME,
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(12000);
  await page.goto(origin + "/chat");
  await page.getByLabel("Workspace Email").fill("employee@example.invalid");
  await page.getByLabel("Password", { exact: true }).fill("fixture-password");
  const challenge = page.waitForResponse((r) =>
    r.url().includes("/api/auth/login"),
  );
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  assert.equal((await challenge).status(), 401);
  assert.equal((await page.request.get(origin + "/api/auth/me")).status(), 401);
  await page.locator("#tg-otp").fill("012345");
  await page.getByRole("button", { name: "Verify & Sign In" }).click();
  await page.waitForURL(origin + "/");
  console.log(
    "PASS 1: unauthenticated redirect and MFA-required cookie session",
  );
  await page.goto(origin + "/chat");
  const general = page.getByRole("button", {
    name: "General AI Mode",
    exact: true,
  });
  await general.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Ask office hours" }).waitFor();
  assert.equal(await general.getAttribute("aria-pressed"), "true");
  const box = page.getByRole("textbox", { name: "Message", exact: true });
  await box.fill("How does a solar panel work?");
  await box.press("Shift+Enter");
  assert.match(await box.inputValue(), /\n$/);
  await box.press("Enter");
  await page.getByText("Checking request").waitFor();
  await page
    .getByText("Solar panels turn sunlight into electricity.", { exact: true })
    .waitFor();
  assert.deepEqual(seen, [{ question: "How does a solar panel work?" }]);
  assert.equal(searches, 0);
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  console.log(
    "PASS 2: mobile keyboard send, progress, rendered reply, stateless provider, no horizontal overflow",
  );
  fail = true;
  await box.fill("Explain electricity.");
  await page.getByRole("button", { name: "Send message" }).click();
  await page
    .getByRole("alert")
    .filter({ hasText: "The answer service is unavailable." })
    .waitFor();
  assert.equal(await page.getByText("private upstream fixture").count(), 0);
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await page.waitForFunction(
    () =>
      document
        .querySelector('[aria-label="Chat messages"]')
        .textContent.split("Solar panels turn sunlight into electricity.")
        .length === 3,
  );
  console.log("PASS 3: sanitized provider failure and retry");
  await page
    .getByRole("button", { name: "Enterprise Mode", exact: true })
    .click();
  await page.getByRole("button", { name: "Ask office hours" }).waitFor();
  assert.equal(
    await page
      .getByText("Solar panels turn sunlight into electricity.", {
        exact: true,
      })
      .count(),
    0,
  );
  await page.evaluate(() => fetch("/api/auth/logout", { method: "POST" }));
  await page
    .getByRole("button", { name: "General AI Mode", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Another question");
  await page.getByRole("button", { name: "Send message" }).click();
  await page.waitForURL("**/login");
  assert.equal(seen.length, 3);
  console.log(
    "PASS 4: mode transcript isolation and expired session cannot call provider",
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  const closing = Promise.all(
    [api, vite?.httpServer].filter(Boolean).map((server) => new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    })),
  );
  await browser?.close();
  await closing;
  await rm(outDir, { recursive: true, force: true });
}
