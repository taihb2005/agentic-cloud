import React, { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Globe } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
	detectRegionLocale,
	getActiveLocale,
	getStoredLocalePreference,
	i18n,
	setAppLocalePreference,
	type LocalePreference
} from '../index'
import { useOptionalLocale } from '../LocaleContext'

export const LanguageSwitcher: React.FC<{
	variant?: 'default' | 'compact'
	className?: string
}> = ({ variant = 'default', className = '' }) => {
	const { t } = useTranslation('common', { i18n })
	const optionalLocale = useOptionalLocale()
	const [fallbackPref, setFallbackPref] = useState<LocalePreference>(() => getStoredLocalePreference())
	const preference = optionalLocale?.preference ?? fallbackPref
	const locale = optionalLocale?.locale ?? getActiveLocale(i18n)
	const detectedLocale = optionalLocale?.detectedLocale ?? detectRegionLocale()
	const setPreference =
		optionalLocale?.setPreference ??
		((next: LocalePreference) => {
			setFallbackPref(next)
			void setAppLocalePreference(next, i18n)
		})
	const [open, setOpen] = useState(false)
	const containerRef = useRef<HTMLDivElement>(null)

	useEffect(() => {
		if (!open) return
		const handlePointerDown = (event: MouseEvent) => {
			if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
				setOpen(false)
			}
		}
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				setOpen(false)
			}
		}
		document.addEventListener('mousedown', handlePointerDown)
		window.addEventListener('keydown', handleKeyDown)
		return () => {
			document.removeEventListener('mousedown', handlePointerDown)
			window.removeEventListener('keydown', handleKeyDown)
		}
	}, [open])

	const detectedLabel = detectedLocale === 'vi' ? t('language.vi') : t('language.en')
	const options: Array<{ value: LocalePreference; label: string; description?: string }> = [
		{
			value: 'auto',
			label: t('language.autoWithDetected', { language: detectedLabel }),
			description: t('language.autoDescription')
		},
		{ value: 'vi', label: t('language.vi') },
		{ value: 'en', label: t('language.en') }
	]

	const buttonSize = variant === 'compact' ? 'h-8 px-2.5 text-xs' : 'h-9 px-2.5 text-xs'

	return (
		<div ref={containerRef} className={`relative inline-block ${className}`}>
			<button
				type="button"
				onClick={() => setOpen((prev) => !prev)}
				aria-haspopup="menu"
				aria-expanded={open}
				aria-label={t('language.ariaLabel')}
				title={t('language.ariaLabel')}
				className={`inline-flex ${buttonSize} items-center gap-1.5 rounded-lg border border-[var(--fb-border)] bg-[var(--fb-surface)] font-semibold text-[var(--fb-text)] transition-colors hover:bg-[var(--fb-surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]`}
			>
				<Globe className="size-3.5 shrink-0 text-[var(--fb-muted)]" aria-hidden="true" />
				<span>{t(`language.short.${locale}`)}</span>
				{preference === 'auto' && (
					<span className="hidden rounded bg-[var(--fb-accent-soft)] px-1 py-0.2 text-[10px] font-semibold text-[var(--fb-accent)] sm:inline">
						{t('language.auto')}
					</span>
				)}
				<ChevronDown
					className={`size-3 text-[var(--fb-muted)] transition-transform ${open ? 'rotate-180' : ''}`}
					aria-hidden="true"
				/>
			</button>

			{open && (
				<div
					role="menu"
					aria-label={t('language.ariaLabel')}
					className="absolute right-0 z-50 mt-1.5 w-60 rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-1.5 shadow-xl"
				>
					{options.map((option) => {
						const selected = preference === option.value
						return (
							<button
								key={option.value}
								type="button"
								role="menuitemradio"
								aria-checked={selected}
								onClick={() => {
									setPreference(option.value)
									setOpen(false)
								}}
								className={`flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
									selected
										? 'bg-[var(--fb-accent-soft)] font-semibold text-[var(--fb-accent)]'
										: 'text-[var(--fb-text)] hover:bg-[var(--fb-surface-2)]'
								}`}
							>
								<div className="min-w-0">
									<div className="truncate">{option.label}</div>
									{option.description && (
										<div className="mt-0.5 text-[10px] font-normal text-[var(--fb-muted)]">{option.description}</div>
									)}
								</div>
								{selected && <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />}
							</button>
						)
					})}
				</div>
			)}
		</div>
	)
}
