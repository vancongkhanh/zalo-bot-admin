/**
 * Lớp lưu trữ Firestore (spec giai đoạn 1, mục 4 và 5).
 *
 * - `config/main`: cấu hình, bạn tự điền.
 * - `processed_events/{message_id}`: chống trùng; `expire_at` (7 ngày) có chính sách TTL.
 * - `conversations/{message_id}`: nhật ký hội thoại; không lưu token hay header.
 * - `usage/{YYYY-MM}`: `messages_sent`, `send_errors` (FieldValue.increment).
 * - `menu_sessions/{băm chat_id}`: danh sách hỗ trợ gửi gần nhất của nhóm; `expire_at` có chính sách TTL.
 */
import { createHash } from "node:crypto";
import { FieldValue, Firestore, Timestamp } from "firebase-admin/firestore";
import { BotConfig, parseConfig } from "./config";
import { KbItem, MAX_SAMPLES, toKbItem } from "./kb";

export type EventState = "processing" | "done" | "failed";
/** replied: trả lời kiểu giai đoạn 1; answered/handoff: bước C; menu: gửi danh sách hỗ trợ. */
export type Outcome = "replied" | "ignored" | "error" | "answered" | "handoff" | "menu";
/**
 * Vì sao gửi danh sách hỗ trợ: câu trống/chỉ chào/chung chung (luật), AI không chọn được mục với câu ngắn,
 * chọn số khi danh sách đã hết hạn (hoặc chưa có), chọn số không có trong danh sách.
 */
export type MenuReason = "empty" | "greeting" | "generic" | "ai_vague" | "pick_expired" | "pick_invalid";
export type HandoffReason =
  | "no_match"
  | "low_confidence"
  | "ai_error"
  | "ai_quota"
  // Bước F
  | "image_quota"
  | "image_fetch_error";

export interface ConversationRecord {
  chat_id: string | null;
  from_id: string | null;
  display_name: string | null;
  /** Nội dung sau khi cắt @; null với sự kiện bị bỏ qua trước khi đọc nội dung. */
  question: string | null;
  reply_text: string | null;
  outcome: Outcome;
  ignore_reason: string | null;
  /** Mô tả lỗi gửi tin (đã che token); null nếu không lỗi. */
  error: string | null;
  duration_ms: number;
  // Bước C (chỉ có khi đi qua luồng AI)
  matched_slug?: string | null;
  confidence?: number | null;
  reason?: HandoffReason | null;
  /** AI tóm tắt người dùng muốn gì (thông tin cá nhân bọc ⟦…⟧). Chỉ có khi AI trả lời hợp lệ. */
  ai_understanding?: string | null;
  /** Mục gần nhất AI thấy, kể cả khi chuyển ca. Chỉ để quản trị xem. */
  nearest_slug?: string | null;
  ai_ms?: number | null;
  /** Nhà cung cấp AI của lượt gọi (`anthropic`/`gemini`). */
  ai_provider?: string | null;
  /** "text": trả lời bằng so khớp chữ vì AI lỗi hoặc hết hạn mức; kèm điểm 0-1. "menu": người dùng chọn số trong danh sách. */
  match_source?: "text" | "menu";
  text_match_score?: number;
  /** Kết quả gửi khi outcome là answered/handoff mà gửi lỗi. */
  send_ok?: boolean;
  // Bước E (chỉ có khi mục trả lời có ảnh)
  images_sent?: number;
  image_errors?: number;
  images_as_links?: number;
  // Bước F (chỉ có ở tin ảnh). Không bao giờ lưu photo_url hay dữ liệu ảnh.
  source?: "image";
  image_bytes?: number | null;
  image_type?: string | null;
  image_summary?: string | null;
  fetch_ms?: number | null;
  /** Bước G: chữ đọc được trên ảnh; thông tin cá nhân bọc ⟦…⟧, trang quản trị ẩn mặc định. */
  image_text?: string | null;
  /** Bước G2: link ảnh của Zalo (chỉ tin ảnh có gọi tên bot), để quản trị xem lại. Không bao giờ ghi log. */
  photo_url?: string | null;
  // Danh sách hỗ trợ
  /** Chỉ có khi outcome là "menu". */
  menu_reason?: MenuReason;
  /** Số mục trong danh sách đã gửi. */
  menu_size?: number;
  /** Số tin của danh sách (danh sách dài chia nhiều tin ≤ 2.000 ký tự). */
  menu_messages?: number;
  /** Số người dùng chọn (khi trả lời theo danh sách, hoặc khi số đó hết hạn/không hợp lệ). */
  menu_pick?: number;
}

