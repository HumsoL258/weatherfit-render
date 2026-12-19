import "./offer-modules.mjs";
import assert from "node:assert/strict";
import test from "node:test";
const { shopQueries, shopDestinations, parseShopShare } =
  await import("../src/lib/shop-query.ts");
const { parseShop } = await import("../src/lib/shopping.ts");
const { categories, parseProductLink } =
  await import("../src/lib/weatherfit.ts");

const request = parseShop("下周面试，不急，想买一件女款灰色西装，预算三百元");
const outfit = {
  occasion: "正式会面",
  temperature: 7,
  forecastAvailable: true,
  rain: false,
  items: [
    {
      name: "小吴在杭州买的高腰阔腿裤，尾号3012",
      category: "下装",
      available: true,
    },
  ],
};

test("用户明确的长款和厚度优先于自动推断的短款或轻薄", () => {
  const long = shopQueries(
    { kind: "风衣" },
    "外套",
    { ...outfit, temperature: 26 },
    "喜欢长款",
  ).join();
  assert.match(long, /长款/);
  assert.doesNotMatch(long, /短款/);
  const thick = shopQueries(
    { kind: "风衣" },
    "外套",
    { ...outfit, temperature: 26 },
    "只看加厚款",
  ).join();
  assert.match(thick, /加厚/);
  assert.doesNotMatch(thick, /轻薄/);
});

test("三组短词分别利用场景、已有单品与天气，且保留全部款色要求", () => {
  const search = shopQueries(
    request,
    "外套",
    outfit,
    "简约，预算300，电话13812345678，上海二路，男款",
  );
  assert.equal(search.length, 3);
  assert.equal(new Set(search).size, 3);
  for (const query of search) {
    assert.match(query, /女款 灰色 西装/);
    assert.doesNotMatch(query, /男|杭州|上海|小吴|面试|预算|电话|高腰|阔腿|\d/);
    assert.ok(query.length <= 24);
  }
  for (const word of ["商务", "短款", "保暖", "简约"])
    assert.ok(search.join().includes(word));
});

test("不同天气和衣橱改变搜索方向，无预报时不使用气温和降雨", () => {
  const get = (patch) =>
    shopQueries({ kind: "夹克" }, "外套", { ...outfit, ...patch }).join();
  assert.match(get({ rain: true }), /防泼水/);
  assert.match(get({ temperature: 30 }), /轻薄/);
  assert.doesNotMatch(
    get({ forecastAvailable: false, rain: true }),
    /防泼水|保暖|轻薄/,
  );
  assert.doesNotMatch(
    get({ items: [{ category: "外套", name: "短款高腰夹克" }] }),
    /短款/,
  );
  assert.match(get({ items: [{ category: "上装", name: "衬衫" }] }), /挺括/);
  assert.match(
    shopQueries({ kind: "运动鞋", category: "鞋履" }, "外套", {
      rain: true,
    }).join(),
    /防滑/,
  );
});

test("拒购、临时急用、零预算、冲突与不明品类不退回到默认外套", () => {
  for (const input of [
    "不买东西",
    "今天就要穿，买件风衣",
    "只用衣橱",
    "买个保温杯",
    "预算0元买开衫",
  ]) {
    assert.deepEqual(shopQueries(parseShop(input), "外套"), [], input);
  }
  for (const unsupported of [
    { kind: "其他单品" },
    { kind: "小白鞋", color: "黑" },
    { kind: "西装", avoid: ["西服"] },
    { fit: "男", avoid: ["男装"] },
    { color: "黑", avoid: ["黑色"] },
    { kind: "风衣 13812345678" },
    { fit: "女 北京" },
    { color: "天空路" },
  ]) {
    assert.deepEqual(shopQueries(unsupported, "外套"), []);
  }
});

