import React, { useEffect, useState } from 'react';
import { MapPin, Building2, Users, ShieldCheck, Trash2, Plus, Settings2, FileClock, Pencil, X } from 'lucide-react';
import { useHDOSStore } from '../../core/store';
import type { MiningLocationGIS, ContractorPassport } from '../../core/types';
import { getCurrentUser } from '../../core/auth-utils';
import { SearchableSelect } from '../common/SearchableSelect';
import { hseApi, type ApiUser } from '../../core/api';

const inputClass = 'w-full rounded-xl border border-white/10 bg-neutral-950 px-3 py-2.5 text-sm text-white outline-none focus:border-[#00E676]';
const emptyArea = { name: '', utm: '', lat: '', lng: '', description: '', zoneType: 'NURSERY' as MiningLocationGIS['zoneType'] };
const AREA_CATEGORIES: { value: MiningLocationGIS['zoneType']; label: string }[] = [
  { value: 'PIT', label: 'Pit' },
  { value: 'HAUL_ROAD', label: 'Hauling Road' },
  { value: 'STOCKPILE', label: 'Stockpile' },
  { value: 'PREPARASI', label: 'Preparasi' },
  { value: 'NURSERY', label: 'Nursery' },
  { value: 'JETTY', label: 'Jetty' },
  { value: 'ETO', label: 'ETO' },
  { value: 'SAMPLE_HOUSE', label: 'Sample House' },
  { value: 'WASTE_DUMP', label: 'Waste Dump' },
];
const REQUIRES_MANUAL_AREA_NAME: MiningLocationGIS['zoneType'][] = ['PIT', 'HAUL_ROAD', 'STOCKPILE', 'WASTE_DUMP'];
const getAreaCategoryLabel = (zoneType: MiningLocationGIS['zoneType']) => AREA_CATEGORIES.find((item) => item.value === zoneType)?.label || zoneType;

