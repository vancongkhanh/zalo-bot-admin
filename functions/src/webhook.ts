/**
 * Luồng xử lý chính của zaloWebhook (spec giai đoạn 1, mục 6).
 *
 * Hàm `handleWebhook` không phụ thuộc trực tiếp vào Firebase: store, client Zalo,
 * logger và đồng hồ được truyền vào, để kiểm thử đơn vị được.
 */
import { AiProvider, BotConfig, QUOTA_WARNING_RATIO, dayKey, monthKey } from "./config";
import { matchByText, TextMatch } from "./textMatch";
import { buildAnswerText, clusterKey, KbItem, planImages, sampleText, unansweredId } from "./kb";
import { stripMention } from "./mention";
import { buildMenu, MENU_AI_MAX_WORDS, parseMenuPick, vagueKind, wordCount } from "./menu";
import { SECRET_HEADER, headerValue, safeEqual } from "./security";
import { FetchedImage, fetchImage } from "./imageFetch";
import { AiClient, selectItem, selectItemFromImage, Selection } from "./selector";
import type { ConversationRecord, HandoffReason, MenuReason, Store } from "./store";
import { MAX_TEXT_LENGTH, ZaloClient } from "./zaloClient";

export interface WebhookRequest {
  method: string;
  headers: Record<string, string | string[] | undefined>;
  body: unknown;
}

export interface WebhookResponse {
  status: number;
  body: string;
}

export interface Logger {
  info(message: string, data?: Record<string, unknown>): void;
  warn(message: string, data?: Record<string, unknown>): void;
  error(message: string, data?: Record<string, unknown>): void;
}

export interface WebhookDeps {
  webhookSecret: string;
  store: Store;
  /** Tạo client khi cần gửi tin (tránh đọc token nếu không gửi). */
  getZaloClient: () => ZaloClient;
  /** Tạo client Anthropic khi cần gọi AI (bước C). */
  getAiClient?: (provider: AiProvider) => AiClient;
  /** Bước F: tải ảnh người dùng gửi (mặc định: fetchImage thật). */
  fetchImage?: (url: string) => Promise<FetchedImage>;
  logger: Logger;
  now?: () => number;
}

export const TEXT_EVENT = "message.text.received";
/** Bước F: tin ảnh (`message_type: CHAT_PHOTO`, có `photo_url`, `caption`; đã kiểm chứng F0). */
export const IMAGE_EVENT = "message.image.received";
export const GROUP_CHAT = "GROUP";
export const REPLY_PREFIX = "Đã nhận: ";

export function guidanceText(botName: string): string {
  return `Vui lòng nhắn @${botName} kèm câu hỏi.`;
}

/** Cắt chuỗi còn tối đa `max` ký tự Unicode. */
export function truncateChars(s: string, max = MAX_TEXT_LENGTH): string {
  const chars = Array.from(s);
  return chars.length <= max ? s : chars.slice(0, max).join("");
}

export function buildReplyText(question: string, botName: string): string {
  if (!question) return guidanceText(botName);
  return truncateChars(REPLY_PREFIX + question);
}

// ---------- Đọc sự kiện ----------

interface ZaloUpdate {
  event_name?: unknown;
  message?: unknown;
}

const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Trường chứa thông tin cá nhân hoặc nội dung; bị che khi ghi thân thô. */
const REDACT_KEYS = new Set(["display_name", "text", "caption", "photo_url", "name"]);

/** Bản sao thân yêu cầu đã che nội dung, mã người dùng; giữ nguyên cấu trúc và kiểu. */
export function redactBody(value: unknown, parentKey = ""): unknown {
  if (Array.isArray(value)) return value.map((v) => redactBody(v, parentKey));
  if (isObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (REDACT_KEYS.has(k) && typeof v === "string") {
        out[k] = `[redacted ${Array.from(v).length} ký tự]`;
      } else if (parentKey === "from" && k === "id" && typeof v === "string") {
        out[k] = "[redacted]";
      } else if (parentKey === "chat" && k === "id" && typeof v === "string" && value.chat_type !== "GROUP") {
        // Chat riêng: chat.id chính là mã người dùng. Chỉ giữ mã nhóm.
        out[k] = "[redacted]";
      } else {
        out[k] = redactBody(v, k);
      }
    }
    return out;
  }
  return value;
}

