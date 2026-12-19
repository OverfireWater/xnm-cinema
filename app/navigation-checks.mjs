// 两套浏览器用例共用，检查实际位置、入口唯一性和滚动后的遮挡。
export async function checkHeader(page, check, label, visible = true) {
  const metrics = await page.evaluate(async () => {
    const desktop = matchMedia("(min-width: 1024px)").matches;
    const controls = [
      ...document.querySelectorAll(
        ".desktop-search, .xnm-searchbtn, .search-field",
      ),
    ].filter((el) => el.getClientRects().length);
    const header = controls[0]?.closest("header");
    const main = document.querySelector(".xnm-main");
    const before = header?.getBoundingClientRect();
    const footer = document.querySelector('.xnm-icp');
    const footerTop = footer.getBoundingClientRect().top;
    const contentTop = main.getBoundingClientRect().top;
    const start = scrollY;
    window.scrollTo(0, 300);
    await new Promise(requestAnimationFrame);
    const after = header?.getBoundingClientRect();
    const rect = footer.getBoundingClientRect();
    const nav = document.querySelector('.xnm-tabbar');
    const bottom = !desktop && nav.offsetHeight ? nav.getBoundingClientRect().top : innerHeight;
    const left = desktop ? document.querySelector('.xnm-side').getBoundingClientRect().right : 0;
    const footerFixed = getComputedStyle(footer).position === 'fixed' && rect.height > 0 &&
      rect.top === footerTop && Math.abs(rect.bottom - bottom) < 1 &&
      rect.left === left && rect.right === document.documentElement.clientWidth;
    const scrolled = scrollY > 0;
    const offset = after?.top;
    const drift = offset - before?.top;
    const overlap =
      desktop &&
      document.querySelector(".search-top")?.getBoundingClientRect().top <
        after?.bottom;
    window.scrollTo(0, start);
    await new Promise(requestAnimationFrame);
    return {
      width: innerWidth,
      desktop,
      footerFixed,
      scrolled,
      offset,
      drift,
      overlap,
      contentTop,
      count: controls.length,
      topbar: !!header?.matches(".xnm-topbar"),
      position: header && getComputedStyle(header).position,
      overflow:
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
    };
  });
  check(`${metrics.width}px ${label} 备案号固定在内容视口底部`, metrics.footerFixed);
  const correct = visible
    ? metrics.count === 1 &&
      metrics.offset === 0 &&
      metrics.drift === 0 &&
      !metrics.overlap &&
      (metrics.desktop
        ? metrics.topbar &&
          metrics.position === "fixed" &&
          metrics.contentTop === 70
        : metrics.position === "sticky")
    : metrics.count === 0 && (!metrics.desktop || metrics.contentTop === 10);
  check(
    `${metrics.width}px ${label} 搜索栏${visible ? "固定" : "隐藏"}且无横向溢出`,
    correct && !metrics.overflow,
    JSON.stringify(metrics),
  );
}

export async function checkProfile(page, check, width) {
  await page.setViewportSize({ width, height: width < 720 ? 844 : 900 });
  await page.locator(".profile-avatar img").evaluate((img) => img.decode());
  await checkHeader(page, check, "我的", false);
  const layout = await page.evaluate(() => {
    const rect = (selector) =>
      document.querySelector(selector).getBoundingClientRect();
    const cards = [...document.querySelectorAll(".func")].map((el) =>
      el.getBoundingClientRect(),
    );
    return {
      order:
        rect(".profile-head").bottom <= rect(".profile-row").top &&
        rect(".profile-row").bottom < cards[0].top,
      rows: new Set(cards.map((card) => card.top)).size,
      targets:
        cards.length === 3 &&
        cards.every(
          (card) =>
            card.height >= 44 && card.left >= 0 && card.right <= innerWidth,
        ),
      name: document.querySelector(".profile-name").innerText,
      status: document.querySelector(".profile-sub").innerText,
    };
  });
  check(
    `${width}px 账户、历史和常用功能布局`,
    layout.order &&
      layout.targets &&
      layout.rows === (width < 720 ? 3 : 1) &&
      !!layout.name &&
      layout.status.includes("已登录"),
    JSON.stringify(layout),
  );

  for (const [selector, title] of [
    [".profile-row", "观看历史"],
    [".func.favorites", "我的收藏"],
    [".func.downloads", "我的下载"],
  ]) {
    await page.locator(selector).click();
    await page.locator(".search-top h1", { hasText: title }).waitFor();
    await checkHeader(page, check, title);
    await page.locator('.search-top [aria-label="返回"]').click();
    await page.locator(".profile-name").waitFor();
  }
  await page.locator(".func.settings").click();
  const dialog = page.getByRole("dialog", { name: "设置" });
  await dialog.waitFor();
  const setting = dialog.getByRole("switch").first();
  const original = await setting.isChecked();
  await setting.click();
  const toggled = await setting.isChecked();
  await setting.click();
  check(
    `${width}px 设置可切换和还原`,
    original !== toggled && (await setting.isChecked()) === original,
  );
  await dialog.locator(".ant-modal-close").click();
  await dialog.waitFor({ state: "hidden" });
}

// 只在隔离的测试浏览器内写入观看记录，用同一组数据验证两种排版。
export async function checkMediaCards(page, check, widths) {
  await page.evaluate(() => {
    const rows = Array.from({ length: 12 }, (_, index) => [
      `layout-${index}`,
      {
        index,
        date: Date.now(),
        time: 30,
        duration: 100,
        episodeName: `第${index + 1}集`,
        meta: {
          title: `观看记录 ${index + 1}`,
          art: "/media/bunny.jpg",
          lineName: "本站",
        },
      },
    ]);
    localStorage.setItem(
      "xnm.v1.history",
      JSON.stringify(Object.fromEntries(rows)),
    );
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator(".profile-row").click();
  for (const [label, selector] of [
    ["观看历史", ".hist-row"],
    ["排行榜", ".rank-entry .listcard"],
  ]) {
    await page.locator(selector).nth(1).waitFor();
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      const layout = await page.evaluate((selector) => {
        const elements = [...document.querySelectorAll(selector)];
        const rects = elements.map((e) => e.getBoundingClientRect());
        const style = getComputedStyle(elements[0]);
        return {
          columns: rects.filter((r) => Math.abs(r.top - rects[0].top) < 1)
            .length,
          shadow: style.boxShadow !== "none",
          radius: style.borderRadius,
          overflow:
            document.documentElement.scrollWidth > innerWidth ||
            rects.some((r) => r.right > innerWidth),
        };
      }, selector);
      check(
        `${width}px ${label}排版`,
        !layout.overflow &&
          (width >= 1024
            ? layout.columns >= 2 && layout.shadow && layout.radius === "16px"
            : layout.columns === 1),
        JSON.stringify(layout),
      );
    }
    if (label === "观看历史") {
      check(
        "历史卡片保留进度、续播及删除",
        (await page.locator(".hist-row .resume").count()) === 12 &&
          (await page.locator(".hist-del").count()) === 12 &&
          (await page
            .locator(".hist-row .bar i")
            .first()
            .evaluate((el) => el.style.width === "30%")),
      );
      await page.locator(".history-page [aria-label=返回]").click();
      await page.locator(".profile-page").waitFor();
      await page.locator(".xnm-tab", { hasText: "排行榜" }).click();
    }
  }
}
