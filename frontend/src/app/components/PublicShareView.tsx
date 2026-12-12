import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ArrowRight, ChevronLeft, Cloud, LogOut, ShieldAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ApiRequestError, apiClient } from '../../adapters/agentic-cloud/api-client'
import { i18n } from '../../i18n'
import { LanguageSwitcher } from '../../i18n/components/LanguageSwitcher'
import {
	AgenticCloudPublicShareAdapter,
	type PublicShareItemMetadata
} from '../../adapters/agentic-cloud/public-share-adapter'
import type { PublicShareInfoResponse } from '../../adapters/agentic-cloud/types'
import { FileBrowser } from '../../components/file-browser'
import { findPlugin } from '../../components/file-plugins'
import { FileView } from '../../components/file-view'
import { getFileBrowserDirname } from '../../core/path'
import type { FileNode } from '../../core/types'
import { FileBrowserProvider } from '../../transfers/file-browser-provider'
import { useAuth } from '../context/AuthContext'
import { useNotification } from '../context/NotificationContext'
import { AGENTIC_FILE_BROWSER_EDITORS, AGENTIC_FILE_BROWSER_PREVIEWERS } from '../fileBrowserPlugins'
import { AuthModal } from './AuthModal'

const APP_COMMON_NS = ['app', 'common'] as const

