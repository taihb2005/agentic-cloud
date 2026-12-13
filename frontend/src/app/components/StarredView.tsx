import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, Link2, Star } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { FileBrowser } from '../../components/file-browser'
import type { ApiClient } from '../../adapters/agentic-cloud/api-client'
import { i18n } from '../../i18n'
import { AgenticCloudStarredAdapter } from '../../adapters/agentic-cloud/starred-adapter'
import { getFileBrowserDirname } from '../../core/path'
import type { FileBrowserAdapter, FileNode } from '../../core/types'
import { useAuth } from '../context/AuthContext'
import { useNotification } from '../context/NotificationContext'
import { AGENTIC_FILE_BROWSER_EDITORS, AGENTIC_FILE_BROWSER_PREVIEWERS } from '../fileBrowserPlugins'

export type StarredViewProps = {
	onShare?: (target: { id: string | number; name: string; isFolder: boolean }) => void
	adapter?: FileBrowserAdapter<Record<string, unknown>>
	client?: ApiClient
	refreshToken?: number
}

const APP_COMMON_NS = ['app', 'common'] as const

export const StarredView: React.FC<StarredViewProps> = ({ onShare, adapter, client, refreshToken }) => {
	const { t } = useTranslation(APP_COMMON_NS, { i18n })
	const { client: authClient, user, refreshQuota } = useAuth()
	const { showToast } = useNotification()
	const activeClient = client ?? authClient

	const [currentPath, setCurrentPath] = useState<string>('/')
	const [localRefreshToken, setLocalRefreshToken] = useState(0)
	const [, setStarUpdateTick] = useState(0)
	const [togglingStarIds, setTogglingStarIds] = useState<Set<string>>(() => new Set())

	const handleQuotaRefresh = useCallback(() => {
		void refreshQuota()
	}, [refreshQuota])

	const defaultAdapter = useMemo(
		() =>
			new AgenticCloudStarredAdapter({
				client: activeClient,
				onStorageMutated: handleQuotaRefresh
			}),
		[activeClient, handleQuotaRefresh]
	)
	const activeAdapter = adapter ?? defaultAdapter

	const prevStateRef = useRef<{ adapter: AgenticCloudStarredAdapter; userId: string | undefined }>({
		adapter: defaultAdapter,
		userId: user?.id
	})

	useEffect(() => {
		const prev = prevStateRef.current
		if (prev.adapter === defaultAdapter && prev.userId === user?.id) {
			return
		}
		prevStateRef.current = { adapter: defaultAdapter, userId: user?.id }
		defaultAdapter.clearPathCache()
		setCurrentPath('/')
		setLocalRefreshToken((token) => token + 1)
	}, [defaultAdapter, user?.id])

	const handleGoBack = useCallback(() => {
		setCurrentPath((prev) => getFileBrowserDirname(prev))
	}, [])

	const handleToggleStar = useCallback(
		async (item: FileNode<Record<string, unknown>>) => {
			if (!item.id) return
			const itemId = String(item.id)
			if (togglingStarIds.has(itemId)) return

			const isStarred = Boolean(item.metadata?.isStarred)
			const nextState = !isStarred

			setTogglingStarIds((prev) => {
				const next = new Set(prev)
				next.add(itemId)
				return next
			})

			try {
				await activeClient.toggleStar(item.id, nextState)
				if (currentPath === '/' && !nextState) {
					showToast({
						type: 'success',
						message: t('app:files.unstarSuccess', { name: item.name })
					})
					setLocalRefreshToken((token) => token + 1)
				} else {
					if (item.metadata) {
						item.metadata.isStarred = nextState
					}
					if (activeAdapter instanceof AgenticCloudStarredAdapter) {
						activeAdapter.setStarredState(item.path, nextState)
					}
					setStarUpdateTick((tick) => tick + 1)
					showToast({
						type: 'success',
						message: nextState
							? t('app:files.starSuccess', { name: item.name })
							: t('app:files.unstarSuccess', { name: item.name })
					})
				}
			} catch (err: unknown) {
				showToast({
					type: 'error',
					message: err instanceof Error ? err.message : t('app:files.starError')
				})
			} finally {
				setTogglingStarIds((prev) => {
					if (!prev.has(itemId)) return prev
					const next = new Set(prev)
					next.delete(itemId)
					return next
				})
			}
		},
		[activeAdapter, activeClient, currentPath, showToast, t, togglingStarIds]
	)

	const emptyState =
		currentPath === '/'
			? {
					title: t('app:starred.emptyRootTitle'),
					description: t('app:starred.emptyRootDescription')
				}
			: {
					title: t('app:files.emptyTitle'),
					description: t('app:files.emptyDescription')
				}

	return (
		<div className="flex h-full w-full flex-col min-h-0">
			{currentPath !== '/' && (
				<div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-gray-100 bg-gray-50/80 px-3 py-1.5 dark:border-neutral-800 dark:bg-neutral-800/40">
					<button
						type="button"
						onClick={handleGoBack}
						className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-semibold text-gray-700 shadow-sm transition hover:bg-gray-100 hover:text-indigo-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700 dark:hover:text-indigo-400"
						title={t('app:files.backToPreviousFolder')}
					>
						<ChevronLeft size={16} />
						<span>{t('common:actions.back')}</span>
					</button>
					<span className="truncate text-xs font-medium text-gray-500 dark:text-neutral-400">
						{t('app:files.viewing')} <code className="text-gray-800 dark:text-neutral-200">{currentPath}</code>
					</span>
				</div>
			)}

			<FileBrowser
				adapter={activeAdapter}
				path={currentPath}
				onPathChange={setCurrentPath}
				refreshToken={(refreshToken ?? 0) + localRefreshToken}
				allowUpload={currentPath !== '/'}
				allowCreateFolder={currentPath !== '/'}
				className="flex-1 min-h-0 h-full w-full"
				rootLabel={t('app:starred.rootLabel')}
				emptyState={emptyState}
				previewers={AGENTIC_FILE_BROWSER_PREVIEWERS}
				editors={AGENTIC_FILE_BROWSER_EDITORS}
				initialView="list"
				density="comfortable"
				renderItemMeta={(item) => {
					const isStarred = Boolean(item.metadata?.isStarred)
					const isToggling = Boolean(item.id && togglingStarIds.has(String(item.id)))
					return (
						<div className="inline-flex items-center gap-1">
							<button
								type="button"
								disabled={isToggling}
								onClick={(e) => {
									e.stopPropagation()
									void handleToggleStar(item)
								}}
								onDoubleClick={(e) => e.stopPropagation()}
								aria-label={
									isStarred
										? t('app:starred.unstarAria', { name: item.name })
										: t('app:starred.starAria', { name: item.name })
								}
								className={`inline-flex items-center justify-center rounded-md p-1 transition disabled:opacity-50 ${
									isStarred
										? 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/40'
										: 'text-gray-400 hover:bg-gray-100 hover:text-amber-500 dark:hover:bg-neutral-800'
								}`}
								title={isStarred ? t('app:files.unstarAction') : t('app:files.starAction')}
							>
								<Star size={14} fill={isStarred ? 'currentColor' : 'none'} />
							</button>

							<button
								type="button"
								onClick={(e) => {
									e.stopPropagation()
									if (item.id) {
										onShare?.({
											id: item.id,
											name: item.name,
											isFolder: item.kind === 'folder'
										})
									}
								}}
								onDoubleClick={(e) => e.stopPropagation()}
								className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900"
								title={t('app:files.shareTooltip')}
							>
								<span>
									<Link2 className="size-3.5" />
								</span>
								<span>{t('app:files.shareAction')}</span>
							</button>
						</div>
					)
				}}
			/>
		</div>
	)
}