// ---------- Luồng chính ----------

export async function handleWebhook(
  req: WebhookRequest,
  deps: WebhookDeps,
): Promise<WebhookResponse> {
  const now = deps.now ?? Date.now;
  const startedAt = now();
  const { store, logger } = deps;

  // 1. Chỉ nhận POST.
  if (req.method !== "POST") {
    return { status: 405, body: "Method Not Allowed" };
  }

  // 2. Xác thực. Sai/thiếu: 401, không xử lý, không ghi gì.
  if (!safeEqual(headerValue(req.headers, SECRET_HEADER), deps.webhookSecret)) {
    return { status: 401, body: "Unauthorized" };
  }

  // Từ đây luôn trả 200 (bước 10), kể cả khi có lỗi.
  const OK: WebhookResponse = { status: 200, body: "ok" };
  let messageId: string | null = null;
  let claimed = false;

  try {
    const { config, warnings } = await store.getConfig();
    for (const w of warnings) logger.warn("Cấu hình config/main", { warning: w });

    const body = req.body;
    if (config.logRawBody) {
      logger.info("Thân webhook (đã che)", { body: redactBody(body) });
    }

    // Chấp nhận cả hai dạng: { event_name, message } và { result: { ... } }.
    const wrapped = isObject(body) && isObject(body.result);
    const update = (wrapped ? (body as { result: unknown }).result : body) as ZaloUpdate;
    if (wrapped) logger.info("Thân webhook có bọc 'result'");

    if (!isObject(update) || !isObject(update.message)) {
      logger.warn("Thân webhook khác mẫu: thiếu 'message'", { body: redactBody(body) });
      return OK;
    }

    const msg = update.message as Record<string, unknown>;
    const chat = (isObject(msg.chat) ? msg.chat : {}) as Record<string, unknown>;
    const from = (isObject(msg.from) ? msg.from : {}) as Record<string, unknown>;
    const eventName = str(update.event_name);
    messageId = str(msg.message_id);
    const chatId = str(chat.id);
    const chatType = str(chat.chat_type);
    const fromId = str(from.id);
    const displayName = str(from.display_name);

    if (!messageId) {
      logger.warn("Thân webhook khác mẫu: thiếu message_id", { body: redactBody(body) });
      return OK;
    }

    const baseRecord = {
      chat_id: chatId,
      from_id: fromId,
      display_name: displayName,
    };
    const writeIgnored = (reason: string, question: string | null = null) =>
      store.writeConversation(messageId as string, {
        ...baseRecord,
        question,
        reply_text: null,
        outcome: "ignored",
        ignore_reason: reason,
        error: null,
        duration_ms: now() - startedAt,
      });

    // 3. Phân loại sự kiện: tin chữ và tin ảnh (bước F) trong nhóm. Không lưu nội dung các sự kiện khác.
    const isImage = eventName === IMAGE_EVENT;
    if (eventName !== TEXT_EVENT && !isImage) {
      await writeIgnored(`unsupported_event:${eventName ?? "unknown"}`);
      logger.info("Bỏ qua sự kiện không hỗ trợ", { event_name: eventName, message_id: messageId });
      return OK;
    }
    if (chatType !== GROUP_CHAT) {
      await writeIgnored(`not_group:${chatType ?? "unknown"}`);
      logger.info("Bỏ qua tin không phải nhóm", { chat_type: chatType, message_id: messageId });
      return OK;
    }

    // 4. Nhóm phải nằm trong danh sách cho phép. Không lưu conversations cho nhóm lạ.
    if (!chatId || !config.allowedChatIds.includes(chatId)) {
      const chatName = str(chat.name) ?? str(chat.title) ?? str(chat.display_name);
      logger.warn("Nhóm không được phép", { chat_id: chatId, chat_name: chatName, message_id: messageId });
      return OK;
    }

    // 5. Chống trùng.
    claimed = await store.claimEvent(messageId);
    if (!claimed) {
      logger.info("Sự kiện trùng, bỏ qua", { message_id: messageId, chat_id: chatId });
      return OK;
    }

    // 6. Cắt @tên bot (tin ảnh: trong chú thích). Ảnh không gọi tên bot: không tải ảnh, không gọi AI.
    const rawField = isImage ? msg.caption : msg.text;
    const rawText = typeof rawField === "string" ? rawField : "";
    const { text: question, hadMention } = stripMention(rawText, config.botMentionName);
    // Bước G2: link ảnh chỉ lưu khi tin gọi tên bot; không bao giờ ghi vào log.
    const rawPhotoUrl = isImage ? str(msg.photo_url) : null;
    const photoUrl = isImage && hadMention ? storablePhotoUrl(rawPhotoUrl) : null;
    if (isImage && hadMention && rawPhotoUrl && !photoUrl) {
      logger.warn("Tin ảnh khác mẫu: photo_url không hợp lệ", { message_id: messageId });
    }
    const ignoreDone = async (reason: string) => {
      if (isImage) {
        await store.writeConversation(messageId as string, {
          ...baseRecord,
          question,
          reply_text: null,
          outcome: "ignored",
          ignore_reason: reason,
          error: null,
          duration_ms: now() - startedAt,
          source: "image",
          ...(hadMention ? { photo_url: photoUrl } : {}),
        });
      } else {
        await writeIgnored(reason, question);
      }
      await store.setEventState(messageId as string, "done");
    };
    if (!hadMention) {
      await ignoreDone("no_mention");
      return OK;
    }

    if (!config.replyEnabled) {
      await ignoreDone("reply_disabled");
      return OK;
    }

    // Bước F: đọc ảnh cần bật cả ai_enabled và image_ai_enabled.
    if (isImage && !(config.aiEnabled && config.imageAiEnabled)) {
      await ignoreDone("image_ai_disabled");
      return OK;
    }

    // 7. Hạn mức tháng.
    const month = monthKey(new Date(now()));
    const sent = await store.getMonthlySent(month);
    if (sent >= config.monthlyMessageLimit) {
      logger.warn("Đã hết hạn mức tin gửi trong tháng", {
        month,
        messages_sent: sent,
        limit: config.monthlyMessageLimit,
      });
      await ignoreDone("quota");
      return OK;
    }

    const flow: AiFlowInput = { deps, config, messageId, chatId, chatType, question, month, sent, baseRecord, startedAt, now };

    // Danh sách hỗ trợ: chọn số, hoặc câu trống/chỉ chào/chung chung (không gọi AI). Không áp dụng cho ảnh.
    if (!isImage && config.menuEnabled && (await handleMenu(flow))) return OK;

    // 8. Bước F: ảnh (chú thích có thể trống). Bước C: chọn mục bằng AI (khi bật và có câu hỏi).
    if (isImage) {
      if (!rawPhotoUrl) logger.warn("Tin ảnh khác mẫu: thiếu photo_url", { message_id: messageId });
      const image = { url: rawPhotoUrl ?? "", storedUrl: photoUrl };
      await answerWithAi({ ...flow, image });
      return OK;
    }
    if (config.aiEnabled && question) {
      await answerWithAi(flow);
      return OK;
    }

    // 8. Trả lời như giai đoạn 1.
    const replyText = buildReplyText(question, config.botMentionName);
    const result = await deps.getZaloClient().sendMessage(chatId, replyText);

    let record: ConversationRecord;
    if (result.ok) {
      await store.recordSendSuccess(month);
      await maybeWarnQuota(store, logger, config, month, sent + 1);
      record = {
        ...baseRecord,
        question,
        reply_text: replyText,
        outcome: "replied",
        ignore_reason: null,
        error: null,
        duration_ms: now() - startedAt,
      };
    } else {
      await store.recordSendError(month);
      logger.error("Gửi tin thất bại", { message_id: messageId, chat_id: chatId, error: result.error });
      record = {
        ...baseRecord,
        question,
        reply_text: replyText,
        outcome: "error",
        ignore_reason: null,
        error: `${result.error.code}: ${result.error.description}`,
        duration_ms: now() - startedAt,
      };
    }

    // 9. Nhật ký, trạng thái, thời gian xử lý.
    await store.writeConversation(messageId, record);
    await store.setEventState(messageId, result.ok ? "done" : "failed");
    logger.info("Đã xử lý sự kiện", {
      message_id: messageId,
      chat_id: chatId,
      outcome: record.outcome,
      duration_ms: record.duration_ms,
    });
    return OK;
  } catch (err) {
    logger.error("Lỗi khi xử lý webhook", {
      message_id: messageId,
      error: err instanceof Error ? err.message : String(err),
    });
    if (claimed && messageId) {
      try {
        await store.setEventState(messageId, "failed");
      } catch {
        /* bỏ qua: đã ghi lỗi ở trên */
      }
    }
    return OK;
  }
}