export interface AiCallRecord {
  ok: boolean;
  inputTokens: number;
  outputTokens: number;
  /** Bước F: lượt đọc ảnh, tăng thêm các bộ đếm `image_*`. */
  image?: boolean;
  /** "gemini": tăng thêm các bộ đếm `gemini_*` (gói miễn phí, trang quản trị không tính tiền phần này). */
  provider?: "anthropic" | "gemini";
}

export interface DailyStat {
  outcome: "answered" | "handoff";
  aiError: boolean;
  slug: string | null;
  /** Bước E: số ảnh gửi thành công. */
  photosSent?: number;
  /** Bước F: câu hỏi bằng ảnh. */
  image?: boolean;
  /** Trả lời bằng so khớp chữ (AI lỗi hoặc hết hạn mức). */
  textMatch?: boolean;
  /** Trả lời vì người dùng chọn số trong danh sách hỗ trợ. */
  menuPick?: boolean;
}

/** Danh sách hỗ trợ gửi gần nhất của một nhóm. */
export interface MenuSession {
  slugs: string[];
  expireAtMs: number;
}

export interface UnansweredInput {
  id: string;
  clusterKey: string;
  sample: string;
  reason: HandoffReason;
  bestGuessSlug: string | null;
  bestGuessConfidence: number | null;
  /** Bước F: câu hỏi bằng ảnh, kèm mô tả ngắn (chỉ quản trị đọc). */
  source?: "image";
  imageSummary?: string | null;
  /** Trả lời người hỏi, bước 2: lượt hỏi này, ghi vào `unanswered/{id}/asks/{messageId}`. */
  ask?: AskInput;
}

/** Một lượt hỏi (spec trả lời người hỏi, mục 4.1). Tên trường theo `conversations`. */
export interface AskInput {
  /** Cũng là mã tài liệu ask: Zalo gửi lại cùng tin thì không tạo ask thứ hai. */
  messageId: string;
  chatId: string;
  /** Giữ nguyên giá trị Zalo trả về. */
  chatType: string | null;
  fromId: string | null;
  displayName: string | null;
  /** Câu hỏi đã bỏ @bot; store cắt còn MAX_ASK_QUESTION_CHARS. */
  question: string;
}

export type AskReplyStatus = "pending" | "sent" | "failed" | "skipped";

export interface Store {
  getConfig(): Promise<{ config: BotConfig; warnings: string[] }>;
  /** Tạo `processed_events/{messageId}` (state=processing). Trả false nếu đã tồn tại. */
  claimEvent(messageId: string): Promise<boolean>;
  setEventState(messageId: string, state: Exclude<EventState, "processing">): Promise<void>;
  /** `usage/{month}.messages_sent` (0 nếu chưa có). */
  getMonthlySent(month: string): Promise<number>;
  /** Tăng `messages_sent` thêm 1 (FieldValue.increment). */
  recordSendSuccess(month: string): Promise<void>;
  recordSendError(month: string): Promise<void>;
  /** Bước E: mỗi lần gọi sendPhoto tăng `messages_sent`, kể cả lỗi; thêm `photos_sent` hoặc `photo_errors`. */
  recordPhotoSend(month: string, ok: boolean): Promise<void>;
  /** Đánh dấu đã cảnh báo 80% trong tháng; trả true nếu đây là lần đầu. */
  markQuotaWarning(month: string): Promise<boolean>;
  /** Ghi `conversations/{messageId}`; store tự thêm `created_at`. */
  writeConversation(messageId: string, record: ConversationRecord): Promise<void>;

  // Bước C
  /** Các mục `approved` (cache 60 giây trong bộ nhớ hàm). */
  getApprovedItems(): Promise<KbItem[]>;
  /** `usage/{month}.ai_calls` (0 nếu chưa có). */
  getMonthlyAiCalls(month: string): Promise<number>;
  recordAiCall(month: string, call: AiCallRecord): Promise<void>;
  /** Bước F: `usage/{month}.image_ai_calls` (0 nếu chưa có). */
  getMonthlyImageAiCalls(month: string): Promise<number>;
  /** Bước F: tăng `image_fetch_errors`. */
  recordImageFetchError(month: string): Promise<void>;
  /** `stats_daily/{day}`: questions, answered/handoff, ai_errors, item_hits.{slug}. */
  recordDailyStat(day: string, stat: DailyStat): Promise<void>;
  /** Tăng `hit_count`, cập nhật `last_hit_at` của mục. */
  recordHit(slug: string): Promise<void>;
  /**
   * Ghi hoặc gộp vào `unanswered/{id}` (count tăng nguyên tử). Có `ask` thì cùng transaction
   * tạo `asks/{messageId}` (pending) và tăng `pending_ask_count`; ask đã có thì không tạo lại.
   */
  recordUnanswered(input: UnansweredInput): Promise<void>;

