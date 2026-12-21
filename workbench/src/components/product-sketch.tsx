import { palette } from "@/lib/conversation";
import type { Offer } from "@/lib/shopping";

// A generic, labelled category drawing for text-only listings. No merchant
// photography or inferred details are passed to the fitting service.
export function ProductSketch({ item }: { item: Offer }) {
  const { kind, color, category } = item;
  const tint = /奶油|象牙|沙色|貂色/.test(color)
    ? "#e6d9c6"
    : /深蓝|夜蓝|深海蓝/.test(color)
      ? "#334057"
      : /酒红|绛红/.test(color)
        ? "#84353b"
        : palette(color);
  const jacket = category === "外套";
  const collar = jacket && !/开衫|棉服/.test(kind);
  const cropped = /T恤/.test(kind);
  const long = /风衣|大衣/.test(kind);
  const top = cropped
    ? "M62 21L31 35L9 72L36 87L46 71L42 165Q90 172 138 165L134 71L144 87L171 72L149 35L118 21Q90 52 62 21Z"
    : "M66 18L32 32Q24 35 22 51L6 152L32 157L47 80L" +
      (long ? "34 189Q90 194 146 189" : "40 167Q90 171 140 167") +
      "L133 80L148 157L174 152L158 51Q156 35 148 32L114 18Q90 33 66 18Z";
  return (
    <svg
      className="product-sketch"
      aria-hidden="true"
      viewBox="0 0 180 205"
      fill={tint}
      stroke="#2b231d66"
      strokeWidth="1.1"
      strokeLinejoin="round"
    >
      {category === "下装" ? (
        /裙/.test(kind) ? (
          <>
            <path d="M54 20H126L154 168Q90 184 26 168Z" />
            <path d="M52 31H128M70 31L58 171M110 31L122 171" fill="none" />
          </>
        ) : (
          <>
            <path d="M49 13Q90 18 131 13L147 190L99 192L90 71L81 192L33 190Z" />
            <path
              d="M48 25Q90 29 132 25M47 55Q66 46 68 28M133 55Q114 46 112 28M90 28V62M64 61L57 186M116 61L123 186M34 183L81 185M99 185L146 183"
              fill="none"
            />
          </>
        )
      ) : category === "鞋履" ? (
        <>
          {[0, 1].map((i) => (
            <g
              key={i}
              transform={
                "translate(" +
                (i ? 24 : 2) +
                " " +
                (i ? 63 : 0) +
                ") rotate(-10 80 75)"
              }
            >
              <path d="M10 81Q12 73 37 71L76 43Q85 39 93 50Q107 69 136 48L146 63V98L12 98Q5 94 10 81Z" />
              <path d="M10 86Q70 94 146 83V98H12Z" fill="#e2dbd2" />
              <path
                d="M68 51L82 60M61 57L75 66M54 63L68 72"
                stroke="#ffffff99"
                strokeWidth="3"
              />
            </g>
          ))}
        </>
      ) : category === "配饰" ? (
        /围巾/.test(kind) ? (
          <>
            <path d="M31 32L81 22L116 170L62 182Z" />
            <path d="M148 32L98 22L63 170L117 182Z" />
          </>
        ) : /帽/.test(kind) ? (
          <>
            <path d="M29 107A61 58 0 0 1 151 107L173 134L8 134Z" />
            <path d="M29 107Q90 115 151 107" />
          </>
        ) : (
          <>
            <path
              d="M51 86Q52 -18 108 38Q128 56 129 86"
              stroke={tint}
              strokeWidth="9"
              fill="none"
            />
            <path d="M31 71H149L161 170Q90 181 19 170Z" />
            <path d="M29 86Q90 124 151 86" />
            <rect x="82" y="100" width="16" height="9" rx="2" fill="#c4a576" />
          </>
        )
      ) : (
        <>
          <path d={top} />
          {!cropped && (
            <path
              fill="#0001"
              d="M32 32L47 80L32 157L37 72ZM148 32L133 80L148 157L143 72Z"
            />
          )}
          {(collar || kind === "开衫") && (
            <path d="M66 18Q90 26 114 18L90 101Z" fill="#f2eee8" />
          )}
          {collar && (
            <>
              <path d="M66 18L48 43L61 45L53 52L90 101ZM114 18L132 43L119 45L127 52L90 101Z" />
              <path
                d="M65 19L90 100L115 19"
                fill="none"
                stroke="#fff6"
                strokeWidth="2"
              />
            </>
          )}
          {kind === "衬衫" && (
            <path d="M65 18L58 44L88 30L122 44L115 18L90 28Z" />
          )}
          {(jacket || kind === "衬衫") && (
            <>
              <path
                d={jacket ? "M90 98L90 " + (long ? 190 : 168) : "M90 28V168"}
              />
              {[105, 124, 143].map((y) => (
                <circle key={y} cx="89" cy={y} r="2.4" fill="#beab91" />
              ))}
            </>
          )}
          {jacket && (
            <path d="M52 111L78 114L77 122L51 119ZM128 111L102 114L103 122L129 119Z" />
          )}
        </>
      )}
    </svg>
  );
}
