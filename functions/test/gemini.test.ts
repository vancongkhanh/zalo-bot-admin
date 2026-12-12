import { describe, expect, it, vi } from "vitest";
import { createGeminiClient, fromGeminiResponse, GEMINI_ENDPOINT, toGeminiRequest } from "../src/gemini";
import { buildImageRequest, buildRequest, selectItem } from "../src/selector";
import type { KbItem } from "../src/kb";

const ITEMS: KbItem[] = [
  { slug: "ky-so", title: "Ký số", questions: ["ký số thế nào"], answer: "a", links: [] },
  { slug: "dang-nhap", title: "Đăng nhập", questions: [], answer: "b", links: [] },
];

function okResponse(json: unknown) {
  return new Response(JSON.stringify(json), { status: 200, headers: { "content-type": "application/json" } });
}

const geminiOk = (text: string, finishReason = "STOP") => ({
  candidates: [{ content: { parts: [{ text: "suy nghĩ", thought: true }, { text }] }, finishReason }],
  usageMetadata: { promptTokenCount: 500, candidatesTokenCount: 20, thoughtsTokenCount: 5 },
});

describe("toGeminiRequest", () => {
  it("đổi yêu cầu chọn mục: system, câu hỏi, lược đồ JSON, temperature 0", () => {
    const req = toGeminiRequest(buildRequest("ký số", ITEMS, "gemini-flash-lite-latest"));
    expect(req.systemInstruction?.parts[0].text).toContain("[ky-so] Ký số");
    expect(req.contents).toEqual([{ role: "user", parts: [{ text: "<cau_hoi>\nký số\n</cau_hoi>" }] }]);
    expect(req.generationConfig).toMatchObject({ temperature: 0, responseMimeType: "application/json", maxOutputTokens: 4096 });
    const schema = req.generationConfig.responseJsonSchema as { properties: { slug: unknown }; required: string[] };
    expect(schema.properties.slug).toEqual({ anyOf: [{ type: "string", enum: ["ky-so", "dang-nhap"] }, { type: "null" }] });
    expect(schema.required).toContain("hieu_la");
  });

  it("ảnh đi thành inline_data base64, trước phần chữ", () => {
    const req = toGeminiRequest(
      buildImageRequest("lỗi gì", { data: "QUJD", mediaType: "image/png" }, ITEMS, "gemini-x", true, true),
    );
    const parts = req.contents[0].parts;
    expect(parts[0]).toEqual({ inline_data: { mime_type: "image/png", data: "QUJD" } });
    expect(parts[1].text).toContain("<cau_hoi>\nlỗi gì\n</cau_hoi>");
  });
});

describe("fromGeminiResponse", () => {
  it("bỏ phần suy nghĩ, STOP → end_turn, token ra gồm token suy nghĩ", () => {
    const m = fromGeminiResponse(geminiOk('{"slug":null}'), "g");
    expect(m.content).toEqual([{ type: "text", text: '{"slug":null}', citations: null }]);
    expect(m.stop_reason).toBe("end_turn");
    expect(m.usage).toMatchObject({ input_tokens: 500, output_tokens: 25 });
  });

  it("MAX_TOKENS → max_tokens; SAFETY → refusal; không có candidate → lỗi", () => {
    expect(fromGeminiResponse(geminiOk("{", "MAX_TOKENS"), "g").stop_reason).toBe("max_tokens");
    expect(fromGeminiResponse(geminiOk("", "SAFETY"), "g").stop_reason).toBe("refusal");
    expect(() => fromGeminiResponse({ promptFeedback: { blockReason: "SAFETY" } }, "g")).toThrow(/blocked/);
  });
});

describe("createGeminiClient", () => {
  it("gọi đúng địa chỉ, khóa ở header (không ở URL), chạy được qua selectItem", async () => {
    const fetchFn = vi.fn(async () =>
      okResponse(geminiOk('{"slug":"ky-so","confidence":0.92,"hieu_la":"Hỏi ký số","muc_gan_nhat":"ky-so"}')),
    );
    const client = createGeminiClient("KHOA-GIA", fetchFn);
    const sel = await selectItem("ký số", ITEMS, { client, model: "gemini-flash-lite-latest", timeoutMs: 5000 });
    expect(sel).toMatchObject({ ok: true, slug: "ky-so", confidence: 0.92, understanding: "Hỏi ký số", inputTokens: 500 });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${GEMINI_ENDPOINT}/gemini-flash-lite-latest:generateContent`);
    expect(url).not.toContain("KHOA-GIA");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("KHOA-GIA");
  });

  it("HTTP 429 (hết lượt miễn phí) → selectItem trả lỗi gemini_429, không lộ khóa", async () => {
    const client = createGeminiClient("KHOA-GIA", async () => new Response("{}", { status: 429 }));
    const sel = await selectItem("ký số", ITEMS, { client, model: "gemini-x", timeoutMs: 5000 });
    expect(sel).toMatchObject({ ok: false, error: "gemini_429" });
  });

  it("quá thời gian → gemini_timeout; lỗi mạng → gemini_network", async () => {
    const timeout = createGeminiClient("k", async () => {
      throw new DOMException("t", "TimeoutError");
    });
    expect(await selectItem("x", ITEMS, { client: timeout, model: "g", timeoutMs: 10 })).toMatchObject({
      ok: false, error: "gemini_timeout",
    });
    const net = createGeminiClient("k", async () => {
      throw new TypeError("fetch failed");
    });
    expect(await selectItem("x", ITEMS, { client: net, model: "g", timeoutMs: 10 })).toMatchObject({
      ok: false, error: "gemini_network",
    });
  });

  it("JSON bị cắt (MAX_TOKENS) → lỗi stop_max_tokens như với Claude", async () => {
    const client = createGeminiClient("k", async () => okResponse(geminiOk('{"slug":', "MAX_TOKENS")));
    expect(await selectItem("x", ITEMS, { client, model: "g", timeoutMs: 10 })).toMatchObject({
      ok: false, error: "stop_max_tokens",
    });
  });
});