test("排除项和换色意图优先于推断偏好，不根据性别线索擅自补款别", () => {
  const next = parseShop("换个颜色", request);
  assert.doesNotMatch(shopQueries(next, "外套", outfit).join(), /灰/);
  const words = shopQueries(
    { kind: "风衣", avoid: ["短款", "黑"] },
    "外套",
    outfit,
    "喜欢简约，不喜欢宽松，不要休闲，男装。",
  ).join();
  assert.match(words, /简约/);
  assert.doesNotMatch(words, /短款|黑|宽松|休闲|男款|女款/);
  const bag = shopQueries(parseShop("想买个男款黑色双肩包"), "外套", outfit);
  assert.ok(bag.length > 0);
  for (const query of bag) assert.match(query, /男款 黑色 双肩包/);
  for (const category of categories)
    assert.ok(shopQueries({}, category).length >= 2);
});

test("淘宝文案分离标题、短链和淘口令，避免把原消息拼进关键词", () => {
  const parsed = parseShopShare(
    "小李电话13812345678 【淘宝】假一赔四 https://m.tb.cn/h.abc?tk=XYZ （复制￥abCD34Ef567￥）「优衣库 女款 白色 纯棉 简约 夏季短袖T恤」 ¥99.5 包邮 上海市",
  );
  assert.equal(parsed.url, "https://m.tb.cn/h.abc?tk=XYZ");
  assert.equal(parsed.market, "淘宝");
  assert.equal(parsed.code, "￥abCD34Ef567￥");
  for (const part of [parsed.keyword, parsed.title]) {
    assert.match(part, /优衣库 女款 白色 短袖T恤/);
    assert.doesNotMatch(part, /小李|上海|包邮|\d|XYZ|abCD/);
  }
  const jd = parseShopShare(
    "【京东】李宁 男士黑色运动鞋 618限时折扣！https://u.jd.com/abDC。",
  );
  assert.equal(jd.market, "京东");
  assert.equal(jd.url, "https://u.jd.com/abDC");
  assert.equal(jd.keyword, "李宁 男款 黑色 运动鞋");
});

test("纯口令仅为淘宝本机提示，不捏造网址或商品", () => {
  const short = parseShopShare(
    "【淘宝】https://e.tb.cn/h.Test点击打开「黑色 休闲西裤 男」",
  );
  assert.equal(short.url, "https://e.tb.cn/h.Test");
  assert.equal(short.keyword, "男款 黑色 休闲西裤");
  for (const raw of [
    "¥A1b2C3D4¥",
    "￥abC123¥",
    "₤TaO112233₤",
    "€A1B2C3€",
    "$CODEABC$",
  ]) {
    const result = parseShopShare(raw);
    assert.equal(result.code, raw);
    assert.equal(result.market, "淘宝");
    assert.deepEqual(result.urls, []);
    assert.equal(result.url, undefined);
    assert.equal(result.title, undefined);
    assert.equal(result.keyword, undefined);
  }
  for (const bad of [
    "￥12345678￥",
    "￥123.99",
    "￥ab￥",
    "13812345678",
    "领取红包，今日包邮",
  ]) {
    assert.equal(parseShopShare(bad).code, undefined);
    assert.equal(parseShopShare(bad).keyword, undefined);
  }
});

test("七个平台网址交由商品链接规则识别，保留顺序、去重并限制数量", () => {
  const cases = [
    ["京东", "https://item.jd.com/1234567.html"],
    ["京东", "https://3.cn/abCd"],
    ["淘宝", "https://item.taobao.com/item.htm?id=5555"],
    ["天猫", "https://detail.tmall.com/item.htm?id=3677"],
    ["拼多多", "https://mobile.yangkeduo.com/goods.html?goods_id=55667"],
    ["唯品会", "https://detail.vip.com/detail-9898-12345.html"],
    [
      "H&M",
      "https://www.hm.com.cn/items/espier-detail?article_number=1234567890",
    ],
    ["ZARA", "https://www.zara.cn/cn/zh/coat-p12345678.html"],
  ];
  for (const [market, url] of cases) {
    const result = parseShopShare("（" + url + "）");
    assert.equal(result.market, market);
    assert.equal(result.url, url);
    assert.equal(result.keyword, undefined);
  }
  const urls = cases.map(([, url]) => url);
  const multi = parseShopShare([urls[0], ...urls].join("，"));
  assert.deepEqual(multi.urls, urls.slice(0, 4));
  assert.equal(multi.url, urls[0]);
});

