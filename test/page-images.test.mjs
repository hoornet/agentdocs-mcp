// get_page with include_images: which images of a page come back. No network:
// a stand-in client serves the page and records which files the tool asks for.
import { test } from "node:test";
import assert from "node:assert/strict";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { registerReadTools } from "../dist/tools/read.js";

const PAGE = "33333333-3333-4333-8333-333333333333";

/** The files fetched for a page with this content, and the notes about them. */
async function readImages(content) {
  const fetched = [];
  const server = new McpServer({ name: "test", version: "0.0.0" });
  registerReadTools(server, {
    client: {
      baseUrl: "https://agentdocs.eu",
      async request() { return { page: { id: PAGE, title: "Page", content, version: 1 } }; },
      async fetchBinary(path) {
        fetched.push(path);
        return { bytes: Buffer.from("png"), mimeType: "image/png" };
      },
    },
    resolver: { async pageId(ref) { return ref; } },
    credential: { type: "account" },
    capabilities: { localFiles: false },
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await Promise.all([client.connect(clientSide), server.connect(serverSide)]);
  const result = await client.callTool({ name: "get_page", arguments: { page: PAGE, include_images: true } });
  assert.ok(!result.isError);
  return { fetched, blocks: result.content.filter(c => c.type === "image").length };
}

test("images hosted by AgentDocs come back, in order and once each", async () => {
  const { fetched, blocks } = await readImages([
    "![one](/api/uploads/a.png) and ![](https://agentdocs.eu/api/uploads/b.jpg \"title\")",
    "![with [brackets](/api/uploads/c.png)", "![over\ntwo lines](/api/uploads/d.png)",
    "![again](/api/uploads/a.png)",
  ].join("\n\n"));
  assert.deepEqual(fetched, ["/api/uploads/a.png", "/api/uploads/b.jpg", "/api/uploads/c.png", "/api/uploads/d.png"]);
  assert.equal(blocks, 4);
});

test("links, images from elsewhere and half-written images are left alone", async () => {
  const { fetched } = await readImages([
    "[a link](/api/uploads/link.png)", "![elsewhere](https://example.com/x.png)", "![no url]", "![empty]()",
    "![space]( /api/uploads/space.png)", "![path](/api/uploads/../secret)", "![one ![inner](/api/uploads/in.png)",
    "![never closed",
  ].join("\n\n"));
  assert.deepEqual(fetched, ["/api/uploads/in.png"]);
});

test("a large page is searched in one pass, whatever is in it", async () => {
  for (const piece of ["![", "![a", "![a] ", "![a](", "]("]) {
    const page = "![first](/api/uploads/a.png) " + piece.repeat(Math.floor(1_000_000 / piece.length));
    const start = Date.now();
    const { fetched } = await readImages(page);
    assert.deepEqual(fetched, ["/api/uploads/a.png"]);
    assert.ok(Date.now() - start < 5_000, `${JSON.stringify(piece)} took ${Date.now() - start} ms`);
  }
});