  // Danh sách hỗ trợ
  /** Lưu danh sách vừa gửi vào nhóm (ghi đè danh sách cũ). */
  saveMenuSession(chatId: string, slugs: string[], expireAtMs: number): Promise<void>;
  /** Danh sách gần nhất của nhóm, kể cả đã hết hạn (TTL xóa trễ); null nếu chưa có. */
  getMenuSession(chatId: string): Promise<MenuSession | null>;
  /** `stats_daily/{day}.menu_shown` tăng 1. */
  recordMenuShown(day: string): Promise<void>;
}

export const COLLECTIONS = {
  config: "config",
  events: "processed_events",
  conversations: "conversations",
  usage: "usage",
  kb: "kb_items",
  statsDaily: "stats_daily",
  unanswered: "unanswered",
  /** Subcollection của `unanswered/{id}`. */
  asks: "asks",
  menuSessions: "menu_sessions",
} as const;

/** Mã tài liệu `menu_sessions`: băm chat_id (32 ký tự hex), tránh ký tự lạ trong mã nhóm. */
export function menuSessionId(chatId: string): string {
  return createHash("sha256").update(chatId, "utf8").digest("hex").slice(0, 32);
}

export const MAX_ASK_QUESTION_CHARS = 500;

export const KB_CACHE_MS = 60 * 1000;
export const CONVERSATION_TTL_MS = 90 * 24 * 60 * 60 * 1000;

export const CONFIG_DOC = "main";
export const EVENT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Mã gRPC ALREADY_EXISTS mà Firestore trả khi `create()` gặp tài liệu đã có. */
const GRPC_ALREADY_EXISTS = 6;

function isAlreadyExists(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown };
  return (
    e?.code === GRPC_ALREADY_EXISTS ||
    e?.code === "already-exists" ||
    e?.code === "ALREADY_EXISTS" ||
    (typeof e?.message === "string" && e.message.includes("ALREADY_EXISTS"))
  );
}

export class FirestoreStore implements Store {
  private kbCache: { at: number; items: KbItem[] } | null = null;

  constructor(
    private readonly db: Firestore,
    private readonly now: () => number = Date.now,
  ) {}

  async getConfig() {
    const snap = await this.db.collection(COLLECTIONS.config).doc(CONFIG_DOC).get();
    return parseConfig(snap.exists ? (snap.data() as Record<string, unknown>) : undefined);
  }

  async claimEvent(messageId: string): Promise<boolean> {
    try {
      await this.db
        .collection(COLLECTIONS.events)
        .doc(messageId)
        .create({
          received_at: FieldValue.serverTimestamp(),
          state: "processing",
          expire_at: Timestamp.fromMillis(this.now() + EVENT_TTL_MS),
        });
      return true;
    } catch (err) {
      if (isAlreadyExists(err)) return false;
      throw err;
    }
  }

  async setEventState(messageId: string, state: "done" | "failed"): Promise<void> {
    await this.db.collection(COLLECTIONS.events).doc(messageId).update({
      state,
      updated_at: FieldValue.serverTimestamp(),
    });
  }

  async getMonthlySent(month: string): Promise<number> {
    const snap = await this.db.collection(COLLECTIONS.usage).doc(month).get();
    const v = snap.exists ? snap.get("messages_sent") : 0;
    return typeof v === "number" ? v : 0;
  }

  async recordSendSuccess(month: string): Promise<void> {
    await this.db.collection(COLLECTIONS.usage).doc(month).set(
      { messages_sent: FieldValue.increment(1), updated_at: FieldValue.serverTimestamp() },
      { merge: true },
    );
  }