// ---------- Bước C ----------

export const MAX_PHOTO_URL_CHARS = 2000;

/** Bước G2: chỉ lưu link https hợp lệ, tối đa 2000 ký tự; còn lại null. */
export function storablePhotoUrl(raw: string | null): string | null {
  if (!raw || raw.length > MAX_PHOTO_URL_CHARS) return null;
  try {
    return new URL(raw).protocol === "https:" ? raw : null;
  } catch {
    return null;
  }
}

interface AiFlowInput {
  deps: WebhookDeps;
  config: BotConfig;
  messageId: string;
  chatId: string;
  /** Trả lời người hỏi: lưu vào ask, giữ nguyên giá trị Zalo. */
  chatType: string | null;
  question: string;
  month: string;
  sent: number;
  baseRecord: Pick<ConversationRecord, "chat_id" | "from_id" | "display_name">;
  startedAt: number;
  now: () => number;
  /** Bước F: tin ảnh. `url` rỗng khi Zalo không gửi photo_url. */
  image?: { url: string; storedUrl: string | null };
  /** Người dùng chọn số trong danh sách hỗ trợ: mục đã biết, không gọi AI. */
  menuPick?: { n: number; item: KbItem };
}

interface ImageInfo {
  bytes: number | null;
  type: string | null;
  summary: string | null;
  /** Bước G. Không bao giờ ghi vào log hay gửi Zalo. */
  text: string | null;
  fetchMs: number | null;
}

