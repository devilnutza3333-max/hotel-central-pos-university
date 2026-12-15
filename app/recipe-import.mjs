export function parseCsv(text) {
  text=text.replace(/^\uFEFF/,"");
  if(text.length>2_000_000) throw Error("ไฟล์ใหญ่เกิน 2 MB");
  const rows=[]; let row=[],cell="",quoted=false,closed=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=c;continue;}
    if(c==='"'){if(cell!==""||closed)throw Error("เครื่องหมายคำพูด CSV ไม่ถูกต้อง");quoted=true;continue;}
    if(c===','||c==='\r'||c==='\n'){row.push(cell);cell="";closed=false;if(c!==','){if(c==='\r'&&text[i+1]==='\n')i++;if(row.some(x=>x.trim()))rows.push(row);row=[];}continue;}
    if(closed)throw Error("พบข้อความหลังเครื่องหมายคำพูดปิด");
    cell+=c;
  }
  if(quoted)throw Error("เครื่องหมายคำพูด CSV ไม่ครบ");
  row.push(cell);if(row.some(x=>x.trim()))rows.push(row);
  if(rows.length>5001)throw Error("สูงสุด 5,000 แถววัตถุดิบ");
  return rows;
}

function normalize(s){return String(s??"").normalize("NFKC").trim().toLocaleLowerCase("th");}

function convertQuantity(n,u,base){
  const units={kg:["kg",1],"กก.":["kg",1],"กก":["kg",1],"กิโลกรัม":["kg",1],g:["kg",.001],"กรัม":["kg",.001],liter:["liter",1],l:["liter",1],"ลิตร":["liter",1],ml:["liter",.001],"มล.":["liter",.001],"มล":["liter",.001],"มิลลิลิตร":["liter",.001],unit:["unit",1],"ชิ้น":["unit",1],pack:["pack",1],"แพ็ก":["pack",1],"แพ็ค":["pack",1]};
  const unit=units[normalize(u)];
  if(!unit||unit[0]!==base)throw Error("หน่วยไม่ตรงกับสต๊อก");
  if(!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(String(n).trim()))throw Error("ปริมาณต้องเป็นตัวเลขบวก");
  const q=Number(n)*unit[1];if(!Number.isFinite(q)||q<=0||q>100000)throw Error("ปริมาณไม่ถูกต้อง");return q;
}

export function planImport(text,menus,inventory,recipes,costs={}){
  return planRows(parseCsv(text),menus,inventory,recipes,costs);
}