  /** Quyết định 3 (bước C): `messages_sent` đếm cả lần gửi lỗi. */
  async recordSendError(month: string): Promise<void> {
    await this.db.collection(COLLECTIONS.usage).doc(month).set(
      {
        messages_sent: FieldValue.increment(1),
        send_errors: FieldValue.increment(1),
        updated_at: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  }

  async recordPhotoSend(month: string, ok: boolean): Promise<void> {
    await this.db.collection(COLLECTIONS.usage).doc(month).set(
      {
        messages_sent: FieldValue.increment(1),
        [ok ? "photos_sent" : "photo_errors"]: FieldValue.increment(1),
        updated_at: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  }

  async markQuotaWarning(month: string): Promise<boolean> {
    const ref = this.db.collection(COLLECTIONS.usage).doc(month);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists && snap.get("quota_warning_sent") === true) return false;
      tx.set(
        ref,
        { quota_warning_sent: true, quota_warning_at: FieldValue.serverTimestamp() },
        { merge: true },
      );
      return true;
    });
  }

  async writeConversation(messageId: string, record: ConversationRecord): Promise<void> {
    await this.db
      .collection(COLLECTIONS.conversations)
      .doc(messageId)
      .set({
        ...record,
        created_at: FieldValue.serverTimestamp(),
        expire_at: Timestamp.fromMillis(this.now() + CONVERSATION_TTL_MS),
      });
  }

  async getApprovedItems(): Promise<KbItem[]> {
    const t = this.now();
    if (this.kbCache && t - this.kbCache.at < KB_CACHE_MS) return this.kbCache.items;
    const snap = await this.db.collection(COLLECTIONS.kb).where("status", "==", "approved").get();
    const items = snap.docs
      .map((d) => toKbItem(d.id, d.data() as Record<string, unknown>))
      .filter((x): x is KbItem => x !== null)
      .sort((a, b) => a.slug.localeCompare(b.slug)); // thứ tự cố định để cache lời gọi AI
    this.kbCache = { at: t, items };
    return items;
  }

  async getMonthlyAiCalls(month: string): Promise<number> {
    const snap = await this.db.collection(COLLECTIONS.usage).doc(month).get();
    const v = snap.exists ? snap.get("ai_calls") : 0;
    return typeof v === "number" ? v : 0;
  }

  async recordAiCall(month: string, call: AiCallRecord): Promise<void> {
    const data: Record<string, unknown> = {
      ai_calls: FieldValue.increment(1),
      ai_errors: FieldValue.increment(call.ok ? 0 : 1),
      ai_input_tokens: FieldValue.increment(call.inputTokens),
      ai_output_tokens: FieldValue.increment(call.outputTokens),
      updated_at: FieldValue.serverTimestamp(),
    };
    if (call.image) {
      data.image_ai_calls = FieldValue.increment(1);
      data.image_ai_errors = FieldValue.increment(call.ok ? 0 : 1);
      data.image_input_tokens = FieldValue.increment(call.inputTokens);
      data.image_output_tokens = FieldValue.increment(call.outputTokens);
    }
    if (call.provider === "gemini") {
      data.gemini_calls = FieldValue.increment(1);
      data.gemini_errors = FieldValue.increment(call.ok ? 0 : 1);
      data.gemini_input_tokens = FieldValue.increment(call.inputTokens);
      data.gemini_output_tokens = FieldValue.increment(call.outputTokens);
    }
    await this.db.collection(COLLECTIONS.usage).doc(month).set(data, { merge: true });
  }

  async getMonthlyImageAiCalls(month: string): Promise<number> {
    const snap = await this.db.collection(COLLECTIONS.usage).doc(month).get();
    const v = snap.exists ? snap.get("image_ai_calls") : 0;
    return typeof v === "number" ? v : 0;
  }

  async recordImageFetchError(month: string): Promise<void> {
    await this.db.collection(COLLECTIONS.usage).doc(month).set(
      { image_fetch_errors: FieldValue.increment(1), updated_at: FieldValue.serverTimestamp() },
      { merge: true },
    );
  }

  async recordDailyStat(day: string, stat: DailyStat): Promise<void> {
    const data: Record<string, unknown> = {
      questions: FieldValue.increment(1),
      [stat.outcome]: FieldValue.increment(1),
      updated_at: FieldValue.serverTimestamp(),
    };
    if (stat.aiError) data.ai_errors = FieldValue.increment(1);
    if (stat.photosSent) data.photos_sent = FieldValue.increment(stat.photosSent);
    if (stat.image) data.image_questions = FieldValue.increment(1);
    if (stat.textMatch) data.text_matched = FieldValue.increment(1);
    if (stat.menuPick) data.menu_picked = FieldValue.increment(1);
    if (stat.slug) data.item_hits = { [stat.slug]: FieldValue.increment(1) };
    await this.db.collection(COLLECTIONS.statsDaily).doc(day).set(data, { merge: true });
  }

  async recordHit(slug: string): Promise<void> {
    await this.db.collection(COLLECTIONS.kb).doc(slug).update({
      hit_count: FieldValue.increment(1),
      last_hit_at: FieldValue.serverTimestamp(),
    });
  }

  async recordUnanswered(input: UnansweredInput): Promise<void> {
    const ref = this.db.collection(COLLECTIONS.unanswered).doc(input.id);
    const ask = input.ask;
    const askRef = ask ? ref.collection(COLLECTIONS.asks).doc(ask.messageId) : null;
    await this.db.runTransaction(async (tx) => {
      // Mọi lần đọc phải trước mọi lần ghi trong transaction.
      const snap = await tx.get(ref);
      const askSnap = askRef ? await tx.get(askRef) : null;
      const addAsk = !!(ask && askRef && askSnap && !askSnap.exists);
      if (addAsk) {
        tx.create(askRef!, {
          chat_id: ask!.chatId,
          chat_type: ask!.chatType,
          from_id: ask!.fromId,
          display_name: ask!.displayName,
          question: Array.from(ask!.question).slice(0, MAX_ASK_QUESTION_CHARS).join(""),
          message_id: ask!.messageId,
          ...(input.source ? { source: input.source } : {}),
          asked_at: FieldValue.serverTimestamp(),
          reply_status: "pending" satisfies AskReplyStatus,
          replied_at: null,
          reply_error: null,
          reply_batch_id: null,
          // Cùng hạn lưu với conversations (90 ngày).
          expire_at: Timestamp.fromMillis(this.now() + CONVERSATION_TTL_MS),
        });
      }
      const base = {
        last_asked_at: FieldValue.serverTimestamp(),
        reason: input.reason,
        best_guess_slug: input.bestGuessSlug,
        best_guess_confidence: input.bestGuessConfidence,
        ...(input.source ? { source: input.source, image_summary: input.imageSummary ?? null } : {}),
      };
      if (!snap.exists) {
        tx.create(ref, {
          ...base,
          cluster_key: input.clusterKey,
          samples: [input.sample],
          count: 1,
          first_asked_at: FieldValue.serverTimestamp(),
          status: "new",
          answered_slug: null,
          answered_at: null,
          pending_ask_count: addAsk ? 1 : 0,
        });
        return;
      }
      const samples = (snap.get("samples") as unknown[] | undefined)?.filter((x) => typeof x === "string") ?? [];
      const update: Record<string, unknown> = { ...base, count: FieldValue.increment(1) };
      if (addAsk) update.pending_ask_count = FieldValue.increment(1);
      if (samples.length < MAX_SAMPLES && !samples.includes(input.sample)) {
        update.samples = FieldValue.arrayUnion(input.sample);
      }
      // Câu đã answered/ignored mà vẫn phải chuyển ca: đưa về new (mục 4.4).
      if (snap.get("status") !== "new") update.status = "new";
      tx.update(ref, update);
    });
  }

  async saveMenuSession(chatId: string, slugs: string[], expireAtMs: number): Promise<void> {
    await this.db.collection(COLLECTIONS.menuSessions).doc(menuSessionId(chatId)).set({
      chat_id: chatId,
      slugs,
      created_at: FieldValue.serverTimestamp(),
      expire_at: Timestamp.fromMillis(expireAtMs),
    });
  }

  async getMenuSession(chatId: string): Promise<MenuSession | null> {
    const snap = await this.db.collection(COLLECTIONS.menuSessions).doc(menuSessionId(chatId)).get();
    if (!snap.exists) return null;
    const slugs = snap.get("slugs");
    const exp = snap.get("expire_at") as { toMillis?: () => number } | undefined;
    if (!Array.isArray(slugs) || typeof exp?.toMillis !== "function") return null;
    return { slugs: slugs.filter((x): x is string => typeof x === "string"), expireAtMs: exp.toMillis() };
  }

  async recordMenuShown(day: string): Promise<void> {
    await this.db.collection(COLLECTIONS.statsDaily).doc(day).set(
      { menu_shown: FieldValue.increment(1), updated_at: FieldValue.serverTimestamp() },
      { merge: true },
    );
  }
}
