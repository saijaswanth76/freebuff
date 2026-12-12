import { Search, X } from 'lucide-react';

/** Search box plus a row of select filters used on every admin list page. */
export default function SearchFilter({
  search,
  onSearchChange,
  placeholder = 'Search…',
  filters = [],
  onClear = null,
  hasActiveFilters = false,
  children = null,
}) {
  return (
    <div className="card p-4 md:p-5 space-y-3">
      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          className="input pl-9"
          placeholder={placeholder}
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          aria-label={placeholder}
        />
      </div>

      {filters.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {filters.map((filter) => (
            <select
              key={filter.label}
              className="select"
              value={filter.value}
              onChange={(e) => filter.onChange(e.target.value)}
              aria-label={filter.label}
            >
              {filter.options.map(([value, label]) => (
                <option key={value || 'all'} value={value}>
                  {label}
                </option>
              ))}
            </select>
          ))}
        </div>
      ) : null}

      {children}

      {onClear && hasActiveFilters ? (
        <button type="button" className="btn btn-sm btn-outline" onClick={onClear}>
          <X size={14} /> Clear filters
        </button>
      ) : null}
    </div>
  );
}
