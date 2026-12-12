import { describe, expect, it } from "vitest";
import { logic } from "./load-logic.mjs";

const {
  validateItemForm, buildItemWrite, needsLiveConfirm, mergeQuestions, suggestSlug, itemToForm,
  settingsFromConfig, validateSettings, summarizeStats, lastNDays, monthKey, filterItems, estimateCost,
  parseLinks, approveProblems, BOT_DEFAULTS, validateImages, scaleSize, imageFileProblem, imageSendNote,
  diffContent, addQuestionsText, suggestPayload, stripImageTag, REASON_LABELS, claudeTokens, matchSourceText,
} = logic;

const form = (over = {}) => ({
  slug: "ky-so",
  title: "Ký số",
  topic: "Chữ ký",
  questions: "ký số thế nào\ncài chữ ký số",
  answer: "Vào mục Ký số.",
  links: "Video | https://youtu.be/abc",
  keywords: "ký số, usb",
  source: "HDSD trang 3",
  status: "draft",
  ...over,
});

describe("validateItemForm", () => {
  it("form hợp lệ → mục đúng định dạng kb_items", () => {
    const r = validateItemForm(form(), { isNew: true });
    expect(r.errors).toEqual([]);
    expect(r.item).toEqual({
      title: "Ký số",
      topic: "Chữ ký",
      questions: ["ký số thế nào", "cài chữ ký số"],
      answer: "Vào mục Ký số.",
      links: [{ label: "Video", url: "https://youtu.be/abc", platform: "youtube" }],
      keywords: ["ký số", "usb"],
      source: "HDSD trang 3",
      status: "draft",
      images: [],
    });
  });

  it("chặn nội dung trả lời quá 1.500 ký tự (đếm ký tự Unicode)", () => {
    expect(validateItemForm(form({ answer: "ữ".repeat(1500) })).item).not.toBeNull();
    const r = validateItemForm(form({ answer: "ữ".repeat(1501) }));
    expect(r.item).toBeNull();
    expect(r.errors.join()).toContain("1501");
  });

  it("link sai định dạng hoặc không HTTPS bị chặn", () => {
    for (const links of ["Video | http://youtu.be/a", "không phải link", "Nhãn | https://a b.com"]) {
      expect(validateItemForm(form({ links })).item).toBeNull();
    }
  });

  it("slug mới: sai định dạng hoặc trùng bị chặn; mục đang sửa không kiểm slug", () => {
    expect(validateItemForm(form({ slug: "Ký Số" }), { isNew: true }).item).toBeNull();
    expect(validateItemForm(form(), { isNew: true, existingSlugs: new Set(["ky-so"]) }).item).toBeNull();
    expect(validateItemForm(form({ slug: "" }), { isNew: false }).item).not.toBeNull();
  });

  it("duyệt cần ít nhất 2 cách hỏi và có nguồn; nháp chỉ cảnh báo", () => {
    const draft = validateItemForm(form({ questions: "một cách", source: "" }));
    expect(draft.item).not.toBeNull();
    expect(draft.warnings).toHaveLength(2);
    const approved = validateItemForm(form({ questions: "một cách", source: "", status: "approved" }));
    expect(approved.item).toBeNull();
    expect(approved.errors).toHaveLength(2);
  });

  it("bỏ dòng trống và dòng trùng trong cách hỏi", () => {
    expect(validateItemForm(form({ questions: "a  b\n\na b\nc" })).item.questions).toEqual(["a b", "c"]);
  });
});

describe("buildItemWrite", () => {
  const item = validateItemForm(form()).item;

  it("tạo mới: đủ trường như script kb-import, bộ đếm về 0", () => {
    const d = buildItemWrite(null, item, "a@x.vn", "NOW");
    expect(d).toMatchObject({
      version: 1, steps: [], images: [], hit_count: 0, last_hit_at: null,
      created_at: "NOW", updated_at: "NOW", updated_by: "a@x.vn", approved_at: null, approved_by: null,
    });
    const a = buildItemWrite(null, { ...item, status: "approved" }, "a@x.vn", "NOW");
    expect(a).toMatchObject({ approved_at: "NOW", approved_by: "a@x.vn" });
  });

  it("sửa nội dung: chỉ ghi trường đổi, version tăng, không đụng hit_count", () => {
    const old = { ...item, version: 3, hit_count: 9 };
    const d = buildItemWrite(old, { ...item, answer: "Mới" }, "a@x.vn", "NOW");
    expect(d).toEqual({ answer: "Mới", version: 4, updated_at: "NOW", updated_by: "a@x.vn" });
  });

  it("chỉ đổi trạng thái: version giữ nguyên; duyệt thì ghi người duyệt", () => {
    const old = { ...item, version: 2 };
    expect(buildItemWrite(old, { ...item, status: "approved" }, "a@x.vn", "NOW")).toEqual({
      status: "approved", updated_at: "NOW", updated_by: "a@x.vn", approved_at: "NOW", approved_by: "a@x.vn",
    });
    expect(buildItemWrite({ ...old, status: "approved" }, { ...item, status: "hidden" }, "a@x.vn", "NOW")).toEqual({
      status: "hidden", updated_at: "NOW", updated_by: "a@x.vn",
    });
  });

  it("không đổi gì → null", () => {
    expect(buildItemWrite({ ...item, version: 1 }, item, "a@x.vn", "NOW")).toBeNull();
  });
});

describe("needsLiveConfirm", () => {
  const item = validateItemForm(form()).item;
  it.each([
    [null, "approved", true],
    [{ ...item, status: "draft" }, "approved", true],
    [{ ...item, status: "draft" }, "draft", false],
    [{ ...item, status: "approved" }, "hidden", false],
  ])("cũ %o → %s: %s", (old, status, want) => {
    expect(needsLiveConfirm(old, { ...item, status })).toBe(want);
  });
  it("sửa nội dung mục đã duyệt cần xác nhận; không đổi gì thì không", () => {
    const old = { ...item, status: "approved" };
    expect(needsLiveConfirm(old, { ...old, answer: "khác" })).toBe(true);
    expect(needsLiveConfirm(old, { ...old })).toBe(false);
  });
});

