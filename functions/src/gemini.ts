/**
 * Gọi Google Gemini API (gói miễn phí của Google AI Studio) thay cho Claude.
 *
 * Client này có cùng hình dạng `messages.create(...)` như client Anthropic mà `selector.ts`,
 * `suggest.ts` và `eval-run` đang dùng: nhận đúng yêu cầu kiểu Anthropic, đổi sang yêu cầu Gemini
 * (REST `generateContent`, không thêm thư viện), rồi đổi kết quả về dạng Anthropic. Nhờ vậy phần
 * dựng prompt, lược đồ JSON và kiểm tra đầu ra dùng chung cho cả hai nhà cung cấp.
 *
 * Lỗi được ném ra với `name` dạng `gemini_<mã HTTP>` hoặc `gemini_timeout`, không chứa khóa
 * hay nội dung câu hỏi (selector ghi `name` vào log).
 */
import type Anthropic from "@anthropic-ai/sdk";
import type { AiClient } from "./selector";

export const GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

/** Model mặc định: bí danh luôn trỏ tới bản Flash-Lite mới nhất (gói miễn phí có hạn mức theo ngày). */
export const DEFAULT_GEMINI_MODEL = "gemini-flash-lite-latest";

export interface GeminiPart {
  text?: string;
  inline_data?: { mime_type: string; data: string };
}

export interface GeminiRequest {
  systemInstruction?: { parts: GeminiPart[] };
  contents: { role: "user"; parts: GeminiPart[] }[];
  generationConfig: {
    temperature: number;
    maxOutputTokens: number;
    responseMimeType?: "application/json";
    responseJsonSchema?: unknown;
  };
}

interface GeminiResponse {
  candidates?: {
    content?: { parts?: { text?: string; thought?: boolean }[] };
    finishReason?: string;
  }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
  };
}

export class GeminiError extends Error {
  constructor(code: string) {
    super(code);
    this.name = `gemini_${code}`;
  }
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Model có thể "suy nghĩ" trước khi trả lời và phần đó tính vào maxOutputTokens;
 * cho thêm chỗ để JSON không bị cắt giữa chừng.
 */
const OUTPUT_TOKEN_FACTOR = 4;

function systemText(system: Anthropic.MessageCreateParamsNonStreaming["system"]): string {
  if (!system) return "";
  if (typeof system === "string") return system;
  return system.map((b) => b.text).join("\n\n");
}

function toParts(content: Anthropic.MessageParam["content"]): GeminiPart[] {
  if (typeof content === "string") return [{ text: content }];
  const parts: GeminiPart[] = [];
  for (const b of content) {
    if (b.type === "text") parts.push({ text: b.text });
    else if (b.type === "image" && b.source.type === "base64") {
      parts.push({ inline_data: { mime_type: b.source.media_type, data: b.source.data } });
    } else {
      throw new GeminiError("unsupported_block");
    }
  }
  return parts;
}

/** Đổi yêu cầu kiểu Anthropic sang yêu cầu Gemini (hàm thuần, có kiểm thử). */
export function toGeminiRequest(body: Anthropic.MessageCreateParamsNonStreaming): GeminiRequest {
  const sys = systemText(body.system);
  const format = (body as { output_config?: { format?: { type?: string; schema?: unknown } } }).output_config?.format;
  return {
    ...(sys ? { systemInstruction: { parts: [{ text: sys }] } } : {}),
    contents: body.messages.map((m) => {
      if (m.role !== "user") throw new GeminiError("unsupported_role");
      return { role: "user" as const, parts: toParts(m.content) };
    }),
    generationConfig: {
      // Phân loại: cần ổn định, không cần sáng tạo.
      temperature: 0,
      maxOutputTokens: body.max_tokens * OUTPUT_TOKEN_FACTOR,
      ...(format?.type === "json_schema"
        ? { responseMimeType: "application/json" as const, responseJsonSchema: format.schema }
        : {}),
    },
  };
}

/** Đổi kết quả Gemini về dạng `Anthropic.Message` mà selector đọc (chỉ các trường cần dùng). */
export function fromGeminiResponse(res: GeminiResponse, model: string): Anthropic.Message {
  const cand = res.candidates?.[0];
  if (!cand) throw new GeminiError(res.promptFeedback?.blockReason ? "blocked" : "empty");
  const text = (cand.content?.parts ?? [])
    .filter((p) => !p.thought && typeof p.text === "string")
    .map((p) => p.text)
    .join("");
  const reason = cand.finishReason ?? "STOP";
  const stop = reason === "STOP" ? "end_turn" : reason === "MAX_TOKENS" ? "max_tokens" : "refusal";
  const usage = res.usageMetadata ?? {};
  return {
    id: "gemini",
    type: "message",
    role: "assistant",
    model,
    content: [{ type: "text", text, citations: null }],
    stop_reason: stop,
    stop_sequence: null,
    usage: {
      input_tokens: usage.promptTokenCount ?? 0,
      // Token "suy nghĩ" Google cũng tính là token ra.
      output_tokens: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0),
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
    },
  } as unknown as Anthropic.Message;
}

/** Client Gemini có cùng giao diện `messages.create` với client Anthropic. */
export function createGeminiClient(apiKey: string, fetchFn: Fetch = fetch): AiClient {
  return {
    messages: {
      async create(body, options) {
        const url = `${GEMINI_ENDPOINT}/${encodeURIComponent(body.model)}:generateContent`;
        let res: Response;
        try {
          res = await fetchFn(url, {
            method: "POST",
            // Khóa đặt trong header, không nằm trong URL (không lọt vào log).
            headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
            body: JSON.stringify(toGeminiRequest(body)),
            ...(options?.timeout ? { signal: AbortSignal.timeout(options.timeout) } : {}),
          });
        } catch (err) {
          const name = err instanceof Error ? err.name : "";
          throw new GeminiError(name === "TimeoutError" || name === "AbortError" ? "timeout" : "network");
        }
        if (!res.ok) {
          // 429: hết lượt miễn phí trong phút/ngày; 400: model hoặc lược đồ sai; 403: khóa sai.
          throw new GeminiError(String(res.status));
        }
        let data: GeminiResponse;
        try {
          data = (await res.json()) as GeminiResponse;
        } catch {
          throw new GeminiError("invalid_response");
        }
        return fromGeminiResponse(data, body.model);
      },
    },
  };
}
