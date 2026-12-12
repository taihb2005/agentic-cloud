import React from 'react'
import { ChevronLeft, Folder, RefreshCw, Star, Trash2, Users, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { i18n } from '../../i18n'
import { useAuth } from '../context/AuthContext'

function formatBytes(bytes?: number | null): string {
	if (!bytes || bytes <= 0) return '0 B'
	const units = ['B', 'KB', 'MB', 'GB', 'TB']
	const i = Math.floor(Math.log(bytes) / Math.log(1024))
	return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`
}

export type SidebarTab = 'files' | 'shared' | 'starred' | 'trash'

export const Sidebar: React.FC<{
	currentTab: SidebarTab
	onSelectTab: (tab: SidebarTab) => void
	isOpen?: boolean
	onClose?: () => void
	onToggle?: () => void
}> = ({ currentTab, onSelectTab, isOpen = true, onClose, onToggle }) => {
	const { t } = useTranslation('app', { i18n })
	const { user, quota, refreshQuota } = useAuth()

	const currentQuotaBytes = quota?.current_quota ?? user?.storage?.storage_current_quota_bytes ?? 0
	const maxQuotaBytes = quota?.max_quota ?? user?.storage?.storage_max_quota_bytes ?? 16106127360 // default 15GB
	const percentage = maxQuotaBytes > 0 ? Math.min(100, Math.round((currentQuotaBytes / maxQuotaBytes) * 100)) : 0

	let barColor = 'bg-[var(--fb-accent)]'
	if (percentage > 90) barColor = 'bg-rose-500'
	else if (percentage > 70) barColor = 'bg-amber-500'

	return (
		<>
			<div
				aria-hidden="true"
				onClick={onClose}
				className={`fixed inset-0 z-30 bg-black/40 backdrop-blur-[1px] transition-opacity duration-300 md:hidden ${
					isOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
				}`}
			/>

			<div
				className={`fixed inset-y-0 left-0 z-40 w-64 transition-transform duration-300 ease-in-out md:relative md:inset-auto md:z-20 md:shrink-0 md:translate-x-0 md:transition-[width] md:duration-300 md:ease-in-out ${
					isOpen ? 'translate-x-0 md:w-64' : '-translate-x-full md:w-0'
				}`}
			>
				<aside aria-hidden={!isOpen} className="flex h-full w-full overflow-hidden">
					<div
						className={`flex h-full w-64 shrink-0 flex-col justify-between border-r border-gray-200 bg-white p-4 shadow-2xl transition-[opacity,visibility] duration-200 md:bg-gray-50/50 md:shadow-none dark:border-neutral-800 dark:bg-neutral-900 md:dark:bg-neutral-900/50 ${
							isOpen ? 'visible opacity-100' : 'invisible pointer-events-none opacity-0'
						}`}
					>
						<div>
							<div className="mb-3 flex items-center justify-between border-b border-gray-100 pb-2.5 md:hidden dark:border-neutral-800">
								<span className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-neutral-400">
									{t('sidebar.menu')}
								</span>
								<button
									type="button"
									onClick={onClose}
									aria-label={t('sidebar.closeSidebar')}
									className="rounded-lg p-1 text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
								>
									<X className="size-4" />
								</button>
							</div>

							{/* Menu items */}
							<nav className="space-y-1.5">
								<button
									type="button"
									onClick={() => onSelectTab('files')}
									className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
										currentTab === 'files'
											? 'bg-[var(--fb-accent-soft)] text-[var(--fb-accent)] shadow-2xs'
											: 'text-gray-600 hover:bg-gray-100 dark:text-neutral-400 dark:hover:bg-neutral-800'
									}`}
								>
									<Folder className="size-4 shrink-0" />
									<span>{t('sidebar.tabs.files')}</span>
								</button>

								<button
									type="button"
									onClick={() => onSelectTab('shared')}
									className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
										currentTab === 'shared'
											? 'bg-indigo-50 text-indigo-700 shadow-sm dark:bg-indigo-950/50 dark:text-indigo-300'
											: 'text-gray-600 hover:bg-gray-100 dark:text-neutral-400 dark:hover:bg-neutral-800'
									}`}
								>
									<Users className="size-4 shrink-0" />
									<span>{t('sidebar.tabs.shared')}</span>
								</button>

								<button
									type="button"
									onClick={() => onSelectTab('starred')}
									className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
										currentTab === 'starred'
											? 'bg-indigo-50 text-indigo-700 shadow-sm dark:bg-indigo-950/50 dark:text-indigo-300'
											: 'text-gray-600 hover:bg-gray-100 dark:text-neutral-400 dark:hover:bg-neutral-800'
									}`}
								>
									<Star className="size-4 shrink-0" />
									<span>{t('sidebar.tabs.starred')}</span>
								</button>

								<button
									type="button"
									onClick={() => onSelectTab('trash')}
									className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
										currentTab === 'trash'
											? 'bg-indigo-50 text-indigo-700 shadow-sm dark:bg-indigo-950/50 dark:text-indigo-300'
											: 'text-gray-600 hover:bg-gray-100 dark:text-neutral-400 dark:hover:bg-neutral-800'
									}`}
								>
									<Trash2 className="size-4 shrink-0" />
									<span>{t('sidebar.tabs.trash')}</span>
								</button>
							</nav>
						</div>

						{/* Quota Section */}
						<div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
							<div className="flex items-center justify-between text-xs font-semibold text-gray-700 dark:text-neutral-300">
								<span>{t('sidebar.quota.title')}</span>
								<button
									type="button"
									onClick={refreshQuota}
									title={t('sidebar.quota.refreshAria')}
									aria-label={t('sidebar.quota.refreshAria')}
									className="rounded p-0.5 text-gray-400 transition hover:text-indigo-600 dark:hover:text-indigo-400"
								>
									<RefreshCw className="size-3.5" />
								</button>
							</div>

							<div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-neutral-800">
								<div
									className={`h-full transition-all duration-300 ${barColor}`}
									style={{ width: `${Math.max(percentage, 2)}%` }}
								/>
							</div>

							<div className="mt-2 flex items-center justify-between text-[11px] text-gray-500 dark:text-neutral-400">
								<span>{t('sidebar.quota.used', { amount: formatBytes(currentQuotaBytes) })}</span>
								<span className="font-semibold">{percentage}%</span>
							</div>

							<div className="mt-1 text-[11px] text-gray-400 dark:text-neutral-500">
								{t('sidebar.quota.total', { amount: formatBytes(maxQuotaBytes) })}
							</div>
						</div>
					</div>
				</aside>

				{onToggle && (
					<button
						type="button"
						onClick={onToggle}
						aria-label={isOpen ? t('sidebar.collapseSidebar') : t('sidebar.expandSidebar')}
						aria-expanded={isOpen}
						title={isOpen ? t('sidebar.collapseSidebar') : t('sidebar.expandSidebar')}
						className="absolute top-1/2 left-full z-50 flex h-12 w-5 -translate-y-1/2 items-center justify-center rounded-r-xl border border-l-0 border-gray-200 bg-white text-gray-500 shadow-md transition-all duration-200 hover:w-6 hover:bg-indigo-50 hover:text-indigo-600 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-400 dark:hover:bg-indigo-950/70 dark:hover:text-indigo-400"
					>
						<ChevronLeft
							className={`size-4 transition-transform duration-300 ${isOpen ? 'rotate-0' : 'rotate-180'}`}
						/>
					</button>
				)}
			</div>
		</>
	)
}
