import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ExternalLink } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { FileBrowser } from '../../components/file-browser'
import type { ApiClient } from '../../adapters/agentic-cloud/api-client'
import { i18n } from '../../i18n'
import {
	AgenticCloudSharedAdapter,
	type SharedItemMetadata
} from '../../adapters/agentic-cloud/shared-adapter'
import { getFileBrowserDirname } from '../../core/path'
import type { FileBrowserAdapter, FileNode } from '../../core/types'
import { useAuth } from '../context/AuthContext'
import { AGENTIC_FILE_BROWSER_EDITORS, AGENTIC_FILE_BROWSER_PREVIEWERS } from '../fileBrowserPlugins'

export type SharedWithMeViewProps = {
	onOpenShareLink?: (shareToken: string) => void
	adapter?: FileBrowserAdapter<SharedItemMetadata>
	client?: ApiClient
	refreshToken?: number
}

const APP_COMMON_NS = ['app', 'common'] as const

export const SharedWithMeView: React.FC<SharedWithMeViewProps> = ({
	onOpenShareLink,
	adapter,
	client,
	refreshToken
}) => {
	const { t } = useTranslation(APP_COMMON_NS, { i18n })
	const { client: authClient, user } = useAuth()
	const activeClient = client ?? authClient

	const [currentPath, setCurrentPath] = useState<string>('/')
	const [localRefreshToken, setLocalRefreshToken] = useState(0)

	const defaultAdapter = useMemo(
		() =>
			new AgenticCloudSharedAdapter({
				client: activeClient
			}),
		[activeClient]
	)
	const activeAdapter = adapter ?? defaultAdapter

	const prevStateRef = useRef<{ adapter: AgenticCloudSharedAdapter; userId: string | undefined }>({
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

	const currentDirCanEdit = useMemo(() => {
		if (currentPath === '/') return false
		if (activeAdapter instanceof AgenticCloudSharedAdapter) {
			return activeAdapter.getDirectoryPermission(currentPath) === 'EDIT'
		}
		return false
	}, [activeAdapter, currentPath])

	const isItemReadOnly = useCallback(
		(item: FileNode<SharedItemMetadata>) => {
			if (item.metadata?.permission !== 'EDIT') return true
			// API sửa nội dung tệp chia sẻ yêu cầu shareToken của thư mục cha
			return currentPath === '/' && item.kind === 'file'
		},
		[currentPath]
	)

	const emptyState =
		currentPath === '/'
			? {
					title: t('app:sharedWithMe.emptyRootTitle'),
					description: t('app:sharedWithMe.emptyRootDescription')
				}
			: {
					title: t('app:sharedWithMe.emptyFolderTitle'),
					description: currentDirCanEdit
						? t('app:sharedWithMe.emptyFolderEditDescription')
						: t('app:sharedWithMe.emptyFolderViewDescription')
				}

	return (
		<div className="flex h-full w-full flex-col min-h-0">
			{currentPath !== '/' && (
				<div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface-2)] px-3 py-1.5">
					<button
						type="button"
						onClick={handleGoBack}
						className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--fb-border)] bg-[var(--fb-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--fb-text)] transition-colors hover:bg-[var(--fb-surface-2)] hover:text-[var(--fb-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
						title={t('app:sharedWithMe.backTitle')}
					>
						<ChevronLeft size={16} />
						<span>{t('common:actions.back')}</span>
					</button>
					<span className="truncate text-xs font-medium text-[var(--fb-muted)]">
						{t('app:files.viewing')} <code className="text-[var(--fb-text)]">{currentPath}</code>
					</span>
				</div>
			)}

			<FileBrowser
				adapter={activeAdapter}
				path={currentPath}
				onPathChange={setCurrentPath}
				refreshToken={(refreshToken ?? 0) + localRefreshToken}
				allowUpload={currentDirCanEdit}
				allowCreateFolder={currentDirCanEdit}
				allowDelete={false}
				isItemReadOnly={isItemReadOnly}
				getCopyPathText={(items) =>
					items
						.map((item) => {
							if (item.metadata?.sharedUrl) return item.metadata.sharedUrl
							if (item.metadata?.shareToken && typeof window !== 'undefined') {
								return `${window.location.origin}/?share=${encodeURIComponent(item.metadata.shareToken)}`
							}
							return item.path
						})
						.join('\n')
				}
				className="flex-1 min-h-0 h-full w-full"
				rootLabel={t('app:sharedWithMe.rootLabel')}
				emptyState={emptyState}
				previewers={AGENTIC_FILE_BROWSER_PREVIEWERS}
				editors={AGENTIC_FILE_BROWSER_EDITORS}
				initialView="list"
				density="comfortable"
				renderItemMeta={(item) => {
					const isEditable = item.metadata?.permission === 'EDIT'
					const ownerUsername = item.metadata?.ownerUsername
					const shareToken = item.metadata?.shareToken

					return (
						<div className="inline-flex items-center gap-1.5">
							{currentPath === '/' && ownerUsername && (
								<span className="hidden text-[11px] text-[var(--fb-muted)] sm:inline">
									{t('app:sharedWithMe.fromOwner', { owner: ownerUsername })}
								</span>
							)}

							<span
								className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ${
									isEditable
										? 'bg-[var(--fb-warn-soft)] text-[var(--fb-warn)]'
										: 'bg-[var(--fb-accent-soft)] text-[var(--fb-accent)]'
								}`}
								title={isEditable ? t('app:sharedWithMe.canEditTooltip') : t('app:sharedWithMe.canViewTooltip')}
							>
								{isEditable ? t('common:permissions.edit') : t('common:permissions.view')}
							</span>

							{shareToken && onOpenShareLink && currentPath === '/' && (
								<button
									type="button"
									onClick={(e) => {
										e.stopPropagation()
										onOpenShareLink(shareToken)
									}}
									onDoubleClick={(e) => e.stopPropagation()}
									title={t('app:sharedWithMe.openShareLinkTitle')}
									aria-label={t('app:sharedWithMe.openShareLinkAria', { name: item.name })}
									className="inline-flex items-center gap-1 rounded-md border border-[var(--fb-border)] bg-[var(--fb-surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--fb-text)] transition-colors hover:border-[var(--fb-accent)] hover:bg-[var(--fb-accent-soft)] hover:text-[var(--fb-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
								>
									<ExternalLink className="size-3" />
									<span>{t('app:sharedWithMe.openShareLink')}</span>
								</button>
							)}
						</div>
					)
				}}
			/>
		</div>
	)
}
