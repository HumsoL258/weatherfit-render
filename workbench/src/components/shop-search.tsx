"use client";
import { useState } from "react";
import { ArrowUpRight, Copy, Heart, Search } from "lucide-react";
import { type Category, type Wish, type Outfit } from "@/lib/weatherfit";
import { shopDestinations } from "@/lib/shop-query";
import type { ShopRequest } from "@/lib/shopping";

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
  const [query, setQuery] = useState("");
  const [manual, setManual] = useState(false);
  const [userOpen, setUserOpen] = useState<boolean>();
  const isOpen = userOpen ?? expanded;
  const { terms, word, links } = shopDestinations(
    request,
    category,
    outfit,
    notes,
    query,
  );
  const zara = links.find(({ market }) => market === "ZARA");
  const onlyZara = zara && links.length === 1;
  const vip = links.some(({ market }) => market === "唯品会");
  if (!word || !links.length)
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
    <details className="shop-search" open={isOpen}>
      <summary
        onClick={(event) => {
          event.preventDefault();
          setUserOpen(!isOpen);
        }}
      >
        <Search size={16} /> 精准搜索 <span>{onlyZara ? zara.name : word}</span>
      </summary>
      <div className="search-inside">
        {onlyZara ? (
          <small>
            在 ZARA 搜「{zara.name}」，也可复制完整条件「{word}」。
          </small>
        ) : (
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
        )}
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
          {links.map(({ market: m, name, url }) => {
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
                      name,
                    })
                  }
                >
                  <Heart size={15} />
                </button>
              </div>
            );
          })}
        </div>
        <small>
          {zara && !onlyZara && <>ZARA 仅搜「{zara.name}」。</>}
          {vip && <>唯品会可能需要先登录。</>}
          选好后，可把商品链接粘贴到「待购清单」。
        </small>
      </div>
    </details>
  );
}
