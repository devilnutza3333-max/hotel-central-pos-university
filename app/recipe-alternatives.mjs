/** Safe, explicit alternatives: never choose between "A หรือ B" on the user's behalf. */
export function splitIngredientAlternatives(value) {
  const text=String(value??"").trim();
  const parts=text.split(/(?:\s+or\s+|หรือ)/i).map(x=>x.trim()).filter(Boolean);
  if(parts.length!==2 || parts[0]===parts[1] || parts.some(x=>x.length>100))return [];
  return parts;
}
export function resolveIngredientAlternative(source, selected) {
  const options=splitIngredientAlternatives(source);
  if(!options.length)return String(source??"").trim();
  return options.includes(selected)?selected:null;
}
