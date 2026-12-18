"use client";

import { useMemo, useState } from "react";
import { Download, ReceiptText, RotateCcw, Settings2, WalletCards } from "lucide-react";
import { RefundApprovalModal, type OrderPayment, type ShiftReportOrder } from "./pos-v1-controls";
import { bangkokDay } from "./sales-date.mjs";

type Settings = { vatRate: number; serviceChargeRate: number; promptPayId: string; promptPayName: string };
type Props = {
  payments: OrderPayment[]; orders: ShiftReportOrder[]; settings: Settings;
  working: boolean; management: boolean;
  onAction: (body: Record<string,unknown>)=>Promise<boolean>;
  onOpenReceipt: (orderId:string)=>void;
};
const cash = (cents:number) => new Intl.NumberFormat("th-TH",{style:"currency",currency:"THB"}).format(cents/100);
const stamp=(iso:string)=>new Intl.DateTimeFormat("th-TH",{dateStyle:"short",timeStyle:"short",timeZone:"Asia/Bangkok"}).format(new Date(iso));
const methodName:Record<string,string>={cash:"เงินสด",qr:"พร้อมเพย์",card:"บัตร",transfer:"โอนเงิน"};
const quote=(value:string|number)=>'"'+String(value).replaceAll('"','""')+'"';
export default function DailyFinancePanel({payments,orders,settings,working,management,onAction,onOpenReceipt}:Props){
  const [day,setDay]=useState(()=>bangkokDay(new Date()));
  const [refundOrderId,setRefundOrderId]=useState<string|null>(null);
  const [vat,setVat]=useState(String(settings.vatRate));
  const [service,setService]=useState(String(settings.serviceChargeRate));
  const [promptPayId,setPromptPayId]=useState(settings.promptPayId);
  const [promptPayName,setPromptPayName]=useState(settings.promptPayName);
  const [message,setMessage]=useState("");
  const todayPayments=useMemo(()=>payments.filter(p=>bangkokDay(p.createdAt)===day),[payments,day]);
  const netPayments=todayPayments.filter(p=>p.status==="confirmed");
  const refunds=todayPayments.filter(p=>p.status==="refunded");
  const cashTotal=netPayments.filter(p=>p.method==="cash").reduce((sum,p)=>sum+p.amount,0);
  const qrTotal=netPayments.filter(p=>p.method==="qr").reduce((sum,p)=>sum+p.amount,0);
  const otherTotal=netPayments.filter(p=>p.method!=="cash"&&p.method!=="qr").reduce((sum,p)=>sum+p.amount,0);
  const total=cashTotal+qrTotal+otherTotal;
  const ordersById=new Map(orders.map(o=>[o.id,o]));
  const refundOrder=orders.find(o=>o.id===refundOrderId);
  const refundPayment=todayPayments.find(p=>p.orderId===refundOrderId);
  const hasPartialHistory=payments.length>=2000||orders.length>=1000;
  function exportCsv(){
    const rows:Array<Array<string|number>>=[
      ["สรุปรายรับรายวัน Hotel Central POS",""],["วันที่",day],
      ["เงินสด (บาท)",(cashTotal/100).toFixed(2)],["พร้อมเพย์ (บาท)",(qrTotal/100).toFixed(2)],
      ["ช่องทางอื่น (บาท)",(otherTotal/100).toFixed(2)],["รายรับสุทธิ (บาท)",(total/100).toFixed(2)],
      ["จำนวนรายการรับชำระ",netPayments.length],["รายการคืนเงิน",refunds.length],
      ["หมายเหตุ","ยอดสุทธิจากรายการที่ยืนยันและยังไม่คืนเงินในประวัติที่โหลดมา"],
      [],["เลขที่ออเดอร์","เวลา","ผู้รับชำระ","ช่องทาง","สถานะ","จำนวนเงิน (บาท)","เลขอ้างอิง"],
      ...todayPayments.map(p=>[
        ordersById.get(p.orderId)?.orderNumber??p.orderId,stamp(p.createdAt),p.receivedByName,
        methodName[p.method]??p.method,p.status==="refunded"?"คืนเงินแล้ว":"รับชำระแล้ว",
        (p.status==="refunded"?-p.amount:p.amount)/100,p.referenceCode
      ])
    ];
    const blob=new Blob(["\uFEFF",rows.map(row=>row.map(quote).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"});
    const url=URL.createObjectURL(blob),a=document.createElement("a");
    a.href=url;a.download="daily-sales-"+day+".csv";a.click();URL.revokeObjectURL(url);
  }
  async function saveSettings(e:React.FormEvent){
    e.preventDefault();
    const ok=await onAction({action:"setBillingSettings",vatRate:Number(vat),serviceChargeRate:Number(service),promptPayId,promptPayName});
    if(ok)setMessage("บันทึกการตั้งค่าแล้ว");
  }
  return <div className="content finance-content">
    <section className="finance-hero"><div><p className="eyebrow">DAILY SALES • NO SHIFT REQUIRED</p><h2>การเงินและยอดขาย</h2>
      <p>คิดเงินได้ทันที ไม่ต้องเปิด–ปิดกะ • บันทึกผู้รับเงิน วันเวลา และเลขอ้างอิงทุกบิล</p>
    </div><span className="open"><i/> พร้อมรับชำระ</span></section>
    <div className="panel" style={{padding:20,marginBottom:16}}>
      <label style={{display:"inline-flex",alignItems:"center",gap:12,flexWrap:"wrap",fontWeight:700}}>วันที่สรุปยอด (เวลาไทย)
        <input aria-label="วันที่สรุปยอดขาย" type="date" value={day} onChange={e=>setDay(e.target.value)}
          style={{border:"1px solid #cbd5d1",borderRadius:9,padding:10}}/>
      </label>
      <button type="button" className="secondary" onClick={exportCsv} style={{marginLeft:12}}><Download size={16}/> ดาวน์โหลด CSV</button>
      {hasPartialHistory&&<p role="status" style={{color:"#934c11",marginTop:12}}>รายงานนี้ใช้รายการล่าสุดที่โหลดจากระบบเท่านั้น (บิลไม่เกิน 1,000 รายการ และการชำระไม่เกิน 2,000 รายการ) หากยอดขายจำนวนมาก ควรตรวจสอบกับรายงานบัญชีฉบับเต็มก่อนใช้ปิดบัญชี</p>}
    </div>
    <div className="finance-grid">
      <article className="panel" style={{padding:20}}><h3><WalletCards size={18}/> รายรับสุทธิ</h3><strong style={{fontSize:25,color:"#087b69"}}>{cash(total)}</strong><p>รับเงินจริง {netPayments.length} รายการ • คืนเงิน {refunds.length} รายการ</p></article>
      <article className="panel" style={{padding:20}}><h3>แยกช่องทางชำระ</h3><p>เงินสด <b>{cash(cashTotal)}</b></p><p>พร้อมเพย์ <b>{cash(qrTotal)}</b></p>{otherTotal>0&&<p>ช่องทางเดิมอื่น ๆ <b>{cash(otherTotal)}</b></p>}</article>
      {management&&<article className="panel billing-settings"><h3><Settings2/> ตั้งค่าบิลและพร้อมเพย์</h3>
        <form onSubmit={e=>void saveSettings(e)}>
          <label>Service Charge %<input type="number" min="0" max="30" step="0.01" value={service} onChange={e=>setService(e.target.value)}/></label>
          <label>VAT %<input type="number" min="0" max="30" step="0.01" value={vat} onChange={e=>setVat(e.target.value)}/></label>
          <label>หมายเลขพร้อมเพย์<input inputMode="numeric" autoComplete="off" value={promptPayId} onChange={e=>setPromptPayId(e.target.value.replace(/\D/g,"").slice(0,13))}/></label>
          <label>ชื่อบัญชีพร้อมเพย์<input maxLength={100} value={promptPayName} onChange={e=>setPromptPayName(e.target.value)}/></label>
          <button className="primary" type="submit" disabled={working}>บันทึกการตั้งค่า</button>
        </form>
      </article>}
    </div>
    {message&&<p role="status">{message}</p>}
    <article className="panel shift-report" style={{marginTop:18}}>
      <header><div><p className="eyebrow">DAILY PAYMENT RECORD</p><h3>ประวัติการรับชำระตามวันที่</h3><small>{day} • ไม่ต้องเปิดกะ</small></div></header>
      <div className="report-order-list">
        <div><b>เลขออเดอร์</b><b>โต๊ะ</b><b>เวลา</b><b>ช่องทาง / ผู้รับ</b><b>ยอดสุทธิ</b><b>จัดการ</b></div>
        {todayPayments.map(p=>{
          const order=ordersById.get(p.orderId),refunded=p.status==="refunded";
          return <div key={p.id} className={refunded?"refunded":""}>
            <span>{order?.orderNumber??p.orderId}{refunded&&<small className="refund-badge">คืนเงินแล้ว</small>}</span>
            <span>{order?.tableId??"—"}</span><span>{stamp(p.createdAt)}</span>
            <span className="payment-record"><b>{methodName[p.method]??p.method}</b><small>{p.receivedByName} • อ้างอิง {p.referenceCode||"—"}</small></span>
            <strong>{refunded?"−":""}{cash(p.amount)}</strong>
            <span className="report-row-actions">{order&&<button type="button" onClick={()=>onOpenReceipt(order.id)}><ReceiptText size={15}/> ใบเสร็จ</button>}
              {order?.status==="paid"&&!refunded&&management&&<button type="button" className="refund-button" onClick={()=>setRefundOrderId(order.id)}><RotateCcw size={15}/> คืนเงิน</button>}
            </span>
          </div>;
        })}
        {!todayPayments.length&&<p style={{padding:16}}>ยังไม่มีรายการรับชำระในวันที่เลือก</p>}
      </div>
    </article>
    {refundOrder&&<RefundApprovalModal order={refundOrder} payment={refundPayment} working={working} onClose={()=>setRefundOrderId(null)} onConfirm={values=>onAction({action:"refundPayment",orderId:refundOrder.id,...values})}/>}
  </div>;
}
