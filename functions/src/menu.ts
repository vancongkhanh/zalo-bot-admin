/**
 * Danh sách hỗ trợ (menu): người dùng chỉ gọi tên bot, chỉ chào, hoặc hỏi chung chung thì bot gửi
 * danh sách các mục kho đã duyệt, đánh số; người dùng nhắn "@bot 3" để nhận câu trả lời của mục 3.
 *
 * Nhận diện câu trống/chung chung bằng luật (không gọi AI): câu đã bỏ dấu (giống `clusterKey`) phải
 * tách được hết thành các cụm trong hai bộ từ dưới đây. Chỉ cần thêm một chữ có nội dung
 * (ví dụ "hướng dẫn ký số") là câu đi AI như cũ.
 * Mọi nội dung gửi vẫn là tiêu đề/câu trả lời đã duyệt; AI không viết gì.
 */
import { clusterKey, KbItem } from "./kb";
import { MAX_TEXT_LENGTH } from "./zaloClient";

/** Lời chào, xưng hô, từ đệm. */
const GREETING_PHRASES = [
  "chao", "xin chao", "chao bot", "hello", "hi", "helo", "alo", "oi", "bot", "bot oi", "ad", "admin",
  "a", "ah", "ak", "nhe", "nha", "nhi", "em", "anh", "chi", "ban", "minh", "toi", "e",
  "moi nguoi", "ca nha", "ca nhom", "da", "vang", "ok", "oke", "ui",
];

/** Câu hỏi không nêu việc gì cụ thể. */
const GENERIC_PHRASES = [
  "hoi", "chut", "ti", "xiu", "hoi chut", "hoi ti", "hoi xiu", "cho hoi", "xin hoi", "muon hoi", "can hoi",
  "giup", "giup do", "voi", "giup voi", "giup em", "huong dan", "ho tro", "tu van", "tro giup", "help",
  "can", "muon", "co viec", "viec", "lam sao", "lam the nao", "the nao", "nhu the nao", "gi", "cai gi",
  "duoc khong", "duoc", "khong", "ko", "k", "vay", "the", "menu", "danh sach", "noi dung", "chuc nang",
  "tim hieu", "thong tin", "xem", "cho", "co", "nao", "nhung gi", "biet",
];

const GREETING = new Set(GREETING_PHRASES);
const GENERIC = new Set(GENERIC_PHRASES);
const LONGEST_PHRASE = Math.max(...[...GREETING_PHRASES, ...GENERIC_PHRASES].map((p) => p.split(" ").length));

export type VagueKind = "empty" | "greeting" | "generic";

/**
 * "empty": không còn gì sau khi bỏ @tên bot (hoặc chỉ dấu câu, biểu tượng).
 * "greeting": chỉ lời chào/từ đệm. "generic": chỉ lời chào và cụm chung chung, có ít nhất một cụm chung chung.
 * Còn lại: null (đi luồng thường).
 */
export function vagueKind(question: string): VagueKind | null {
  const key = clusterKey(question);
  if (!key) return "empty";
  const words = key.split(" ");
  let generic = false;
  let i = 0;
  while (i < words.length) {
    let matched = 0;
    // Khớp cụm dài nhất trước.
    for (let n = Math.min(LONGEST_PHRASE, words.length - i); n >= 1; n--) {
      const phrase = words.slice(i, i + n).join(" ");
      if (GENERIC.has(phrase)) {
        generic = true;
        matched = n;
        break;
      }
      if (GREETING.has(phrase)) {
        matched = n;
        break;
      }
    }
    if (!matched) return null;
    i += matched;
  }
  return generic ? "generic" : "greeting";
}

/** Câu AI không chọn được mục mà ngắn từng này âm tiết trở xuống: gửi menu thay tin chuyển ca. */
export const MENU_AI_MAX_WORDS = 4;

export function wordCount(question: string): number {
  const key = clusterKey(question);
  return key ? key.split(" ").length : 0;
}

/** Số mục tối đa trong danh sách (người dùng chọn bằng số 1-2 chữ số). */
export const MAX_MENU_ITEMS = 99;
/** Danh sách dài thì chia nhiều tin (mỗi tin ≤ 2.000 ký tự), tối đa từng này tin; mục sau đó bị bỏ. */
export const MAX_MENU_MESSAGES = 5;

const PICK_PREFIX = new Set(["chon", "so", "muc", "xem", "cau", "lua", "lay"]);
const PICK_SUFFIX = new Set(["a", "ah", "ak", "nhe", "nha", "voi", "giup", "di"]);