describe("tiện ích kho", () => {
  it("mergeQuestions bỏ câu trùng kể cả khác dấu, hoa thường", () => {
    expect(mergeQuestions(["Ký số thế nào"], ["ky so the nao", "Cài chữ ký", " Cài   chữ ký "])).toEqual([
      "Ký số thế nào",
      "Cài chữ ký",
    ]);
  });

  it("suggestSlug", () => {
    expect(suggestSlug("Đổi mật khẩu tài khoản?")).toBe("doi-mat-khau-tai-khoan");
    expect(suggestSlug("a ".repeat(100)).length).toBeLessThanOrEqual(60);
    expect(suggestSlug("!!!")).toBe("");
  });

  it("itemToForm rồi validateItemForm cho lại đúng mục", () => {
    const item = validateItemForm(form()).item;
    expect(validateItemForm(itemToForm("ky-so", item)).item).toEqual(item);
  });

  it("filterItems tìm không dấu, lọc trạng thái và nhóm", () => {
    const entries = [
      ["ky-so", { title: "Ký số", status: "approved", topic: "A", questions: ["cài usb token"] }],
      ["doi-mk", { title: "Đổi mật khẩu", status: "draft", topic: "B", questions: [] }],
    ];
    expect(filterItems(entries, { q: "usb" }).map(([s]) => s)).toEqual(["ky-so"]);
    expect(filterItems(entries, { q: "doi mat" }).map(([s]) => s)).toEqual(["doi-mk"]);
    expect(filterItems(entries, { status: "draft" }).map(([s]) => s)).toEqual(["doi-mk"]);
    expect(filterItems(entries, { topic: "A" }).map(([s]) => s)).toEqual(["ky-so"]);
  });

  it("parseLinks và approveProblems giống script", () => {
    expect(parseLinks("https://drive.google.com/x").links[0]).toEqual({
      label: "Drive", url: "https://drive.google.com/x", platform: "drive",
    });
    expect(approveProblems({ answer: "", questions: [], source: "" })).toHaveLength(3);
  });
});

describe("Cài đặt", () => {
  it("thiếu trường thì dùng mặc định của bot", () => {
    expect(settingsFromConfig({})).toEqual({
      ai_enabled: false,
      ai_provider: "anthropic",
      text_match_enabled: true,
      reply_enabled: true,
      confidence_threshold: "0.7",
      handoff_message: BOT_DEFAULTS.handoff_message,
      max_images_per_answer: "4",
      image_ai_enabled: false,
      image_summary_enabled: true,
      image_text_enabled: true,
      monthly_image_ai_limit: "300",
      image_quota_message: BOT_DEFAULTS.image_quota_message,
      suggestion_warn_confidence: "0.85",
      menu_enabled: false,
      menu_intro: BOT_DEFAULTS.menu_intro,
      menu_slugs: [],
      menu_ttl_minutes: "10",
      chats: [],
    });
  });

  it("đọc nhãn nhóm", () => {
    const f = settingsFromConfig({ allowed_chat_ids: ["g1", "g2"], chat_labels: { g1: "Nhóm thử" } });
    expect(f.chats).toEqual([{ id: "g1", label: "Nhóm thử" }, { id: "g2", label: "" }]);
  });

  it("dữ liệu ghi chỉ gồm các trường được phép", () => {
    const { data, errors } = validateSettings({
      ai_enabled: true, reply_enabled: true, confidence_threshold: "0,8", handoff_message: " Chờ nhé ",
      chats: [{ id: " g1 ", label: "Nhóm 1" }, { id: "g2", label: "" }, { id: "", label: "" }],
    });
    expect(errors).toEqual([]);
    expect(data).toEqual({
      ai_enabled: true, ai_provider: "anthropic", text_match_enabled: true,
      reply_enabled: true, confidence_threshold: 0.8, handoff_message: "Chờ nhé",
      max_images_per_answer: 4, image_ai_enabled: false, image_summary_enabled: true, image_text_enabled: true,
      monthly_image_ai_limit: 300,
      image_quota_message: BOT_DEFAULTS.image_quota_message,
      suggestion_warn_confidence: 0.85,
      allowed_chat_ids: ["g1", "g2"], chat_labels: { g1: "Nhóm 1" },
      menu_enabled: false, menu_intro: BOT_DEFAULTS.menu_intro, menu_slugs: [], menu_ttl_minutes: 10,
    });
  });

  it("danh sách hỗ trợ: đọc, ghi, kiểm tra giới hạn", () => {
    const f = settingsFromConfig({ menu_enabled: true, menu_intro: "Chọn:", menu_slugs: ["ky-so", "Sai", 3], menu_ttl_minutes: 30 });
    expect(f).toMatchObject({ menu_enabled: true, menu_intro: "Chọn:", menu_slugs: ["ky-so"], menu_ttl_minutes: "30" });
    expect(settingsFromConfig({ menu_ttl_minutes: 500 }).menu_ttl_minutes).toBe("10");
    const base = { ...settingsFromConfig({}), handoff_message: "ok" };
    const { data } = validateSettings({ ...base, menu_enabled: true, menu_intro: " Mở ", menu_slugs: ["a", "b", "a"], menu_ttl_minutes: "5" });
    expect(data).toMatchObject({ menu_enabled: true, menu_intro: "Mở", menu_slugs: ["a", "b"], menu_ttl_minutes: 5 });
    expect(validateSettings({ ...base, menu_intro: " " }).errors.join()).toContain("Câu mở đầu");
    expect(validateSettings({ ...base, menu_intro: "x".repeat(501) }).errors.join()).toContain("tối đa 500");
    expect(validateSettings({ ...base, menu_ttl_minutes: "0" }).errors.join()).toContain("Thời gian chờ");
    expect(validateSettings({ ...base, menu_ttl_minutes: "1.5" }).errors.join()).toContain("Thời gian chờ");
    const many = Array.from({ length: 51 }, (_, i) => `m${i}`);
    expect(validateSettings({ ...base, menu_slugs: many }).errors.join()).toContain("tối đa 50 mục");
  });

  it("xem trước danh sách hỗ trợ giống bot: tự động mới → cũ không nhóm; admin chọn thì nhóm; dài thì chia tin", () => {
    const ts = (ms) => ({ toMillis: () => ms });
    const kb = new Map([
      ["b", { title: "Bê", topic: "Hai", status: "approved", created_at: ts(2) }],
      ["a", { title: "A", topic: "Một", status: "approved", created_at: ts(3) }],
      ["c", { title: "Cê", status: "approved" }],
      ["nhap", { title: "Nháp", status: "draft", created_at: ts(9) }],
    ]);
    const auto = logic.menuPreview(kb, [], "Mở đầu", "Bot");
    expect(auto.slugs).toEqual(["a", "b", "c"]);
    expect(auto.texts).toEqual(["Mở đầu\n\n1. A\n2. Bê\n3. Cê\n\nNhắn @Bot kèm số (ví dụ: @Bot 1) để xem hướng dẫn."]);
    expect(logic.menuPreview(kb, ["c", "b", "a", "nhap", "x", "a"], "M", "Bot").texts[0]).toBe(
      "M\n\n1. Cê\n\n[Hai]\n2. Bê\n\n[Một]\n3. A\n\nNhắn @Bot kèm số (ví dụ: @Bot 1) để xem hướng dẫn.",
    );
    const split = logic.menuPreview(kb, [], "Mở đầu", "Bot", 70);
    expect(split.slugs).toEqual(["a", "b", "c"]);
    expect(split.texts.length).toBeGreaterThan(1);
    for (const t of split.texts) expect([...t].length).toBeLessThanOrEqual(70);
    const many = new Map(Array.from({ length: 30 }, (_, i) => [`m${i}`, { title: `M${i}`, status: "approved", created_at: ts(i) }]));
    const all = logic.menuPreview(many, [], "x", "Bot");
    expect(all.slugs).toHaveLength(30);
    expect(all.slugs[0]).toBe("m29");
    expect(logic.menuPreview(new Map(), [], "M", "Bot")).toEqual({ texts: [], slugs: [], dropped: 0 });
    const long = logic.menuPreview(new Map([["l", { title: "ạ".repeat(200), status: "approved" }]]), [], "", "Bot");
    expect(long.texts[0].split("\n")[0]).toBe(`1. ${"ạ".repeat(200)}`);
  });


  it("dịch vụ AI và so khớp chữ: đọc, ghi, từ chối giá trị lạ", () => {
    expect(settingsFromConfig({ ai_provider: "gemini" }).ai_provider).toBe("gemini");
    expect(settingsFromConfig({ ai_provider: "openai" }).ai_provider).toBe("anthropic");
    expect(settingsFromConfig({ text_match_enabled: false }).text_match_enabled).toBe(false);
    const base = { ...settingsFromConfig({}), handoff_message: "ok" };
    const { data } = validateSettings({ ...base, ai_provider: "gemini", text_match_enabled: false });
    expect(data.ai_provider).toBe("gemini");
    expect(data.text_match_enabled).toBe(false);
    expect(validateSettings({ ...base, ai_provider: "x" }).errors.join()).toContain("Nhà cung cấp AI");
  });

  it("chi phí Claude không tính token Gemini; dòng Cách chọn mục", () => {
    expect(claudeTokens({ ai_input_tokens: 1000, ai_output_tokens: 200, gemini_input_tokens: 600, gemini_output_tokens: 50, gemini_calls: 3 }))
      .toEqual({ input: 400, output: 150, geminiCalls: 3 });
    expect(claudeTokens({})).toEqual({ input: 0, output: 0, geminiCalls: 0 });
    expect(matchSourceText({ match_source: "text", text_match_score: 0.9 })).toContain("điểm 0.90");
    expect(matchSourceText({ ai_provider: "gemini" })).toBe("AI Gemini");
    expect(matchSourceText({})).toBeNull();
  });

  it("ngưỡng cảnh báo khi thêm câu gợi ý: đọc, ghi, từ chối ngoài 0–1", () => {
    expect(settingsFromConfig({ suggestion_warn_confidence: 0.9 }).suggestion_warn_confidence).toBe("0.9");
    expect(settingsFromConfig({ suggestion_warn_confidence: 3 }).suggestion_warn_confidence).toBe("0.85");
    const base = { ...settingsFromConfig({}), handoff_message: "ok" };
    expect(validateSettings({ ...base, suggestion_warn_confidence: "0,8" }).data.suggestion_warn_confidence).toBe(0.8);
    for (const v of ["", "1.5", "-0.1", "abc"]) {
      expect(validateSettings({ ...base, suggestion_warn_confidence: v }).errors.join()).toContain("câu gợi ý");
    }
  });

  it("bước F: đọc và ghi bốn trường đọc ảnh", () => {
    const f = settingsFromConfig({
      image_ai_enabled: true, image_summary_enabled: false, monthly_image_ai_limit: 50, image_quota_message: "Gõ chữ nhé",
    });
    expect(f).toMatchObject({
      image_ai_enabled: true, image_summary_enabled: false, monthly_image_ai_limit: "50", image_quota_message: "Gõ chữ nhé",
    });
    expect(settingsFromConfig({ monthly_image_ai_limit: 20000 }).monthly_image_ai_limit).toBe("300");
    const { data } = validateSettings({ ...f, confidence_threshold: "0.7", handoff_message: "ok", chats: [] });
    expect(data).toMatchObject({
      image_ai_enabled: true, image_summary_enabled: false, monthly_image_ai_limit: 50, image_quota_message: "Gõ chữ nhé",
    });
  });

  it("bước F: bỏ tiền tố [Ảnh] khi dùng mẫu làm cách hỏi", () => {
    expect(stripImageTag("[Ảnh] lỗi ký số")).toBe("lỗi ký số");
    expect(stripImageTag("lỗi ký số")).toBe("lỗi ký số");
    expect(REASON_LABELS.image_quota).toBeTruthy();
    expect(REASON_LABELS.image_fetch_error).toBeTruthy();
  });

  it.each([
    [{ confidence_threshold: "1.5" }, "Ngưỡng"],
    [{ confidence_threshold: "" }, "Ngưỡng"],
    [{ handoff_message: "  " }, "trống"],
    [{ handoff_message: "x".repeat(1001) }, "1000"],
    [{ chats: [{ id: "g 1", label: "" }] }, "khoảng trắng"],
    [{ chats: [{ id: "g1", label: "" }, { id: "g1", label: "" }] }, "trùng"],
    [{ chats: [{ id: "", label: "Nhóm" }] }, "chưa có mã"],
    [{ max_images_per_answer: "11" }, "Số ảnh"],
    [{ max_images_per_answer: "-1" }, "Số ảnh"],
    [{ max_images_per_answer: "2.5" }, "Số ảnh"],
    [{ max_images_per_answer: "" }, "Số ảnh"],
    [{ monthly_image_ai_limit: "10001" }, "Hạn mức đọc ảnh"],
    [{ monthly_image_ai_limit: "1.5" }, "Hạn mức đọc ảnh"],
    [{ image_quota_message: " " }, "hết hạn mức đọc ảnh trống"],
    [{ image_quota_message: "x".repeat(501) }, "500"],
  ])("lỗi: %o", (over, text) => {
    const base = { ai_enabled: false, reply_enabled: true, confidence_threshold: "0.7", handoff_message: "ok", chats: [] };
    const { data, errors } = validateSettings({ ...base, ...over });
    expect(data).toBeNull();
    expect(errors.join()).toContain(text);
  });
});

