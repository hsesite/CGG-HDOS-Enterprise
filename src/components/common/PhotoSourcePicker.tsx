import React, { useEffect, useRef, useState } from 'react';
import { Camera, Images } from 'lucide-react';

interface PhotoSourcePickerProps {
  onFilesSelected?: (files: File[]) => void;
  onFileSelected?: (file: File | null) => void;
  disabled?: boolean;
  accept?: string;
  cameraLabel?: string;
  galleryLabel?: string;
  compact?: boolean;
}

export const PhotoSourcePicker: React.FC<PhotoSourcePickerProps> = ({
  onFilesSelected, onFileSelected, disabled = false,
  accept = 'image/jpeg,image/png,image/webp',
  cameraLabel = 'Ambil Foto', galleryLabel = 'Pilih dari Galeri', compact = false,
}) => {
  const cameraInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    if (files.length) {
      if (onFilesSelected) onFilesSelected(files);
      else onFileSelected?.(files[0] || null);
    }
    event.target.value = '';
  };
  const buttonClass = compact
    ? 'inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-[11px] font-semibold text-neutral-100 disabled:opacity-40'
    : 'inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-xs font-semibold text-neutral-100 disabled:opacity-40';
  return <div className="flex w-full flex-wrap gap-2">
    <input ref={cameraInput} type="file" accept={accept} capture="environment" onChange={handleChange} className="hidden" tabIndex={-1} aria-hidden="true" />
    <input ref={galleryInput} type="file" accept={accept} multiple onChange={handleChange} className="hidden" tabIndex={-1} aria-hidden="true" />
    <button type="button" disabled={disabled} onClick={() => cameraInput.current?.click()} className={buttonClass}><Camera className="h-4 w-4 text-emerald-300" />{cameraLabel}</button>
    <button type="button" disabled={disabled} onClick={() => galleryInput.current?.click()} className={buttonClass}><Images className="h-4 w-4 text-sky-300" />{galleryLabel}</button>
  </div>;
};


interface PhotoPreviewGridProps {
  files: File[];
  onRemove: (index: number) => void;
  disabled?: boolean;
  accent?: 'red' | 'blue';
}

export const PhotoPreviewGrid: React.FC<PhotoPreviewGridProps> = ({ files, onRemove, disabled = false, accent = 'blue' }) => {
  const [previews, setPreviews] = useState<string[]>([]);
  useEffect(() => {
    const urls = files.map(file => URL.createObjectURL(file));
    setPreviews(urls);
    return () => urls.forEach(url => URL.revokeObjectURL(url));
  }, [files]);
  if (!files.length) return null;
  const border = accent === 'red' ? 'border-rose-400/40' : 'border-sky-400/40';
  return <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-3" aria-label="Pratinjau foto yang akan diunggah">
    {files.map((file, index) => (
      <div key={`${file.name}-${file.lastModified}-${index}`} className={`overflow-hidden rounded-xl border ${border} bg-black/30`}>
        <div className="relative aspect-[4/3] bg-black/40">
          {previews[index] && <img src={previews[index]} alt={`Pratinjau foto ${index + 1}: ${file.name}`} className="h-full w-full object-cover" loading="lazy" decoding="async" />}
          <span className="absolute left-2 top-2 rounded-md bg-black/75 px-2 py-1 text-[10px] font-semibold text-white">{index + 1}</span>
          <button type="button" disabled={disabled} onClick={() => onRemove(index)} aria-label={`Hapus foto ${file.name}`} className="absolute right-2 top-2 rounded-md bg-red-600 px-2 py-1 text-[10px] font-bold text-white disabled:opacity-40">Hapus</button>
        </div>
        <div className="p-2">
          <p className="truncate text-[10px] font-medium text-neutral-200" title={file.name}>{file.name}</p>
          <p className="text-[10px] text-neutral-500">{(file.size / 1024 / 1024).toFixed(2)} MB</p>
        </div>
      </div>
    ))}
  </div>;
};