interface Decision {
  item: KbItem | null;
  reason: HandoffReason | null;
  selection: Selection | null;
  imageInfo?: ImageInfo;
  /** AI đã được gọi mà lỗi (kể cả khi so khớp chữ trả lời thay). */
  aiFailed?: boolean;
  /** Trả lời bằng so khớp chữ, không qua AI. */
  textMatch?: TextMatch;
}

/**
 * Quyết định trả lời hay chuyển ca (mục 4.2 bước 4-8; bước F mục 3).
 * Dự phòng khi AI lỗi hoặc hết hạn mức (chỉ câu chữ): câu gần như trùng một cách hỏi của mục đã duyệt
 * thì trả lời bằng mục đó; không thì giữ nguyên quyết định chuyển ca.
 */
async function decide(input: AiFlowInput): Promise<Decision> {
  const { deps, config, question } = input;
  const d = await decideAi(input);
  if (input.image || !config.textMatchEnabled || (d.reason !== "ai_error" && d.reason !== "ai_quota")) return d;
  const items = await deps.store.getApprovedItems();
  const m = matchByText(question, items);
  const item = m ? items.find((i) => i.slug === m.slug) : undefined;
  if (!m || !item) return d;
  deps.logger.info("Trả lời bằng so khớp chữ", { message_id: input.messageId, slug: m.slug, score: m.score, after: d.reason });
  return { ...d, item, reason: null, textMatch: m };
}

