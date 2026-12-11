// parent_path on create_page and include_archived on list_pages / list_spaces
// (0.12.0). No network: a stand-in client records the REST calls the tools make.
import { test } from "node:test";
import assert from "node:assert/strict";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { registerAllTools } from "../dist/lib.js";

const SPACE = "33333333-3333-4333-8333-333333333333";
const WS = "55555555-5555-4555-8555-555555555555";

function makeCtx(respond = () => ({})) {
  const calls = [];
  const ctx = {
    client: {
      baseUrl: "https://agentdocs.eu",
      async request(method, path, body, query) {
        calls.push({ method, path, body, query });
        return respond(method, path, body, query);
      },
    },
    resolver: {
      async workspaceId(ref) { return ref === "my-ws" ? WS : ref; },
      async spaceId(ref) { return ref === "my-ws/docs" ? SPACE : ref; },
      async pageId(ref) { return ref; },
      forgetPages() {},
    },
    credential: { type: "account" },
    capabilities: { localFiles: false },
  };
  return { ctx, calls };
}

async function call(ctx, name, args) {
  const server = new McpServer({ name: "test", version: "0.0.0" });
  registerAllTools(server, ctx);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await Promise.all([client.connect(clientSide), server.connect(serverSide)]);
  const result = await client.callTool({ name, arguments: args });
  const text = result.content.filter(c => c.type === "text").map(c => c.text).join("\n");
  return { result, json: result.isError ? null : JSON.parse(text) };
}

test("create_page sends parent_path and returns created_folders", async () => {
  const { ctx, calls } = makeCtx(() => ({
    page: { id: "p", title: "2026-12-11 — Report", slug: "r", content: "x", version: 1 },
    created_folders: [{ id: "f", title: "12", slug: "12", parent_page_id: "y" }],
  }));
  const { json } = await call(ctx, "create_page", {
    space: "my-ws/docs", title: "2026-12-11 — Report", content: "x", parent_path: "Reports/2026/12",
  });
  assert.deepEqual(calls, [{
    method: "POST", path: `/api/spaces/${SPACE}/pages`,
    body: { title: "2026-12-11 — Report", content: "x", parent_path: "Reports/2026/12" }, query: undefined,
  }]);
  assert.equal(json.created_folders[0].title, "12");
});

test("create_page without parent_path sends no parent_path", async () => {
  const { ctx, calls } = makeCtx(() => ({ page: { id: "p" } }));
  await call(ctx, "create_page", { space: SPACE, title: "T", content: "" });
  assert.equal("parent_path" in calls[0].body, false);
});

test("list_pages asks for archived pages only when told to, and keeps the mark", async () => {
  const tree = {
    pages: [
      { id: "a", title: "A", slug: "a", content: "long", archived: true, archived_at: "2026-12-01",
        children: [{ id: "b", title: "B", slug: "b", archived: true }] },
      { id: "c", title: "C", slug: "c" },
    ],
  };
  const { ctx, calls } = makeCtx(() => tree);
  const { json } = await call(ctx, "list_pages", { space: SPACE, include_archived: true });
  assert.deepEqual(calls[0].query, { hierarchy: "true", include_archived: "true" });
  assert.equal(json.pages[0].archived, true);
  assert.equal(json.pages[0].children[0].archived, true);
  assert.equal("archived" in json.pages[1], false);
  assert.equal("content" in json.pages[0], false);

  const plain = makeCtx(() => ({ pages: [] }));
  await call(plain.ctx, "list_pages", { space: SPACE });
  assert.deepEqual(plain.calls[0].query, { hierarchy: "true" });
});

test("list_spaces asks for archived spaces only when told to", async () => {
  const { ctx, calls } = makeCtx(() => ({ spaces: [] }));
  await call(ctx, "list_spaces", { workspace: "my-ws", include_archived: true });
  await call(ctx, "list_spaces", { workspace: "my-ws" });
  assert.deepEqual(calls.map(c => [c.path, c.query]), [
    [`/api/workspaces/${WS}/spaces`, { include_archived: "true" }],
    [`/api/workspaces/${WS}/spaces`, undefined],
  ]);
});
