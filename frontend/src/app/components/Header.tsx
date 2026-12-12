import React, { useState } from 'react'
import { Bot, Cloud, Loader2, LogOut, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { i18n } from '../../i18n'
import { LanguageSwitcher } from '../../i18n/components/LanguageSwitcher'
import { useAuth } from '../context/AuthContext'
import { useOptionalAgentChat } from '../context/AgentChatContext'
import { useNotification } from '../context/NotificationContext'

export const Header: React.FC<{
	onOpenDemoSettings?: () => void
	isSidebarOpen?: boolean
	onToggleSidebar?: () => void
}> = ({ isSidebarOpen = true, onToggleSidebar }) => {
	const { t } = useTranslation('app', { i18n })
	const { user, logout } = useAuth()
	const agentChat = useOptionalAgentChat()
	const { confirm, showToast } = useNotification()
	const [isLoggingOut, setIsLoggingOut] = useState(false)

	const handleLogoutClick = async () => {
		if (isLoggingOut) return
		const confirmed = await confirm({
			title: t('header.logoutConfirmTitle'),
			message: user?.username
				? t('header.logoutConfirmMessage', { username: user.username })
				: t('header.logoutConfirmSessionMessage'),
			confirmText: t('header.logoutConfirmButton'),
			cancelText: t('header.logoutStayButton'),
			type: 'danger',
			icon: <LogOut className="size-6" />
		})
		if (!confirmed) return

		setIsLoggingOut(true)
		try {
			await logout()
			showToast({
				type: 'success',
				title: t('header.logoutSuccessTitle'),
				message: t('header.logoutSuccessMessage')
			})
		} catch (err: unknown) {
			showToast({
				type: 'error',
				title: t('header.logoutFailedTitle'),
				message: err instanceof Error && err.message ? err.message : t('header.logoutFailedFallback')
			})
		} finally {
			setIsLoggingOut(false)
		}
	}

	return (
		<header className="flex h-14 items-center justify-between border-b border-[var(--fb-border)] bg-[var(--fb-surface)] px-4 sm:px-6">
			<div className="flex items-center gap-3">
				{onToggleSidebar && (
					<button
						type="button"
						onClick={onToggleSidebar}
						aria-label={isSidebarOpen ? t('header.closeSidebar') : t('header.openSidebar')}
						aria-expanded={isSidebarOpen}
						title={isSidebarOpen ? t('header.closeSidebar') : t('header.openSidebar')}
						className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--fb-border)] bg-[var(--fb-surface)] text-[var(--fb-muted)] transition-colors hover:bg-[var(--fb-surface-2)] hover:text-[var(--fb-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
					>
						{isSidebarOpen ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />}
					</button>
				)}
				<div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--fb-accent)] text-white">
					<Cloud className="size-5" />
				</div>
				<h1 className="text-base font-bold tracking-tight text-[var(--fb-text)]">
					{t('brand.name')}
				</h1>
			</div>

			<div className="flex items-center gap-2 sm:gap-3">
				<LanguageSwitcher />
				{agentChat && (
					<button
						type="button"
						onClick={agentChat.toggleDrawer}
						aria-pressed={agentChat.isDrawerOpen}
						title={t('header.aiAssistantTitle')}
						className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] ${
							agentChat.isDrawerOpen
								? 'border-[var(--fb-accent)] bg-[var(--fb-accent)] text-white hover:bg-[var(--fb-accent-hover)]'
								: 'border-[var(--fb-border)] bg-[var(--fb-surface)] text-[var(--fb-text)] hover:border-[var(--fb-accent)] hover:bg-[var(--fb-accent-soft)] hover:text-[var(--fb-accent)]'
						}`}
					>
						{agentChat.isSending ? (
							<Loader2 className="size-4 animate-spin" />
						) : (
							<Bot className="size-4" />
						)}
						<span>{t('header.aiAssistant')}</span>
						<kbd
							className={`hidden rounded px-1.5 py-0.5 font-mono text-[10px] md:inline-block ${
								agentChat.isDrawerOpen
									? 'bg-white/20 text-white'
									: 'bg-[var(--fb-surface-2)] text-[var(--fb-muted)] ring-1 ring-[var(--fb-border)]'
							}`}
						>
							Ctrl+K
						</kbd>
					</button>
				)}

				{user && (
					<div className="flex items-center gap-2.5 sm:gap-3">
						<div className="hidden text-right sm:block">
							<div className="text-sm font-semibold leading-tight text-[var(--fb-text)]">
								{user.username}
							</div>
							<div className="text-xs text-[var(--fb-muted)]">
								{user.email}
							</div>
						</div>
						<div
							aria-hidden="true"
							className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--fb-accent-soft)] text-xs font-semibold text-[var(--fb-accent)]"
						>
							{user.username.charAt(0).toUpperCase()}
						</div>
						<button
							type="button"
							onClick={() => void handleLogoutClick()}
							disabled={isLoggingOut}
							title={t('header.logout')}
							className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--fb-border)] bg-[var(--fb-surface)] px-3 text-xs font-semibold text-[var(--fb-muted)] transition-colors hover:bg-[var(--fb-surface-2)] hover:text-[var(--fb-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] disabled:cursor-not-allowed disabled:opacity-60"
						>
							{isLoggingOut ? <Loader2 className="size-3.5 animate-spin" /> : <LogOut className="size-3.5" />}
							<span>{isLoggingOut ? t('header.loggingOut') : t('header.logout')}</span>
						</button>
					</div>
				)}
			</div>
		</header>
	)
}