async function decideAi(input: AiFlowInput): Promise<Decision> {
  const { deps, config, question, month } = input;
  const aiCalls = await deps.store.getMonthlyAiCalls(month);
  if (input.image) {
    const imageCalls = await deps.store.getMonthlyImageAiCalls(month);
    if (imageCalls >= config.monthlyImageAiLimit || aiCalls >= config.monthlyAiCallLimit) {
      deps.logger.warn("Đã hết hạn mức đọc ảnh trong tháng", {
        month,
        image_ai_calls: imageCalls,
        image_limit: config.monthlyImageAiLimit,
        ai_calls: aiCalls,
        ai_limit: config.monthlyAiCallLimit,
      });
      return { item: null, reason: "image_quota", selection: null };
    }
  } else if (aiCalls >= config.monthlyAiCallLimit) {
    deps.logger.warn("Đã hết hạn mức gọi AI trong tháng", { month, ai_calls: aiCalls, limit: config.monthlyAiCallLimit });
    return { item: null, reason: "ai_quota", selection: null };
  }
  const items = await deps.store.getApprovedItems();
  if (items.length === 0 || !deps.getAiClient) {
    if (!deps.getAiClient) deps.logger.error("Thiếu client AI");
    return { item: null, reason: items.length === 0 ? "no_match" : "ai_error", selection: null };
  }
  const provider = config.aiProvider;
  const aiOpts = {
    client: deps.getAiClient(provider),
    model: provider === "gemini" ? config.geminiModel : config.aiModel,
    timeoutMs: config.aiTimeoutMs,
    now: input.now,
  };

  let selection: Selection;
  let imageInfo: ImageInfo | undefined;
  if (input.image) {
    // Không ghi link ảnh vào log, chỉ mã lỗi.
    const fetched = input.image.url
      ? await (deps.fetchImage ?? ((u: string) => fetchImage(u)))(input.image.url)
      : ({ ok: false, error: "missing_photo_url", ms: 0 } as const);
    if (!fetched.ok) {
      await deps.store.recordImageFetchError(month);
      deps.logger.error("Lỗi tải ảnh người dùng", { message_id: input.messageId, error: fetched.error, fetch_ms: fetched.ms });
      return {
        item: null,
        reason: "image_fetch_error",
        selection: null,
        imageInfo: { bytes: null, type: null, summary: null, text: null, fetchMs: fetched.ms },
      };
    }
    const sel = await selectItemFromImage(question, { data: fetched.data, mediaType: fetched.mediaType }, items, {
      ...aiOpts,
      withSummary: config.imageSummaryEnabled,
      withText: config.imageTextEnabled,
    });
    selection = sel;
    imageInfo = { bytes: fetched.bytes, type: fetched.mediaType, summary: sel.summary, text: sel.imageText, fetchMs: fetched.ms };
  } else {
    selection = await selectItem(question, items, aiOpts);
  }
  await deps.store.recordAiCall(month, {
    ok: selection.ok,
    inputTokens: selection.inputTokens,
    outputTokens: selection.outputTokens,
    ...(input.image ? { image: true } : {}),
    provider,
  });
  if (!selection.ok) {
    deps.logger.error("Lỗi gọi AI", { message_id: input.messageId, provider, error: selection.error, ai_ms: selection.ms });
    return { item: null, reason: "ai_error", selection, imageInfo, aiFailed: true };
  }
  if (!selection.slug) return { item: null, reason: "no_match", selection, imageInfo };
  if (selection.confidence < config.confidenceThreshold) {
    return { item: null, reason: "low_confidence", selection, imageInfo };
  }
  const slug = selection.slug;
  return { item: items.find((i) => i.slug === slug) ?? null, reason: null, selection, imageInfo };
}