describe("Thống kê", () => {
  it("lastNDays theo giờ Việt Nam", () => {
    // 16/11 18:30 UTC = 17/11 01:30 giờ Việt Nam
    const now = new Date("2026-11-16T18:30:00Z");
    expect(lastNDays(3, now)).toEqual(["2026-11-15", "2026-11-16", "2026-11-17"]);
    expect(monthKey(new Date("2026-11-30T17:30:00Z"))).toBe("2026-12");
  });

  it("gộp số liệu, điền ngày trống bằng 0, xếp mục dùng nhiều", () => {
    const s = summarizeStats(
      [
        { id: "2026-11-15", data: { questions: 4, answered: 3, handoff: 1, item_hits: { a: 2, b: 1 } } },
        { id: "2026-11-17", data: { questions: 2, answered: 1, handoff: 1, ai_errors: 1, image_questions: 1, text_matched: 1,
          menu_shown: 3, menu_picked: 1, item_hits: { b: 2 } } },
      ],
      ["2026-11-15", "2026-11-16", "2026-11-17"],
    );
    expect(s.totals).toEqual({
      questions: 6, answered: 4, handoff: 2, ai_errors: 1, image_questions: 1, text_matched: 1, menu_shown: 3, menu_picked: 1,
    });
    expect(s.rows[1]).toEqual({
      day: "2026-11-16", questions: 0, answered: 0, handoff: 0, ai_errors: 0, image_questions: 0, text_matched: 0,
      menu_shown: 0, menu_picked: 0,
    });
    expect(s.topItems).toEqual([{ slug: "b", count: 3 }, { slug: "a", count: 2 }]);
    expect(s.autoRate).toBeCloseTo(4 / 6);
    expect(summarizeStats([], ["2026-11-15"]).autoRate).toBeNull();
  });

  it("chi phí theo bảng giá", () => {
    expect(estimateCost("claude-haiku-5-5", 1_000_000, 100_000)).toBeCloseTo(0.15);
    expect(estimateCost("khac", 1, 1)).toBeNull();
  });
});

