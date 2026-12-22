import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Plus,
  ShieldAlert,
  Flame,
  CheckCircle,
  MapPin,
  Camera,
  Layers,
  Sparkles,
  ArrowRight,
  Filter,
} from 'lucide-react';
import { useHDOSStore } from '../../core/store';
import { MiningArea, Hazard } from '../../core/types';
import { hdosAuth } from '../../core/auth';
import { createHazardAction } from '../../core/module-actions';
import { getCurrentUser } from '../../core/auth-utils';
import { saveOfflineOperationalPhoto, OfflineOperationalPhoto } from '../../core/offline-photos';
import { hdosDB } from '../../core/db';
import { hseApi, type ApiUser } from '../../core/api';
import { PhotoSourcePicker, PhotoPreviewGrid } from '../common/PhotoSourcePicker';
import { SearchableSelect } from '../common/SearchableSelect';

export const HazardModule: React.FC = () => {
  const store = useHDOSStore();
  const currentUser = hdosAuth.getCurrentUser();
  const sessionUser = getCurrentUser();
  const [activeTab, setActiveTab] = useState<'report' | 'register'>('report');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<Hazard['category']>('Unsafe Condition');
  const [location, setLocation] = useState<MiningArea>('');
  const [specificLocation, setSpecificLocation] = useState('');
  const [actionTaken, setActionTaken] = useState('');
  const [picaDepartment, setPicaDepartment] = useState('');
  const [picaPicName, setPicaPicName] = useState('');
  const [picaPicEmail, setPicaPicEmail] = useState('');
  const [picaPicUserId, setPicaPicUserId] = useState('');
  const [picaAssignees, setPicaAssignees] = useState<ApiUser[]>([]);
  const [picaAssigneesLoading, setPicaAssigneesLoading] = useState(false);
  const [hazardPhotos, setHazardPhotos] = useState<File[]>([]);
  const [severity, setSeverity] = useState<1 | 2 | 3 | 4 | 5>(3);
  const [likelihood, setLikelihood] = useState<1 | 2 | 3 | 4 | 5>(3);
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [filterCategory, setFilterCategory] = useState<string>('ALL');
  const [detailHazard, setDetailHazard] = useState<Hazard | null>(null);
  const [detailPhoto, setDetailPhoto] = useState<string>('');
  const [photoZoomOpen, setPhotoZoomOpen] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    let active = true;
    setPicaAssigneesLoading(true);
    hseApi.listPicaAssignees().then(users => { if (active) setPicaAssignees(users); })
      .catch(error => { console.error('[HazardModule] Gagal memuat daftar PIC:', error); if (active) setPicaAssignees([]); })
      .finally(() => { if (active) setPicaAssigneesLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let objectUrl = '';
    let cancelled = false;
    setDetailPhoto('');
    const loadPhoto = async () => {
      if (detailHazard?.photoFileId) {
        try {
          const result = await hseApi.downloadOperationalPhoto(detailHazard.photoFileId);
          if (!cancelled) setDetailPhoto(`data:${result.mimeType};base64,${result.base64}`);
          return;
        } catch (error) {
          console.warn('[HazardModule] Foto cloud belum dapat dimuat; mencoba salinan lokal.', error);
        }
      }
      if (detailHazard?.localPhotoId) {
        try {
          const photo = await hdosDB.getById<OfflineOperationalPhoto>('photos', detailHazard.localPhotoId);
          if (!cancelled && photo?.blob) { objectUrl = URL.createObjectURL(photo.blob); setDetailPhoto(objectUrl); return; }
        } catch (error) { console.warn('[HazardModule] Foto lokal tidak dapat dibuka:', error); }
      }
      if (!cancelled && detailHazard?.photoUrl && !detailHazard.photoUrl.startsWith('offline:')) setDetailPhoto(detailHazard.photoUrl);
    };
    void loadPhoto();
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [detailHazard]);

  // 5x5 Risk Score Calculation
  const riskScore = severity * likelihood;
  let riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' = 'LOW';
  if (riskScore >= 16) riskLevel = 'CRITICAL';
  else if (riskScore >= 10) riskLevel = 'HIGH';
  else if (riskScore >= 5) riskLevel = 'MEDIUM';
  else riskLevel = 'LOW';

  const picaDepartments = Array.from(new Set(picaAssignees.map(user => String(user.department || '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'id'));
  const picaDepartmentAssignees = picaAssignees.filter(user => String(user.department || '').trim().toLowerCase() === picaDepartment.trim().toLowerCase());
  const picaPicOptions = picaDepartmentAssignees.map(user => ({ value: user.id, label: user.displayName, keywords: `${user.position || ''} ${(user.roles || []).join(' ')} ${user.section || ''}` }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    if (!title.trim() || !specificLocation.trim()) return;
    if (!picaDepartment.trim() || !picaPicName.trim() || !picaPicEmail.trim() || !picaPicUserId.trim()) {
      window.alert('Pilih departemen dan nama PIC dari daftar akun HDOS.');
      return;
    }
    if (hazardPhotos.length === 0) {
      window.alert('Foto bukti temuan bahaya wajib dilampirkan sebelum laporan disimpan.');
      return;
    }
    const totalPhotoBytes = hazardPhotos.reduce((sum, file) => sum + file.size, 0);
    if (hazardPhotos.some(file => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size <= 0 || file.size > 10 * 1024 * 1024) || totalPhotoBytes > 10 * 1024 * 1024) {
      window.alert('Foto harus JPG, PNG, atau WEBP. Total seluruh foto dalam satu laporan maksimal 10 MB.');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      // Save the photo in IndexedDB first; cloud upload is handled by queue replay.
      const localPhotoIds: string[] = [];
      for (const file of hazardPhotos) localPhotoIds.push(await saveOfflineOperationalPhoto(file));
      const newHaz = await createHazardAction({
        title,
        category,
        location,
        specificLocation,
        riskMatrix: { severity, likelihood, score: riskScore, level: riskLevel },
        reporter: currentUser.name,
        reporterRole: currentUser.role,
        status: riskLevel === 'CRITICAL' || riskLevel === 'HIGH' ? 'PICA_ISSUED' : 'OPEN',
        actionTaken,
        picaDepartment: picaDepartment.trim(),
        picaPicName: picaPicName.trim(),
        picaPicEmail: picaPicEmail.trim().toLowerCase(),
        picaPicUserId: picaPicUserId.trim(),
        localPhotoId: localPhotoIds[0],
        localPhotoIds,
        aiDetected: false,
      });

      const generatedPicaCode = store.picas.find((pica) => pica.id === newHaz.picaId)?.code || newHaz.picaId;
      setSuccessMsg(`Laporan Bahaya ${newHaz.code} berhasil disimpan di perangkat. Foto bukti menunggu sinkronisasi; PICA ${generatedPicaCode} dicatat dengan penanggung jawab ${picaPicName} sesuai tingkat risiko ${riskLevel}.`);
      setTitle('');
      setSpecificLocation('');
      setActionTaken('');
      setPicaDepartment('');
      setPicaPicName('');
      setPicaPicEmail('');
      setPicaPicUserId('');
      setHazardPhotos([]);
      setTimeout(() => { setSuccessMsg(''); setActiveTab('register'); }, 2000);
    } catch (error) {
      console.error('[HazardModule] Gagal mengunggah foto atau menyimpan laporan:', error);
      window.alert(error instanceof Error ? error.message : 'Laporan gagal disimpan. Periksa koneksi dan coba lagi.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const filteredHazards = store.hazards.filter((h) => {
    if (filterCategory === 'ALL') return true;
    return h.category === filterCategory;
  });

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Header & Tabs */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-[#FF5252]" />
            Hazard Management & 5x5 Mining Risk Matrix
          </h2>
          <p className="text-xs text-neutral-400 mt-0.5">
            Workflow: Temuan → Hazard → 5x5 Risk Assessment → PICA otomatis dengan PIC dan target sesuai tingkat risiko.
          </p>
        </div>

        <div className="flex items-center gap-2 p-1 rounded-xl bg-white/5 border border-white/10">
          {<button
            onClick={() => setActiveTab('report')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'report' ? 'bg-[#FF5252] text-white font-semibold shadow-sm' : 'text-neutral-300 hover:text-white'
            }`}
          >
            Lapor Temuan Bahaya
          </button>}
          <button
            onClick={() => setActiveTab('register')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'register' ? 'bg-[#FF5252] text-white font-semibold shadow-sm' : 'text-neutral-300 hover:text-white'
            }`}
          >
            Register Bahaya ({store.hazards.length})
          </button>
        </div>
      </div>

      {successMsg && (
        <div className="p-4 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2 animate-in fade-in">
          <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {activeTab === 'report' ? (
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left 2 Cols: Form Inputs */}
            <div className="lg:col-span-2 space-y-4">
              <div className="apple-glass-card p-5 rounded-2xl space-y-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-300">
                  Data Temuan Lapangan
                </h3>

                <div>
                  <label className="block text-xs font-medium text-neutral-300 mb-1">
                    Judul Temuan Bahaya (Hazard Title) *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: Unit Haul Truck HD785 parkir turunan tanpa ganjal ban (wheel chock)"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white text-xs placeholder-neutral-500 focus:outline-none focus:border-[#FF5252]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-neutral-300 mb-1">
                      Kategori Bahaya (SMKP)
                    </label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value as any)}
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white text-xs focus:outline-none focus:border-[#FF5252]"
                    >
                      <option value="Unsafe Condition" className="bg-neutral-900">Unsafe Condition (Kondisi Tidak Aman)</option>
                      <option value="Unsafe Action" className="bg-neutral-900">Unsafe Action (Tindakan Tidak Aman)</option>
                      <option value="Environmental" className="bg-neutral-900">Environmental (Pencemaran Lingkungan/B3)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-neutral-300 mb-1">
                      Area Tambang
                    </label>
                    <SearchableSelect
                      value={location}
                      onChange={(value) => setLocation(value as MiningArea)}
                      options={store.locations.map((loc) => ({ value: loc.name, label: loc.name, keywords: loc.zoneType }))}
                      placeholder="Pilih area kerja..."
                      searchPlaceholder={`Ketik nama area dari ${store.locations.length} area...`}
                      ariaLabel="Cari area Hazard Report"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-300 mb-1">
                    Detail Lokasi Spesifik *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: Ramp Akses Bench 4 Elevasi +45, Simpang Tiga KM10"
                    value={specificLocation}
                    onChange={(e) => setSpecificLocation(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white text-xs placeholder-neutral-500 focus:outline-none focus:border-[#FF5252]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-300 mb-1">Foto bukti temuan * (JPG/PNG/WEBP, total maksimal 10 MB)</label>
                  <PhotoSourcePicker onFilesSelected={(files) => setHazardPhotos(previous => { const next = [...previous, ...files]; const total = next.reduce((sum, file) => sum + file.size, 0); if (total > 10 * 1024 * 1024) { window.alert('Total seluruh foto maksimal 10 MB. Foto tambahan tidak ditambahkan.'); return previous; } return next; })} />
                  <PhotoPreviewGrid files={hazardPhotos} onRemove={(index) => setHazardPhotos(previous => previous.filter((_, photoIndex) => photoIndex !== index))} disabled={submitting} accent="red" />
                  <p className="mt-1 text-[10px] text-neutral-500">{hazardPhotos.length ? `${hazardPhotos.length} foto dipilih · ${(hazardPhotos.reduce((sum, file) => sum + file.size, 0) / 1024 / 1024).toFixed(2)} MB dari 10 MB` : 'Pilih beberapa foto dari galeri atau tambahkan foto dari kamera. Total maksimal 10 MB.'}</p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-300 mb-1">
                    Tindakan Pengendalian Langsung yang Telah Dilakukan
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Contoh: Menginstruksikan operator memasang 2 wheel chock dan mematikan unit..."
                    value={actionTaken}
                    onChange={(e) => setActionTaken(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white text-xs placeholder-neutral-500 focus:outline-none focus:border-[#FF5252]"
                  />
                </div>

                <div className="pt-3 border-t border-white/10 space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-neutral-300">Penanggung Jawab Tindak Lanjut PICA *</h4>
                  <p className="text-[10px] text-neutral-500">Pilih departemen, lalu pilih PIC dari akun HDOS aktif dengan role Foreman ke atas.</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block text-xs font-medium text-neutral-300">Departemen tujuan *
                      <select required value={picaDepartment} onChange={(e) => { setPicaDepartment(e.target.value); setPicaPicName(''); setPicaPicEmail(''); setPicaPicUserId(''); }} className="mt-1 w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white text-xs">
                        <option value="">Pilih departemen</option>{picaDepartments.map(department => <option key={department} value={department}>{department}</option>)}
                      </select>
                    </label>
                    <label className="block text-xs font-medium text-neutral-300">Nama PIC *
                      <div className="mt-1"><SearchableSelect value={picaPicUserId} options={picaPicOptions} onChange={id => { const person = picaDepartmentAssignees.find(user => user.id === id); setPicaPicUserId(id); setPicaPicName(person?.displayName || ''); setPicaPicEmail(person?.email || ''); }} placeholder={picaAssigneesLoading ? 'Memuat akun PIC...' : 'Cari dan pilih nama PIC'} searchPlaceholder="Cari nama Foreman ke atas..." disabled={picaAssigneesLoading || !picaDepartment} required ariaLabel="Pilih PIC PICA" /></div>
                      {!picaAssigneesLoading && picaDepartment && picaPicOptions.length === 0 && <span className="mt-1 block text-[10px] text-amber-300">Tidak ada akun Foreman ke atas yang aktif dan terverifikasi di departemen ini.</span>}
                    </label>
                  </div>
                </div>
              </div>
            </div>

            {/* Right 1 Col: 5x5 Risk Matrix Selector */}
            <div className="space-y-4">
              <div className="apple-glass-card p-5 rounded-2xl space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-300">
                    5x5 Mining Risk Matrix
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      riskLevel === 'CRITICAL'
                        ? 'bg-red-500 text-white'
                        : riskLevel === 'HIGH'
                        ? 'bg-amber-500 text-black'
                        : riskLevel === 'MEDIUM'
                        ? 'bg-yellow-500 text-black'
                        : 'bg-emerald-500 text-black'
                    }`}
                  >
                    {riskLevel} (Skor: {riskScore})
                  </span>
                </div>

                {/* Severity Selector 1-5 */}
                <div>
                  <div className="flex justify-between text-xs text-neutral-300 mb-1">
                    <span>Keparahan (Severity):</span>
                    <strong className="text-white font-mono">{severity} / 5</strong>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max="5"
                    value={severity}
                    onChange={(e) => setSeverity(Number(e.target.value) as any)}
                    className="w-full accent-[#FF5252] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-neutral-500">
                    <span>1: P3K</span>
                    <span>3: Medis</span>
                    <span>5: Fatality</span>
                  </div>
                </div>

                {/* Likelihood Selector 1-5 */}
                <div>
                  <div className="flex justify-between text-xs text-neutral-300 mb-1">
                    <span>Kemungkinan (Likelihood):</span>
                    <strong className="text-white font-mono">{likelihood} / 5</strong>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max="5"
                    value={likelihood}
                    onChange={(e) => setLikelihood(Number(e.target.value) as any)}
                    className="w-full accent-[#FF5252] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-neutral-500">
                    <span>1: Jarang</span>
                    <span>3: Kadang</span>
                    <span>5: Sangat Sering</span>
                  </div>
                </div>

                {/* Risk Advice Box */}
                <div className="p-3 rounded-xl bg-black/40 border border-white/10 text-[11px] space-y-1">
                  <div className="text-neutral-300">
                    Tingkat Bahaya: <strong className="text-white">{riskLevel}</strong>
                  </div>
                  <div className="text-neutral-400">
                    {riskLevel === 'CRITICAL'
                      ? '⚠️ PICA otomatis diterbitkan dengan target penyelesaian maksimal 1×24 jam.'
                      : riskLevel === 'HIGH'
                      ? '⚠️ PICA otomatis diterbitkan dengan target penyelesaian maksimal 7 hari.'
                      : riskLevel === 'MEDIUM'
                      ? 'PICA otomatis diterbitkan dengan target penyelesaian maksimal 14 hari.'
                    : 'PICA otomatis diterbitkan dengan target penyelesaian maksimal 30 hari.'}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 rounded-xl bg-[#FF5252] hover:bg-red-600 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg transition-transform active:scale-95 cursor-pointer disabled:opacity-50"
                >
                  <AlertTriangle className="w-4 h-4" />
                  <span>{submitting ? 'Mencatat Bahaya...' : 'Laporkan Bahaya Tambang'}</span>
                </button>
              </div>
            </div>
          </div>
        </form>
      ) : (
        /* Register Table */
        <div className="apple-glass-card p-5 rounded-2xl space-y-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-white/10">
            <h3 className="text-sm font-semibold text-white">Master Register Hazard Tambang CGG</h3>
            <div className="flex items-center gap-2">
              <span className="text-xs text-neutral-400">Filter Kategori:</span>
              <select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                className="px-2.5 py-1 rounded-lg bg-black/40 border border-white/15 text-xs text-white"
              >
                <option value="ALL">Semua Kategori</option>
                <option value="Unsafe Condition">Unsafe Condition</option>
                <option value="Unsafe Action">Unsafe Action</option>
                <option value="Environmental">Environmental</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 text-neutral-400 font-medium">
                  <th className="pb-3 font-semibold">Kode</th>
                  <th className="pb-3 font-semibold">Deskripsi Temuan</th>
                  <th className="pb-3 font-semibold">Kategori</th>
                  <th className="pb-3 font-semibold">Area</th>
                  <th className="pb-3 font-semibold text-center">Risiko 5x5</th>
                  <th className="pb-3 font-semibold">Pelapor</th>
                  <th className="pb-3 font-semibold text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredHazards.map((haz) => (
                  <tr key={haz.id} onClick={() => setDetailHazard(haz)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") setDetailHazard(haz); }} tabIndex={0} role="button" aria-label={"Lihat detail hazard " + haz.code} className="hover:bg-white/10 transition-colors cursor-pointer focus:outline-none focus:bg-white/10">
                    <td className="py-3 font-mono text-[#FF5252] font-semibold">{haz.code}</td>
                    <td className="py-3 text-white font-medium max-w-sm">
                      <div className="truncate">{haz.title}</div>
                      <div className="text-[10px] text-neutral-400 truncate">{haz.specificLocation}</div>
                    </td>
                    <td className="py-3 text-neutral-300">{haz.category}</td>
                    <td className="py-3 text-neutral-400">{haz.location}</td>
                    <td className="py-3 text-center">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                          haz.riskMatrix.level === 'CRITICAL'
                            ? 'bg-red-500/20 text-red-400 border border-red-500/40'
                            : haz.riskMatrix.level === 'HIGH'
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                            : 'bg-emerald-500/20 text-emerald-300'
                        }`}
                      >
                        {haz.riskMatrix.level} ({haz.riskMatrix.score})
                      </span>
                    </td>
                    <td className="py-3 text-neutral-400">{haz.reporter}</td>
                    <td className="py-3 text-right">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold ${
                          haz.status === 'CLOSED'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : haz.status === 'PICA_ISSUED'
                            ? 'bg-red-500/20 text-red-300 border border-red-500/30'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {haz.status === 'PICA_ISSUED' ? 'PICA Diterbitkan' : haz.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {detailHazard && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) setDetailHazard(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="hazard-detail-title" className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl border border-white/15 bg-[#151b26] shadow-2xl">
            <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-white/10 bg-[#151b26]/95 px-5 py-4 backdrop-blur">
              <div><p className="text-[10px] uppercase tracking-widest text-neutral-400">Detail Laporan Hazard</p><h3 id="hazard-detail-title" className="text-sm sm:text-base font-bold text-white">{detailHazard.code}</h3></div>
              <button type="button" onClick={() => setDetailHazard(null)} className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-neutral-200 hover:bg-white/10">Tutup ✕</button>
            </header>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 p-5">
              <div className="space-y-3">
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
                  <div><p className="text-[10px] text-neutral-400">Deskripsi Temuan</p><p className="mt-1 text-sm font-semibold text-white">{detailHazard.title}</p></div>
                  <div className="grid grid-cols-2 gap-3">
                    <div><p className="text-[10px] text-neutral-400">Kategori</p><p className="text-xs text-neutral-200">{detailHazard.category}</p></div>
                    <div><p className="text-[10px] text-neutral-400">Area</p><p className="text-xs text-neutral-200">{detailHazard.location || '-'}</p></div>
                    <div className="col-span-2"><p className="text-[10px] text-neutral-400">Lokasi Spesifik</p><p className="text-xs text-neutral-200">{detailHazard.specificLocation || '-'}</p></div>
                    <div><p className="text-[10px] text-neutral-400">Pelapor</p><p className="text-xs text-neutral-200">{detailHazard.reporter || '-'}</p></div>
                    <div><p className="text-[10px] text-neutral-400">Tanggal Laporan</p><p className="text-xs text-neutral-200">{detailHazard.createdAt ? new Date(detailHazard.createdAt).toLocaleString('id-ID') : '-'}</p></div>
                    <div><p className="text-[10px] text-neutral-400">Status</p><p className="text-xs font-semibold text-red-300">{detailHazard.status === 'PICA_ISSUED' ? 'PICA Diterbitkan' : detailHazard.status}</p></div>
                    <div><p className="text-[10px] text-neutral-400">Risiko 5×5</p><p className="text-xs font-semibold text-amber-300">{detailHazard.riskMatrix.level} ({detailHazard.riskMatrix.score})</p></div>
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-2">
                  <h4 className="text-xs font-semibold text-white">Penilaian Risiko</h4>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-black/25 p-2"><p className="text-[10px] text-neutral-400">Severity</p><p className="text-lg font-bold text-white">{detailHazard.riskMatrix.severity}/5</p></div>
                    <div className="rounded-lg bg-black/25 p-2"><p className="text-[10px] text-neutral-400">Likelihood</p><p className="text-lg font-bold text-white">{detailHazard.riskMatrix.likelihood}/5</p></div>
                    <div className="rounded-lg bg-black/25 p-2"><p className="text-[10px] text-neutral-400">Skor</p><p className="text-lg font-bold text-white">{detailHazard.riskMatrix.score}</p></div>
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-2">
                  <h4 className="text-xs font-semibold text-white">Tindak Lanjut / PICA</h4>
                  <p className="text-xs text-neutral-300">Departemen: {detailHazard.picaDepartment || '-'}</p>
                  <p className="text-xs text-neutral-300">PIC: {detailHazard.picaPicName || '-'}</p>
                  <p className="text-xs text-neutral-300">Tindakan langsung: {detailHazard.actionTaken || '-'}</p>
                  {detailHazard.picaId && <p className="text-xs text-neutral-300">Referensi PICA: {store.picas.find(p => p.id === detailHazard.picaId)?.code || detailHazard.picaId}</p>}
                </div>
              </div>
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-white">Foto Bukti Temuan</h4>
                {detailPhoto ? <button type="button" onClick={() => setPhotoZoomOpen(true)} className="relative block w-full overflow-hidden rounded-xl border border-white/15 bg-black/30 text-left"><img src={detailPhoto} alt={'Foto bukti ' + detailHazard.code} className="max-h-[420px] min-h-48 w-full object-contain" /><span className="absolute bottom-2 right-2 rounded-lg bg-black/75 px-3 py-1.5 text-[10px] text-white">Klik foto untuk perbesar ⤢</span></button> : <div className="flex min-h-48 items-center justify-center rounded-xl border border-dashed border-white/15 bg-black/20 p-5 text-center text-xs text-neutral-400">{detailHazard.photoUrl || detailHazard.localPhotoId ? 'Foto belum tersedia di perangkat ini atau masih menunggu sinkronisasi.' : 'Tidak ada foto bukti yang terhubung pada laporan ini.'}</div>}
              </div>
            </div>
          </section>
        </div>
      )}
      {photoZoomOpen && detailPhoto && <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/95 p-3" onClick={() => setPhotoZoomOpen(false)}><button type="button" className="absolute right-5 top-5 rounded-lg border border-white/20 bg-black/50 px-3 py-2 text-sm text-white" onClick={() => setPhotoZoomOpen(false)}>Tutup ✕</button><img src={detailPhoto} alt="Foto bukti hazard ukuran penuh" className="max-h-[92vh] max-w-[96vw] object-contain" /></div>}

    </div>
  );
};