/** Bước F: bản ghi `unanswered` cho tin ảnh. Có chú thích: gộp như câu chữ; không có: mỗi tin một bản ghi. */
function unansweredKey(question: string, messageId: string, isImage: boolean): { id: string; key: string } {
  const key = clusterKey(question);
  if (isImage && !key) return { id: `img_${messageId}`, key: "" };
  return { id: unansweredId(key), key };
}

async function answerWithAi(input: AiFlowInput): Promise<void> {
  const { deps, config, messageId, chatId, question, month, sent, now } = input;
  const { store, logger } = deps;
  const isImage = !!input.image;
  const menuPick = input.menuPick;
  const { item, reason, selection, imageInfo, aiFailed, textMatch } = menuPick
    ? ({ item: menuPick.item, reason: null, selection: null } as Decision)
    : await decide(input);
  const okSel = selection?.ok ? selection : null;

  // AI không chọn được mục mà câu ngắn: coi là chung chung, gửi danh sách thay tin chuyển ca.
  if (
    !item &&
    !isImage &&
    config.menuEnabled &&
    (reason === "no_match" || reason === "low_confidence") &&
    wordCount(question) <= MENU_AI_MAX_WORDS
  ) {
    const shown = await showMenu(input, "ai_vague", {
      matched_slug: null,
      confidence: okSel ? okSel.confidence : null,
      ...(okSel ? { ai_understanding: okSel.understanding, nearest_slug: okSel.nearestSlug } : {}),
      reason,
      ai_ms: selection?.ms ?? null,
      ai_provider: selection ? config.aiProvider : null,
    });
    if (shown) return;
  }

  // Bước E: ảnh của mục (chỉ mục approved, AI không chọn ảnh).
  const images = item?.images ?? [];
  const plan = planImages(images, config.maxImagesPerAnswer, sent, config.monthlyMessageLimit);
  if (plan.quotaLimited) {
    logger.warn("Hạn mức tin không đủ cho ảnh, ảnh chuyển thành link", {
      message_id: messageId,
      slug: item?.slug,
      images: images.length,
      messages_sent: sent,
      limit: config.monthlyMessageLimit,
    });
  }

  let replyText: string;
  let imagesAsLinks = 0;
  if (item) {
    const built = buildAnswerText(item, undefined, plan.links);
    replyText = built.text;
    imagesAsLinks = plan.links.length - built.droppedImageLinks;
    if (built.droppedLinks > 0 || built.droppedImageLinks > 0) {
      logger.warn("Câu trả lời quá 2.000 ký tự, đã bỏ bớt link", {
        slug: item.slug,
        dropped_links: built.droppedLinks,
        dropped_image_links: built.droppedImageLinks,
      });
    }
  } else {
    replyText = reason === "image_quota" ? config.imageQuotaMessage : config.handoffMessage;
  }

  const zalo = deps.getZaloClient();
  const result = await zalo.sendMessage(chatId, replyText);
  if (result.ok) {
    await store.recordSendSuccess(month);
  } else {
    await store.recordSendError(month);
    logger.error("Gửi tin thất bại", { message_id: messageId, chat_id: chatId, error: result.error });
  }

  // Tin chữ lỗi thì không gửi ảnh. Ảnh lỗi: ghi lỗi, gửi tiếp ảnh sau (quyết định 8).
  let imagesSent = 0;
  let imageErrors = 0;
  if (result.ok) {
    for (const photo of plan.photos) {
      const r = await zalo.sendPhoto(chatId, photo.url, photo.caption);
      await store.recordPhotoSend(month, r.ok);
      if (r.ok) {
        imagesSent++;
      } else {
        imageErrors++;
        logger.error("Gửi ảnh thất bại", {
          message_id: messageId,
          chat_id: chatId,
          slug: item?.slug,
          image_index: photo.index,
          error: r.error,
        });
      }
    }
  }
  await maybeWarnQuota(store, logger, config, month, sent + 1 + imagesSent + imageErrors);

  const outcome = item ? "answered" : "handoff";
  await store.recordDailyStat(dayKey(new Date(now())), {
    outcome,
    aiError: reason === "ai_error" || !!aiFailed,
    slug: item && result.ok ? item.slug : null,
    ...(imagesSent > 0 ? { photosSent: imagesSent } : {}),
    ...(isImage ? { image: true } : {}),
    ...(textMatch ? { textMatch: true } : {}),
    ...(menuPick ? { menuPick: true } : {}),
  });
  if (item && result.ok) await store.recordHit(item.slug);
  if (!item && reason) {
    const { id, key } = unansweredKey(question, messageId, isImage);
    const summary = imageInfo?.summary ?? null;
    await store.recordUnanswered({
      id,
      clusterKey: key,
      sample: isImage ? sampleText(`[Ảnh] ${question || summary || "(không có chú thích)"}`) : sampleText(question),
      reason,
      bestGuessSlug: okSel?.slug ?? null,
      bestGuessConfidence: okSel?.slug ? okSel.confidence : null,
      ...(isImage ? { source: "image" as const, imageSummary: summary } : {}),
      // chat_id đích về sau chỉ lấy từ đây (R1): đúng nhóm của chính tin này.
      ask: {
        messageId,
        chatId,
        chatType: input.chatType,
        fromId: input.baseRecord.from_id,
        displayName: input.baseRecord.display_name,
        question,
      },
    });
  }

  const record: ConversationRecord = {
    ...input.baseRecord,
    question,
    reply_text: replyText,
    outcome,
    ignore_reason: null,
    error: result.ok ? null : `${result.error.code}: ${result.error.description}`,
    duration_ms: now() - input.startedAt,
    matched_slug: item?.slug ?? null,
    confidence: okSel ? okSel.confidence : null,
    ...(okSel ? { ai_understanding: okSel.understanding, nearest_slug: okSel.nearestSlug } : {}),
    reason,
    ai_ms: selection?.ms ?? null,
    ai_provider: selection ? config.aiProvider : null,
    ...(textMatch ? { match_source: "text" as const, text_match_score: textMatch.score } : {}),
    ...(menuPick ? { match_source: "menu" as const, menu_pick: menuPick.n } : {}),
    send_ok: result.ok,
    ...(images.length > 0
      ? { images_sent: imagesSent, image_errors: imageErrors, images_as_links: imagesAsLinks }
      : {}),
    ...(isImage
      ? {
          source: "image" as const,
          image_bytes: imageInfo?.bytes ?? null,
          image_type: imageInfo?.type ?? null,
          image_summary: imageInfo?.summary ?? null,
          image_text: imageInfo?.text ?? null,
          fetch_ms: imageInfo?.fetchMs ?? null,
          photo_url: input.image?.storedUrl ?? null,
        }
      : {}),
  };
  await store.writeConversation(messageId, record);
  await store.setEventState(messageId, result.ok ? "done" : "failed");
  logger.info("Đã xử lý sự kiện", {
    message_id: messageId,
    chat_id: chatId,
    outcome,
    reason,
    matched_slug: record.matched_slug,
    confidence: record.confidence,
    ai_ms: record.ai_ms,
    images_sent: record.images_sent,
    image_errors: record.image_errors,
    images_as_links: record.images_as_links,
    ...(isImage ? { source: "image", image_bytes: record.image_bytes, fetch_ms: record.fetch_ms } : {}),
    duration_ms: record.duration_ms,
  });
}

