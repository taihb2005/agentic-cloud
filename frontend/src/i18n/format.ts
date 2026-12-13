import type { TFunction } from 'i18next'
import { getActiveLocale, type SupportedLocale } from './index'

export function getIntlLocale(locale: string | undefined = getActiveLocale()): string {
	return locale === 'vi' ? 'vi-VN' : 'en-US'
}

export function formatDateTime(iso?: string | null, locale?: SupportedLocale): string {
	if (!iso) return ''
	const date = new Date(iso)
	if (Number.isNaN(date.getTime())) return ''
	try {
		return date.toLocaleString(getIntlLocale(locale))
	} catch {
		return ''
	}
}

export function formatTime(iso?: string | null, locale?: SupportedLocale): string {
	if (!iso) return ''
	const date = new Date(iso)
	if (Number.isNaN(date.getTime())) return ''
	try {
		return date.toLocaleTimeString(getIntlLocale(locale), { hour: '2-digit', minute: '2-digit' })
	} catch {
		return ''
	}
}

export function formatConversationDate(iso?: string | null, locale?: SupportedLocale): string {
	if (!iso) return ''
	const date = new Date(iso)
	if (Number.isNaN(date.getTime())) return ''
	try {
		return date.toLocaleDateString(getIntlLocale(locale), {
			day: '2-digit',
			month: '2-digit',
			hour: '2-digit',
			minute: '2-digit'
		})
	} catch {
		return ''
	}
}

export function formatRelativeModified(value: string, locale: SupportedLocale, t: TFunction<'fileBrowser'>): string {
	const date = new Date(value)
	if (Number.isNaN(date.getTime())) return '—'
	const now = new Date()
	const startOfDay = (target: Date) => new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime()
	const dayDelta = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000)
	const intlLocale = getIntlLocale(locale)
	if (dayDelta === 0) {
		return t('date.todayAt', { time: date.toLocaleTimeString(intlLocale, { hour: 'numeric', minute: '2-digit' }) })
	}
	if (dayDelta === 1) {
		return t('date.yesterday')
	}
	return date.toLocaleDateString(
		intlLocale,
		date.getFullYear() === now.getFullYear()
			? { month: 'numeric', day: 'numeric' }
			: { year: 'numeric', month: 'numeric', day: 'numeric' }
	)
}

export function formatShortDate(value: string | undefined, locale?: SupportedLocale): string | null {
	if (!value) return null
	const date = new Date(value)
	return Number.isNaN(date.getTime())
		? null
		: date.toLocaleDateString(getIntlLocale(locale), { month: 'numeric', day: 'numeric' })
}
