import React, { useState } from 'react'
import { Cloud, Eye, EyeOff, Info } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { i18n } from '../../i18n'
import { LanguageSwitcher } from '../../i18n/components/LanguageSwitcher'
import { useAuth } from '../context/AuthContext'

const APP_COMMON_NS = ['app', 'common'] as const

export const AuthModal: React.FC<{ onSkipDemo?: () => void }> = () => {
	const { t } = useTranslation(APP_COMMON_NS, { i18n })
	const { login, error } = useAuth()
	const [username, setUsername] = useState('')
	const [password, setPassword] = useState('')
	const [showPassword, setShowPassword] = useState(false)
	const [isSubmitting, setIsSubmitting] = useState(false)
	const [localError, setLocalError] = useState<string | null>(null)

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault()
		setLocalError(null)
		setIsSubmitting(true)
		try {
			await login(username, password)
		} catch (err: unknown) {
			setLocalError(err instanceof Error ? err.message : t('common:states.operationUnsuccessful'))
		} finally {
			setIsSubmitting(false)
		}
	}

	return (
		<div className="relative flex w-full max-w-md flex-col justify-center rounded-2xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-8 shadow-sm">
			<div className="mb-2 flex justify-end">
				<LanguageSwitcher variant="compact" />
			</div>
			<div className="mb-6 text-center">
				<div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--fb-accent)] text-white">
					<Cloud className="size-6" />
				</div>
				<h1 className="text-2xl font-bold tracking-tight text-[var(--fb-text)]">
					{t('app:brand.storageTitle')}
				</h1>
				<p className="mt-1 text-sm text-[var(--fb-muted)]">
					{t('app:auth.subtitle')}
				</p>
			</div>

			{(localError || error) && (
				<div
					role="alert"
					className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300"
				>
					{localError || error}
				</div>
			)}

			<form onSubmit={handleSubmit} className="space-y-4">
				<div>
					<label htmlFor="auth-username" className="block text-xs font-semibold text-[var(--fb-text)]">
						{t('app:auth.usernameLabel')}
					</label>
					<input
						id="auth-username"
						type="text"
						autoComplete="username"
						value={username}
						onChange={(e) => setUsername(e.target.value)}
						required
						className="mt-1.5 w-full rounded-xl border border-[var(--fb-border-strong)] bg-[var(--fb-surface)] px-3.5 py-2.5 text-base text-[var(--fb-text)] transition-colors focus:border-[var(--fb-accent)] focus:ring-2 focus:ring-[var(--fb-accent-soft)] focus:outline-none sm:text-sm"
						placeholder={t('app:auth.usernamePlaceholder')}
					/>
				</div>

				<div>
					<label htmlFor="auth-password" className="block text-xs font-semibold text-[var(--fb-text)]">
						{t('app:auth.passwordLabel')}
					</label>
					<div className="relative mt-1.5">
						<input
							id="auth-password"
							type={showPassword ? 'text' : 'password'}
							autoComplete="current-password"
							value={password}
							onChange={(e) => setPassword(e.target.value)}
							required
							minLength={6}
							className="w-full rounded-xl border border-[var(--fb-border-strong)] bg-[var(--fb-surface)] px-3.5 py-2.5 pr-10 text-base text-[var(--fb-text)] transition-colors focus:border-[var(--fb-accent)] focus:ring-2 focus:ring-[var(--fb-accent-soft)] focus:outline-none sm:text-sm"
							placeholder={t('app:auth.passwordPlaceholder')}
						/>
						<button
							type="button"
							onClick={() => setShowPassword(!showPassword)}
							className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--fb-muted)] transition-colors hover:text-[var(--fb-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
							title={showPassword ? t('app:auth.hidePassword') : t('app:auth.showPassword')}
							aria-label={showPassword ? t('app:auth.hidePassword') : t('app:auth.showPassword')}
						>
							{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
						</button>
					</div>
				</div>

				<button
					type="submit"
					disabled={isSubmitting}
					className="w-full rounded-xl bg-[var(--fb-accent)] py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--fb-accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] disabled:opacity-50"
				>
					{isSubmitting ? t('app:auth.submitting') : t('app:auth.submit')}
				</button>
			</form>

			<div className="mt-6 flex items-start gap-2.5 rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface-2)] p-3.5 text-xs text-[var(--fb-muted)]">
				<Info className="mt-0.5 size-4 shrink-0 text-[var(--fb-accent)]" />
				<p>{t('app:auth.registrationDisabled')}</p>
			</div>
		</div>
	)
}