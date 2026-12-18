export function bangkokDay(value) {
  const date=value instanceof Date?value:new Date(value);
  if(!Number.isFinite(date.getTime()))throw new Error("Invalid payment timestamp");
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);
  const piece=(type)=>parts.find(p=>p.type===type)?.value;
  return [piece("year"),piece("month"),piece("day")].join("-");
}
