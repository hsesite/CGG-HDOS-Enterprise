import React, { useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';

export interface SearchableOption {
  value: string;
  label: string;
  keywords?: string;
}

interface SearchableSelectProps {
  value: string;
  options: SearchableOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  className?: string;
  disabled?: boolean;
  required?: boolean;
  ariaLabel?: string;
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  value, options, onChange, placeholder = 'Pilih data...', searchPlaceholder = 'Ketik untuk mencari...',
  className = '', disabled = false, required = false, ariaLabel = 'Cari pilihan',
}) => {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = options.find(option => option.value === value);
  const normalized = query.trim().toLocaleLowerCase('id-ID');
  const filtered = useMemo(() => options.filter(option =>
    !normalized || `${option.label} ${option.value} ${option.keywords || ''}`.toLocaleLowerCase('id-ID').includes(normalized)
  ).slice(0, 60), [options, normalized]);

  React.useEffect(() => {
    const close = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  return <div ref={rootRef} className={`relative space-y-1.5 ${className}`}>
    <div className="relative">
      <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
      <input type="search" value={open ? query : (selected?.label || '')}
        onFocus={() => { setQuery(''); setOpen(true); }}
        onChange={event => { setQuery(event.target.value); setOpen(true); }}
        onKeyDown={event => {
          if (event.key === 'Escape') { setOpen(false); setQuery(''); }
          if (event.key === 'Enter' && filtered.length === 1) { event.preventDefault(); onChange(filtered[0].value); setQuery(''); setOpen(false); }
        }}
        placeholder={selected?.label || searchPlaceholder} aria-label={ariaLabel} disabled={disabled}
        className="w-full rounded-lg border border-white/15 bg-black/30 py-2 pl-9 pr-9 text-xs text-white placeholder:text-neutral-500 focus:border-sky-400 focus:outline-none disabled:opacity-50" />
      {value && <button type="button" disabled={disabled} onClick={() => { onChange(''); setQuery(''); setOpen(true); }}
        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-neutral-400 hover:text-white" aria-label="Hapus pilihan"><X size={13}/></button>}
    </div>
    {open && <div className="absolute z-[80] mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-white/15 bg-[#17131a] shadow-2xl">
      {filtered.length ? filtered.map(option => <button type="button" key={option.value}
        onClick={() => { onChange(option.value); setQuery(''); setOpen(false); }}
        className={`block w-full px-3 py-2 text-left text-xs hover:bg-sky-500/15 ${option.value === value ? 'bg-sky-500/10 text-sky-200' : 'text-white'}`}>
        <span className="block">{option.label}</span>
        {option.keywords && <span className="mt-0.5 block text-[10px] text-neutral-500">{option.keywords}</span>}
      </button>) : <p className="px-3 py-3 text-xs text-neutral-400">Area atau pilihan tidak ditemukan.</p>}
      <div className="border-t border-white/10 px-3 py-1.5 text-[10px] text-neutral-500">{filtered.length} hasil · ketik kata kunci untuk menyaring</div>
    </div>}
    {required && <input tabIndex={-1} aria-hidden="true" required value={value} onChange={() => {}} className="pointer-events-none absolute h-px w-px opacity-0"/>}
  </div>;
};