test("不接受仿冒域名、非 HTTPS、嵌入式网址、凭据或从网址参数偷带的商品词", () => {
  for (const bad of [
    "https://item.jd.com.example.org/item?title=西装",
    "https://user:secret@item.jd.com/222.html",
    "https://example.com/?url=https://item.jd.com/333.html",
    "javascript:https://item.jd.com/333.html",
    "https://item.jd.com:1234/111.html",
    "https://www.zara.cn/cn/zh/",
    "https://www.hm.com.cn/items/espier-detail?id=xx",
    "http://u.jd.com/123",
    "https://item.jd.com\\@evil.net/test",
  ]) {
    const result = parseShopShare(bad);
    assert.deepEqual(result.urls, [], bad);
    assert.equal(result.keyword, undefined);
  }
  const good = parseShopShare("https://u.jd.com/x?secret=女款灰色西装");
  assert.equal(good.keyword, undefined);
});

test("七个站点按经核对的词搜索，ZARA 按单品和款别、唯品会支持带词登录", () => {
  const phrase = "女款 灰色 西装";
  const { terms } = shopDestinations(request, "外套", outfit);
  const { links, word } = shopDestinations(
    request,
    "外套",
    outfit,
    "",
    terms[1],
  );
  assert.equal(links.length, 7);
  assert.ok(word.startsWith(phrase));
  assert.equal(word, terms[1]);
  const routes = {
    京东: ["search.jd.com", "/Search", "keyword"],
    淘宝: ["s.taobao.com", "/search", "q"],
    天猫: ["list.tmall.com", "/search_product.htm", "q"],
    拼多多: ["mobile.yangkeduo.com", "/search_result.html", "search_key"],
    唯品会: ["category.vip.com", "/suggest.php", "keyword"],
    "H&M": ["www.hm.com.cn", "/items", "keyword"],
    ZARA: ["www.zara.cn", "/cn/zh/search", "searchTerm"],
  };
  for (const { market, url, name } of links) {
    const [site, path, key] = routes[market];
    const u = new URL(url);
    assert.equal(u.origin, "https://" + site);
    assert.equal(u.pathname, path);
    assert.equal(u.searchParams.get(key), market === "ZARA" ? "西装" : word);
    assert.equal(
      u.searchParams.get("ev"),
      market === "京东" ? "exprice_0-300" : null,
    );
    assert.equal(
      u.searchParams.get("section"),
      market === "ZARA" ? "WOMAN" : null,
    );
    assert.equal(name, market === "ZARA" ? "女款 西装" : word);
    assert.equal(parseProductLink(url), null);
    assert.deepEqual(parseShopShare(url).urls, []);
  }
});
test("遵守平台选择、排除项、拒购以及未指定款别，不泄露自由文本", () => {
  for (const market of ["H&M", "ZARA", "唯品会"]) {
    const { links } = shopDestinations(
      { kind: "开衫", market },
      "外套",
      outfit,
      "张某 13812345678",
      "上次 杭州 13812345678",
    );
    assert.equal(links.length, 1);
    assert.equal(links[0].market, market);
    assert.doesNotMatch(decodeURI(links[0].url), /section=|138|张|上次|杭州/);
    const skipped = shopDestinations({ skipMarket: market }, "上装").links;
    assert.equal(skipped.length, 6);
    assert.ok(skipped.every((l) => l.market !== market));
    for (const blocked of [
      { blocked: true },
      { budget: 0 },
      { kind: "隐私信息" },
      { avoid: ["开衫"] },
    ]) {
      assert.deepEqual(
        shopDestinations({ kind: "开衫", market, ...blocked }, "外套").links,
        [],
      );
    }
  }
  const male = shopDestinations(
    { market: "ZARA", fit: "男", kind: "开衫" },
    "外套",
  ).links[0];
  assert.equal(new URL(male.url).searchParams.get("section"), "MAN");
  assert.equal(male.name, "男款 开衫");
  assert.equal(parseProductLink("https://www.vip.com/"), null);
  assert.equal(parseProductLink("https://www.taobao.com/"), null);
});
