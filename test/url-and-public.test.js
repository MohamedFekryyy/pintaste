import assert from "node:assert/strict";
import test from "node:test";
import {
  fetchPublicPinterestCollection,
  parseInitialPropsFromHtml,
  parsePinterestRss,
  upgradePinimgUrl,
} from "../dist/pinterest/public-client.js";
import {
  defaultSlugForTarget,
  parsePinterestInputSync,
  toSafeSlug,
} from "../dist/pinterest/url.js";

test("parsePinterestInputSync parses profile, board, section, regional, and v5 inputs", () => {
  assert.deepEqual(parsePinterestInputSync("https://www.pinterest.com/studioxyz/"), {
    kind: "profile",
    username: "studioxyz",
    canonicalUrl: "https://www.pinterest.com/studioxyz/",
  });

  assert.deepEqual(parsePinterestInputSync("@studioxyz"), {
    kind: "profile",
    username: "studioxyz",
    canonicalUrl: "https://www.pinterest.com/studioxyz/",
  });

  assert.deepEqual(parsePinterestInputSync("https://fr.pinterest.co.uk/studioxyz/editorial-ui/"), {
    kind: "board",
    username: "studioxyz",
    boardSlug: "editorial-ui",
    canonicalUrl: "https://www.pinterest.com/studioxyz/editorial-ui/",
  });

  assert.deepEqual(
    parsePinterestInputSync("https://www.pinterest.com/studioxyz/editorial-ui/type-specimens/"),
    {
      kind: "section",
      username: "studioxyz",
      boardSlug: "editorial-ui",
      sectionSlug: "type-specimens",
      canonicalUrl: "https://www.pinterest.com/studioxyz/editorial-ui/type-specimens/",
    },
  );

  assert.deepEqual(parsePinterestInputSync("v5:board:123456789"), {
    kind: "v5-board",
    boardId: "123456789",
    canonicalUrl: "v5:board:123456789",
  });
});

test("parsePinterestInputSync rejects non-pinterest URLs and unsupported paths", () => {
  assert.throws(() => parsePinterestInputSync("https://example.com/user/board"));
  assert.throws(() => parsePinterestInputSync("https://www.pinterest.com/pin/12345/"));
  assert.throws(() => parsePinterestInputSync(""));
});

test("toSafeSlug prevents path traversal and normalizes diacritics", () => {
  assert.equal(toSafeSlug("../../etc/passwd"), "etc-passwd");
  assert.equal(toSafeSlug("Café Editorial & Type!"), "cafe-editorial-type");
  assert.equal(
    defaultSlugForTarget({
      kind: "section",
      username: "u",
      boardSlug: "brand-2026",
      sectionSlug: "hero-shots",
      canonicalUrl: "https://www.pinterest.com/u/brand-2026/hero-shots/",
    }),
    "brand-2026-hero-shots",
  );
});

test("parseInitialPropsFromHtml and parsePinterestRss extract and merge pins cleanly", async () => {
  const html = `<html><head></head><body><script id="__PWS_INITIAL_PROPS__" type="application/json">${JSON.stringify({
    initialReduxState: {
      boards: {
        b1: {
          id: "999",
          name: "Minimal Swiss Type",
          url: "/designer/minimal-swiss-type/",
          description: "Grid and grotesk inspiration",
          pin_count: 42,
        },
      },
      pins: {
        "111": {
          id: "111",
          dominant_color: "#f4f4f0",
          images: {
            "236x": { url: "https://i.pinimg.com/236x/aa/bb/cc/111.jpg", width: 236, height: 300 },
            "736x": { url: "https://i.pinimg.com/736x/aa/bb/cc/111.jpg", width: 736, height: 935 },
          },
          link: "https://www.typewolf.com/specimen",
        },
      },
    },
  })}</script></body></html>`;

  const rss = `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel>
    <title>Minimal Swiss Type</title>
    <description>Grid and grotesk inspiration</description>
    <item>
      <title>Akzidenz Grotesk Poster</title>
      <link>https://www.pinterest.com/pin/111/</link>
      <description>&lt;a href="https://www.pinterest.com/pin/111/"&gt;&lt;img src="https://i.pinimg.com/236x/aa/bb/cc/111.jpg"&gt;&lt;/a&gt;Clean Swiss poster</description>
      <pubDate>Sun, 06 Dec 2026 10:00:00 GMT</pubDate>
    </item>
    <item>
      <title>Swiss Grid Layout #2</title>
      <link>https://www.pinterest.com/pin/222/</link>
      <description>&lt;img src="https://i.pinimg.com/236x/dd/ee/ff/222.jpg"&gt;</description>
    </item>
  </channel></rss>`;

  assert.ok(parseInitialPropsFromHtml(html));
  assert.equal(
    upgradePinimgUrl("https://i.pinimg.com/236x/aa/bb/cc/111.jpg", "736x"),
    "https://i.pinimg.com/736x/aa/bb/cc/111.jpg",
  );
  assert.equal(parsePinterestRss(rss).items.length, 2);

  const mockFetch = async (input) => {
    const u = String(input);
    if (u.endsWith(".rss")) {
      return new Response(rss, { status: 200 });
    }
    return new Response(html, { status: 200 });
  };

  const target = parsePinterestInputSync("https://www.pinterest.com/designer/minimal-swiss-type/");
  const collection = await fetchPublicPinterestCollection(target, { fetchImpl: mockFetch });

  assert.equal(collection.slug, "minimal-swiss-type");
  assert.equal(collection.name, "Minimal Swiss Type");
  assert.equal(collection.pinCount, 42);
  assert.equal(collection.pins.length, 2);
  assert.equal(collection.pins[0].title, "Akzidenz Grotesk Poster");
  assert.equal(collection.pins[0].imageUrl, "https://i.pinimg.com/736x/aa/bb/cc/111.jpg");
  assert.equal(collection.pins[0].domain, "typewolf.com");
  assert.equal(collection.pins[1].imageUrl, "https://i.pinimg.com/736x/dd/ee/ff/222.jpg");
});
