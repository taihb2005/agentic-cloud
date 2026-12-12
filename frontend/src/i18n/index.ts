import i18next, { type i18n as I18nInstance } from 'i18next'
import { initReactI18next } from 'react-i18next'
import {
	LOCALE_STORAGE_KEY,
	SUPPORTED_LOCALES,
	detectRegionLocale,
	getStoredLocaleOverride,
	getStoredLocalePreference,
	isSupportedLocale,
	resolveLocalePreference,
	setStoredLocaleOverride,
	type LocalePreference,
	type SupportedLocale
} from './locale-detection'

import viAdapters from './locales/vi/adapters.json'
import viAgent from './locales/vi/agent.json'
import viApp from './locales/vi/app.json'
import viCommon from './locales/vi/common.json'
import viDemo from './locales/vi/demo.json'
import viFileBrowser from './locales/vi/fileBrowser.json'
import viPlugins from './locales/vi/plugins.json'
import viTransfers from './locales/vi/transfers.json'

import enAdapters from './locales/en/adapters.json'
import enAgent from './locales/en/agent.json'
import enApp from './locales/en/app.json'
import enCommon from './locales/en/common.json'
import enDemo from './locales/en/demo.json'
import enFileBrowser from './locales/en/fileBrowser.json'
import enPlugins from './locales/en/plugins.json'
import enTransfers from './locales/en/transfers.json'

export {
	LOCALE_STORAGE_KEY,
	SUPPORTED_LOCALES,
	detectRegionLocale,
	getStoredLocaleOverride,
	getStoredLocalePreference,
	isSupportedLocale,
	resolveLocalePreference,
	setStoredLocaleOverride,
	type LocalePreference,
	type SupportedLocale
}

export const DEFAULT_NS = 'common' as const
export const I18N_NAMESPACES = [
	'common',
	'app',
	'agent',
	'fileBrowser',
	'transfers',
	'plugins',
	'adapters',
	'demo'
] as const

export const i18nResources = {
	vi: {
		common: viCommon,
		app: viApp,
		agent: viAgent,
		fileBrowser: viFileBrowser,
		transfers: viTransfers,
		plugins: viPlugins,
		adapters: viAdapters,
		demo: viDemo
	},
	en: {
		common: enCommon,
		app: enApp,
		agent: enAgent,
		fileBrowser: enFileBrowser,
		transfers: enTransfers,
		plugins: enPlugins,
		adapters: enAdapters,
		demo: enDemo
	}
} as const

export function createAppI18n(initialLanguage: SupportedLocale = resolveLocalePreference()): I18nInstance {
	const instance = i18next.createInstance()
	void instance.use(initReactI18next).init({
		resources: i18nResources,
		lng: initialLanguage,
		fallbackLng: 'en',
		supportedLngs: [...SUPPORTED_LOCALES],
		defaultNS: DEFAULT_NS,
		ns: [...I18N_NAMESPACES],
		interpolation: {
			escapeValue: false
		},
		initAsync: false
	})
	return instance
}

export const i18n: I18nInstance = createAppI18n()

export function getActiveLocale(instance: I18nInstance = i18n): SupportedLocale {
	const lang = instance.resolvedLanguage ?? instance.language
	return isSupportedLocale(lang) ? lang : resolveLocalePreference()
}

export function syncDocumentLocale(locale: SupportedLocale, instance: I18nInstance = i18n): void {
	if (typeof document === 'undefined') {
		return
	}
	document.documentElement.lang = locale
	const title = instance.getFixedT(locale, 'app')('meta.title')
	if (title) {
		document.title = title
	}
}

export async function setAppLocalePreference(
	preference: LocalePreference,
	instance: I18nInstance = i18n
): Promise<SupportedLocale> {
	setStoredLocaleOverride(preference === 'auto' ? null : preference)
	const resolved = resolveLocalePreference(preference)
	if (instance.language !== resolved) {
		await instance.changeLanguage(resolved)
	}
	syncDocumentLocale(resolved, instance)
	return resolved
}
