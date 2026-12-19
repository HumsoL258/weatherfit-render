"use client";
import { useState } from "react";
import { ArrowUpRight, Copy, Heart, Search } from "lucide-react";
import {
  markets,
  searchProducts,
  type Category,
  type Wish,
  type Outfit,
} from "@/lib/weatherfit";
import { shopQueries } from "@/lib/shop-query";
import type { ShopRequest } from "@/lib/shopping";

const home = {
  "H&M": "https://www.hm.com.cn/",
  ZARA: "https://www.zara.cn/cn/zh/",
  唯品会: "https://www.vip.com/",
};
export function ShopSearch({
  request,
  category,
  outfit,
  notes,
  save,
  notice,
  track,
  expanded,
}: {
  request: ShopRequest;
  category: Category;
  outfit: Outfit;
  notes: string;
  save: (wish: Wish) => void;
  notice: (message: string) => void;
  track: () => void;
  expanded: boolean;
}) {
  const terms = shopQueries(request, category, outfit, notes);
  const [query, setQuery] = useState("");
  const [manual, setManual] = useState(false);
  const word = terms.includes(query) ? query : terms[0];
  const platform = request.market;
  const stores = markets.filter(
    (m) => (!platform || platform === m) && request.skipMarket !== m,
  );
  const homepage =
    platform && platform in home ? home[platform as keyof typeof home] : "";
  if (!word)
    return <p className="form-note">请先确认单品和筛选条件，再找同类款。</p>;
  async function copy() {
    try {
      await navigator.clipboard.writeText(word);
      notice("已复制，可在购物应用里搜索");
    } catch {
      setManual(true);
    }
  }
  return (
    <details className="shop-search" open={expanded}>
      <summary>
        <Search size={16} /> 精准搜索 <span>{word}</span>
      </summary>
      <div className="search-inside">
        <div className="query-options">
          {terms.map((t) => (
            <button
              type="button"
              key={t}
              aria-pressed={word === t}
              onClick={() => setQuery(t)}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="offer-line">
          <small>
            {request.budget !== undefined
              ? "预算 ¥" + request.budget + " 以内，"
              : ""}
            搜索结果由平台提供，价格和条件需自行核对。
          </small>
          <button type="button" className="text-button" onClick={copy}>
            <Copy size={14} />
            复制关键词
          </button>
        </div>
        {manual && (
          <input
            aria-label="选中搜索词复制"
            readOnly
            value={word}
            onFocus={(e) => e.target.select()}
          />
        )}
        <div className="search-stores">
          {stores.map((m) => {
            const url = searchProducts(m, word, request.budget ?? null);
            return (
              <div key={m}>
                <a href={url} target="_blank" rel="noreferrer" onClick={track}>
                  {m}搜索 <ArrowUpRight size={14} />
                </a>
                <button
                  className="icon-button"
                  aria-label={"收藏" + m + "搜索"}
                  onClick={() =>
                    save({
                      id: crypto.randomUUID(),
                      url,
                      market: m,
                      isSearch: true,
                      category,
                      name: word,
                    })
                  }
                >
                  <Heart size={15} />
                </button>
              </div>
            );
          })}
          {homepage && (
            <div>
              <a
                href={homepage}
                target="_blank"
                rel="noreferrer"
                onClick={track}
              >
                打开{platform}官网 <ArrowUpRight size={14} />
              </a>
            </div>
          )}
        </div>
        <small>
          {homepage
            ? "请先复制关键词，再到官网粘贴搜索。"
            : "遇到登录提示或跳回首页，可复制关键词或改用其他平台。"}{" "}
          可将选中的商品分享文案粘贴到「待购清单」。
        </small>
      </div>
    </details>
  );
}
