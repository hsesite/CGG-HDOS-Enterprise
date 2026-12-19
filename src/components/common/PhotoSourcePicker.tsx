import React, { useRef } from 'react';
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
