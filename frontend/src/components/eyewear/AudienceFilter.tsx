import {
  AUDIENCE_FILTER_OPTIONS,
  type AudienceFilterValue,
} from '@/lib/audience';
import type { AudienceGender } from '@/types/eyewear';

interface AudienceFilterProps {
  value: AudienceFilterValue;
  onChange: (value: AudienceFilterValue) => void;
  layout?: 'cards' | 'pills';
  imageSources?: Partial<Record<AudienceGender, string>>;
}

function getAudienceThumbnailSource(
  value: AudienceFilterValue,
  fallback: string,
  imageSources?: Partial<Record<AudienceGender, string>>,
): string {
  return value ? imageSources?.[value] ?? fallback : fallback;
}

export function AudienceFilter({
  value,
  onChange,
  layout = 'pills',
  imageSources,
}: AudienceFilterProps) {
  if (layout === 'cards') {
    return (
      <div className="mt-5" role="group" aria-label="Filter frames by audience">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-charcoal-500">Audience</span>
          <button
            aria-pressed={!value}
            className={`rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${
              !value
                ? 'border-charcoal-900 bg-charcoal-900 text-white'
                : 'border-ivory-300 bg-white text-charcoal-800 hover:border-bronze-500 hover:text-bronze-800'
            }`}
            onClick={() => onChange('')}
            type="button"
          >
            All
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
          {AUDIENCE_FILTER_OPTIONS.filter((option) => option.value).map((option) => (
            <button
              aria-pressed={value === option.value}
              className={`group relative min-w-0 overflow-hidden rounded-2xl border bg-[#F5EEE5] text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${
                imageSources ? 'aspect-[3/4]' : 'aspect-[3/4] sm:aspect-[4/3]'
              } ${
                value === option.value ? 'border-[#80643A] ring-2 ring-[#80643A] ring-offset-2' : 'border-[#E6E0D7]'
              }`}
              key={option.value}
              onClick={() => onChange(option.value)}
              type="button"
            >
              <span
                aria-hidden="true"
                className="absolute inset-0 z-0 flex items-center justify-center bg-[#E8D9C8] text-5xl font-semibold text-[#76543D]/40"
              >
                {option.label.charAt(0)}
              </span>
              <img
                alt={`${option.label} eyewear`}
                className={`absolute inset-0 z-10 h-full w-full object-cover transition-transform duration-300 ${
                  imageSources
                    ? 'object-[50%_22%]'
                    : 'origin-top scale-[1.12] object-top group-hover:scale-[1.16]'
                }`}
                onError={(event) => {
                  event.currentTarget.hidden = true;
                }}
                src={getAudienceThumbnailSource(option.value, option.thumbnailSrc, imageSources)}
              />
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 z-20 h-2/5 bg-gradient-to-t from-black/50 via-black/10 to-transparent"
              />
              <span className="absolute inset-x-1 bottom-2 z-30 text-center text-sm font-bold text-white drop-shadow sm:bottom-3 sm:text-base">
                {option.label}
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mt-5 flex flex-wrap items-center gap-2" role="group" aria-label="Filter frames by audience">
      <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-charcoal-500">Audience</span>
      {AUDIENCE_FILTER_OPTIONS.map((option) => (
        <button
          key={option.value || option.label}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`${option.value ? 'inline-flex items-center gap-2' : ''} rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${
            value === option.value
              ? 'border-charcoal-900 bg-charcoal-900 text-white'
              : 'border-ivory-300 bg-white text-charcoal-800 hover:border-bronze-500 hover:text-bronze-800'
          }`}
        >
          {option.value ? (
            <span aria-hidden="true" className="relative h-5 w-5 shrink-0 overflow-hidden rounded-full bg-[#E8D9C8] sm:h-6 sm:w-6">
              <span className="absolute inset-0 z-0 flex items-center justify-center text-[10px] font-bold text-[#76543D]">
                {option.label.charAt(0)}
              </span>
              <img
                alt=""
                className="absolute inset-0 z-10 h-5 w-5 rounded-full object-cover sm:h-6 sm:w-6"
                onError={(event) => {
                  event.currentTarget.hidden = true;
                }}
                src={getAudienceThumbnailSource(option.value, option.thumbnailSrc, imageSources)}
              />
            </span>
          ) : null}
          {option.label}
        </button>
      ))}
    </div>
  );
}
