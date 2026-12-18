import React, { useEffect, useMemo, useState } from 'react';
import { Activity, Building2, CalendarDays, Car, HardHat, Save, ShieldCheck, Users, FileBadge, AlertTriangle, RefreshCw } from 'lucide-react';
import { hseApi } from '../../core/api';
import { getCurrentUser } from '../../core/auth-utils';
import { useHDOSStore } from '../../core/store';

type ManpowerRow = { department: string; count: string };
type StatsRecord = Record<string, unknown> & { id: string; companyCode: string; parentCompanyCode?: string; workDate: string; manpowerByDepartment?: Array<{department:string;count:number}> };
const today = () => { const d = new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
const n = (v: unknown) => Number.isFinite(Number(v)) ? Number(v) : 0;
const inputClass = 'w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-400/60';
const fieldClass = 'block text-xs font-medium text-neutral-300 space-y-1.5';

export const HSEStatisticsModule: React.FC = () => {
  const store = useHDOSStore();
  const user = getCurrentUser();
  const isAdmin = Boolean(user?.roles?.includes('Admin CGG'));
  const ownCode = String(user?.companyCode || '').trim().toUpperCase();
  const [records,setRecords] = useState<StatsRecord[]>([]);
  const [companyCode,setCompanyCode] = useState(isAdmin ? 'CGG' : ownCode);
  const [workDate,setWorkDate] = useState(today());
  const [departments,setDepartments] = useState<ManpowerRow[]>([{department:user?.department || 'Operasional',count:''}]);
  const [counts,setCounts] = useState<Record<string,string>>({minePermit:'',simper:'',lv:'',dt:'',heavyEquipment:'',counseling:'',sp1:'',sp2:'',sp3:''});
  const [remarks,setRemarks] = useState('');
  const [busy,setBusy] = useState(false);
  const [loading,setLoading] = useState(true);
  const [message,setMessage] = useState('');
  const companies = useMemo(() => [{code:'CGG',name:'PT Cahaya Ginda Ganda',role:'Owner',parentCompanyCode:''},...store.contractors.filter(c=>c.status!=='SUSPENDED').map(c=>({code:c.code.toUpperCase(),name:c.companyName,role:c.companyRole || 'Contractor',parentCompanyCode:c.parentCompanyCode || ''}))], [store.contractors]);
  const selectedCompany = companies.find(c=>c.code===companyCode);
  const parentCode = selectedCompany?.role === 'Subkon' ? selectedCompany.parentCompanyCode : companyCode;
  const hoursPerPerson = parentCode === 'CGG' ? 8 : parentCode === 'VIP' ? 10 : parentCode === 'SLS' ? 11 : 0;
  const isComplete = hoursPerPerson > 0;
  const totalManpower = departments.reduce((sum,row)=>sum+n(row.count),0);
  const dailySafeHours = totalManpower * hoursPerPerson;
  const totals = useMemo(()=>records.reduce((acc,row)=>{acc.manpower+=Array.isArray(row.manpowerByDepartment)?row.manpowerByDepartment.reduce((s,x)=>s+n(x.count),0):0;acc.hours+= (Array.isArray(row.manpowerByDepartment)?row.manpowerByDepartment.reduce((s,x)=>s+n(x.count),0):0) * (String(row.parentCompanyCode || row.companyCode)==='CGG'?8:String(row.parentCompanyCode || row.companyCode)==='VIP'?10:String(row.parentCompanyCode || row.companyCode)==='SLS'?11:0);acc.lv+=n(row.lv);acc.dt+=n(row.dt);acc.heavy+=n(row.heavyEquipment);acc.permit+=n(row.minePermit);acc.simper+=n(row.simper);acc.violations+=n(row.counseling)+n(row.sp1)+n(row.sp2)+n(row.sp3);return acc;},{manpower:0,hours:0,lv:0,dt:0,heavy:0,permit:0,simper:0,violations:0}),[records]);
  const load = async () => { setLoading(true);setMessage('');try{const data=await hseApi.listHSEStatistics();setRecords(data as StatsRecord[]);}catch(e){setMessage(e instanceof Error?e.message:'Gagal memuat statistik HSE.');}finally{setLoading(false);} };
  useEffect(()=>{void load();},[]);
  useEffect(()=>{const existing=records.find(r=>r.companyCode===companyCode&&r.workDate===workDate);if(!existing)return;setDepartments((existing.manpowerByDepartment||[]).map(x=>({department:x.department,count:String(x.count)})));setCounts(Object.fromEntries(['minePermit','simper','lv','dt','heavyEquipment','counseling','sp1','sp2','sp3'].map(k=>[k,String(n(existing[k]))])));setRemarks(String(existing.remarks||''));},[companyCode,workDate,records]);
  const updateCount=(key:string,value:string)=>setCounts(prev=>({...prev,[key]:value}));
  const save=async()=>{if(!companyCode||!workDate||!isComplete){setMessage('Jam kerja perusahaan belum terkonfigurasi. Hubungi Admin CGG.');return;}if(departments.some(x=>!x.department.trim()||x.count===''||!Number.isSafeInteger(Number(x.count))||Number(x.count)<0)||Object.values(counts).some(v=>v===''||!Number.isSafeInteger(Number(v))||Number(v)<0)){setMessage('Lengkapi seluruh jumlah dengan bilangan bulat nol atau lebih.');return;}setBusy(true);setMessage('');try{await hseApi.saveHSEStatistics({companyCode,workDate,data:{manpowerByDepartment:departments.map(x=>({department:x.department.trim(),count:Number(x.count)})),...Object.fromEntries(Object.entries(counts).map(([k,v])=>[k,Number(v)])),remarks}});setMessage('Data berhasil disimpan ke database HDOS.');await load();}catch(e){setMessage(e instanceof Error?e.message:'Gagal menyimpan data.');}finally{setBusy(false);}};
  const sections=[{title:'Perizinan personel',icon:FileBadge,fields:[['minePermit','Mine Permit'],['simper','SIMPER']]},{title:'Register unit',icon:Car,fields:[['lv','Light Vehicle (LV)'],['dt','Dump Truck (DT)'],['heavyEquipment','Alat berat']]},{title:'Pelanggaran & punishment',icon:AlertTriangle,fields:[['counseling','Counseling'],['sp1','SP 1'],['sp2','SP 2'],['sp3','SP 3']]}] as const;
  return <div className="w-full min-w-0 space-y-4 text-white">
    <header className="rounded-2xl border border-emerald-400/20 bg-emerald-400/[.06] p-4"><div className="flex items-center gap-2 text-emerald-300"><Activity className="h-5 w-5"/><h2 className="font-semibold">Data Operasional & Statistik HSE</h2></div><p className="mt-1 text-xs text-neutral-400">Register manpower, permit, SIMPER, armada, pelanggaran, dan dasar perhitungan jam kerja.</p></header>
    {isAdmin&&<section className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[['Manpower tercatat',totals.manpower],['Jam kerja tercatat',totals.hours.toLocaleString('id-ID')],['Mine Permit',totals.permit],['SIMPER',totals.simper]].map(([label,value])=><div key={String(label)} className="rounded-xl border border-white/10 bg-white/[.04] p-3"><div className="text-[10px] text-neutral-400">{label}</div><div className="mt-1 text-xl font-bold tabular-nums">{value}</div></div>)}</section>}
    {isAdmin&&<section className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[['LV',totals.lv],['DT',totals.dt],['Alat berat',totals.heavy],['Pelanggaran',totals.violations]].map(([label,value])=><div key={String(label)} className="rounded-xl border border-white/10 bg-white/[.04] p-3"><div className="text-[10px] text-neutral-400">{label}</div><div className="mt-1 text-xl font-bold tabular-nums">{value}</div></div>)}</section>}
    <section className="rounded-2xl border border-white/10 bg-white/[.035] p-4 space-y-3">
      <div className="flex items-center justify-between"><h3 className="font-semibold text-sm">Input data harian</h3><button onClick={()=>void load()} className="rounded-lg p-2 text-neutral-400 hover:bg-white/10" aria-label="Muat ulang"><RefreshCw className="h-4 w-4"/></button></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={fieldClass}>Perusahaan{isAdmin?<select className={inputClass} value={companyCode} onChange={e=>{setCompanyCode(e.target.value);setDepartments([{department:'Operasional',count:''}]);setCounts({minePermit:'',simper:'',lv:'',dt:'',heavyEquipment:'',counseling:'',sp1:'',sp2:'',sp3:''});}}>{companies.map(c=><option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}</select>:<div className={inputClass}>{ownCode||'Perusahaan belum ditentukan'}</div>}</label>
        <label className={fieldClass}>Tanggal kerja<input type="date" className={inputClass} value={workDate} onChange={e=>setWorkDate(e.target.value)}/></label>
      </div>
      <div className="rounded-xl border border-sky-400/20 bg-sky-400/[.06] p-3 text-xs text-sky-100">Jam kerja standar: <b>{hoursPerPerson?hoursPerPerson+' jam/orang/hari':'Belum dikonfigurasi'}</b> · {selectedCompany?.code||companyCode} {selectedCompany?.role==='Subkon'?'(mengikuti perusahaan induk '+parentCode+')':''}</div>
      <div className="space-y-2"><div className="flex items-center justify-between"><h4 className="text-sm font-semibold">1. Jumlah karyawan per departemen</h4><button type="button" onClick={()=>setDepartments(v=>[...v,{department:'',count:''}])} className="text-xs text-emerald-300">+ Departemen</button></div>{departments.map((row,i)=><div className="grid grid-cols-[1fr_100px_32px] gap-2" key={i}><input className={inputClass} placeholder="Nama departemen" value={row.department} onChange={e=>setDepartments(v=>v.map((x,j)=>j===i?{...x,department:e.target.value}:x))}/><input className={inputClass} type="number" min="0" placeholder="Orang" value={row.count} onChange={e=>setDepartments(v=>v.map((x,j)=>j===i?{...x,count:e.target.value}:x))}/><button type="button" aria-label="Hapus departemen" onClick={()=>setDepartments(v=>v.filter((_,j)=>j!==i))} className="rounded-lg border border-white/10 text-neutral-400">×</button></div>)}</div>
      {sections.map(section=><div key={section.title} className="space-y-2 border-t border-white/10 pt-3"><h4 className="flex items-center gap-2 text-sm font-semibold"><section.icon className="h-4 w-4 text-emerald-300"/>{section.title}</h4><div className="grid grid-cols-2 gap-2">{section.fields.map(([key,label])=><label className={fieldClass} key={key}>{label}<input className={inputClass} type="number" min="0" step="1" value={counts[key]} onChange={e=>updateCount(key,e.target.value)} placeholder="Jumlah"/></label>)}</div></div>)}
      <label className={fieldClass}>Catatan<textarea className={inputClass} rows={2} value={remarks} onChange={e=>setRemarks(e.target.value)} placeholder="Catatan tambahan (opsional)"/></label>
      <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/[.06] p-3"><div className="text-xs text-neutral-300">Estimasi jam kerja hari ini</div><div className="mt-1 text-2xl font-bold text-emerald-300 tabular-nums">{dailySafeHours.toLocaleString('id-ID')} jam</div><div className="text-[10px] text-neutral-400">{totalManpower.toLocaleString('id-ID')} karyawan × {hoursPerPerson} jam. Nilai dihitung dari jumlah manpower aktual.</div></div>
      <button type="button" disabled={busy||loading||!isComplete} onClick={()=>void save()} className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 text-sm font-semibold text-black disabled:opacity-50"><Save className="h-4 w-4"/>{busy?'Menyimpan...':'Simpan data harian'}</button>
      {message&&<p role="status" className="text-xs text-neutral-300">{message}</p>}
    </section>
    <section className="rounded-2xl border border-amber-400/20 bg-amber-400/[.05] p-3 text-xs text-amber-100"><ShieldCheck className="mr-1 inline h-4 w-4"/>Angka di atas adalah jam kerja yang tercatat, belum dinyatakan sebagai akumulasi LTI-Free. Integrasi reset dan validasi terhadap data Investigasi Insiden akan dikerjakan pada tahap berikutnya. Mine Permit, SIMPER, unit, dan sanksi saat ini merupakan rekap jumlah, belum register individu.</section>
    {loading&&<p className="text-xs text-neutral-400">Memuat data perusahaan...</p>}
    {isAdmin&&records.length>0&&<section className="overflow-x-auto rounded-xl border border-white/10"><table className="w-full min-w-[640px] text-left text-xs"><thead className="bg-white/[.05] text-neutral-300"><tr><th className="p-3">Tanggal</th><th className="p-3">Perusahaan</th><th className="p-3">Manpower</th><th className="p-3">Jam kerja</th><th className="p-3">LV / DT / AB</th><th className="p-3">Pelanggaran</th></tr></thead><tbody>{records.slice().sort((a,b)=>b.workDate.localeCompare(a.workDate)).map(r=>{const m=Array.isArray(r.manpowerByDepartment)?r.manpowerByDepartment.reduce((s,x)=>s+n(x.count),0):0;const p=String(r.parentCompanyCode||r.companyCode);return <tr key={r.id} className="border-t border-white/10"><td className="p-3">{r.workDate}</td><td className="p-3">{r.companyCode}</td><td className="p-3">{m}</td><td className="p-3">{(m*(p==='CGG'?8:p==='VIP'?10:p==='SLS'?11:0)).toLocaleString('id-ID')}</td><td className="p-3">{n(r.lv)} / {n(r.dt)} / {n(r.heavyEquipment)}</td><td className="p-3">{n(r.counseling)+n(r.sp1)+n(r.sp2)+n(r.sp3)}</td></tr>})}</tbody></table></section>}
  </div>;
};
