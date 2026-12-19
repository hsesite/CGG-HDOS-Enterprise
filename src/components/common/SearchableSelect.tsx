import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';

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
  value, options, onChange, placeholder = 'Pilih data...', searchPlaceholder = 'Cari nama atau kode...',
  className = '', disabled = false, required = false, ariaLabel = 'Cari pilihan',
}) => {
  const [query, setQuery] = useState('');
  const normalized = query.trim().toLocaleLowerCase('id-ID');
  const filtered = useMemo(() => options.filter((option) =>
    !normalized || `${option.label} ${option.value} ${option.keywords || ''}`.toLocaleLowerCase('id-ID').includes(normalized)
  ), [options, normalized]);
  return <div className="space-y-1.5">
    <div className="relative">
      <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
      <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
        placeholder={searchPlaceholder} aria-label={ariaLabel} disabled={disabled}
        className="w-full rounded-lg border border-white/15 bg-black/30 py-2 pl-9 pr-3 text-xs text-white placeholder:text-neutral-500 focus:border-sky-400 focus:outline-none disabled:opacity-50" />
    </div>
    <select required={required} disabled={disabled} value={value} onChange={(event) => onChange(event.target.value)}
      className={`w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-white focus:outline-none focus:border-sky-400 ${className}`}>
      <option value="">{placeholder}</option>
      {filtered.map((option) => <option key={option.value} value={option.value} className="bg-neutral-900">{option.label}</option>)}
    </select>
    {normalized && <p className="text-[10px] text-neutral-400">{filtered.length} hasil ditemukan dari {options.length} pilihan.</p>}
  </div>;
};
