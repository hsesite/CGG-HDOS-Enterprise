import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  const [menuRect, setMenuRect] = useState<{top:number;left:number;width:number;maxHeight:number} | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const selected = options.find(option => option.value === value);
  const normalized = query.trim().toLocaleLowerCase('id-ID');
  const filtered = useMemo(() => options.filter(option =>
    !normalized || `${option.label} ${option.value} ${option.keywords || ''}`.toLocaleLowerCase('id-ID').includes(normalized)
  ).slice(0, 60), [options, normalized]);

  const updateMenuPosition = React.useCallback(() => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return;
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const showAbove = spaceBelow < 190 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(256, (showAbove ? spaceAbove : spaceBelow)));
    setMenuRect({ top: showAbove ? Math.max(8, rect.top - maxHeight - 6) : rect.bottom + 6, left: rect.left, width: rect.width, maxHeight });
  }, []);

  React.useEffect(() => {
    if (!open) return;
    updateMenuPosition();
    const close = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    window.addEventListener('resize', updateMenuPosition);
    window.addEventListener('scroll', updateMenuPosition, true);
    document.addEventListener('mousedown', close);
    return () => {
      window.removeEventListener('resize', updateMenuPosition);
      window.removeEventListener('scroll', updateMenuPosition, true);
      document.removeEventListener('mousedown', close);
    };
  }, [open, updateMenuPosition]);

  return <div ref={rootRef} className={`relative min-w-0 ${className}`}>
    <div className="relative">
      <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-rose-200/70" />
      <input type="search" value={open ? query : (selected?.label || '')}
        onFocus={() => { setQuery(''); setOpen(true); }}
        onChange={event => { setQuery(event.target.value); setOpen(true); }}
        onKeyDown={event => {
          if (event.key === 'Escape') { setOpen(false); setQuery(''); }
          if (event.key === 'Enter' && filtered.length === 1) { event.preventDefault(); onChange(filtered[0].value); setQuery(''); setOpen(false); }
        }}
        placeholder={selected?.label || placeholder || searchPlaceholder} aria-label={ariaLabel} disabled={disabled}
        className="w-full rounded-lg border border-rose-200/20 bg-[#29151f]/85 py-2 pl-9 pr-9 text-xs text-rose-50 placeholder:text-rose-100/45 shadow-inner focus:border-rose-300/60 focus:bg-[#351b29] focus:outline-none disabled:opacity-50" />
      {value && <button type="button" disabled={disabled} onClick={() => { onChange(''); setQuery(''); setOpen(true); }}
        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-rose-100/55 hover:text-white" aria-label="Hapus pilihan"><X size={13}/></button>}
    </div>
    {open && menuRect && typeof document !== 'undefined' && createPortal(
      <div ref={menuRef} role="listbox" style={{ position:'fixed', top:menuRect.top, left:menuRect.left, width:menuRect.width, maxHeight:menuRect.maxHeight, zIndex:2147483000 }}
        className="overflow-y-auto rounded-xl border border-rose-200/25 bg-[#24131d] text-rose-50 shadow-[0_18px_55px_rgba(0,0,0,0.75)] ring-1 ring-black/40 backdrop-blur-xl">
        {filtered.length ? filtered.map(option => <button type="button" role="option" aria-selected={option.value === value} key={option.value}
          onClick={() => { onChange(option.value); setQuery(''); setOpen(false); }}
          className={`block w-full border-b border-white/5 px-3 py-2.5 text-left text-xs transition-colors hover:bg-rose-400/15 ${option.value === value ? 'bg-rose-400/15 text-rose-100' : 'text-white/90'}`}>
          <span className="block font-medium">{option.label}</span>
          {option.keywords && <span className="mt-0.5 block text-[10px] text-rose-100/50">{option.keywords}</span>}
        </button>) : <p className="px-3 py-3 text-xs text-rose-100/60">Area atau pilihan tidak ditemukan.</p>}
        <div className="sticky bottom-0 border-t border-rose-200/10 bg-[#24131d] px-3 py-1.5 text-[10px] text-rose-100/45">{filtered.length} hasil · ketik kata kunci untuk menyaring</div>
      </div>,
      document.body
    )}
    {required && <input tabIndex={-1} aria-hidden="true" required value={value} onChange={() => {}} className="pointer-events-none absolute h-px w-px opacity-0"/>}
  </div>;
};