export const SettingsModule: React.FC = () => {
  const store = useHDOSStore();
  const [tab, setTab] = useState<'areas' | 'contractors' | 'accounts' | 'audit'>(() => getCurrentUser()?.roles.includes('Company Admin') ? 'accounts' : 'areas');
  const [area, setArea] = useState(emptyArea);
  const [editingLocationId, setEditingLocationId] = useState('');
  const [locationListSearch, setLocationListSearch] = useState('');
  const [contractor, setContractor] = useState({ code: '', companyName: '', picName: '', picContact: '', status: 'ACTIVE' as ContractorPassport['status'], safetyPassportExpiry: '', companyRole: 'Contractor' as 'Contractor' | 'Subkon', parentCompanyCode: '', emailDomains: '', autoProvision: false });
  const [companyMaster, setCompanyMaster] = useState<Array<{ code: string; name: string; role: 'Contractor' | 'Subkon'; parentCompanyCode?: string; emailDomains: string; autoProvision: boolean; status: string; passportStatus: 'ACTIVE' | 'WARNING' | 'SUSPENDED'; picName: string; picContact: string; safetyPassportExpiry: string }>>([]);
  const [companyLoading, setCompanyLoading] = useState(false);
  const [editingCompanyCode, setEditingCompanyCode] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [accounts, setAccounts] = useState<ApiUser[]>([]);
  const [accountLoading, setAccountLoading] = useState(false);
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, unknown>>>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [newAccount, setNewAccount] = useState({displayName:'',email:'',password:'',position:'',role:(getCurrentUser()?.roles.includes('Company Admin') ? 'Employee' : 'Company Admin') as 'Company Admin'|'KTT'|'SPT'|'SPV'|'Project Manager'|'Superintendent'|'Supervisor'|'Foreman'|'PJO'|'SPV HSE'|'Foreman Safety'|'Safety Officer'|'Paramedis'|'Contractor PIC'|'Employee',companyCode:getCurrentUser()?.companyCode || ''});
  const user = getCurrentUser();
  const isCGGAdmin = Boolean(user?.roles.includes('Admin CGG'));
  const isCompanyAdmin = Boolean(user?.roles.includes('Company Admin'));

  async function loadAccounts() {
    setAccountLoading(true);
    setMessage('');
    try {
      // Load users independently: an empty/unavailable company master must not hide existing accounts.
      const userList = await hseApi.listUsers();
      setAccounts(userList);
    } catch (error) {
      setMessage(error instanceof Error ? `Daftar akun gagal dimuat: ${error.message}` : 'Daftar akun tidak dapat dimuat.');
    }
    try {
      const companyList = await hseApi.listCompanies();
      setCompanyMaster(companyList);
    } catch (error) {
      // Keep account management usable when contractor master data is unavailable.
      setCompanyMaster([]);
      setMessage(current => current || (error instanceof Error ? `Master perusahaan belum tersedia: ${error.message}` : 'Master perusahaan belum tersedia. Daftar akun tetap dapat dikelola.'));
    } finally {
      setAccountLoading(false);
    }
  }

  async function loadCompanyMaster() {
    setCompanyLoading(true);
    try {
      const companies = await hseApi.listCompanies();
      setCompanyMaster(companies);
      store.setContractorsFromCompanyMaster(companies);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Master perusahaan tidak dapat dimuat. Pastikan GAS terbaru sudah dipasang.'); }
    finally { setCompanyLoading(false); }
  }

  async function loadAuditLogs() {
    if (!isCGGAdmin) return;
    setAuditLoading(true);
    try {
      const records = await hseApi.listAuditLogs();
      setAuditLogs(records);
    } catch (error) {
      setMessage(error instanceof Error ? `Audit trail gagal dimuat: ${error.message}` : 'Audit trail tidak dapat dimuat.');
    } finally {
      setAuditLoading(false);
    }
  }

  useEffect(() => { if (tab === 'accounts') void loadAccounts(); if (tab === 'contractors') void loadCompanyMaster(); if (tab === 'audit' && isCGGAdmin) void loadAuditLogs(); }, [tab, isCGGAdmin]);
  
  if (!user || (!isCGGAdmin && !isCompanyAdmin)) {
    return <div className="mx-auto max-w-3xl rounded-2xl border border-red-400/20 bg-red-400/5 p-8 text-center"><ShieldCheck className="mx-auto mb-3 h-8 w-8 text-red-300"/><h2 className="font-semibold text-white">Akses Pengaturan Ditolak</h2><p className="mt-2 text-sm text-neutral-400">Hanya Admin CGG atau Admin Perusahaan yang ditunjuk dapat mengelola akun sesuai cakupannya.</p></div>;
  }

  async function createAccount(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (accounts.some(account => account.email.toLowerCase() === newAccount.email.trim().toLowerCase())) {
      setMessage('Email ini sudah memiliki akun. Pilih akun yang sama pada daftar di bawah, lalu tetapkan jabatan dan hak aksesnya. Jangan membuat akun baru dengan email yang sama.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      await hseApi.createUser({ displayName: newAccount.displayName.trim(), email: newAccount.email.trim(), password: newAccount.password, role: newAccount.role, companyCode: newAccount.companyCode.trim().toUpperCase(), position: newAccount.role === 'Company Admin' ? 'Admin Perusahaan' : newAccount.position });
      setNewAccount({displayName:'',email:'',password:'',position:'',role:isCompanyAdmin?'Employee':'Company Admin',companyCode:user?.companyCode || ''});
      setMessage(isCGGAdmin ? 'Admin Perusahaan berhasil ditunjuk. Berikan kredensial awal kepada pemilik akun secara aman.' : 'Akun pekerja berhasil dibuat dalam cakupan perusahaan Anda. Berikan kredensial awal kepada pemilik akun secara aman.');
      await loadAccounts();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Akun gagal dibuat. Jika email sudah terdaftar, cari akun tersebut pada daftar di bawah lalu gunakan Tetapkan Akses—jangan buat akun duplikat.');
    } finally { setBusy(false); }
  }

  async function updateAccount(id: string, updates: { role?: 'Admin CGG' | 'Company Admin' | 'Contractor' | 'Subkon' | 'KTT' | 'SPT' | 'SPV' | 'Project Manager' | 'Superintendent' | 'Supervisor' | 'Foreman' | 'PJO' | 'SPV HSE' | 'Foreman Safety' | 'Safety Officer' | 'Paramedis' | 'Contractor PIC' | 'Employee'; status?: 'ACTIVE' | 'INACTIVE'; companyCode?: string; parentCompanyCode?: string; roleVerified?: boolean; position?: string }) {
    setBusy(true);
    try { await hseApi.updateUserAccess(id, updates); await loadAccounts(); setMessage('Hak akses akun berhasil diperbarui.'); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Hak akses gagal diperbarui.'); }
    finally { setBusy(false); }
  }

  async function assignRegisteredAccount(event: React.FormEvent<HTMLFormElement>, account: ApiUser) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const position = String(form.get('position') || '').trim();
    const role = String(form.get('role') || 'Employee') as 'KTT' | 'SPT' | 'SPV' | 'Project Manager' | 'Superintendent' | 'Supervisor' | 'Foreman' | 'PJO' | 'SPV HSE' | 'Foreman Safety' | 'Employee';
    if (!position) { setMessage('Pilih jabatan terlebih dahulu.'); return; }
    const companyCode = (account.companyCode || user?.companyCode || 'CGG').trim().toUpperCase();
    const needsVerification = ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'PJO', 'SPV HSE', 'Foreman Safety'].includes(role);
    await updateAccount(account.id, { role, position, ...(isCGGAdmin ? { companyCode, roleVerified: needsVerification } : {}), status: 'ACTIVE' });
  }

  async function approveGoogleAccount(event: React.FormEvent<HTMLFormElement>, account: ApiUser) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const role = String(form.get('role') || 'Contractor') as 'Contractor' | 'Subkon';
    const companyCode = String(form.get('companyCode') || '').trim().toUpperCase();
    const parentCompanyCode = String(form.get('parentCompanyCode') || '').trim().toUpperCase();
    if (!companyCode || (role === 'Subkon' && !parentCompanyCode)) {
      setMessage('Kode perusahaan wajib diisi; akun Subkon juga wajib memiliki kode Contractor induk.');
      return;
    }
    await updateAccount(account.id, { role, status: 'ACTIVE', companyCode, parentCompanyCode: role === 'Subkon' ? parentCompanyCode : '' });
  }

  async function addArea(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    setBusy(true);
    try {
      const payload = { name: REQUIRES_MANUAL_AREA_NAME.includes(area.zoneType) ? area.name.trim() : getAreaCategoryLabel(area.zoneType), utm: area.utm.trim(), lat: area.lat.trim() ? Number(area.lat) : 0, lng: area.lng.trim() ? Number(area.lng) : 0, description: area.description.trim(), zoneType: area.zoneType };
      if (editingLocationId) { await store.updateLocation(editingLocationId, payload); setMessage('Area berhasil diperbarui pada master data pusat.'); }
      else { await store.addLocation(payload); setMessage('Area ditambahkan. Modul GIS dan pilihan lokasi membaca master data yang sama.'); }
      setArea(emptyArea); setEditingLocationId('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Area gagal disimpan.');
    } finally { setBusy(false); }
  }

  async function addContractor(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    setBusy(true);
    try {
      const code = contractor.code.trim().toUpperCase();
      const companyName = contractor.companyName.trim();
      const parentCompanyCode = contractor.companyRole === 'Subkon' ? contractor.parentCompanyCode.trim().toUpperCase() : '';
      if (companyMaster.some((item) => item.code === code) && editingCompanyCode !== code) throw new Error('Kode perusahaan sudah terdaftar. Pilih Edit pada perusahaan tersebut untuk memperbarui datanya.');
      if (contractor.companyRole === 'Subkon' && (!parentCompanyCode || !companyMaster.some((item) => item.code === parentCompanyCode && item.role === 'Contractor' && item.status === 'ACTIVE'))) throw new Error('Pilih Contractor induk yang sudah terdaftar dan aktif.');
      if (contractor.autoProvision && !contractor.emailDomains.trim()) throw new Error('Domain email resmi wajib diisi jika aktivasi otomatis diaktifkan.');
      await hseApi.upsertCompany({
        code, name: companyName, role: contractor.companyRole,
        parentCompanyCode, emailDomains: contractor.emailDomains.trim().toLowerCase(),
        autoProvision: contractor.autoProvision,
        status: contractor.status === 'SUSPENDED' ? 'INACTIVE' : 'ACTIVE',
        passportStatus: contractor.status,
        picName: contractor.picName.trim(),
        picContact: contractor.picContact.trim(),
        safetyPassportExpiry: contractor.safetyPassportExpiry,
      });
      setContractor({ code: '', companyName: '', picName: '', picContact: '', status: 'ACTIVE', safetyPassportExpiry: '', companyRole: 'Contractor', parentCompanyCode: '', emailDomains: '', autoProvision: false });
      setEditingCompanyCode('');
      await loadCompanyMaster();
      setMessage(editingCompanyCode ? 'Master perusahaan berhasil diperbarui di server HDOS.' : 'Master perusahaan tersimpan di server HDOS. Perusahaan aktif akan tersedia pada formulir pendaftaran Google.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Perusahaan gagal disimpan.');
    } finally { setBusy(false); }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex items-start gap-3 border-b border-white/10 pb-5">
        <div className="rounded-xl border border-[#00E676]/20 bg-[#00E676]/10 p-3"><Settings2 className="h-6 w-6 text-[#00E676]" /></div>
        <div><h2 className="text-xl font-bold text-white">Pengaturan Sistem</h2><p className="mt-1 text-sm text-neutral-400">Master data Area Kerja kini tersimpan terpusat di server HDOS dan dapat digunakan lintas perangkat. Master perusahaan juga dikelola terpusat.</p></div>
      </header>
      <div className="flex flex-wrap gap-2">
        {(isCGGAdmin ? ([{id:'areas',label:'Area Kerja',icon:MapPin},{id:'contractors',label:'Perusahaan',icon:Building2},{id:'accounts',label:'Akun & Akses',icon:ShieldCheck},{id:'audit',label:'Audit Trail',icon:FileClock}] as const) : ([{id:'accounts',label:'Akun & Akses',icon:ShieldCheck}] as const)).map(item => {
          const Icon = item.icon;
          return <button key={item.id} onClick={() => {setTab(item.id);setMessage('');}} className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm ${tab===item.id?'border-[#00E676]/50 bg-[#00E676]/10 text-[#00E676]':'border-white/10 bg-white/5 text-neutral-300 hover:bg-white/10'}`}><Icon size={16}/>{item.label}</button>;
        })}
      </div>
      {message && <div role="status" className="rounded-xl border border-[#00E676]/20 bg-[#00E676]/10 px-4 py-3 text-sm text-emerald-200">{message}</div>}
      {tab === 'areas' && <div className="grid gap-5 lg:grid-cols-[minmax(280px,0.85fr)_minmax(0,1.15fr)]">
        <form onSubmit={addArea} className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
          <div className="flex items-center justify-between gap-2"><h3 className="font-semibold text-white">{editingLocationId ? 'Edit Area Kerja' : 'Tambah Area Kerja'}</h3>{editingLocationId && <button type="button" onClick={()=>{setEditingLocationId('');setArea(emptyArea);setMessage('Edit area dibatalkan.');}} className="rounded-lg p-2 text-neutral-400 hover:bg-white/10" aria-label="Batal edit area"><X size={16}/></button>}</div>
          <label className="block text-xs text-neutral-400">Kategori area
            <select required className={`${inputClass} mt-1`} value={area.zoneType} onChange={e=>{const zoneType=e.target.value as MiningLocationGIS['zoneType'];setArea({...area,zoneType,name:REQUIRES_MANUAL_AREA_NAME.includes(zoneType)?'':getAreaCategoryLabel(zoneType)});}}>
              {AREA_CATEGORIES.map(category=><option key={category.value} value={category.value}>{category.label}</option>)}
            </select>
          </label>
          {REQUIRES_MANUAL_AREA_NAME.includes(area.zoneType) && <label className="block text-xs text-neutral-400">Nama area wajib diisi
            <input required minLength={2} className={`${inputClass} mt-1`} placeholder={area.zoneType==='PIT'?'Contoh: Pit Utara':area.zoneType==='HAUL_ROAD'?'Contoh: Hauling Road KM 12':area.zoneType==='WASTE_DUMP'?'Contoh: Waste Dump Utara':'Contoh: Stockpile EFO'} value={area.name} onChange={e=>setArea({...area,name:e.target.value})}/>
          </label>}
          <input className={inputClass} placeholder="Koordinat UTM (opsional)" value={area.utm} onChange={e=>setArea({...area,utm:e.target.value})}/>
          <div className="grid grid-cols-2 gap-3"><input className={inputClass} type="number" step="any" min="-90" max="90" placeholder="Latitude (−90 s.d. 90)" value={area.lat} onChange={e=>setArea({...area,lat:e.target.value})}/><input className={inputClass} type="number" step="any" min="-180" max="180" placeholder="Longitude (−180 s.d. 180)" value={area.lng} onChange={e=>setArea({...area,lng:e.target.value})}/></div>
          <textarea className={inputClass} placeholder="Deskripsi (opsional)" rows={3} value={area.description} onChange={e=>setArea({...area,description:e.target.value})}/>
          <button disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#00E676] px-4 py-3 font-semibold text-black disabled:opacity-60"><Plus size={16}/>{editingLocationId ? 'Simpan Perubahan' : 'Simpan Area'}</button>
        </form>
        <section className="space-y-3"><h3 className="font-semibold text-white">Area Terdaftar ({store.locations.length})</h3>
          <input type="search" value={locationListSearch} onChange={e=>setLocationListSearch(e.target.value)} placeholder={`Cari nama area atau tipe lokasi (${store.locations.length} area)...`} aria-label="Cari area terdaftar" className={inputClass}/>
          {store.locations.length===0 ? <div className="rounded-2xl border border-dashed border-white/15 p-8 text-center text-sm text-neutral-400">Belum ada area. Tambahkan area kerja dari formulir ini.</div> : store.locations.filter(loc=>`${loc.name} ${loc.zoneType}`.toLocaleLowerCase('id-ID').includes(locationListSearch.trim().toLocaleLowerCase('id-ID'))).map(loc=><div key={loc.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4"><div><div className="font-medium text-white">{loc.name}</div><div className="mt-1 text-xs text-neutral-400">{loc.zoneType} · {loc.utm || 'Koordinat belum diisi'}</div></div><div className="flex shrink-0 items-center gap-1"><button type="button" aria-label={`Edit area ${loc.name}`} onClick={()=>{setEditingLocationId(loc.id);setArea({name:loc.name,utm:loc.utm||'',lat:String(loc.lat??''),lng:String(loc.lng??''),description:loc.description||'',zoneType:loc.zoneType});setMessage(`Mengedit area ${loc.name}. Ubah data pada formulir lalu simpan.`);}} className="rounded-lg p-2 text-sky-300 hover:bg-sky-500/10"><Pencil size={16}/></button><button type="button" aria-label={`Hapus area ${loc.name}`} disabled={busy} onClick={async()=>{if(!confirm(`Hapus area ${loc.name}? Tindakan ini akan menghapusnya dari master area pusat.`))return;setBusy(true);setMessage('');try{await store.deleteLocation(loc.id);setMessage('Area berhasil dihapus dari master data pusat.');}catch(error){setMessage(error instanceof Error?`Area gagal dihapus: ${error.message}`:'Area gagal dihapus.');}finally{setBusy(false);}}} className="rounded-lg p-2 text-neutral-400 hover:bg-red-500/10 hover:text-red-300 disabled:opacity-50"><Trash2 size={16}/></button></div></div>)}
        </section>
      </div>}
      {tab === 'contractors' && <div className="grid gap-5 lg:grid-cols-[minmax(280px,0.85fr)_minmax(0,1.15fr)]">
        <form onSubmit={addContractor} className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
          <h3 className="font-semibold text-white">{editingCompanyCode ? `Edit Perusahaan ${editingCompanyCode}` : 'Tambah Perusahaan'}</h3>
          <input required disabled={Boolean(editingCompanyCode)} className={inputClass+" disabled:opacity-60"} placeholder="Kode perusahaan (unik)" value={contractor.code} onChange={e=>setContractor({...contractor,code:e.target.value.toUpperCase()})}/>
          <select className={inputClass} value={contractor.companyRole} onChange={e=>setContractor({...contractor,companyRole:e.target.value as 'Contractor'|'Subkon',parentCompanyCode:''})}><option value="Contractor">Kontraktor CGG</option><option value="Subkon">Subkontraktor</option></select>
          {contractor.companyRole === 'Subkon' && <SearchableSelect required value={contractor.parentCompanyCode} onChange={value=>setContractor({...contractor,parentCompanyCode:value})} options={companyMaster.filter(item=>item.role==='Contractor' && item.status==='ACTIVE').map(item=>({value:item.code,label:`${item.name} (${item.code})`,keywords:item.code}))} placeholder="Pilih kontraktor induk" searchPlaceholder="Cari nama atau kode kontraktor..." ariaLabel="Cari kontraktor induk" />}
          <input required className={inputClass} placeholder="Nama perusahaan" value={contractor.companyName} onChange={e=>setContractor({...contractor,companyName:e.target.value})}/>
          <input className={inputClass} placeholder="Nama PIC (opsional)" value={contractor.picName} onChange={e=>setContractor({...contractor,picName:e.target.value})}/>
          <input className={inputClass} placeholder="Kontak PIC (opsional)" value={contractor.picContact} onChange={e=>setContractor({...contractor,picContact:e.target.value})}/>

          <label className="block text-xs text-neutral-400">Masa berlaku paspor safety (opsional)<input className={`${inputClass} mt-1`} type="date" value={contractor.safetyPassportExpiry} onChange={e=>setContractor({...contractor,safetyPassportExpiry:e.target.value})}/></label>
          <select className={inputClass} value={contractor.status} onChange={e=>setContractor({...contractor,status:e.target.value as ContractorPassport['status']})}><option value="ACTIVE">Aktif</option><option value="WARNING">Peringatan</option><option value="SUSPENDED">Ditangguhkan</option></select>
          <button disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#00E676] px-4 py-3 font-semibold text-black disabled:opacity-60"><Plus size={16}/>{editingCompanyCode ? 'Simpan Perubahan' : 'Simpan Perusahaan'}</button>
        </form>
        <section className="space-y-3"><div className="flex items-center justify-between gap-3"><h3 className="font-semibold text-white">Master Perusahaan ({companyMaster.length})</h3><button type="button" disabled={companyLoading} onClick={()=>void loadCompanyMaster()} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white">{companyLoading?'Memuat...':'Muat ulang'}</button></div>
          {companyLoading ? <p className="text-sm text-neutral-400">Memuat master perusahaan dari server...</p> : companyMaster.length===0 ? <div className="rounded-2xl border border-dashed border-white/15 p-8 text-center text-sm text-neutral-400">Master perusahaan server masih kosong. Tambahkan kontraktor atau subkon dari formulir ini.</div> : companyMaster.map(item=><div key={item.code} className="rounded-xl border border-white/10 bg-white/[0.03] p-4"><div className="flex items-start justify-between gap-3"><div><div className="font-medium text-white">{item.name}</div><div className="mt-1 text-xs text-neutral-400">{item.code} · {item.role==='Contractor'?'Kontraktor':'Subkontraktor'}{item.parentCompanyCode ? ` · Induk: ${item.parentCompanyCode}` : ''}</div></div><div className="flex shrink-0 flex-col items-end gap-2"><span className={`rounded-lg border px-2 py-1 text-xs ${item.status==='ACTIVE'?'border-emerald-400/20 text-emerald-300':'border-amber-400/20 text-amber-300'}`}>{item.status}</span><button type="button" onClick={()=>{setEditingCompanyCode(item.code);setContractor({code:item.code,companyName:item.name,picName:item.picName||'',picContact:item.picContact||'',status:item.passportStatus|| (item.status==='ACTIVE'?'ACTIVE':'SUSPENDED'),safetyPassportExpiry:item.safetyPassportExpiry||'',companyRole:item.role,parentCompanyCode:item.parentCompanyCode||'',emailDomains:item.emailDomains||'',autoProvision:item.autoProvision});setMessage('Edit master perusahaan lalu simpan perubahan.');}} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-white">Edit</button></div></div></div>)}
        </section>
      </div>}
      {tab === 'audit' && isCGGAdmin && <section className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h3 className="font-semibold text-white">Audit Trail Sistem</h3><p className="mt-1 text-xs text-neutral-400">500 aktivitas terbaru dari database pusat. Riwayat hanya dapat dibuka Admin CGG.</p></div>
          <button disabled={auditLoading} onClick={() => void loadAuditLogs()} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white disabled:opacity-50">{auditLoading ? 'Memuat...' : 'Muat ulang'}</button>
        </div>
        {auditLoading ? <p className="py-8 text-center text-sm text-neutral-400">Memuat audit trail...</p> : auditLogs.length === 0 ? <div className="rounded-xl border border-dashed border-white/15 p-8 text-center text-sm text-neutral-400">Belum ada aktivitas tercatat atau endpoint audit belum tersedia pada GAS aktif.</div> : <div className="space-y-2">
          {auditLogs.map((entry, index) => {
            const roles = Array.isArray(entry.roles) ? entry.roles.map(String).join(', ') : '';
            const details = entry.details && typeof entry.details === 'object' ? JSON.stringify(entry.details) : '';
            const timestamp = String(entry.timestamp || entry.createdAt || '');
            return <article key={String(entry.id || index)} className="rounded-xl border border-white/10 bg-black/20 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2"><span className="rounded-md bg-cyan-400/10 px-2 py-1 text-[10px] font-bold text-cyan-300">{String(entry.action || 'ACTIVITY')}</span><span className="text-[10px] text-neutral-500">{String(entry.code || '')}</span></div>
                <time className="text-[10px] text-neutral-500">{timestamp ? new Date(timestamp).toLocaleString('id-ID') : 'Waktu tidak tersedia'}</time>
              </div>
              <div className="mt-2 text-xs text-white">{String(entry.email || 'Akun tidak diketahui')} <span className="text-neutral-500">· {roles || 'Role tidak tersedia'}</span></div>
              <div className="mt-1 text-[11px] text-neutral-400">Objek: {String(entry.entity || '—')} · ID: {String(entry.recordId || '—')} · Status: {String(entry.status || '—')}</div>
              {details && <div className="mt-2 break-words rounded-lg bg-white/[0.03] p-2 font-mono text-[10px] text-neutral-500">{details}</div>}
            </article>;
          })}
        </div>}
      </section>}
      {tab === 'accounts' && <section className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
        <div className="flex items-center gap-3"><Users className="text-[#00E676]"/><div><h3 className="font-semibold text-white">Akun dan hak akses</h3><p className="text-sm text-neutral-400">Sesi saat ini: {user?.displayName || 'Tidak diketahui'}{user?.email ? ` · ${user.email}` : ''}</p></div></div>
        <div className="flex items-center justify-between gap-3"><p className="text-sm text-neutral-400">Admin CGG menunjuk Admin Perusahaan. Admin Perusahaan mengelola akun pekerja dan jabatan di perusahaan dalam cakupannya.</p><button disabled={accountLoading} onClick={() => void loadAccounts()} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white disabled:opacity-50">{accountLoading ? 'Memuat...' : 'Muat ulang'}</button></div>
        <form onSubmit={createAccount} className="grid gap-3 rounded-xl border border-[#00E676]/20 bg-[#00E676]/5 p-4">
          <h4 className="font-semibold text-white">Tambah akun baru</h4>
          <div className="grid gap-3 md:grid-cols-2"><input required minLength={2} className={inputClass} placeholder="Nama karyawan / PIC" value={newAccount.displayName} onChange={e=>setNewAccount({...newAccount,displayName:e.target.value})}/><input required type="email" className={inputClass} placeholder="Email akun" value={newAccount.email} onChange={e=>setNewAccount({...newAccount,email:e.target.value})}/><input required minLength={12} type="password" autoComplete="new-password" className={inputClass} placeholder="Password awal (minimal 12 karakter)" value={newAccount.password} onChange={e=>setNewAccount({...newAccount,password:e.target.value})}/>{newAccount.role !== 'Company Admin' && <label className="block text-xs text-neutral-300">Jabatan<select required className={`${inputClass} mt-1`} value={newAccount.position} onChange={e=>setNewAccount({...newAccount,position:e.target.value})}><option value="">Pilih jabatan</option><option value="KTT">KTT</option><option value="SPT">SPT</option><option value="SPV">SPV</option><option value="Project Manager">Project Manager</option><option value="Superintendent">Superintendent</option><option value="Supervisor">Supervisor</option><option value="Foreman">Foreman</option></select></label>}<label className="block text-xs text-neutral-300">Hak akses sistem<select className={`${inputClass} mt-1`} value={newAccount.role} onChange={e=>setNewAccount({...newAccount,role:e.target.value as typeof newAccount.role})}>{isCGGAdmin ? <><option value="Company Admin">Admin Perusahaan</option><option value="KTT">KTT</option><option value="Project Manager">Project Manager</option><option value="Superintendent">Superintendent</option><option value="Supervisor">Supervisor</option><option value="Foreman">Foreman</option><option value="PJO">PJO</option><option value="SPV HSE">SPV HSE</option><option value="Foreman Safety">Foreman Safety</option></> : <><option value="SPV HSE">Supervisor</option><option value="Foreman Safety">Foreman</option><option value="Employee">Akun Umum</option></>}</select></label></div>
          <label className="block text-xs text-neutral-400">Perusahaan / unit akses<SearchableSelect required value={newAccount.companyCode} onChange={value=>setNewAccount({...newAccount,companyCode:value})} options={[...(isCGGAdmin?[{value:'CGG',label:'PT Cahaya Ginda Ganda (CGG)',keywords:'CGG'}]:[]),...companyMaster.filter(item=>item.status==='ACTIVE').map(item=>({value:item.code,label:`${item.name} (${item.code})${item.role==='Subkon'?' · Subkon':''}`,keywords:item.code}))]} placeholder="Pilih perusahaan terdaftar" searchPlaceholder="Cari nama atau kode perusahaan..." ariaLabel="Cari perusahaan terdaftar" /></label>
          <button disabled={busy} className="flex items-center justify-center gap-2 rounded-xl bg-[#00E676] px-4 py-3 font-semibold text-black disabled:opacity-50"><Plus size={16}/>Buat akun</button>
        </form>
        {accountLoading ? <p className="text-sm text-neutral-400">Memuat akun...</p> : accounts.length === 0 ? <div className="rounded-xl border border-dashed border-white/15 p-5 text-sm text-neutral-400">Belum ada akun yang dapat ditampilkan. Pastikan endpoint GAS terbaru sudah di-deploy.</div> : <div className="space-y-3">{accounts.map(account => <div key={account.id} className="space-y-3 rounded-xl border border-white/10 bg-black/20 p-4">
          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_170px_130px] md:items-center">
            <div><div className="font-medium text-white">{account.displayName}</div><div className="text-xs text-neutral-400">{account.email}</div><div className="mt-1 text-xs text-neutral-500">{account.companyCode || 'Perusahaan belum ditentukan'}{account.parentCompanyCode ? ` · Induk: ${account.parentCompanyCode}` : ''}</div><div className="mt-1 text-xs text-neutral-500">{[account.position, account.department, account.section].filter(Boolean).join(' · ')}</div></div>
            <span className="inline-flex w-fit rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-neutral-200">{account.roles[0] || 'Pending Approval'} · {account.status || 'INACTIVE'}</span>
            {account.status === 'PENDING' ? <span className="text-xs text-amber-300">Menunggu verifikasi</span> : <button disabled={busy || account.id===user?.id} onClick={() => void updateAccount(account.id,{status:account.status==='ACTIVE'?'INACTIVE':'ACTIVE'})} className={`rounded-xl border px-3 py-2 text-xs font-semibold disabled:opacity-40 ${account.status==='ACTIVE'?'border-emerald-400/30 text-emerald-300':'border-red-400/30 text-red-300'}`}>{account.status==='ACTIVE'?'Aktif · Nonaktifkan':'Nonaktif · Aktifkan'}</button>}
          </div>
          {(isCGGAdmin || isCompanyAdmin) && account.roles[0] !== 'Company Admin' && account.roles[0] !== 'Admin CGG' && <form onSubmit={event=>void assignRegisteredAccount(event,account)} className="grid gap-2 rounded-xl border border-[#00E676]/20 bg-[#00E676]/5 p-3 md:grid-cols-3">
            <p className="text-xs text-neutral-300 md:col-span-3">Akun yang sudah mendaftar dengan email ini tidak perlu dibuat ulang. Pilih jabatan dan hak akses di sini untuk memperbarui akun yang sama.</p>
            <select name="position" required className={inputClass} defaultValue={account.position || ''}><option value="">Pilih jabatan</option><option value="KTT">KTT</option><option value="Project Manager">Project Manager</option><option value="Superintendent">Superintendent</option><option value="Supervisor">Supervisor</option><option value="Foreman">Foreman</option></select>
            <select name="role" required className={inputClass} defaultValue={account.roles[0] === 'Employee' ? (isCGGAdmin ? 'Foreman Safety' : 'SPV HSE') : account.roles[0]}>{isCGGAdmin && <><option value="KTT">KTT</option><option value="Project Manager">Project Manager</option><option value="Superintendent">Superintendent</option><option value="Supervisor">Supervisor</option><option value="Foreman">Foreman</option></>}<option value="PJO">PJO</option><option value="SPV HSE">SPV HSE</option><option value="Foreman Safety">Foreman Safety</option><option value="Employee">Akses dasar (Crew)</option></select>
            <button disabled={busy} className="rounded-xl bg-[#00E676] px-3 py-2.5 text-sm font-semibold text-black disabled:opacity-50">Tetapkan Akses</button>
          </form>}
          {isCGGAdmin && account.status === 'PENDING' && <form onSubmit={event=>void approveGoogleAccount(event,account)} className="grid gap-2 rounded-xl border border-amber-400/20 bg-amber-400/5 p-3 md:grid-cols-2">
            <p className="text-xs text-amber-200 md:col-span-2">Periksa data pendaftar sebelum memberikan akses. Perusahaan yang diketik pengguna belum diverifikasi otomatis.</p>
            <select name="role" className={inputClass} defaultValue="Contractor"><option value="Contractor">Kontraktor</option><option value="Subkon">Subkontraktor</option></select>
            <input name="companyCode" required className={inputClass} defaultValue={account.companyCode || ''} placeholder="Kode perusahaan, contoh SLS"/>
            <input name="parentCompanyCode" className={inputClass} defaultValue="" placeholder="Kode Contractor induk (wajib untuk Subkon)"/>
            <button disabled={busy} className="rounded-xl bg-[#00E676] px-3 py-2.5 text-sm font-semibold text-black disabled:opacity-50 md:col-span-2">Verifikasi & Aktifkan Akun</button>
          </form>}
        </div>)}</div>}
        <p className="text-xs text-neutral-500">Admin CGG menunjuk Admin Perusahaan. Admin Perusahaan hanya mengelola akun di perusahaannya dan Subkon yang terdaftar di bawah Contractor tersebut. Akun umum mendaftar sendiri dengan akses terbatas.</p>
      </section>}
    </div>
  );
};
