import { describe, expect, it } from "vitest";
import { dice, matchByText, TEXT_MATCH_MIN } from "../src/textMatch";
import type { KbItem } from "../src/kb";

const item = (slug: string, title: string, questions: string[]): KbItem => ({ slug, title, questions, answer: "x", links: [] });

const KB = [
  item("ky-so", "Cài đặt chữ ký số", ["ký số thế nào", "không ký được hồ sơ"]),
  item("cau-hinh-chu-ky", "Cấu hình chữ ký trên văn bản", ["cấu hình chữ ký ở đâu"]),
  item("dang-nhap", "Đăng nhập hệ thống", ["quên mật khẩu đăng nhập"]),
];

describe("so khớp chữ", () => {
  it("dice trên tập âm tiết", () => {
    expect(dice(new Set(["a", "b"]), new Set(["a", "b"]))).toBe(1);
    expect(dice(new Set(["a"]), new Set())).toBe(0);
  });

  it("trùng cách hỏi, khác dấu, hoa thường, dấu câu → điểm 1", () => {
    expect(matchByText("Ký số thế nào?", KB)).toEqual({ slug: "ky-so", score: 1 });
    expect(matchByText("ky so the nao", KB)).toEqual({ slug: "ky-so", score: 1 });
    expect(matchByText("CẤU HÌNH CHỮ KÝ Ở ĐÂU!!", KB)).toEqual({ slug: "cau-hinh-chu-ky", score: 1 });
  });

  it("thêm một âm tiết vào câu dài vẫn khớp; trùng tiêu đề cũng khớp", () => {
    const m = matchByText("em quên mật khẩu đăng nhập", KB);
    expect(m?.slug).toBe("dang-nhap");
    expect(m!.score).toBeGreaterThanOrEqual(TEXT_MATCH_MIN);
    expect(matchByText("đăng nhập hệ thống", KB)?.slug).toBe("dang-nhap");
  });

  it("câu ngắn hoặc chỉ chung vài chữ → không khớp (thà chuyển ca)", () => {
    expect(matchByText("chữ ký", KB)).toBeNull();
    expect(matchByText("ký số bị lỗi khi nộp hồ sơ thuế", KB)).toBeNull();
    expect(matchByText("nộp thuế ở đâu", KB)).toBeNull();
    expect(matchByText("", KB)).toBeNull();
    expect(matchByText("???", KB)).toBeNull();
  });

  it("hai mục cùng điểm cao nhất → không chọn", () => {
    const dup = [item("a", "x", ["ký số thế nào"]), item("b", "y", ["ky so the nao"])];
    expect(matchByText("ký số thế nào", dup)).toBeNull();
  });
});
