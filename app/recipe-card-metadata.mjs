export function extractRecipeServings(lines) {
  const text=Array.isArray(lines)?lines.join(" "):String(lines??"");
  const found=text.match(/(?:^|[\s|•])(\d{1,3})\s*(?:ที่|เสิร์ฟ|servings?)(?=\s|$|[|•])/i);
  if(!found)return null;
  const count=Number(found[1]);
  return Number.isInteger(count)&&count>=1&&count<=200?count:null;
}
