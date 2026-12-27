import { describe, expect, it } from "vitest";
import { renderMeta, requestOrigin } from "./seo";

describe("renderMeta", () => {
  it("把年度與網址來源換成實際值", () => {
    const html =
      '<meta content="…{{YEAR}} 年度月曆…" /><meta content="{{ORIGIN}}/og-image.png" />';
    const out = renderMeta(html, { year: 2027, origin: "https://example.com" });
    expect(out).toContain("2027 年度月曆");
    expect(out).toContain("https://example.com/og-image.png");
    expect(out).not.toContain("{{");
  });

  it("依反向代理標頭取得對外網址", () => {
    const headers: Record<string, string> = {
      host: "internal:3000",
      "x-forwarded-host": "lampbook.example",
      "x-forwarded-proto": "https",
    };
    expect(requestOrigin({ get: k => headers[k] })).toBe("https://lampbook.example");
  });
});
