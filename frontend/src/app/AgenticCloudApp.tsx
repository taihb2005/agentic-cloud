import React, { useState, useEffect, useCallback, useRef } from 'react'
import { ChevronLeft, Link2, Star } from 'lucide-react'
import { FileBrowser, FileBrowserProvider, type FileNode } from '../index'
import { useTranslation } from 'react-i18next'
import { i18n } from '../i18n'
import { LocaleProvider } from '../i18n/LocaleContext'
import { AGENTIC_FILE_BROWSER_EDITORS, AGENTIC_FILE_BROWSER_PREVIEWERS } from './fileBrowserPlugins'
import { AuthProvider, useAuth } from './context/AuthContext'
import { NotificationProvider, useNotification } from './context/NotificationContext'
import { AgentChatProvider } from './context/AgentChatContext'
import { AuthModal } from './components/AuthModal'
import { Header } from './components/Header'
import { Sidebar, type SidebarTab } from './components/Sidebar'
import { ShareModal } from './components/ShareModal'
import { SharedWithMeView } from './components/SharedWithMeView'
import { PublicShareView } from './components/PublicShareView'
import { TrashView } from './components/TrashView'
import { StarredView } from './components/StarredView'
import { AgentChatDrawer } from './components/agent/AgentChatDrawer'
import { apiClient } from '../adapters/agentic-cloud/api-client'

function extractShareTokenFromUrl(): string | null {
	if (typeof window === 'undefined') return null
	const params = new URLSearchParams(window.location.search)
	const direct = params.get('share')
	if (direct) return direct
	if (window.location.pathname === '/s/share') {
		return params.get('token')
	}
	return null
}

