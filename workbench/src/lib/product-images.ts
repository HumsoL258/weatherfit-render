// Only the primary photo and the selected SKU's thumbnail list belong here.
// Review photos, recommendations and colour pickers can show other products.
export function jdGallery(html: string): string[] {
  const main = html.match(
    /<img\b[^>]{0,1500}\sid=["']spec-img["'][^>]{0,1500}>/i,
  );
  if (!main) return [];
  const list =
    html
      .slice(main.index! + main[0].length, main.index! + 30000)
      .match(
        /<div\b[^>]*\sid=["']spec-list["'][^>]*>\s*<ul\b[^>]*>([\s\S]*?)<\/ul>/i,
      )?.[1] ?? "";
  const pictures = new Map<string, string>();
  for (const tag of [main[0], ...(list.match(/<img\b[^>]{1,1500}>/gi) ?? [])]) {
    const src = tag.match(/\ssrc=["']([^"']+)["']/i)?.[1];
    const match = src?.match(
      /^(?:https:)?\/\/(img\d{1,3}\.360buyimg\.com)\/n\d+\/(?:s\d+x\d+_)?(jfs\/[\w/-]+\.(?:jpe?g|png|webp))$/i,
    );
    if (!match || pictures.has(match[2])) continue;
    pictures.set(match[2], "https://" + match[1] + "/n1/s720x720_" + match[2]);
    if (pictures.size === 6) break;
  }
  return [...pictures.values()];
}