/** "3", "số 3", "chọn số 3 ạ", "mục 3.", "#3" → 3. Câu khác → null. */
export function parseMenuPick(question: string): number | null {
  const words = clusterKey(question).split(" ").filter(Boolean);
  let start = 0;
  let end = words.length;
  while (start < end && PICK_PREFIX.has(words[start])) start++;
  while (end > start && PICK_SUFFIX.has(words[end - 1])) end--;
  if (end - start !== 1 || !/^\d{1,2}$/.test(words[start])) return null;
  const n = Number(words[start]);
  return n >= 1 && n <= MAX_MENU_ITEMS ? n : null;
}

const chars = (s: string) => Array.from(s);

/** Tiêu đề đầy đủ trên một dòng (gộp khoảng trắng, xuống dòng); Zalo tự xuống hàng khi dài. */
function fullTitle(title: string): string {
  return title.replace(/\s+/g, " ").trim();
}

/**
 * Mục đưa vào danh sách: theo thứ tự admin chọn (bỏ mục không còn duyệt, mục trùng);
 * admin chưa chọn thì mọi mục đã duyệt, mới tạo trước (thiếu ngày tạo xếp cuối), cùng lúc thì theo tiêu đề.
 */
export function menuItems(items: KbItem[], slugs: string[]): KbItem[] {
  if (slugs.length > 0) {
    const bySlug = new Map(items.map((i) => [i.slug, i]));
    const seen = new Set<string>();
    return slugs.filter((s) => !seen.has(s) && seen.add(s) && bySlug.has(s)).map((s) => bySlug.get(s)!);
  }
  return [...items].sort(
    (a, b) =>
      (b.createdAtMs ?? -Infinity) - (a.createdAtMs ?? -Infinity) ||
      a.title.localeCompare(b.title, "vi") ||
      a.slug.localeCompare(b.slug),
  );
}

export function menuFooter(botName: string): string {
  return `Nhắn @${botName} kèm số (ví dụ: @${botName} 1) để xem hướng dẫn.`;
}

export interface Menu {
  /** Các tin gửi theo thứ tự; số thứ tự mục nối tiếp qua các tin. */
  texts: string[];
  /** slugs[i] là mục số i + 1. */
  slugs: string[];
  /** Số mục bị bỏ (quá MAX_MENU_ITEMS hoặc MAX_MENU_MESSAGES tin). */
  dropped: number;
}

/**
 * Câu mở đầu (tin đầu), các mục đánh số 1..N, dòng hướng dẫn chọn số (tin cuối).
 * Admin chọn mục thì thêm dòng "[Chủ đề]" mỗi khi chủ đề đổi (và ở đầu mỗi tin); danh sách tự động
 * xếp theo ngày tạo nên không nhóm. Quá `max` ký tự thì chia nhiều tin.
 */
export function buildMenu(items: KbItem[], slugs: string[], intro: string, botName: string, max = MAX_TEXT_LENGTH): Menu {
  const all = menuItems(items, slugs);
  const chosen = all.slice(0, MAX_MENU_ITEMS);
  const grouped = slugs.length > 0;
  const introText = intro.trim();
  const footer = menuFooter(botName);
  const len = (s: string) => chars(s).length;
  // Chừa chỗ cho câu mở đầu (tin đầu) và dòng hướng dẫn (có thể là tin cuối) trong mọi tin.
  const reserve = (first: boolean) => (first && introText ? len(introText) + 2 : 0) + len(footer) + 2;

  const bodies: string[][] = [];
  let lines: string[] = [];
  let topic: string | null = null;
  let count = 0;
  for (let i = 0; i < chosen.length; i++) {
    const item = chosen[i];
    const t = grouped ? (item.topic ?? "").trim() : "";
    const entry = (fresh: boolean) => {
      const out: string[] = [];
      if (t && (fresh || t !== topic)) {
        if (!fresh) out.push("");
        out.push(`[${t}]`);
      }
      out.push(`${i + 1}. ${fullTitle(item.title)}`);
      return out;
    };
    const fresh = lines.length === 0;
    const next = [...lines, ...entry(fresh)];
    if (len(next.join("\n")) + reserve(bodies.length === 0) <= max) {
      lines = next;
    } else {
      if (fresh || bodies.length + 1 >= MAX_MENU_MESSAGES) break;
      bodies.push(lines);
      lines = entry(true);
      if (len(lines.join("\n")) + reserve(false) > max) break;
    }
    topic = t;
    count = i + 1;
  }
  if (lines.length) bodies.push(lines);
  if (count === 0) return { texts: [], slugs: [], dropped: all.length };
  const texts = bodies.map((b, k) =>
    [k === 0 ? introText : "", b.join("\n"), k === bodies.length - 1 ? footer : ""].filter(Boolean).join("\n\n"),
  );
  return { texts, slugs: chosen.slice(0, count).map((i) => i.slug), dropped: all.length - count };
}
