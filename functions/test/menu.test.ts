import { describe, expect, it } from "vitest";
import type { KbItem } from "../src/kb";
import { buildMenu, menuItems, parseMenuPick, vagueKind, wordCount } from "../src/menu";

const item = (slug: string, title: string, topic?: string, createdAtMs?: number): KbItem => ({
  slug, title, ...(topic ? { topic } : {}), ...(createdAtMs !== undefined ? { createdAtMs } : {}),
  questions: [], answer: "x", links: [],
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
    ["99", 99],
    ["mục 3.", 3],
    ["#3", 3],
    ["xem 1 nhé", 1],
  ])("%j → %d", (q, n) => {
    expect(parseMenuPick(q)).toBe(n);
  });

  it.each(["0", "100", "2024", "3 4", "ký số 3", "", "chọn"])("%j → null", (q) => {
    expect(parseMenuPick(q)).toBeNull();
  });
});

describe("buildMenu", () => {
  const items = [item("b", "Bê", "Hai", 2), item("a", "A", "Một", 3), item("c", "Cê", undefined)];

  it("tự động: mọi mục, mới tạo trước (thiếu ngày tạo xếp cuối), không nhóm chủ đề", () => {
    const m = buildMenu(items, [], "Mở đầu", "Bot");
    expect(m.slugs).toEqual(["a", "b", "c"]);
    expect(m.texts).toEqual(["Mở đầu\n\n1. A\n2. Bê\n3. Cê\n\nNhắn @Bot kèm số (ví dụ: @Bot 1) để xem hướng dẫn."]);
  });

  it("cùng ngày tạo thì theo tiêu đề; không giới hạn 20 mục", () => {
    const many = Array.from({ length: 30 }, (_, i) => item(`m${i}`, `Mục ${String(i).padStart(2, "0")}`, undefined, 5));
    const m = buildMenu(many, [], "x", "Bot");
    expect(m.slugs).toHaveLength(30);
    expect(m.slugs.slice(0, 3)).toEqual(["m0", "m1", "m2"]);
  });

  it("admin chọn: giữ thứ tự, nhóm theo chủ đề, bỏ mục không còn duyệt và mục trùng", () => {
    expect(menuItems(items, ["b", "x", "b", "a"]).map((i) => i.slug)).toEqual(["b", "a"]);
    expect(buildMenu(items, ["c", "b", "a"], "M", "Bot").texts[0]).toBe(
      "M\n\n1. Cê\n\n[Hai]\n2. Bê\n\n[Một]\n3. A\n\nNhắn @Bot kèm số (ví dụ: @Bot 1) để xem hướng dẫn.",
    );
  });

  it("hiện đủ tiêu đề dài (không cắt), gộp xuống dòng thừa thành một dòng", () => {
    const long = buildMenu([item("l", "ạ".repeat(200))], [], "", "Bot");
    expect(long.texts[0].split("\n")[0]).toBe(`1. ${"ạ".repeat(200)}`);
    const wrapped = buildMenu([item("w", " Hai\n  dòng ")], [], "", "Bot");
    expect(wrapped.texts[0].split("\n")[0]).toBe("1. Hai dòng");
  });

  it("quá giới hạn thì chia tin: mở đầu ở tin đầu, hướng dẫn ở tin cuối, số nối tiếp, mỗi tin ≤ max", () => {
    const m = buildMenu(items, [], "Mở đầu", "Bot", 70);
    expect(m.slugs).toEqual(["a", "b", "c"]);
    expect(m.dropped).toBe(0);
    expect(m.texts.length).toBeGreaterThan(1);
    for (const t of m.texts) expect(Array.from(t).length).toBeLessThanOrEqual(70);
    expect(m.texts[0].startsWith("Mở đầu")).toBe(true);
    expect(m.texts.at(-1)!.endsWith("để xem hướng dẫn.")).toBe(true);
    expect(m.texts.join("\n")).toMatch(/1\. A[\s\S]*2\. Bê[\s\S]*3\. Cê/);
  });

  it("admin chọn mà sang tin mới giữa chủ đề thì lặp dòng chủ đề", () => {
    const same = [item("p", "Một", "T"), item("q", "Hai", "T"), item("r", "Ba", "T")];
    const m = buildMenu(same, ["p", "q", "r"], "", "B", 60);
    expect(m.texts.length).toBeGreaterThan(1);
    for (const t of m.texts) expect(t.startsWith("[T]")).toBe(true);
  });

  it("tối đa 99 mục và 5 tin; không mục nào vừa thì rỗng", () => {
    const many = Array.from({ length: 120 }, (_, i) => item(`m${i}`, `M${i}`));
    expect(buildMenu(many, [], "x", "Bot").slugs).toHaveLength(99);
    const big = Array.from({ length: 99 }, (_, i) => item(`m${i}`, "y".repeat(80)));
    const capped = buildMenu(big, [], "x", "Bot");
    expect(capped.texts).toHaveLength(5);
    expect(capped.dropped).toBe(99 - capped.slugs.length);
    expect(buildMenu(items, [], "Mở đầu", "Bot", 10)).toEqual({ texts: [], slugs: [], dropped: 3 });
    expect(buildMenu([], [], "Mở đầu", "Bot").slugs).toEqual([]);
  });
});

it("wordCount", () => {
  expect(wordCount("phần mềm lỗi")).toBe(3);
  expect(wordCount("")).toBe(0);
});
