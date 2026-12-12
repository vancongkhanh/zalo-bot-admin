import { describe, expect, it } from "vitest";
import type { KbItem } from "../src/kb";
import { buildMenu, menuItems, parseMenuPick, vagueKind, wordCount } from "../src/menu";

const item = (slug: string, title: string, topic?: string): KbItem => ({
  slug, title, ...(topic ? { topic } : {}), questions: [], answer: "x", links: [],
});

describe("vagueKind", () => {
  it.each([
    ["", "empty"],
    ["  ?? ", "empty"],
    ["xin chào", "greeting"],
    ["Bot ơi", "greeting"],
    ["chào anh chị ạ", "greeting"],
    ["hỏi chút", "generic"],
    ["cho em hỏi chút ạ", "generic"],
    ["giúp với", "generic"],
    ["Hướng dẫn", "generic"],
    ["hỗ trợ em với ạ", "generic"],
    ["bot có thể giúp gì?", "generic"],
    ["làm thế nào", "generic"],
  ])("%j → %s", (q, kind) => {
    expect(vagueKind(q)).toBe(kind);
  });

  it.each(["hướng dẫn ký số", "hướng dẫn văn bản", "đổi mật khẩu", "cảm ơn", "3", "hỏi về chữ ký"])(
    "%j có nội dung → null",
    (q) => {
      expect(vagueKind(q)).toBeNull();
    },
  );
});

describe("parseMenuPick", () => {
  it.each([
    ["3", 3],
    ["số 3", 3],
    ["chọn số 12 ạ", 12],
    ["mục 3.", 3],
    ["#3", 3],
    ["xem 1 nhé", 1],
  ])("%j → %d", (q, n) => {
    expect(parseMenuPick(q)).toBe(n);
  });

  it.each(["0", "51", "2024", "3 4", "ký số 3", "", "chọn"])("%j → null", (q) => {
    expect(parseMenuPick(q)).toBeNull();
  });
});

describe("buildMenu", () => {
  const items = [item("b", "Bê", "Hai"), item("a", "A", "Một"), item("c", "Cê")];

  it("chưa chọn mục: theo chủ đề rồi tiêu đề, mục không chủ đề lên đầu không có dòng chủ đề", () => {
    const m = buildMenu(items, [], "Mở đầu", "Bot");
    expect(m.slugs).toEqual(["c", "b", "a"]);
    expect(m.text).toBe(
      "Mở đầu\n\n1. Cê\n\n[Hai]\n2. Bê\n\n[Một]\n3. A\n\nNhắn @Bot kèm số (ví dụ: @Bot 1) để xem hướng dẫn.",
    );
  });

  it("admin chọn: giữ thứ tự, bỏ mục không còn duyệt và mục trùng", () => {
    expect(menuItems(items, ["b", "x", "b", "a"]).map((i) => i.slug)).toEqual(["b", "a"]);
  });

  it("tối đa 20 mục khi chưa chọn; tiêu đề dài cắt còn 80 ký tự", () => {
    const many = Array.from({ length: 25 }, (_, i) => item(`m${String(i).padStart(2, "0")}`, `Mục ${String(i).padStart(2, "0")}`));
    expect(buildMenu(many, [], "x", "Bot").slugs).toHaveLength(20);
    const long = buildMenu([item("l", "ạ".repeat(100))], [], "", "Bot");
    expect(long.text.split("\n")[0]).toBe(`1. ${"ạ".repeat(79)}…`);
  });

  it("quá giới hạn ký tự thì bỏ mục cuối; không mục nào vừa thì rỗng", () => {
    const m = buildMenu(items, [], "Mở đầu", "Bot", 70);
    expect(m.slugs.length).toBeLessThan(3);
    expect(m.dropped).toBe(3 - m.slugs.length);
    expect(Array.from(m.text).length).toBeLessThanOrEqual(70);
    expect(buildMenu(items, [], "Mở đầu", "Bot", 10)).toEqual({ text: "", slugs: [], dropped: 3 });
    expect(buildMenu([], [], "Mở đầu", "Bot").slugs).toEqual([]);
  });
});

it("wordCount", () => {
  expect(wordCount("phần mềm lỗi")).toBe(3);
  expect(wordCount("")).toBe(0);
});