export function planRows(inputRows,menus,inventory,recipes,costs={}){
  const rows=inputRows.map(row=>Array.from(row,cell=>String(cell??""))).filter(row=>row.some(cell=>cell.trim()));
  if(rows.length>5001)throw Error("สูงสุด 5,000 แถววัตถุดิบ");if(rows.length<2)throw Error("ไฟล์ต้องมีหัวตารางและอย่างน้อย 1 รายการ");
  const aliases = { "ชื่อเมนู":"menu","ชื่อสูตร":"menu","menu_name":"menu","วัตถุดิบ":"ingredient","ชื่อวัตถุดิบ":"ingredient","รหัสวัตถุดิบ":"ingredient","sku":"ingredient","ปริมาณ":"quantity","จำนวน":"quantity","qty":"quantity","หน่วย":"unit","จำนวนเสิร์ฟ":"servings","จำนวนที่ผลิตได้":"servings","เวลาเตรียม":"prep_minutes","เวลา (นาที)":"prep_minutes","เป้าหมาย food cost":"food_cost_target","วิธีทำ":"steps","วิธีผลิต":"steps","หมายเหตุ":"notes" };
  const aliasMap = new Map(Object.entries(aliases).map(([key,value])=>[normalize(key),value]));
  const heads=rows.shift().map(normalize).map(h=>aliasMap.get(h)??h);
  const required=["menu","ingredient","quantity","unit"];
  const allowed=[...required,"servings","prep_minutes","food_cost_target","steps","notes"];
  if(new Set(heads).size!==heads.length||required.some(h=>!heads.includes(h))||heads.some(h=>!allowed.includes(h)))throw Error("หัวตารางไม่ตรงแบบฟอร์ม กรุณาดาวน์โหลด CSV ตัวอย่าง");
  const groups=new Map(),errors=[];
  for(const [index,row] of rows.entries()){
    try{
      if(row.length>heads.length&&row.slice(heads.length).some(v=>v.trim()))throw Error("จำนวนคอลัมน์ไม่ตรงหัวตาราง");
      const x=Object.fromEntries(heads.map((h,i)=>[h,(row[i]??"").trim()]));
      const match=(arr,key,keys)=>{if(!key)return [];return arr.filter(a=>a.active&&keys.some(k=>normalize(a[k])===normalize(key)));};
      const m=match(menus,x.menu,["id","name"]);if(m.length!==1)throw Error("ไม่พบเมนูหรือชื่อเมนูซ้ำ: "+x.menu);
      const ing=match(inventory,x.ingredient,["sku","name"]);if(ing.length!==1)throw Error("ไม่พบวัตถุดิบหรือชื่อซ้ำ: "+x.ingredient);
      const menu=m[0],item=ing[0];
      if(recipes.some(r=>r.menuItemId===menu.id))throw Error("เมนูมีสูตรอยู่แล้ว: "+menu.name);
      const prev=groups.get(menu.id);
      const read=(field,fallback)=>x[field]!==undefined&&x[field]!==""?x[field]:fallback;
      const s=Number(read("servings",prev?.yieldServings??(heads.includes("servings")?"":1)));
      const prep=Number(read("prep_minutes",prev?.prepMinutes??0));
      const target=Number(read("food_cost_target",prev?.targetFoodCostPercent??35));
      const steps=String(read("steps",prev?.steps??"")),notes=String(read("notes",prev?.notes??""));
      if(!Number.isInteger(s)||s<1||s>200)throw Error("จำนวนเสิร์ฟต้อง 1–200");
      if(!Number.isInteger(prep)||prep<0||prep>1440||!Number.isFinite(target)||target<5||target>80||steps.length>6000||notes.length>1200)throw Error("ข้อมูลวิธีผลิต/เวลา/เป้าหมาย Food Cost ไม่ถูกต้อง");
      if(prev&&(s!==prev.yieldServings||prep!==prev.prepMinutes||target!==prev.targetFoodCostPercent||steps!==prev.steps||notes!==prev.notes))throw Error("ข้อมูลสูตรในเมนูเดียวกันไม่ตรงกัน");
      const quantity=convertQuantity(x.quantity,x.unit,item.unit);
      const per=Math.round(quantity/s*1000);if(per<1)throw Error("ปริมาณต่อเสิร์ฟต่ำกว่า 0.001 หน่วยหลัก");
      const g=prev??{menuItemId:menu.id,name:menu.name,yieldServings:s,prepMinutes:prep,targetFoodCostPercent:target,steps,notes,lines:[],missingCosts:[],costCents:0};
      if(g.lines.some(l=>l.inventoryItemId===item.id))throw Error("วัตถุดิบซ้ำในเมนู: "+item.name);
      if(g.lines.length>=100)throw Error("สูงสุด 100 วัตถุดิบต่อสูตร");
      g.lines.push({inventoryItemId:item.id,quantity,name:item.name,unit:item.unit,perServing:per/1000});
      if(!(costs[item.id]>0))g.missingCosts.push(item.name);else g.costCents+=Math.round(costs[item.id]*per/1000);
      groups.set(menu.id,g);
    }catch(e){errors.push("แถวข้อมูล "+(index+1)+": "+e.message);}
  }
  if(groups.size>100)errors.push("สูงสุด 100 เมนูต่อไฟล์");
  return {groups:[...groups.values()],errors};
}