export const PublicShareView: React.FC<{
	shareToken: string
	onBackHome: () => void
}> = ({ shareToken, onBackHome }) => {
	const { t } = useTranslation(APP_COMMON_NS, { i18n })
	const { user, isLoading: authLoading, logout } = useAuth()
	const { showToast } = useNotification()
	const [info, setInfo] = useState<PublicShareInfoResponse | null>(null)
	const [loading, setLoading] = useState(true)
	const [authRequired, setAuthRequired] = useState(false)
	const [accessDenied, setAccessDenied] = useState<string | null>(null)
	const [error, setError] = useState<string | null>(null)
	const [currentPath, setCurrentPath] = useState<string>('/')

	const viewerKey = user?.id ?? 'anonymous'
	const lastViewerKeyRef = useRef<string>(viewerKey)
	const canEdit = Boolean(info?.is_owner || info?.permission === 'EDIT')

	const loadShareInfo = useCallback(async () => {
		if (authLoading) return
		if (lastViewerKeyRef.current !== viewerKey) {
			lastViewerKeyRef.current = viewerKey
			setCurrentPath('/')
		}
		setLoading(true)
		setAuthRequired(false)
		setAccessDenied(null)
		setError(null)
		setInfo(null)
		try {
			const res = await apiClient.getPublicShareInfo(shareToken)
			if (res.success && res.data) {
				setInfo(res.data)
			} else {
				throw new Error(res.message || i18n.t('app:publicShare.linkInvalidOrExpired'))
			}
		} catch (err: unknown) {
			if (err instanceof ApiRequestError) {
				if (err.status === 401) {
					setAuthRequired(true)
					return
				}
				if (err.status === 403) {
					setAccessDenied(err.message || i18n.t('app:publicShare.noAccess'))
					return
				}
			}
			setError(err instanceof Error ? err.message : i18n.t('app:publicShare.linkInvalidOrExpired'))
		} finally {
			setLoading(false)
		}
	}, [shareToken, authLoading, viewerKey])

	useEffect(() => {
		setCurrentPath('/')
	}, [shareToken])

	useEffect(() => {
		void loadShareInfo()
	}, [loadShareInfo])

	const publicAdapter = useMemo(() => {
		if (!info) return null
		return new AgenticCloudPublicShareAdapter({
			client: apiClient,
			shareToken,
			rootInfo: info,
			canEdit
		})
	}, [info, shareToken, canEdit])

	const singleFileNode = useMemo<FileNode<PublicShareItemMetadata> | null>(() => {
		if (!info || info.is_folder) return null
		return {
			id: String(info.node_id),
			name: info.node_name,
			path: `/${info.node_name}`,
			kind: 'file',
			size: info.size_bytes ?? undefined,
			mimeType: info.mime_type ?? undefined,
			metadata: {
				nodeId: String(info.node_id),
				canEdit
			}
		}
	}, [info, canEdit])

	const singleFilePreviewer = useMemo(() => {
		if (!singleFileNode) return undefined
		return findPlugin(AGENTIC_FILE_BROWSER_PREVIEWERS, singleFileNode)
	}, [singleFileNode])

	const handleDownloadSingleFile = useCallback(async () => {
		if (!info) return
		try {
			showToast({ type: 'info', message: i18n.t('app:publicShare.preparingDownload') })
			const res = await apiClient.getPublicDownloadUrl(shareToken, info.node_id)
			const downloadUrl = res.data?.download_url ?? res.data?.url
			if (res.success && downloadUrl) {
				const a = document.createElement('a')
				a.href = downloadUrl
				a.download = res.data?.file_name || info.node_name || 'download'
				a.target = '_blank'
				document.body.appendChild(a)
				a.click()
				a.remove()
				showToast({ type: 'success', message: i18n.t('app:publicShare.downloadingFile') })
			}
		} catch (err: unknown) {
			showToast({
				type: 'error',
				message: err instanceof Error ? err.message : i18n.t('app:publicShare.downloadFailed')
			})
		}
	}, [info, shareToken, showToast])

	const permissionLabel = info?.is_owner
		? t('common:permissions.owner')
		: info?.permission === 'EDIT'
			? t('common:permissions.edit')
			: t('common:permissions.view')

	const ownerName = info?.owner_display_name || info?.owner_name || t('app:publicShare.fallbackOwner')

	return (
		<div className="flex h-screen w-full flex-col overflow-hidden bg-[var(--fb-bg)]">
			{/* Top Bar (No Sidebar) */}
			<header className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--fb-border)] bg-[var(--fb-surface)] px-4 sm:px-6">
				<div className="flex min-w-0 items-center gap-3">
					<div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--fb-accent)] text-white">
						<Cloud className="size-5" />
					</div>
					<div className="min-w-0">
						<div className="flex items-center gap-2">
							<h1 className="truncate text-sm font-bold tracking-tight text-[var(--fb-text)] sm:text-base">
								{info?.node_name || 'Agentic Cloud'}
							</h1>
							{info && (
								<span
									className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ${
										canEdit
											? 'bg-[var(--fb-warn-soft)] text-[var(--fb-warn)]'
											: 'bg-[var(--fb-accent-soft)] text-[var(--fb-accent)]'
									}`}
								>
									{permissionLabel}
								</span>
							)}
						</div>
						<p className="truncate text-xs text-[var(--fb-muted)]">
							{info
								? t('app:publicShare.sharedBy', {
										owner: ownerName,
										mode:
											info.share_mode === 'USER_GROUP'
												? t('app:publicShare.modePrivate')
												: t('app:publicShare.modePublic')
									})
								: authRequired || accessDenied
									? t('app:publicShare.privateShareLink')
									: t('app:publicShare.shareLink')}
						</p>
					</div>
				</div>

				<div className="flex shrink-0 items-center gap-2.5">
					<LanguageSwitcher variant="compact" />
					{user && (
						<span className="hidden text-xs text-[var(--fb-muted)] sm:inline">
							{t('app:publicShare.accountLabel')} <strong className="text-[var(--fb-text)]">{user.username}</strong>
						</span>
					)}
					<button
						type="button"
						onClick={onBackHome}
						className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--fb-border)] bg-[var(--fb-surface)] px-3 text-xs font-semibold text-[var(--fb-text)] transition-colors hover:bg-[var(--fb-surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
					>
						<span>{t('app:publicShare.backHome')}</span>
						<ArrowRight className="size-3.5" />
					</button>
				</div>
			</header>

			{/* Full-Screen Workspace Content */}
			<main className="flex flex-1 min-h-0 flex-col overflow-hidden">
				{authLoading || loading ? (
					<div className="flex flex-1 items-center justify-center p-6">
						<div className="text-center text-xs text-[var(--fb-muted)]">
							<div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-4 border-[var(--fb-accent)] border-t-transparent" />
							{t('app:publicShare.checkingLink')}
						</div>
					</div>
				) : authRequired ? (
					<div className="flex flex-1 items-center justify-center p-6">
						<div className="flex w-full max-w-md flex-col items-center gap-4">
							<div className="w-full rounded-2xl border border-[var(--fb-border)] bg-[var(--fb-accent-soft)] p-4 text-center text-xs font-medium text-[var(--fb-text)]">
								{t('app:publicShare.authPrompt')}
							</div>
							<AuthModal />
						</div>
					</div>
				) : accessDenied ? (
					<div className="flex flex-1 items-center justify-center p-6">
						<div className="w-full max-w-md rounded-2xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-8 text-center shadow-sm">
							<ShieldAlert className="mx-auto size-10 text-[var(--fb-danger)]" />
							<h2 className="mt-3 text-lg font-bold text-[var(--fb-text)]">{t('app:publicShare.accessDeniedTitle')}</h2>
							<p className="mt-1 text-xs text-[var(--fb-muted)]">{accessDenied}</p>
							{user?.username && (
								<p className="mt-2 text-xs text-[var(--fb-muted)]">
									{t('app:publicShare.loggedInAs')} <strong className="text-[var(--fb-text)]">{user.username}</strong>
								</p>
							)}
							<div className="mt-6 flex flex-wrap items-center justify-center gap-2">
								<button
									type="button"
									onClick={() => {
										void logout()
									}}
									className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] px-4 py-2 text-xs font-semibold text-[var(--fb-text)] transition-colors hover:bg-[var(--fb-surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
								>
									<LogOut className="size-3.5" />
									<span>{t('app:publicShare.switchAccount')}</span>
								</button>
								<button
									type="button"
									onClick={onBackHome}
									className="rounded-xl bg-[var(--fb-accent)] px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[var(--fb-accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
								>
									{t('app:publicShare.backHome')}
								</button>
							</div>
						</div>
					</div>
				) : error ? (
					<div className="flex flex-1 items-center justify-center p-6">
						<div className="w-full max-w-md rounded-2xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-8 text-center shadow-sm">
							<AlertTriangle className="mx-auto size-10 text-[var(--fb-warn)]" />
							<h2 className="mt-3 text-lg font-bold text-[var(--fb-text)]">{t('app:publicShare.openErrorTitle')}</h2>
							<p className="mt-1 text-xs text-[var(--fb-muted)]">{error}</p>
							<button
								type="button"
								onClick={onBackHome}
								className="mt-6 rounded-xl bg-[var(--fb-accent)] px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[var(--fb-accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
							>
								{t('app:publicShare.backToHome')}
							</button>
						</div>
					</div>
				) : info && publicAdapter ? (
					<FileBrowserProvider>
						{info.is_folder ? (
							<div className="flex flex-1 min-h-0 flex-col bg-[var(--fb-surface)] p-4">
								{currentPath !== '/' && (
									<div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface-2)] px-3 py-1.5">
										<button
											type="button"
											onClick={() => setCurrentPath((prev) => getFileBrowserDirname(prev))}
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
									adapter={publicAdapter}
									path={currentPath}
									onPathChange={setCurrentPath}
									readOnly={!canEdit}
									allowUpload={canEdit}
									allowCreateFolder={canEdit}
									allowDelete={false}
									isItemReadOnly={() => !canEdit}
									className="flex-1 min-h-0 h-full w-full"
									rootLabel={info.node_name}
									emptyState={{
										title: t('app:sharedWithMe.emptyFolderTitle'),
										description: canEdit
											? t('app:sharedWithMe.emptyFolderEditDescription')
											: t('app:sharedWithMe.emptyFolderViewDescription')
									}}
									previewers={AGENTIC_FILE_BROWSER_PREVIEWERS}
									editors={canEdit ? AGENTIC_FILE_BROWSER_EDITORS : []}
									initialView="list"
									density="comfortable"
									renderItemMeta={() => (
										<span
											className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ${
												canEdit
													? 'bg-[var(--fb-warn-soft)] text-[var(--fb-warn)]'
													: 'bg-[var(--fb-accent-soft)] text-[var(--fb-accent)]'
											}`}
										>
											{permissionLabel}
										</span>
									)}
								/>
							</div>
						) : singleFileNode ? (
							<div className="flex flex-1 min-h-0 flex-col bg-[var(--fb-surface)] p-4">
								<FileView
									adapter={publicAdapter}
									breadcrumbs={() => (
										<span className="truncate text-xs font-medium text-[var(--fb-muted)]">
											{t('app:publicShare.sharedByInline')} <strong className="text-[var(--fb-text)]">{ownerName}</strong> · {permissionLabel}
										</span>
									)}
									editor={undefined}
									initialMode="preview"
									item={singleFileNode}
									onClose={onBackHome}
									onDownload={() => void handleDownloadSingleFile()}
									onNavigate={() => {}}
									onSaved={() => {}}
									previewer={singleFilePreviewer}
								/>
							</div>
						) : null}
					</FileBrowserProvider>
				) : null}
			</main>
		</div>
	)
}