// ---------- Danh sách hỗ trợ ----------

/**
 * Tin có số ("@bot 3"): trả lời mục số 3 của danh sách gần nhất trong nhóm nếu còn hạn; hết hạn hoặc số sai
 * thì gửi lại danh sách. Câu trống/chỉ chào/chung chung: gửi danh sách.
 * Trả false khi không xử lý (câu thường, hoặc kho chưa có mục nào để liệt kê) để đi luồng cũ.
 */
async function handleMenu(input: AiFlowInput): Promise<boolean> {
  const { deps, chatId, question, now } = input;
  const pick = parseMenuPick(question);
  if (pick !== null) {
    const session = await deps.store.getMenuSession(chatId);
    const valid = !!session && session.expireAtMs > now();
    const slug = valid ? session!.slugs[pick - 1] : undefined;
    const item = slug ? (await deps.store.getApprovedItems()).find((i) => i.slug === slug) : undefined;
    if (item) {
      await answerWithAi({ ...input, menuPick: { n: pick, item } });
      return true;
    }
    return showMenu(input, valid ? "pick_invalid" : "pick_expired", { menu_pick: pick });
  }
  const kind = vagueKind(question);
  return kind ? showMenu(input, kind) : false;
}

/** Gửi danh sách hỗ trợ, lưu cho nhóm, ghi nhật ký. Trả false (không gửi gì) khi kho chưa có mục để liệt kê. */
async function showMenu(
  input: AiFlowInput,
  menuReason: MenuReason,
  extra: Partial<ConversationRecord> = {},
): Promise<boolean> {
  const { deps, config, messageId, chatId, question, month, sent, now } = input;
  const { store, logger } = deps;
  const menu = buildMenu(await store.getApprovedItems(), config.menuSlugs, config.menuIntro, config.botMentionName);
  if (menu.slugs.length === 0) {
    logger.warn("Không có mục đã duyệt để gửi danh sách hỗ trợ", { message_id: messageId, menu_reason: menuReason });
    return false;
  }
  if (menu.dropped > 0) {
    logger.warn("Danh sách hỗ trợ quá dài, đã bỏ bớt mục cũ nhất", { dropped: menu.dropped });
  }
  // Danh sách dài: gửi lần lượt từng tin; một tin lỗi thì dừng, không lưu danh sách.
  const zalo = deps.getZaloClient();
  let result: Awaited<ReturnType<ZaloClient["sendMessage"]>> = { ok: true, result: null };
  let sentCount = 0;
  for (const text of menu.texts) {
    result = await zalo.sendMessage(chatId, text);
    if (!result.ok) break;
    await store.recordSendSuccess(month);
    sentCount++;
  }
  if (result.ok) {
    await store.saveMenuSession(chatId, menu.slugs, now() + config.menuTtlMinutes * 60_000);
    await store.recordMenuShown(dayKey(new Date(now())));
  } else {
    await store.recordSendError(month);
    logger.error("Gửi tin thất bại", { message_id: messageId, chat_id: chatId, error: result.error });
  }
  if (sentCount > 0) await maybeWarnQuota(store, logger, config, month, sent + sentCount);
  const record: ConversationRecord = {
    ...input.baseRecord,
    question,
    reply_text: menu.texts.join("\n\n"),
    outcome: "menu",
    ignore_reason: null,
    error: result.ok ? null : `${result.error.code}: ${result.error.description}`,
    duration_ms: now() - input.startedAt,
    ...extra,
    menu_reason: menuReason,
    menu_size: menu.slugs.length,
    menu_messages: menu.texts.length,
    send_ok: result.ok,
  };
  await store.writeConversation(messageId, record);
  await store.setEventState(messageId, result.ok ? "done" : "failed");
  logger.info("Đã gửi danh sách hỗ trợ", {
    message_id: messageId,
    chat_id: chatId,
    menu_reason: menuReason,
    menu_size: record.menu_size,
    send_ok: result.ok,
    duration_ms: record.duration_ms,
  });
  return true;
}

async function maybeWarnQuota(
  store: Store,
  logger: Logger,
  config: BotConfig,
  month: string,
  sentAfter: number,
): Promise<void> {
  const threshold = config.monthlyMessageLimit * QUOTA_WARNING_RATIO;
  if (config.monthlyMessageLimit > 0 && sentAfter >= threshold) {
    if (await store.markQuotaWarning(month)) {
      logger.warn("Đã dùng 80% hạn mức tin gửi trong tháng", {
        month,
        messages_sent: sentAfter,
        limit: config.monthlyMessageLimit,
      });
    }
  }
}