describe("Ảnh (bước E)", () => {
  const img = (i, over = {}) => ({
    url: `https://firebasestorage.googleapis.com/v0/b/x/o/kb_images%2Fky-so%2F${i}.jpg?alt=media&token=t`,
    path: `kb_images/ky-so/${i}.jpg`, caption: "", width: 1600, height: 900, bytes: 200000, ...over,
  });

  it("validateItemForm nhận ảnh đúng thư mục của mục, gọn chú thích", () => {
    const r = validateItemForm(form({ images: [img(1, { caption: "  Bước   đầu " }), img(2)] }));
    expect(r.errors).toEqual([]);
    expect(r.item.images).toEqual([img(1, { caption: "Bước đầu" }), img(2)]);
  });

  it("chặn quá 10 ảnh, chú thích quá 200 ký tự, ảnh của mục khác hoặc link không https", () => {
    const many = Array.from({ length: 11 }, (_, i) => img(i));
    expect(validateItemForm(form({ images: many })).errors.join()).toContain("Tối đa 10 ảnh");
    expect(validateItemForm(form({ images: [img(1, { caption: "c".repeat(201) })] })).errors.join()).toContain("200");
    expect(validateItemForm(form({ images: [img(1, { path: "kb_images/muc-khac/1.jpg" })] })).item).toBeNull();
    expect(validateItemForm(form({ images: [img(1, { url: "http://x/1.jpg" })] })).item).toBeNull();
    expect(validateImages(undefined, "ky-so")).toEqual({ images: [], errors: [] });
    const local = img(1, { url: "http://127.0.0.1:9199/v0/b/demo/o/x" });
    expect(validateItemForm(form({ images: [local] })).item).toBeNull();
    expect(validateItemForm(form({ images: [local] }), { localImageUrls: true }).item).not.toBeNull();
  });

  it("đổi, đảo thứ tự hoặc gỡ ảnh là đổi nội dung: version tăng, mục đã duyệt cần xác nhận (E9)", () => {
    const old = { ...validateItemForm(form({ status: "approved", images: [img(1), img(2)] })).item, version: 3 };
    const swapped = { ...old, images: [img(2), img(1)] };
    expect(buildItemWrite(old, swapped, "a@x.vn", "NOW")).toMatchObject({ images: [img(2), img(1)], version: 4 });
    expect(needsLiveConfirm(old, swapped)).toBe(true);
    expect(needsLiveConfirm(old, { ...old, images: [img(1)] })).toBe(true);
    expect(buildItemWrite(old, { ...old, images: [img(1), img(2, { caption: "Mới" })] }, "a@x.vn", "NOW").version).toBe(4);
  });

  it("mục cũ chưa có trường images coi như không có ảnh (không tính là thay đổi)", () => {
    const old = { ...validateItemForm(form()).item, version: 2 };
    delete old.images;
    expect(diffContent(old, { ...old, images: [] })).toEqual([]);
    expect(buildItemWrite(old, { ...old, images: [] }, "a@x.vn", "NOW")).toBeNull();
    expect(itemToForm("ky-so", old).images).toEqual([]);
  });

  it("scaleSize: cạnh dài tối đa 1600, không phóng to", () => {
    expect(scaleSize(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(scaleSize(1080, 2400)).toEqual({ width: 720, height: 1600 });
    expect(scaleSize(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it("imageFileProblem: chặn tệp không phải ảnh và ảnh gốc > 10 MB", () => {
    expect(imageFileProblem({ type: "image/png", size: 5 * 1048576 })).toBeNull();
    expect(imageFileProblem({ type: "application/pdf", size: 10 })).toContain("Không phải");
    expect(imageFileProblem({ type: "image/jpeg", size: 11 * 1048576 })).toContain("10 MB");
  });

  it("imageSendNote giải thích ảnh nào gửi, ảnh nào thành link", () => {
    expect(imageSendNote(3, 4)).toContain("3 ảnh");
    expect(imageSendNote(6, 4)).toBe("Bot gửi 4 ảnh đầu, 2 ảnh sau thành link trong tin chữ.");
    expect(imageSendNote(2, 0)).toContain("tắt gửi ảnh");
    expect(imageSendNote(0, 4)).toBe("");
  });

  it("Cài đặt đọc max_images_per_answer; giá trị sai dùng mặc định", () => {
    expect(settingsFromConfig({ max_images_per_answer: 0 }).max_images_per_answer).toBe("0");
    expect(settingsFromConfig({ max_images_per_answer: 12 }).max_images_per_answer).toBe("4");
  });
});


describe("AI đề xuất cách hỏi (trang)", () => {
  it("addQuestionsText thêm câu mới, bỏ câu trùng kể cả khác dấu", () => {
    expect(addQuestionsText("ký số thế nào\n\ncài chữ ký số", ["ky so the nao", "  ký số bị lỗi ", ""]))
      .toBe("ký số thế nào\ncài chữ ký số\nký số bị lỗi");
    expect(addQuestionsText("", ["a"])).toBe("a");
  });
  it("suggestPayload lấy tiêu đề, nhóm, trả lời, các cách hỏi đã có", () => {
    expect(suggestPayload(form({ title: " Ký   số ", questions: "a\na\nb" }))).toEqual({
      title: "Ký số", topic: "Chữ ký", answer: "Vào mục Ký số.", questions: ["a", "b"],
    });
  });
});

describe("bước G: lịch sử hỗ trợ", () => {
  const {
    historyClauses, historySince, isHistoryRecord, historyStatus, historySummary, filterHistory, splitPii, maskPii,
    hasPii, formatBytes, SILENT_REASONS,
  } = logic;

  it("Tất cả = các kết quả có gọi tên bot, cộng tin bot không trả lời; không có no_mention", () => {
    const all = historyClauses("all");
    expect(all).toEqual([
      ["outcome", ["answered", "replied", "handoff", "menu", "error", "admin_reply"]], ["ignore_reason", SILENT_REASONS],
    ]);
    expect(historyClauses("admin")).toEqual([["outcome", ["admin_reply"]]]);
    expect(JSON.stringify(all)).not.toContain("no_mention");
    expect(historyClauses("answered")).toEqual([["outcome", ["answered", "replied"]]]);
    expect(historyClauses("error")).toEqual([["outcome", ["error"]], ["send_ok", [false]]]);
  });

  it("chỉ nhận tin gọi tên bot", () => {
    expect(isHistoryRecord({ outcome: "answered" })).toBe(true);
    expect(isHistoryRecord({ outcome: "ignored", ignore_reason: "image_ai_disabled" })).toBe(true);
    expect(isHistoryRecord({ outcome: "ignored", ignore_reason: "no_mention" })).toBe(false);
    expect(isHistoryRecord({ outcome: "ignored", ignore_reason: "not_group:PRIVATE" })).toBe(false);
    expect(isHistoryRecord(null)).toBe(false);
  });

  it("mốc thời gian theo 0 giờ Việt Nam", () => {
    const now = new Date("2026-11-17T20:00:00Z"); // 03:00 ngày 18/11 giờ Việt Nam
    expect(historySince("today", now).toISOString()).toBe("2026-11-17T17:00:00.000Z");
    expect(historySince("7", now).toISOString()).toBe("2026-11-11T17:00:00.000Z");
    expect(historySince("90", now).toISOString()).toBe("2026-08-20T17:00:00.000Z");
  });

  it("nhãn kết quả và tóm tắt; gửi lỗi tính là lỗi", () => {
    expect(historyStatus({ outcome: "answered" }).key).toBe("answered");
    expect(historyStatus({ outcome: "replied" }).key).toBe("answered");
    expect(historyStatus({ outcome: "handoff" }).key).toBe("handoff");
    expect(historyStatus({ outcome: "answered", send_ok: false }).key).toBe("error");
    expect(historyStatus({ outcome: "ignored", ignore_reason: "quota" }).key).toBe("silent");
    expect(historySummary([
      { outcome: "answered", source: "image" }, { outcome: "handoff" }, { outcome: "error" },
      { outcome: "ignored", ignore_reason: "quota" },
    ])).toEqual({ total: 4, answered: 1, handoff: 1, menu: 0, error: 1, silent: 1, admin: 0, image: 1 });
    expect(historyClauses("menu")).toEqual([["outcome", ["menu"]]]);
    expect(historyStatus({ outcome: "menu" })).toEqual({ key: "menu", label: "Hiện danh sách", cls: "muted" });
    expect(historyStatus({ outcome: "menu", send_ok: false }).key).toBe("error");
    expect(isHistoryRecord({ outcome: "menu" })).toBe(true);
    expect(logic.matchSourceText({ match_source: "menu", menu_pick: 3 })).toContain("chọn số 3");
  });

  it("Bước 6: tin admin gửi hiện với nhãn riêng, tên người được trả lời, tìm được theo tên", () => {
    const a = { outcome: "admin_reply", send_ok: true, display_name: null, reply_to_names: ["Lan", "Minh"],
      question: "nộp thuế ở đâu", reply_text: "📌 Trả lời câu hỏi của Lan, Minh" };
    expect(isHistoryRecord(a)).toBe(true);
    expect(historyStatus(a)).toEqual({ key: "admin", label: "Admin trả lời", cls: "admin" });
    expect(logic.matchesKind(a, "admin")).toBe(true);
    expect(logic.matchesKind(a, "answered")).toBe(false);
    expect(logic.matchesKind(a, "all")).toBe(true);
    expect(logic.historyPeople(a)).toBe("Lan, Minh");
    expect(logic.historyPeople({ ...a, reply_to_names: [] })).toBe("(không tên)");
    expect(logic.historyPeople({ outcome: "answered", display_name: "Hoa" })).toBe("Hoa");
    expect(historySummary([a, { outcome: "answered" }])).toMatchObject({ total: 2, admin: 1, answered: 1 });
    expect(filterHistory([a, { display_name: "Hoa", question: "x" }], "minh")).toEqual([a]);
  });

  it("ẩn đoạn ⟦…⟧, số điện thoại, CCCD, email; thiếu dấu đóng thì ẩn hết phần sau", () => {
    expect(maskPii("Hồ sơ ⟦H12.34-0001⟧ của ⟦Nguyễn Văn A⟧ lỗi")).toBe("Hồ sơ [đã ẩn] của [đã ẩn] lỗi");
    expect(maskPii("gọi 0912 345 678, +84912345678 hoặc 0912.345.678")).toBe("gọi [đã ẩn], [đã ẩn] hoặc [đã ẩn]");
    expect(maskPii("CCCD 001234567890 và mail a.b@x.gov.vn")).toBe("CCCD [đã ẩn] và mail [đã ẩn]");
    expect(maskPii("Tên ⟦Trần Thị B")).toBe("Tên [đã ẩn]");
    expect(splitPii("a ⟦X⟧ b")).toEqual([{ text: "a ", pii: false }, { text: "X", pii: true }, { text: " b", pii: false }]);
  });

  it("không ẩn nhầm số ngắn, mã lỗi, ngày tháng", () => {
    for (const t of ["Lỗi 404", "mã ZXQ-77", "ngày 17/11/2026", "phiên bản 2.10.3", "123456789"]) {
      expect(maskPii(t)).toBe(t);
      expect(hasPii(t)).toBe(false);
    }
    expect(hasPii(null, undefined, "")).toBe(false);
    expect(hasPii("x", "⟦A⟧")).toBe(true);
  });

  it("ô tìm không dò được thông tin đã ẩn và chữ đọc từ ảnh", () => {
    const rows = [
      { display_name: "Lan", question: "ký số lỗi, gọi 0912345678", reply_text: "Vào mục Ký số", image_text: "⟦Nguyễn Văn A⟧" },
      { display_name: "Minh", question: "đổi mật khẩu" },
    ];
    expect(filterHistory(rows, "ky so")).toHaveLength(1);
    expect(filterHistory(rows, "0912345678")).toHaveLength(0);
    expect(filterHistory(rows, "Nguyễn Văn A")).toHaveLength(0);
    expect(filterHistory(rows, "minh")).toHaveLength(1);
    expect(filterHistory(rows, "  ")).toHaveLength(2);
  });

  it("bộ lọc khớp đúng nhãn: tin gửi lỗi chỉ ở Lỗi", () => {
    const bad = { outcome: "answered", send_ok: false };
    expect(logic.matchesKind(bad, "answered")).toBe(false);
    expect(logic.matchesKind(bad, "error")).toBe(true);
    expect(logic.matchesKind(bad, "all")).toBe(true);
    expect(logic.matchesKind({ outcome: "ignored", ignore_reason: "no_mention" }, "all")).toBe(false);
  });

  it("dung lượng ảnh", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(3 * 1024 * 1024)).toBe("3.0 MB");
    expect(formatBytes(null)).toBe("");
  });

  it("Cài đặt: image_text_enabled mặc định bật, ghi được", () => {
    expect(settingsFromConfig({}).image_text_enabled).toBe(true);
    expect(settingsFromConfig({ image_text_enabled: false }).image_text_enabled).toBe(false);
    const { data } = validateSettings({ ...settingsFromConfig({}), image_text_enabled: false });
    expect(data.image_text_enabled).toBe(false);
  });
});

describe("bước G2: ảnh gốc từ link Zalo", () => {
  it("chỉ nhận link https, tối đa 2000 ký tự", () => {
    expect(logic.safePhotoUrl("https://x.example/a.jpg")).toBe("https://x.example/a.jpg");
    expect(logic.safePhotoUrl("http://x.example/a.jpg")).toBeNull();
    expect(logic.safePhotoUrl("javascript:alert(1)")).toBeNull();
    expect(logic.safePhotoUrl("data:image/png;base64,AAAA")).toBeNull();
    expect(logic.safePhotoUrl("https://x.example/" + "a".repeat(2000))).toBeNull();
    expect(logic.safePhotoUrl(null)).toBeNull();
  });

  it("nhãn nút mở", () => {
    expect(logic.revealLabel(true, true)).toBe("Xem ảnh và thông tin cá nhân");
    expect(logic.revealLabel(true, false)).toBe("Xem ảnh");
    expect(logic.revealLabel(false, true)).toBe("Hiện thông tin cá nhân");
    expect(logic.revealLabel(false, false)).toBeNull();
  });
});

describe("quy chi phí AI ra VND", () => {
  it("làm tròn đến đồng; thiếu số liệu thì null", () => {
    expect(logic.usdToVnd(0.007, 26350)).toBe(184);
    expect(logic.usdToVnd(1.5, 26350.5)).toBe(39526);
    expect(logic.usdToVnd(0, 26350)).toBe(0);
    expect(logic.usdToVnd(null, 26350)).toBeNull();
    expect(logic.usdToVnd(1, 0)).toBeNull();
    expect(logic.usdToVnd(1, undefined)).toBeNull();
  });

  it("ghi nguồn tỷ giá", () => {
    const note = logic.fxNote({ rate: 26350, source: "Vietcombank", source_time: "11/17/2026 11:43:14 AM" });
    expect(note).toContain("Vietcombank");
    expect(note).toMatch(/26\.350 đ/);
    expect(note).toContain("cập nhật 11:43 17/11/2026");
    expect(logic.vcbTime("11/17/2026 1:05:00 PM")).toBe("13:05 17/11/2026");
    expect(logic.vcbTime("11/17/2026 12:10:00 AM")).toBe("00:10 17/11/2026");
    expect(logic.vcbTime("lạ")).toBe("lạ");
    expect(logic.fxNote({ rate: 26350, source: "Vietcombank", stale: true })).toContain("tỷ giá cũ");
    expect(logic.fxNote(null)).toBe("");
  });
});

describe("biểu đồ tròn mục được dùng nhiều nhất", () => {
  it("summarizeStats tính tổng lượt mọi mục, kể cả ngoài top 10", () => {
    const hits = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`m${i}`, 1]));
    const s = logic.summarizeStats([{ id: "2026-11-15", data: { item_hits: hits } }], ["2026-11-15"]);
    expect(s.topItems).toHaveLength(10);
    expect(s.itemTotal).toBe(12);
  });

  it("tối đa 5 mục có tên, phần còn lại gộp 'khác'; tổng phần = 1", () => {
    const top = [8, 5, 3, 2, 1, 1].map((count, i) => ({ slug: `m${i}`, count }));
    const sl = logic.pieSlices(top, 25);
    expect(sl).toHaveLength(6);
    expect(sl.slice(0, 5).map((x) => x.slug)).toEqual(["m0", "m1", "m2", "m3", "m4"]);
    expect(sl[5]).toMatchObject({ slug: null, count: 6 });
    expect(sl.reduce((a, x) => a + x.share, 0)).toBeCloseTo(1);
  });

  it("ít mục thì không có 'khác'; không có lượt thì rỗng", () => {
    expect(logic.pieSlices([{ slug: "a", count: 3 }], 3)).toEqual([{ slug: "a", count: 3, share: 1 }]);
    expect(logic.pieSlices([], 0)).toEqual([]);
  });

  it("pieArc: cả vòng và nửa vòng", () => {
    expect(logic.pieArc(0, 1, 10)).toContain("A10 10 0 1 1 0 10");
    expect(logic.pieArc(0, 0.5, 10)).toBe("M0 0L0 -10A10 10 0 0 1 0 10Z");
  });
});

describe("phân trang danh sách", () => {
  const rows = Array.from({ length: 37 }, (_, i) => i + 1);

  it("số dòng mỗi trang chỉ nhận 10, 20, 50", () => {
    expect(logic.PAGE_SIZES).toEqual([10, 20, 50]);
    expect(logic.pageSize("20")).toBe(20);
    expect(logic.pageSize(50)).toBe(50);
    expect(logic.pageSize(null)).toBe(10);
    expect(logic.pageSize("15")).toBe(10);
  });

  it("cắt trang và kéo trang về khoảng hợp lệ", () => {
    expect(logic.pageSlice(rows, 1, 10)).toMatchObject({ page: 1, pages: 4, total: 37, from: 1, to: 10 });
    const last = logic.pageSlice(rows, 4, 10);
    expect(last.items).toEqual([31, 32, 33, 34, 35, 36, 37]);
    expect(last).toMatchObject({ from: 31, to: 37 });
    expect(logic.pageSlice(rows, 9, 20)).toMatchObject({ page: 2, from: 21, to: 37 });
    expect(logic.pageSlice(rows, 0, 50)).toMatchObject({ page: 1, pages: 1, to: 37 });
    expect(logic.pageSlice([], 3, 10)).toMatchObject({ page: 1, pages: 1, total: 0, from: 0, to: 0, items: [] });
  });

  it("nút số trang gọn, có dấu …", () => {
    expect(logic.pageNumbers(1, 1)).toEqual([1]);
    expect(logic.pageNumbers(2, 4)).toEqual([1, 2, 3, 4]);
    expect(logic.pageNumbers(1, 10)).toEqual([1, 2, null, 10]);
    expect(logic.pageNumbers(5, 10)).toEqual([1, null, 4, 5, 6, null, 10]);
    expect(logic.pageNumbers(3, 10)).toEqual([1, 2, 3, 4, null, 10]);
  });
});

// ---------- Trả lời người hỏi (bước 5) ----------
import { readFileSync } from "node:fs";

describe("buildReplyMessage: bản chép khớp bộ mẫu chung với functions", () => {
  const fixture = JSON.parse(readFileSync(new URL("../../functions/test/fixtures/reply-message.json", import.meta.url), "utf8"));
  for (const c of fixture.cases) {
    it(c.name, () => {
      const asks = c.asks.map(({ askedAt, ...a }) => ({ ...a, askedAtMs: askedAt ? Date.parse(askedAt) : null }));
      expect(logic.buildReplyMessage(asks, c.answer)).toBe(c.expected);
    });
  }
  it("câu gốc cắt 200 ký tự", () => {
    const q = logic.replyQuote({ question: "ệ".repeat(250) });
    expect(Array.from(q)).toHaveLength(201);
  });
});

describe("trả lời người hỏi: hàm phụ của trang", () => {
  const NOW = Date.parse("2026-11-25T03:00:00Z");
  const ts = (ms) => ({ toMillis: () => ms });
  const a = (id, chatId, fromId, hoursAgo, extra = {}) => ({
    id, chatId, chatType: "GROUP", fromId, displayName: fromId, question: `q-${id}`, askedAtMs: NOW - hoursAgo * 3600e3,
    source: null, status: "pending", error: null, ...extra,
  });

  it("askFromDoc đọc tài liệu ask; thiếu trường thì mặc định an toàn", () => {
    expect(logic.askFromDoc("m1", {
      chat_id: "g1", chat_type: "GROUP", from_id: "u1", display_name: "X", question: "q",
      asked_at: ts(5), reply_status: "failed", reply_error: "api_error: x", source: "image",
    })).toEqual({
      id: "m1", chatId: "g1", chatType: "GROUP", fromId: "u1", displayName: "X", question: "q",
      askedAtMs: 5, source: "image", status: "failed", error: "api_error: x",
    });
    expect(logic.askFromDoc("m2", {})).toMatchObject({ chatId: null, question: "", askedAtMs: null, status: "pending" });
  });

  it("askSummary: chỉ đếm ask còn chờ (pending, failed); người theo from_id, nhóm theo chat_id", () => {
    expect(logic.askSummary([
      a("1", "g1", "u1", 1), a("2", "g1", "u1", 2), a("3", "g2", "u2", 1, { status: "failed" }),
      a("4", "g3", "u3", 1, { status: "sent" }), a("5", "g4", "u4", 1, { status: "skipped" }),
    ])).toEqual({ asks: 3, people: 2, chats: 2 });
  });

  it("askFlags: quá 72 giờ → cảnh báo, bỏ chọn; nhóm không còn trong cấu hình → bỏ chọn; thiếu chat_id → bỏ chọn", () => {
    const opts = { nowMs: NOW, allowedChatIds: ["g1"] };
    expect(logic.askFlags(a("1", "g1", "u1", 71), opts)).toEqual({ oldDays: null, notAllowed: false, noChat: false, preselect: true });
    expect(logic.askFlags(a("1", "g1", "u1", 24 * 4), opts)).toMatchObject({ oldDays: 4, preselect: false });
    expect(logic.askFlags(a("1", "g9", "u1", 1), opts)).toMatchObject({ notAllowed: true, preselect: false });
    expect(logic.askFlags(a("1", "u1", "u1", 1, { chatType: "PRIVATE" }), opts)).toMatchObject({ notAllowed: false, preselect: true });
    expect(logic.askFlags(a("1", null, "u1", 1), opts)).toMatchObject({ noChat: true, preselect: false });
  });

  it("replyPlan: mỗi nhóm một tin chỉ có người của nhóm đó; đo tin dài nhất", () => {
    const plan = logic.replyPlan([a("1", "g1", "X", 3), a("2", "g2", "Y", 2), a("3", "g1", "Z", 1)], "Đáp án");
    expect(plan.groups.map((g) => [g.chatId, g.asks.map((x) => x.id)])).toEqual([["g1", ["1", "3"]], ["g2", ["2"]]]);
    expect(plan.groups[0].text).toBe('📌 Trả lời câu hỏi của X, Z:\n"q-3"\n\nĐáp án');
    expect(plan.groups[1].text).not.toContain("X");
    expect(plan.sendable).toBe(2);
    expect(plan.over).toBe(false);
    const long = logic.replyPlan([a("1", "g1", "X", 1)], "x".repeat(1990));
    expect(long.over).toBe(true);
    expect(long.maxLength).toBeGreaterThan(2000);
  });

  it("defaultReplyAnswer: nội dung + link như bot gửi; chatDisplayName", () => {
    expect(logic.defaultReplyAnswer({ answer: "Vào mục Thuế.", links: [{ label: "Video", url: "https://youtu.be/x" }, { url: "http://x" }] }))
      .toBe("Vào mục Thuế.\n\nVideo: https://youtu.be/x");
    expect(logic.defaultReplyAnswer({ answer: " A ", links: [] })).toBe("A");
    expect(logic.chatDisplayName("g1", "GROUP", { g1: "Nhóm A" })).toBe("Nhóm A");
    expect(logic.chatDisplayName("zgr-0123456789ABCDEF", "GROUP", {})).toBe("Nhóm zgr-0123…CDEF");
    expect(logic.chatDisplayName("u1", "PRIVATE", {})).toBe("Chat riêng");
  });

  it("replyResultLabel", () => {
    expect(logic.replyResultLabel({ status: "sent" })).toMatchObject({ icon: "✅" });
    expect(logic.replyResultLabel({ status: "failed", error: "TEXT_TOO_LONG" }).text).toBe("Lỗi: Tin quá 2.000 ký tự");
    expect(logic.replyResultLabel({ status: "failed", error: "api_error[-201]: x" }).text).toBe("Lỗi: api_error[-201]: x");
    expect(logic.replyResultLabel({ status: "skipped", error: "ALREADY_SENT" }).text).toBe("Đã gửi trước đó");
  });
});

describe("Thêm vào câu gợi ý (spec câu gợi ý, bước 3)", () => {
  const fx = JSON.parse(readFileSync(new URL("../../functions/test/fixtures/suggestion-text.json", import.meta.url), "utf8"));
  const { cleanSuggestion, normalizeSuggestion, suggestionHasPii, suggestionPrefill, suggestionState, checkSuggestion,
    lowSuggestionConfidence } = logic;

  it.each(fx.normalize)("bộ mẫu chung: normalize %o", ({ in: s, out }) => expect(normalizeSuggestion(s)).toBe(out));
  it.each(fx.clean)("bộ mẫu chung: clean %o", ({ in: s, out }) => expect(cleanSuggestion(s, fx.botName)).toBe(out));
  it.each(fx.pii)("bộ mẫu chung: pii %o", ({ in: s, out }) => expect(suggestionHasPii(s)).toBe(out));

  it("S3: điền sẵn câu đã bỏ @bot; thông tin cá nhân thay bằng [đã ẩn]", () => {
    expect(suggestionPrefill("@Bot TTHC Đảng  cài ký số\nthế nào", "Bot TTHC Đảng")).toBe("cài ký số thế nào");
    expect(suggestionPrefill("ký số lỗi gọi 0912 345 678 nhé", "Bot TTHC Đảng")).toBe("ký số lỗi gọi [đã ẩn] nhé");
  });

  const kb = new Map([
    ["ky-so", { title: "Cài ký số", status: "approved", questions: ["cài ký số", "video cài ký số"] }],
    ["con-dau", { title: "Con dấu", status: "approved", questions: ["cấu hình con dấu"] }],
    ["nhap", { title: "Nháp", status: "draft", questions: [] }],
    ["day", { title: "Đầy", status: "approved", questions: Array.from({ length: 50 }, (_, i) => `câu ${i}`) }],
  ]);
  const row = (o = {}) => ({ outcome: "answered", send_ok: true, matched_slug: "ky-so", question: "cài ký số sao", ...o });

  it("S1, S2, S12: nút chỉ ở lượt Trả lời được, có mục còn Đã duyệt, có chữ; S5: đã thêm thì là nhãn", () => {
    expect(suggestionState(row(), kb)).toBe("button");
    expect(suggestionState(row({ outcome: "replied" }), kb)).toBe("button");
    expect(suggestionState(row({ outcome: "handoff" }), kb)).toBe(null);
    expect(suggestionState(row({ outcome: "error" }), kb)).toBe(null);
    expect(suggestionState(row({ send_ok: false }), kb)).toBe(null);
    expect(suggestionState(row({ outcome: "ignored", ignore_reason: "quota" }), kb)).toBe(null);
    expect(suggestionState(row({ outcome: "admin_reply" }), kb)).toBe(null);
    expect(suggestionState(row({ matched_slug: null }), kb)).toBe(null);
    expect(suggestionState(row({ matched_slug: "da-xoa" }), kb)).toBe(null);
    expect(suggestionState(row({ matched_slug: "nhap" }), kb)).toBe(null);
    expect(suggestionState(row({ question: "  " }), kb)).toBe(null);
    expect(suggestionState(row({ source: "image", question: "lỗi này là sao" }), kb)).toBe("button");
    expect(suggestionState(row({ suggestion_added_at: { seconds: 1 }, suggestion_kb_item_id: "ky-so" }), kb)).toBe("added");
  });

  it("S8: cảnh báo vàng khi độ tin cậy dưới ngưỡng", () => {
    expect(lowSuggestionConfidence(0.8, 0.85)).toBe(true);
    expect(lowSuggestionConfidence(0.85, 0.85)).toBe(false);
    expect(lowSuggestionConfidence(null, 0.85)).toBe(false);
  });

  it("độ dài 5–300, thông tin cá nhân, mục không dùng được, mục đủ 50 câu → chặn lưu", () => {
    expect(checkSuggestion("cài ký số thế nào", "ky-so", kb, "Bot TTHC Đảng").errors).toEqual([]);
    expect(checkSuggestion("ký", "ky-so", kb).errors[0]).toContain("5–300");
    expect(checkSuggestion("x".repeat(301), "ky-so", kb).errors[0]).toContain("5–300");
    expect(checkSuggestion("ký số lỗi [đã ẩn] nhé", "ky-so", kb).errors.join()).toContain("thông tin cá nhân");
    expect(checkSuggestion("cài ký số thế nào", "nhap", kb).errors.join()).toContain("Đã duyệt");
    expect(checkSuggestion("cài ký số thế nào", "", kb).errors.join()).toContain("Chọn mục");
    const full = checkSuggestion("câu mới hoàn toàn", "day", kb);
    expect(full.full).toBe(true);
    expect(full.errors.join()).toContain("50");
    // Câu đã có trong mục đủ 50: không chặn (máy chủ chỉ đánh dấu).
    expect(checkSuggestion("Câu 3!", "day", kb)).toMatchObject({ same: true, full: false, errors: [] });
  });

  it("S6, S7: trùng trong mục, chỉ khác dấu, trùng ở mục khác", () => {
    expect(checkSuggestion("Cài   KÝ SỐ???", "ky-so", kb)).toMatchObject({ same: true, others: [] });
    expect(checkSuggestion("cai ky so", "ky-so", kb)).toMatchObject({ same: false, accentOnly: "cài ký số" });
    expect(checkSuggestion("Cấu hình con dấu!", "ky-so", kb).others).toEqual([{ slug: "con-dau", title: "Con dấu", status: "approved" }]);
    expect(checkSuggestion("Cấu hình con dấu!", "con-dau", kb)).toMatchObject({ same: true, others: [] });
  });
});
describe("Thống kê: lọc khoảng ngày", () => {
  const { defaultStatsRange, daysInRange, statsDayLabel, STATS_MAX_DAYS } = logic;

  it("mặc định: ngày 1 tháng hiện tại → hôm nay, theo giờ Việt Nam", () => {
    expect(defaultStatsRange(new Date("2026-11-26T03:00:00Z"))).toEqual({ from: "2026-11-01", to: "2026-11-26" });
    // 30/11 17:30 UTC = 01/12 00:30 giờ Việt Nam
    expect(defaultStatsRange(new Date("2026-11-30T17:30:00Z"))).toEqual({ from: "2026-12-01", to: "2026-12-01" });
  });

  it("liệt kê đủ ngày, gồm hai đầu, qua tháng và năm", () => {
    expect(daysInRange("2026-11-01", "2026-11-03")).toEqual({ days: ["2026-11-01", "2026-11-02", "2026-11-03"] });
    expect(daysInRange("2026-11-26", "2026-11-26")).toEqual({ days: ["2026-11-26"] });
    expect(daysInRange("2026-12-31", "2027-01-01").days).toEqual(["2026-12-31", "2027-01-01"]);
    expect(daysInRange("2028-02-28", "2028-03-01").days).toHaveLength(3);
  });

  it("báo lỗi khi thiếu ngày, ngày sai, đảo ngược, quá dài", () => {
    expect(daysInRange("", "2026-11-26").error).toMatch(/Chọn đủ/);
    expect(daysInRange("2026-02-30", "2026-03-01").error).toMatch(/Chọn đủ/);
    expect(daysInRange("2026-11-26", "2026-11-01").error).toMatch(/trước hoặc trùng/);
    expect(daysInRange("2025-01-01", "2026-11-26").error).toContain(`${STATS_MAX_DAYS} ngày`);
    expect(daysInRange("2025-11-26", "2026-11-26").days).toHaveLength(STATS_MAX_DAYS);
  });

  it("nhãn ngày", () => {
    expect(statsDayLabel("2026-11-05", false)).toBe("05/11");
    expect(statsDayLabel("2026-11-05", true)).toBe("05/11/2026");
  });
});

describe("Lịch sử: Bot hiểu là, Mục gần nhất, nghĩa của độ tin cậy", () => {
  const { confidenceLabel, nearestSlugToShow, filterHistory, maskPii } = logic;

  it("độ tin cậy kèm nghĩa theo lý do", () => {
    expect(confidenceLabel({ confidence: 0.93, matched_slug: "ky-so", reason: null }))
      .toEqual({ short: "độ tin cậy 0.93", long: "0.93" });
    expect(confidenceLabel({ confidence: 0.6, matched_slug: null, reason: "no_match" }))
      .toEqual({ short: "chắc 0.60 là kho không có", long: "0.60: mức chắc rằng kho không có mục phù hợp" });
    expect(confidenceLabel({ confidence: 0.55, matched_slug: null, reason: "low_confidence" }).short)
      .toBe("độ tin cậy 0.55, dưới ngưỡng");
    expect(confidenceLabel({ confidence: null })).toBeNull();
    expect(confidenceLabel({})).toBeNull();
  });

  it("mục gần nhất chỉ hiện khi khác mục đã trả lời", () => {
    expect(nearestSlugToShow({ matched_slug: "ky-so", nearest_slug: "ky-so" })).toBeNull();
    expect(nearestSlugToShow({ matched_slug: null, nearest_slug: "ky-so" })).toBe("ky-so");
    expect(nearestSlugToShow({ matched_slug: null, nearest_slug: null })).toBeNull();
    expect(nearestSlugToShow({ matched_slug: null })).toBeNull();
  });

  it("ô tìm tìm cả trong Bot hiểu là, nhưng không lộ phần đã ẩn", () => {
    const rows = [{ id: "a", question: "x", ai_understanding: "Thông báo gửi cả nhóm, gọi ⟦Nguyễn An⟧" }];
    expect(filterHistory(rows, "thong bao")).toHaveLength(1);
    expect(filterHistory(rows, "nguyen an")).toHaveLength(0);
    expect(maskPii("hỏi ⟦Nguyễn An⟧")).toBe("hỏi [đã ẩn]");
  });
});
