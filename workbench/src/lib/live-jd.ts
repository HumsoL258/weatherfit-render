// Public JD retail listings. Only fixed category IDs are requested: no query
// text, login session or user identifiers leave the app. The IDs are pages,
// not SKUs. Their current cards are discovered and checked on each request.
import type { LiveQuery } from "./live-query";
import type { ExternalProduct } from "./shopping";

type Pages = readonly [men: number, women: number];
type Collection = {
  category: LiveQuery["category"];
  match: RegExp;
  pages: Pages;
  colors?: Record<string, Pages>;
  exclude?: RegExp;
};
const collections: Record<string, Collection> = {
  针织衫: {
    category: "上装",
    match: /毛衣|针织衫|羊[毛绒]衫|针织套衫|毛衫/,
    exclude: /开衫|开襟|马甲|背心|毛衣链|外套|两件套|针织裙/,
    pages: [257993, 486234],
    colors: {
      黑: [1971289, 1530916],
      白: [1814951, 267603],
      红: [2000618, 2014411],
      灰: [506684, 2562324],
    },
  },
  衬衫: {
    category: "上装",
    match: /衬衫|衬衣/,
    exclude: /衬衫裙|假领/,
    pages: [175025, 180090],
    colors: {
      白: [196836, 221592],
      蓝: [1722421, 1778093],
      黑: [421544, 407678],
    },
  },
  T恤: {
    category: "上装",
    match: /t恤|体恤/i,
    pages: [26460, 26656],
    colors: { 黑: [342228, 33061], 白: [26926, 292326] },
  },
  卫衣: { category: "上装", match: /卫衣/, pages: [179154, 181024] },
  西装: {
    category: "外套",
    match: /西装|西服/,
    exclude: /西装裤|西服裤|西装裙|西装领大衣/,
    pages: [1590695, 406811],
  },
  夹克: { category: "外套", match: /夹克|茄克/, pages: [421551, 448120] },
  风衣: {
    category: "外套",
    match: /风衣/,
    exclude: /羽绒服|冲锋衣/,
    pages: [54137, 187567],
  },
  大衣: { category: "外套", match: /大衣|呢子外套/, pages: [1532542, 1306991] },
  开衫: { category: "外套", match: /开衫/, pages: [174750, 28455] },
  羽绒服: {
    category: "外套",
    match: /羽绒服|羽绒外套/,
    pages: [120953, 120952],
  },
  棉服: { category: "外套", match: /棉服|棉袄|棉衣/, pages: [123618, 123604] },
  冲锋衣: { category: "外套", match: /冲锋衣/, pages: [29785, 27612] },
  运动外套: {
    category: "外套",
    match: /运动.{0,12}(外套|夹克)|外套.{0,12}运动/,
    pages: [1609348, 30086],
  },
  运动鞋: {
    category: "鞋履",
    match: /运动鞋|运动.{0,6}鞋|跑步鞋|慢跑鞋|跑鞋/,
    pages: [14339, 14124],
  },
  休闲鞋: { category: "鞋履", match: /休闲.{0,4}鞋/, pages: [17813, 14348] },
  皮鞋: { category: "鞋履", match: /皮鞋/, pages: [121770, 121769] },
  乐福鞋: { category: "鞋履", match: /乐福/, pages: [1684214, 19062] },
  小白鞋: { category: "鞋履", match: /小白鞋/, pages: [1847544, 181187] },
  板鞋: { category: "鞋履", match: /板鞋/, pages: [14930, 15160] },
  靴子: { category: "鞋履", match: /靴/, pages: [1561822, 1175645] },
  雪地靴: { category: "鞋履", match: /雪地靴/, pages: [175031, 180070] },
  高跟鞋: {
    category: "鞋履",
    match: /高跟鞋/,
    exclude: /情趣|调情|性感|纯欲/,
    pages: [0, 14268],
  },
  牛仔裤: {
    category: "下装",
    match: /牛仔裤|牛仔.{0,8}裤/,
    pages: [178726, 170098],
  },
  西裤: {
    category: "下装",
    match: /西裤|西装裤|西服裤/,
    pages: [54325, 1162225],
    colors: { 黑: [2506100, 1945265] },
  },
  休闲裤: { category: "下装", match: /休闲.{0,5}裤/, pages: [272381, 182047] },
  运动裤: { category: "下装", match: /运动.{0,5}裤/, pages: [292340, 54612] },
  连衣裙: { category: "下装", match: /连衣裙/, pages: [0, 170105] },
  半身裙: { category: "下装", match: /半身裙/, pages: [0, 54267] },
  双肩包: {
    category: "配饰",
    match: /双肩包|双肩背包/,
    pages: [2029221, 2029221],
  },
  单肩包: {
    category: "配饰",
    match: /单肩包|单肩.{0,5}包/,
    pages: [421717, 255160],
  },
  斜挎包: { category: "配饰", match: /斜挎|斜跨/, pages: [1809892, 179099] },
};
const defaults: Record<LiveQuery["category"], string> = {
  上装: "衬衫",
  外套: "夹克",
  下装: "牛仔裤",
  鞋履: "运动鞋",
  配饰: "双肩包",
};
function selectPages(q: LiveQuery) {
  if ((q.market && q.market !== "京东") || q.skipMarket === "京东") return [];
  const group = collections[q.kind || defaults[q.category]];
  if (group?.category !== q.category) return [];
  const [m, w] = group.colors?.[q.color] || group.pages;
  return [
    ...new Set(q.fit === "男" ? [m] : q.fit === "女" ? [w] : [w, m]),
  ].filter(Boolean);
}

