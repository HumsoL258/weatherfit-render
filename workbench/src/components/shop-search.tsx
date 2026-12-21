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
  const [closedFor,setClosedFor]=useState("");
  const current=[category,request.kind,request.market,request.budget,request.fit, request.color].join("/");
  const isOpen = userOpen===true || (expanded && closedFor!==current);
  const { terms, word, links } = shopDestinations(
    request,
    category,
    outfit,
    notes,
    query,
  );
  const zara = links.find(({ market }) => market === "ZARA");
  const onlyZara = zara && links.length === 1;
  const sorted = [...links].sort(
    (a, b) =>
      Number(!["ZARA", "H&M"].includes(a.market)) -
      Number(!["ZARA", "H&M"].includes(b.market)),
  );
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
          setClosedFor(isOpen?current:"");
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
          {sorted.map(({ market: m, name, url }) => {
            return (
              <div key={m}>
                <a href={url} target="_blank" rel="noreferrer" onClick={track}>
                  <span>
                    {m}搜索 <ArrowUpRight size={13} />
                    <small>
                      {["H&M", "ZARA"].includes(m)
                        ? "品牌官网"
                        : m === "拼多多"
                          ? "建议用 App"
                          : "可能需登录"}
                    </small>
                  </span>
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
          如果打不开，请复制关键词到购物 App 搜索。
          选好后，可把商品链接粘贴到「待购清单」。
        </small>
      </div>
    </details>
  );
}
