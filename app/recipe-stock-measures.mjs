// A stock count is not a mass. Require an explicit measured weight per stock unit.
export function gramsInFileUnit(quantity, fileUnit) {
  const raw=String(fileUnit??"").trim().toLowerCase().replace(/\./g,"");
  const mass=Number(quantity);
  if(!Number.isFinite(mass)||mass<=0)throw new Error("ปริมาณวัตถุดิบไม่ถูกต้อง");
  if(["g","gram","grams","กรัม"].includes(raw))return mass;
  if(["kg","กก","กิโลกรัม"].includes(raw))return mass*1000;
  throw new Error("แปลงเป็นกรัมได้เฉพาะหน่วยกรัมหรือกิโลกรัม");
}
export function massToInventoryUnits(quantity, fileUnit, measuredGramsPerStockUnit) {
  const grams=gramsInFileUnit(quantity,fileUnit);
  const measured=Number(measuredGramsPerStockUnit);
  if(!Number.isFinite(measured)||measured<=0||measured>1000000)
    throw new Error("ระบุน้ำหนักจริงต่อหนึ่งหน่วยสต๊อกเป็นกรัม ก่อนนำเข้า");
  const units=grams/measured;
  if(!Number.isFinite(units)||units<=0||units>100000)
    throw new Error("จำนวนหน่วยสต๊อกที่คำนวณได้ไม่ถูกต้อง");
  return units;
}