export function supportsJd(q: LiveQuery) {
  return selectPages(q).length > 0;
}

async function page(url: string, signal: AbortSignal) {
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(2800)]),
    redirect: "manual",
    cache: "no-store",
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    if (response.status === 404 || response.status === 410) return "";
    throw new Error("京东商品页暂不可用");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let html = "",
    bytes = 0;
  try {
    while (bytes < 640000) {
      const { done, value } = await reader.read();
      if (done) return html + decoder.decode();
      bytes += value.byteLength;
      html += decoder.decode(value, { stream: true });
    }
    throw new Error("京东页面超出读取限制");
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function clean(raw = "") {
  return raw
    .replace(/&(?:amp|nbsp);/g, (token) => (token === "&amp;" ? "&" : " "))
    .replace(/\s+/g, " ")
    .trim();
}
const colors =
  /卡其|藏青|黑|白|灰|蓝|红|紫|粉|绿|棕|黄|米|咖|驼|杏|橙|褐|银|金|青/g;
function selectedColor(label: string) {
  // Mixed colours and bundles are not substitutes for a single shade.
  const matches = new Set(
    label
      .replace(
        /厘米|米兰|黄金比例|金属|银离子|黑科技|白鸭绒|青年|青少年|白鹅绒|金标|银标|黑标|红标/g,
        "",
      )
      .match(colors),
  );
  if (matches.size !== 1) return;
  const [tone] = matches;
  return tone === "藏青" ? tone : tone + "色";
}
function selectedFit(name: string, variant: string) {
  for (const label of [variant, name]) {
    const male = label.includes("男"),
      female = label.includes("女");
    if (male && female) return /男女|女男|情侣|通用/.test(label) ? "通用" : "";
    if (male || female) return male ? "男" : "女";
  }
  return "";
}

type Card = {
  sku: string;
  spu: string;
  name: string;
  fit: string;
  color: string;
  variant: string;
  price: number;
  path: string;
  host: string;
};
function listing(html: string, q: LiveQuery, kind: string): Card[] {
  const collection = collections[kind];
  if (!html.includes("J-goods-list") || !html.includes("data-price="))
    throw new Error("京东分类页未返回商品");
  const found: Card[] = [];
  for (const block of html.split(/<li\s+data-sku="/).slice(1, 61)) {
    const identity = block.match(/^(\d{8,16})"\s+data-spu="(\d{1,16})"/);
    if (!identity) continue;
    const [, sku, spu] = identity;
    const product = block.match(
      /class="p-img">[\s\S]{0,800}?href="(?:https:)?\/\/item\.jd\.com\/(\d+)\.html"[\s\S]{0,750}?(?:src|data-lazy-img)="(?:https:)?\/\/(img\d{1,3}\.360buyimg\.com)\/n[78]\/(jfs\/[\w/-]+\.(?:jpe?g|png|webp))"/,
    );
    const selected = block.match(
      /class="curr"\s+title="([^"<>]{1,100})"><img\s+data-sku="(\d+)"\s+data-lazy-img="(?:https:)?\/\/img\d{1,3}\.360buyimg\.com\/n9\/([^"]+)"/,
    );
    const quote = block.match(
      /<strong class="J_(\d+)" data-price="(\d{1,5}(?:\.\d{1,2})?)"/,
    );
    if (
      !product ||
      !selected ||
      !quote ||
      product[1] !== sku ||
      selected[2] !== sku ||
      quote[1] !== sku ||
      selected[3] !== product[3]
    )
      continue;
    const stock = block.match(
      /data-stock="(\d+)" data-stock-val="(\d+)" data-presale="(\d+)"/,
    );
    if (!stock || stock[1] !== sku || stock[2] !== "1" || stock[3] !== "0")
      continue;
    const price = Number(quote[2]);
    if (price <= 0 || price > (q.budget ?? 99999)) continue;
    const name = clean(
      block.match(
        /class="p-name[^>]*>[\s\S]{0,750}?<em>([^<>]{1,130})<\/em>/,
      )?.[1],
    );
    const variant = clean(selected[1]);
    const text = name + " " + variant;
    if (
      !collection.match.test(name) ||
      collection.exclude?.test(text) ||
      /儿童|童装|童鞋|宝宝|婴儿|娃娃装|男女童|男童|女童|宠物|二手|成新|套装|两件套|三件套|定金|预售|补差价|优惠券|会员价|拼色|撞色|多色|随机|https?:|www\.|[¥￥<>]/i.test(
        text,
      )
    )
      continue;
    const color = selectedColor(variant);
    if (!color || (q.color && !color.includes(q.color))) continue;
    // Some listings reuse a single model photo for multiple colours.
    // Seeing the same image under a different shade disqualifies it.
    const swatches = block.matchAll(
      /class="ps-item"><a[^>]*title="([^"<>]{1,100})"[^>]*><img\s+data-sku="\d+"\s+data-lazy-img="(?:https:)?\/\/img\d{1,3}\.360buyimg\.com\/n9\/([^"]+)"/g,
    );
    if (
      Array.from(swatches).some(
        (swatch) =>
          swatch[2] === product[3] && selectedColor(swatch[1]) !== color,
      )
    )
      continue;
    if (
      name
        .match(/(?:卡其|藏青|[黑白灰蓝红紫粉绿棕黄米驼杏橙褐银金青咖])色/g)
        ?.some((shade) => !shade.startsWith(color))
    )
      continue;
    const fit = selectedFit(name, variant);
    if (
      !fit ||
      (q.fit && fit !== "通用" && q.fit !== fit) ||
      q.avoid.some((term) =>
        (text + fit + "装" + fit + "款" + kind).includes(term),
      )
    )
      continue;
    found.push({
      sku,
      spu: spu === "0" ? sku : spu,
      name,
      fit,
      color,
      variant,
      price,
      path: product[3],
      host: product[2],
    });
  }
  return found;
}

// Match the mobile product page's first image *and* selected colour to
// the listing. Never pick a gallery image from another SKU or a review.
async function verify(
  card: Card,
  q: LiveQuery,
  kind: string,
  signal: AbortSignal,
): Promise<ExternalProduct | undefined> {
  const { sku, name, variant, price, color, fit, path, host } = card;
  const url = "https://item.m.jd.com/product/" + sku + ".html";
  const html = await page(url, signal);
  if (!html || /商品已下架|商品已售罄|暂时无货|商品不存在/.test(html)) return;
  const itemName = html.match(
    /id="itemName">\s*<span>([^<>]{1,130})<\/span>/,
  )?.[1];
  if (!itemName) throw new Error("京东详情页无法验证");
  if (clean(itemName) !== name) return;
  const first = html.match(
    /id="firstImg"\s+src="(?:https:)?\/\/m\.360buyimg\.com\/mobilecms\/s\d+x\d+_(jfs\/[\w/-]+\.(?:jpe?g|png|webp))[!"]/,
  );
  const options = html.split('id="colorList">')[1]?.split("</ul>")[0];
  const selected = options?.match(
    /class="current"\s+data-sku="(\d+)"[^>]*>\s*<img\s+src="(?:https:)?\/\/m\.360buyimg\.com\/mobilecms\/s\d+x\d+_(jfs\/[\w/-]+\.(?:jpe?g|png|webp))[^"]*"[^>]*>\s*<p[^>]*>([^<>]+)<\/p>/,
  );
  if (first?.[1] !== path || options === undefined) return;
  if (options.trim()) {
    if (
      selected?.[1] !== sku ||
      selected[2] !== path ||
      clean(selected[3]) !== variant
    )
      return;
  } else {
    // Footwear sometimes omits the colour switcher. Require the same SKU
    // on the product introduction and an explicit matching shade in the
    // product title, in addition to the active swatch and images above.
    if (
      q.category !== "鞋履" ||
      !html.includes('report-pageparam="' + sku + '"') ||
      !name.includes(color) ||
      selectedColor(name) !== color
    )
      return;
  }
  return {
    id: "jd-" + sku,
    sku,
    url,
    market: "京东",
    name,
    category: q.category,
    kind,
    color,
    fit,
    price,
    shop: "京东商品页",
    variant,
    image: "https://" + host + "/n1/s720x720_" + path,
    checked: new Date().toISOString(),
  };
}

export async function searchJd(
  query: LiveQuery,
  signal: AbortSignal,
): Promise<ExternalProduct[]> {
  const pages = selectPages(query);
  if (!pages.length) return [];
  const kind = query.kind || defaults[query.category];
  const stop = AbortSignal.any([signal, AbortSignal.timeout(10500)]);
  stop.throwIfAborted();
  const lists = await Promise.allSettled(
    pages.map(async (id) =>
      listing(
        await page("https://www.jd.com/chanpin/" + id + ".html", stop),
        query,
        kind,
      ),
    ),
  );
  // Interleave listings so a men's or women's page cannot fill every slot.
  const groups = lists.flatMap((result) =>
    result.status === "fulfilled" ? [result.value] : [],
  );
  const candidates: Card[] = [];
  for (let i = 0; i < 30 && candidates.length < 8; i++) {
    for (const group of groups) {
      const card = group[i];
      if (
        card &&
        candidates.length < 8 &&
        !candidates.some(
          (o) =>
            o.spu === card.spu || o.sku === card.sku || o.path === card.path,
        )
      )
        candidates.push(card);
    }
  }
  let failed = groups.length < pages.length;
  const output: ExternalProduct[] = [];
  for (let i = 0; i < candidates.length; i += 3) {
    stop.throwIfAborted();
    const checked = await Promise.allSettled(
      candidates.slice(i, i + 3).map((card) => verify(card, query, kind, stop)),
    );
    for (const item of checked) {
      if (item.status === "rejected") failed = true;
      else if (item.value) output.push(item.value);
    }
  }
  stop.throwIfAborted();
  if (failed && !output.length) throw new Error("京东实时搜索暂不可用");
  return output;
}
