/**
 * So khớp chữ không cần AI: dự phòng khi gọi AI lỗi (hết lượt miễn phí, khóa hết hạn, quá giờ)
 * hoặc hết hạn mức AI trong tháng. Chỉ trả lời khi câu hỏi gần như trùng một "cách hỏi"
 * hoặc tiêu đề của mục đã duyệt; còn lại để bot chuyển ca như cũ.
 *
 * Cách tính: bỏ dấu, chữ thường (giống `clusterKey`), tách thành các âm tiết, rồi so tập âm tiết
 * bằng hệ số Dice = 2·|chung| / (|A| + |B|). Hai câu khác nhau một âm tiết trong khoảng 7 âm tiết
 * cho điểm ~0,86. Hai mục cùng đạt điểm cao nhất thì không chọn (không đoán).
 */
import { clusterKey, KbItem } from "./kb";

/** Điểm tối thiểu để trả lời. Cao để thà chuyển ca còn hơn trả lời nhầm. */
export const TEXT_MATCH_MIN = 0.85;

function tokens(s: string): Set<string> {
  const k = clusterKey(s);
  return new Set(k ? k.split(" ") : []);
}

export function dice(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let common = 0;
  for (const t of a) if (b.has(t)) common++;
  return (2 * common) / (a.size + b.size);
}

export interface TextMatch {
  slug: string;
  /** 0-1, làm tròn 2 chữ số. */
  score: number;
}

export function matchByText(question: string, items: KbItem[], min = TEXT_MATCH_MIN): TextMatch | null {
  const q = tokens(question);
  if (q.size === 0) return null;
  let best: TextMatch | null = null;
  let tie = false;
  for (const item of items) {
    let score = 0;
    for (const c of [item.title, ...item.questions]) score = Math.max(score, dice(q, tokens(c)));
    if (score < min) continue;
    if (!best || score > best.score) {
      best = { slug: item.slug, score };
      tie = false;
    } else if (score === best.score) {
      tie = true;
    }
  }
  if (!best || tie) return null;
  return { slug: best.slug, score: Math.round(best.score * 100) / 100 };
}
