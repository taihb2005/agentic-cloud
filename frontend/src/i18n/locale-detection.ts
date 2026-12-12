export type SupportedLocale = 'vi' | 'en'
export type LocalePreference = 'auto' | SupportedLocale

export const SUPPORTED_LOCALES = ['vi', 'en'] as const
export const LOCALE_STORAGE_KEY = 'agentic_cloud_locale'

const VIETNAM_TIMEZONES = new Set(['asia/ho_chi_minh', 'asia/saigon', 'asia/hanoi'])

export function isSupportedLocale(value: unknown): value is SupportedLocale {
	return value === 'vi' || value === 'en'
}

export function getClientTimeZone(): string | undefined {
	try {
		const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
		return tz && typeof tz === 'string' && tz.trim() ? tz.trim() : undefined
	} catch {
		return undefined
	}
}

export function detectRegionLocale(
	timeZone: string | undefined = getClientTimeZone(),
	languages?: readonly string[]
): SupportedLocale {
	if (timeZone && timeZone.trim()) {
		return VIETNAM_TIMEZONES.has(timeZone.trim().toLowerCase()) ? 'vi' : 'en'
	}

	const candidateLanguages =
		languages ??
		(typeof navigator !== 'undefined'
			? navigator.languages?.length
				? navigator.languages
				: navigator.language
					? [navigator.language]
					: []
			: [])

	for (const rawTag of candidateLanguages) {
		const tag = rawTag?.trim()
		if (!tag) continue
		const normalized = tag.toLowerCase()
		if (
			normalized === 'vi' ||
			normalized.startsWith('vi-') ||
			normalized.startsWith('vi_') ||
			normalized.endsWith('-vn') ||
			normalized.endsWith('_vn')
		) {
			return 'vi'
		}
		return 'en'
	}

	return 'vi'
}

export function getStoredLocaleOverride(): SupportedLocale | null {
	if (typeof localStorage === 'undefined') {
		return null
	}
	const stored = localStorage.getItem(LOCALE_STORAGE_KEY)
	return isSupportedLocale(stored) ? stored : null
}

export function setStoredLocaleOverride(locale: SupportedLocale | null): void {
	if (typeof localStorage === 'undefined') {
		return
	}
	if (isSupportedLocale(locale)) {
		localStorage.setItem(LOCALE_STORAGE_KEY, locale)
	} else {
		localStorage.removeItem(LOCALE_STORAGE_KEY)
	}
}

export function getStoredLocalePreference(): LocalePreference {
	return getStoredLocaleOverride() ?? 'auto'
}

export function resolveLocalePreference(preference: LocalePreference = getStoredLocalePreference()): SupportedLocale {
	return preference === 'auto' ? detectRegionLocale() : preference
}