function extractNodeIdFromUrl(): string | null {
	if (typeof window === 'undefined') return null
	const match = /^\/(?:n|nodes)\/([^/?#]+)\/?$/.exec(window.location.pathname)
	if (match?.[1]) {
		return decodeURIComponent(match[1])
	}
	const params = new URLSearchParams(window.location.search)
	return params.get('node')
}

function buildNodeUrl(nodeId: string): string {
	return `/n/${encodeURIComponent(nodeId)}`
}

const APP_COMMON_NS = ['app', 'common'] as const

const AgenticCloudInner: React.FC<{ onSwitchDemo?: () => void }> = ({ onSwitchDemo }) => {
	const { t } = useTranslation(APP_COMMON_NS, { i18n })
	const { isAuthenticated, isLoading, adapter, user, refreshQuota } = useAuth()
	const { showToast } = useNotification()
	const [currentTab, setCurrentTab] = useState<SidebarTab>('files')
	const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(() =>
		typeof window !== 'undefined' ? window.innerWidth >= 768 : true
	)
	const [shareTarget, setShareTarget] = useState<{ id: string | number; name: string; isFolder: boolean } | null>(null)
	const [, setStarUpdateTick] = useState(0)
	const [browserRefreshKey, setBrowserRefreshKey] = useState(0)

	const handleToggleSidebar = useCallback(() => {
		setIsSidebarOpen((prev) => !prev)
	}, [])

	const handleCloseSidebar = useCallback(() => {
		setIsSidebarOpen(false)
	}, [])

	const handleSelectTab = useCallback((tab: SidebarTab) => {
		setCurrentTab(tab)
		if (typeof window !== 'undefined' && window.innerWidth < 768) {
			setIsSidebarOpen(false)
		}
	}, [])

	const handleStorageMutated = useCallback(() => {
		adapter?.clearPathCache()
		setBrowserRefreshKey((k) => k + 1)
		void refreshQuota()
	}, [adapter, refreshQuota])

	const handleTrashRestored = useCallback(() => {
		adapter?.clearPathCache()
		void refreshQuota()
	}, [adapter, refreshQuota])

	// URL query parameter (?path=...) navigation state
	const [currentPath, setCurrentPath] = useState<string>(() => {
		if (typeof window !== 'undefined') {
			const p = new URLSearchParams(window.location.search)
			const pathVal = p.get('path')
			if (pathVal) return pathVal
		}
		return '/'
	})
	const [requestedOpenFile, setRequestedOpenFile] = useState<{ path: string | null; nonce: number } | null>(null)
	const initialNodeResolvedRef = useRef(false)
	const currentPathRef = useRef(currentPath)
	currentPathRef.current = currentPath

	const syncUrlToFolder = useCallback(
		(folderPath: string, replace = false) => {
			if (typeof window === 'undefined') return
			const nodeId = folderPath !== '/' ? adapter?.getNodeIdByPath(folderPath) : undefined
			const targetUrl =
				folderPath === '/'
					? '/'
					: nodeId
						? buildNodeUrl(nodeId)
						: `/?path=${encodeURIComponent(folderPath)}`
			if (replace) {
				window.history.replaceState({ path: folderPath, nodeId }, '', targetUrl)
			} else {
				window.history.pushState({ path: folderPath, nodeId }, '', targetUrl)
			}
		},
		[adapter]
	)

	const handlePathChange = useCallback(
		(newPath: string) => {
			setCurrentPath(newPath)
			syncUrlToFolder(newPath)
		},
		[syncUrlToFolder]
	)

	const handleOpenFileChange = useCallback(
		(item: FileNode<Record<string, unknown>> | null) => {
			if (typeof window === 'undefined') return
			if (item?.id) {
				const nodeId = String(item.id)
				const nextUrl = buildNodeUrl(nodeId)
				if (window.location.pathname !== nextUrl) {
					window.history.pushState({ nodeId, path: item.path }, '', nextUrl)
				}
			} else {
				syncUrlToFolder(currentPathRef.current, true)
			}
		},
		[syncUrlToFolder]
	)

	const navigateToNode = useCallback(
		async (nodeId: string, options?: { updateHistory?: boolean }) => {
			if (!adapter) return
			try {
				const resolved = await adapter.resolveNodeById(nodeId)
				setCurrentTab('files')
				const targetFolder = resolved.isFolder ? resolved.path : resolved.parentPath
				setCurrentPath(targetFolder)
				if (!resolved.isFolder) {
					setRequestedOpenFile({ path: resolved.path, nonce: Date.now() })
				} else {
					setRequestedOpenFile({ path: null, nonce: Date.now() })
				}
				if (options?.updateHistory !== false && typeof window !== 'undefined') {
					const nextUrl = resolved.path === '/' ? '/' : buildNodeUrl(nodeId)
					if (window.location.pathname !== nextUrl || window.location.search) {
						window.history.pushState({ nodeId, path: resolved.path }, '', nextUrl)
					}
				}
			} catch (err: unknown) {
				showToast({
					type: 'error',
					message: err instanceof Error ? err.message : t('app:init.accessNodeError')
				})
			}
		},
		[adapter, showToast, t]
	)

	// Check if URL has ?share=token or /s/share?token=...
	const [publicShareToken, setPublicShareToken] = useState<string | null>(() => extractShareTokenFromUrl())

	// Resolve deep-linked /nodes/:id or ?node=:id once authenticated and adapter is ready
	useEffect(() => {
		if (!isAuthenticated || !adapter || publicShareToken || initialNodeResolvedRef.current) {
			return
		}
		const initialNodeId = extractNodeIdFromUrl()
		if (initialNodeId) {
			initialNodeResolvedRef.current = true
			void navigateToNode(initialNodeId, { updateHistory: false })
		}
	}, [isAuthenticated, adapter, publicShareToken, navigateToNode])

	// Listen to browser Back and Forward button events (popstate)
	useEffect(() => {
		const handlePopState = () => {
			if (typeof window !== 'undefined') {
				setPublicShareToken(extractShareTokenFromUrl())
				const nodeId = extractNodeIdFromUrl()
				if (nodeId) {
					void navigateToNode(nodeId, { updateHistory: false })
					return
				}
				const params = new URLSearchParams(window.location.search)
				const pathInUrl = params.get('path') || '/'
				setRequestedOpenFile({ path: null, nonce: Date.now() })
				setCurrentPath(pathInUrl)
			}
		}
		window.addEventListener('popstate', handlePopState)
		return () => window.removeEventListener('popstate', handlePopState)
	}, [navigateToNode])

	const handleGoBack = useCallback(() => {
		const parts = currentPath.split('/').filter(Boolean)
		parts.pop()
		const parent = parts.length > 0 ? '/' + parts.join('/') : '/'
		setRequestedOpenFile({ path: null, nonce: Date.now() })
		handlePathChange(parent)
	}, [currentPath, handlePathChange])

	const handleOpenShareLink = useCallback((token: string) => {
		if (typeof window !== 'undefined') {
			const url = new URL(window.location.href)
			url.pathname = '/'
			url.search = ''
			url.searchParams.set('share', token)
			window.history.pushState({ share: token }, '', url.toString())
		}
		setPublicShareToken(token)
	}, [])

	// If accessing a public share link, show the public view directly
	if (publicShareToken) {
		return (
			<PublicShareView
				shareToken={publicShareToken}
				onBackHome={() => {
					window.history.replaceState({}, '', window.location.pathname)
					setPublicShareToken(null)
				}}
			/>
		)
	}

	if (isLoading) {
		return (
			<div className="flex h-screen w-full items-center justify-center bg-[var(--fb-bg)]">
				<div className="flex flex-col items-center gap-3 text-[var(--fb-muted)]">
					<div className="h-8 w-8 animate-spin rounded-full border-4 border-[var(--fb-accent)] border-t-transparent" />
					<p className="text-sm font-medium">{t('app:init.loading')}</p>
				</div>
			</div>
		)
	}

	if (!isAuthenticated || !adapter) {
		return (
			<div className="flex min-h-screen w-full items-center justify-center bg-[var(--fb-bg)] p-4">
				<AuthModal onSkipDemo={onSwitchDemo} />
			</div>
		)
	}

	return (
		<AgentChatProvider
			currentPath={currentPath}
			onStorageMutated={handleStorageMutated}
			onNavigateToNode={(nodeId) => void navigateToNode(nodeId)}
		>
			<div className="flex h-screen w-full flex-col overflow-hidden bg-white dark:bg-neutral-950">
				<Header
					onOpenDemoSettings={onSwitchDemo}
					isSidebarOpen={isSidebarOpen}
					onToggleSidebar={handleToggleSidebar}
				/>

				<div className="flex flex-1 min-h-0 overflow-hidden">
					<Sidebar
						currentTab={currentTab}
						onSelectTab={handleSelectTab}
						isOpen={isSidebarOpen}
						onClose={handleCloseSidebar}
						onToggle={handleToggleSidebar}
					/>

					<main className="relative flex flex-1 flex-col min-h-0 min-w-0 overflow-hidden bg-white p-4 dark:bg-neutral-900">
						<FileBrowserProvider>
							{currentTab === 'shared' ? (
								<SharedWithMeView key={browserRefreshKey} onOpenShareLink={handleOpenShareLink} />
							) : currentTab === 'trash' ? (
								<TrashView key={browserRefreshKey} onRestored={handleTrashRestored} />
							) : currentTab === 'starred' ? (
								<StarredView key={browserRefreshKey} onShare={setShareTarget} />
							) : (
								<div className="flex h-full w-full flex-col min-h-0">
									{/* Navigation Bar / Nút quay lại khi đang ở thư mục con */}
									{currentPath !== '/' && (
										<div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-gray-100 bg-gray-50/80 px-3 py-1.5 dark:border-neutral-800 dark:bg-neutral-800/40">
											<button
												type="button"
												onClick={handleGoBack}
												className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--fb-border)] bg-[var(--fb-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--fb-text)] shadow-2xs transition-colors hover:bg-[var(--fb-surface-2)] hover:text-[var(--fb-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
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
										key={browserRefreshKey}
										adapter={adapter}
										path={currentPath}
										onPathChange={handlePathChange}
										requestedOpenFile={requestedOpenFile}
										onOpenFileChange={handleOpenFileChange}
										getCopyPathText={(items) =>
											items
												.map((item) =>
													item.id
														? `${window.location.origin}${buildNodeUrl(String(item.id))}`
														: item.path
												)
												.join('\n')
										}
										className="flex-1 min-h-0 h-full w-full"
										rootLabel={
											user?.username
												? t('app:files.userRootLabel', { username: user.username })
												: t('app:files.defaultRootLabel')
										}
										emptyState={{
											title: t('app:files.emptyTitle'),
											description: t('app:files.emptyDescription')
										}}
										previewers={AGENTIC_FILE_BROWSER_PREVIEWERS}
										editors={AGENTIC_FILE_BROWSER_EDITORS}
										initialView="list"
										density="comfortable"
										renderItemMeta={(item) => {
											const isStarred = Boolean((item.metadata as Record<string, unknown> | undefined)?.isStarred)
											return (
												<div className="inline-flex items-center gap-1">
													<button
														type="button"
														onClick={async (e) => {
															e.stopPropagation()
															if (item.id) {
																try {
																	const nextState = !isStarred
																	await apiClient.toggleStar(item.id, nextState)
																	if (item.metadata) {
																		;(item.metadata as Record<string, unknown>).isStarred = nextState
																	}
																	setStarUpdateTick((t) => t + 1)
																	showToast({
																		type: 'success',
																		message: nextState
																			? t('app:files.starSuccess', { name: item.name })
																			: t('app:files.unstarSuccess', { name: item.name })
																	})
																} catch (err: unknown) {
																	showToast({
																		type: 'error',
																		message: err instanceof Error ? err.message : t('app:files.starError')
																	})
																}
															}
														}}
														className={`inline-flex items-center justify-center rounded-md p-1 transition ${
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
																setShareTarget({
																	id: item.id,
																	name: item.name,
																	isFolder: item.kind === 'folder'
																})
															}
														}}
														className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900"
														title={t('app:files.shareTooltip')}
													>
														<span><Link2 className="size-3.5" /></span>
														<span>{t('app:files.shareAction')}</span>
													</button>
												</div>
											)
										}}
									/>
								</div>
							)}
						</FileBrowserProvider>
					</main>

					<AgentChatDrawer />
				</div>

				{/* Share Modal Dialog */}
				{shareTarget && (
					<ShareModal
						nodeId={shareTarget.id}
						nodeName={shareTarget.name}
						isFolder={shareTarget.isFolder}
						onClose={() => setShareTarget(null)}
					/>
				)}
			</div>
		</AgentChatProvider>
	)
}

export const AgenticCloudApp: React.FC<{ onSwitchDemo?: () => void; gatewayUrl?: string }> = ({
	onSwitchDemo,
	gatewayUrl
}) => {
	return (
		<LocaleProvider>
			<NotificationProvider>
				<AuthProvider gatewayUrl={gatewayUrl}>
					<AgenticCloudInner onSwitchDemo={onSwitchDemo} />
				</AuthProvider>
			</NotificationProvider>
		</LocaleProvider>
	)
}
