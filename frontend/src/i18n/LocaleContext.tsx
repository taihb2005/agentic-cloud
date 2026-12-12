import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { I18nextProvider } from 'react-i18next'
import {
	LOCALE_STORAGE_KEY,
	detectRegionLocale,
	getStoredLocalePreference,
	i18n,
	isSupportedLocale,
	resolveLocalePreference,
	setStoredLocaleOverride,
	syncDocumentLocale,
	type LocalePreference,
	type SupportedLocale
} from './index'

export type LocaleContextType = {
	preference: LocalePreference
	locale: SupportedLocale
	detectedLocale: SupportedLocale
	setPreference: (preference: LocalePreference) => void
}

const LocaleContext = createContext<LocaleContextType | undefined>(undefined)

export const LocaleProvider: React.FC<{
	children: React.ReactNode
	initialPreference?: LocalePreference
}> = ({ children, initialPreference }) => {
	const [preference, setPreferenceState] = useState<LocalePreference>(
		() => initialPreference ?? getStoredLocalePreference()
	)
	const [detectedLocale, setDetectedLocale] = useState<SupportedLocale>(() => detectRegionLocale())
	const locale = useMemo<SupportedLocale>(
		() => (preference === 'auto' ? detectedLocale : preference),
		[preference, detectedLocale]
	)

	useEffect(() => {
		if (initialPreference !== undefined) {
			setStoredLocaleOverride(initialPreference === 'auto' ? null : initialPreference)
		}
	}, [initialPreference])

	useEffect(() => {
		if (i18n.language !== locale) {
			void i18n.changeLanguage(locale)
		}
		syncDocumentLocale(locale, i18n)
	}, [locale])

	useEffect(() => {
		const handleLanguageChanged = (lng: string) => {
			if (isSupportedLocale(lng)) {
				syncDocumentLocale(lng, i18n)
			}
		}
		i18n.on('languageChanged', handleLanguageChanged)
		return () => {
			i18n.off('languageChanged', handleLanguageChanged)
		}
	}, [])

	useEffect(() => {
		if (typeof window === 'undefined') return
		const handleStorage = (event: StorageEvent) => {
			if (event.key !== LOCALE_STORAGE_KEY && event.key !== null) return
			setDetectedLocale(detectRegionLocale())
			const nextPref: LocalePreference = isSupportedLocale(event.newValue) ? event.newValue : 'auto'
			setPreferenceState(nextPref)
		}
		window.addEventListener('storage', handleStorage)
		return () => window.removeEventListener('storage', handleStorage)
	}, [])

	const setPreference = useCallback((next: LocalePreference) => {
		const nextDetected = detectRegionLocale()
		setDetectedLocale(nextDetected)
		setStoredLocaleOverride(next === 'auto' ? null : next)
		setPreferenceState(next)
		const resolved = resolveLocalePreference(next)
		if (i18n.language !== resolved) {
			void i18n.changeLanguage(resolved)
		}
		syncDocumentLocale(resolved, i18n)
	}, [])

	const value = useMemo<LocaleContextType>(
		() => ({
			preference,
			locale,
			detectedLocale,
			setPreference
		}),
		[preference, locale, detectedLocale, setPreference]
	)

	return (
		<I18nextProvider i18n={i18n}>
			<LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
		</I18nextProvider>
	)
}

export function useLocale(): LocaleContextType {
	const context = useContext(LocaleContext)
	if (!context) {
		throw new Error('useLocale must be used within a LocaleProvider')
	}
	return context
}

export function useOptionalLocale(): LocaleContextType | undefined {
	return useContext(LocaleContext)
}
