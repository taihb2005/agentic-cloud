import React, { useEffect, useState, useCallback } from 'react'
import { Check, FileText, Folder, Link2, Loader2, Lock, Users, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { apiClient } from '../../adapters/agentic-cloud/api-client'
import { getActiveLocale, i18n } from '../../i18n'
import { formatDateTime } from '../../i18n/format'
import { useNotification } from '../context/NotificationContext'
import type {
	ConfigureShareRequest,
	NodeShareDetailResponse,
	UserSearchResponse
} from '../../adapters/agentic-cloud/types'

type ShareModalProps = {
	nodeId: number | string
	nodeName: string
	isFolder: boolean
	onClose: () => void
}

const APP_COMMON_NS = ['app', 'common'] as const

export const ShareModal: React.FC<ShareModalProps> = ({ nodeId, nodeName, isFolder, onClose }) => {
	const { t } = useTranslation(APP_COMMON_NS, { i18n })
	const locale = getActiveLocale(i18n)
	const { showToast, confirm } = useNotification()
	const [activeTab, setActiveTab] = useState<'USER_GROUP' | 'PUBLIC_LINK'>('PUBLIC_LINK')
	const [loading, setLoading] = useState(true)
	const [saving, setSaving] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [successMsg, setSuccessMsg] = useState<string | null>(null)
	const [shareDetail, setShareDetail] = useState<NodeShareDetailResponse | null>(null)

	// User Group state
	const [userSearchQuery, setUserSearchQuery] = useState('')
	const [searchResults, setSearchResults] = useState<UserSearchResponse[]>([])
	const [isSearching, setIsSearching] = useState(false)
	const [selectedUsers, setSelectedUsers] = useState<Array<{ id: string; username: string; email: string }>>([])
	const [userPermission, setUserPermission] = useState<'VIEW' | 'EDIT'>('VIEW')

	// Public link state
	const [publicPermission, setPublicPermission] = useState<'VIEW' | 'EDIT'>('VIEW')
	const [expiresAt, setExpiresAt] = useState('')
	const [maxAccessCount, setMaxAccessCount] = useState<number | undefined>(undefined)
	const [copied, setCopied] = useState(false)

	// Load existing share configuration
	const loadShareDetail = useCallback(async () => {
		setLoading(true)
		setError(null)
		try {
			const res = await apiClient.getShareDetail(nodeId)
			if (res.success && res.data) {
				const data = res.data
				setShareDetail(data)
				if (data.share_mode === 'USER_GROUP') {
					setActiveTab('USER_GROUP')
					if (data.permission === 'VIEW' || data.permission === 'EDIT') {
						setUserPermission(data.permission)
					}
					if (data.users && data.users.length > 0) {
						setSelectedUsers(
							data.users.map((u) => ({
								id: u.user_id,
								username: u.username,
								email: u.email || ''
							}))
						)
					}
				} else if (data.share_mode === 'PUBLIC_LINK') {
					setActiveTab('PUBLIC_LINK')
					if (data.permission === 'VIEW' || data.permission === 'EDIT') {
						setPublicPermission(data.permission)
					}
					if (data.expires_at) {
						setExpiresAt(data.expires_at.slice(0, 16))
					}
					if (data.max_access_count) {
						setMaxAccessCount(data.max_access_count)
					}
					setSelectedUsers([])
				} else {
					setSelectedUsers([])
				}
			}
		} catch (err: unknown) {
			console.log('Chưa có cấu hình chia sẻ trước đó:', err)
		} finally {
			setLoading(false)
		}
	}, [nodeId])

	useEffect(() => {
		void loadShareDetail()
	}, [loadShareDetail])

	// Debounced user search
	useEffect(() => {
		if (activeTab !== 'USER_GROUP' || !userSearchQuery.trim()) {
			setSearchResults([])
			return
		}
		const timer = setTimeout(async () => {
			setIsSearching(true)
			try {
				const res = await apiClient.searchUsers(userSearchQuery.trim(), 8)
				if (res.success && res.data) {
					const existingIds = new Set(selectedUsers.map((u) => u.id))
					setSearchResults(res.data.filter((u) => !existingIds.has(u.id)))
				}
			} catch (err: unknown) {
				console.error('Lỗi tìm kiếm user:', err)
			} finally {
				setIsSearching(false)
			}
		}, 300)
		return () => clearTimeout(timer)
	}, [userSearchQuery, activeTab, selectedUsers])

	const handleAddUser = (user: UserSearchResponse) => {
		setSelectedUsers((prev) => [...prev, { id: user.id, username: user.username, email: user.email }])
		setUserSearchQuery('')
		setSearchResults([])
	}

	const handleRemoveUser = async (userId: string) => {
		setSelectedUsers((prev) => prev.filter((u) => u.id !== userId))
		if (shareDetail?.share_mode === 'USER_GROUP' && !shareDetail.is_inherited) {
			try {
				await apiClient.revokeUserShare(nodeId, userId)
				setShareDetail((prev) =>
					prev
						? {
								...prev,
								users: (prev.users || []).filter((u) => u.user_id !== userId)
							}
						: prev
				)
			} catch {
				// handled silently
			}
		}
	}

	// Save Public Link Share
	const handleSavePublicLink = async () => {
		setSaving(true)
		setError(null)
		setSuccessMsg(null)
		try {
			const req: ConfigureShareRequest = {
				share_mode: 'PUBLIC_LINK',
				permission: publicPermission,
				override_existing: true
			}
			if (expiresAt) {
				req.expires_at = new Date(expiresAt).toISOString()
			}
			if (maxAccessCount && maxAccessCount > 0) {
				req.max_access_count = maxAccessCount
			}

			const res = await apiClient.configureShare(nodeId, req)
			if (res.success && res.data) {
				setShareDetail(res.data)
				const msg = t('app:shareModal.publicLinkCreated')
				setSuccessMsg(msg)
				showToast({ type: 'success', message: msg })
			}
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : t('app:shareModal.publicLinkFailed')
			setError(msg)
			showToast({ type: 'error', message: msg })
		} finally {
			setSaving(false)
		}
	}

	// Save User Group Share
	const handleSaveUserGroup = async () => {
		if (selectedUsers.length === 0) {
			const msg = t('app:shareModal.selectAtLeastOneUser')
			setError(msg)
			showToast({ type: 'warning', message: msg })
			return
		}
		setSaving(true)
		setError(null)
		setSuccessMsg(null)
		try {
			const req: ConfigureShareRequest = {
				share_mode: 'USER_GROUP',
				permission: userPermission,
				user_ids: selectedUsers.map((u) => u.id),
				override_existing: true
			}
			const res = await apiClient.configureShare(nodeId, req)
			if (res.success && res.data) {
				setShareDetail(res.data)
				const msg = t('app:shareModal.sharedWithUsersSuccess', { count: selectedUsers.length })
				setSuccessMsg(msg)
				showToast({ type: 'success', message: msg })
			}
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : t('app:shareModal.shareFailed')
			setError(msg)
			showToast({ type: 'error', message: msg })
		} finally {
			setSaving(false)
		}
	}

	// Revoke Share (revert to Private or reset override to Inherited or warn & revoke parent)
	const handleRevokeShare = async () => {
		if (shareDetail?.is_inherited && shareDetail.inherited_from_node_id) {
			const parentName = shareDetail.inherited_from_node_name || `#${shareDetail.inherited_from_node_id}`
			const ok = await confirm({
				title: t('app:shareModal.revokeInheritedTitle'),
				message: t('app:shareModal.revokeInheritedMessage', { name: nodeName, parentName }),
				type: 'danger',
				confirmText: t('app:shareModal.revokeInheritedConfirm'),
				cancelText: t('app:shareModal.revokeInheritedKeep')
			})
			if (!ok) return

			setSaving(true)
			setError(null)
			try {
				await apiClient.revokeShare(shareDetail.inherited_from_node_id)
				setShareDetail(null)
				setSelectedUsers([])
				const msg = t('app:shareModal.revokedParentSuccess', { parentName })
				setSuccessMsg(msg)
				showToast({ type: 'success', message: msg })
			} catch (err: unknown) {
				const msg = err instanceof Error ? err.message : t('common:states.operationFailed')
				setError(msg)
				showToast({ type: 'error', message: msg })
			} finally {
				setSaving(false)
			}
			return
		}

		if (!shareDetail?.is_inherited && shareDetail?.has_parent_share) {
			const parentName = shareDetail.parent_share_node_name || t('app:shareModal.parentFolderFallback')
			const ok = await confirm({
				title: t('app:shareModal.resetInheritedTitle'),
				message: t('app:shareModal.resetInheritedMessage', { name: nodeName, parentName }),
				type: 'warning',
				confirmText: t('common:actions.confirm'),
				cancelText: t('common:actions.cancel')
			})
			if (!ok) return

			setSaving(true)
			setError(null)
			try {
				await apiClient.revokeShare(nodeId)
				await loadShareDetail()
				const msg = t('app:shareModal.resetInheritedSuccess', { name: nodeName, parentName })
				setSuccessMsg(msg)
				showToast({ type: 'success', message: msg })
			} catch (err: unknown) {
				const msg = err instanceof Error ? err.message : t('common:states.operationFailed')
				setError(msg)
				showToast({ type: 'error', message: msg })
			} finally {
				setSaving(false)
			}
			return
		}

		const ok = await confirm({
			title: t('app:shareModal.revokeTitle'),
			message: isFolder
				? t('app:shareModal.revokeFolderMessage')
				: t('app:shareModal.revokeFileMessage'),
			type: 'danger',
			confirmText: t('app:shareModal.revokeInheritedConfirm'),
			cancelText: t('app:shareModal.revokeInheritedKeep')
		})
		if (!ok) return

		setSaving(true)
		setError(null)
		try {
			await apiClient.revokeShare(nodeId)
			setShareDetail(null)
			setSelectedUsers([])
			setSuccessMsg(t('app:shareModal.revokedPrivateNotice'))
			showToast({ type: 'success', message: t('app:shareModal.revokedSuccess') })
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : t('app:shareModal.revokeFailed')
			setError(msg)
			showToast({ type: 'error', message: msg })
		} finally {
			setSaving(false)
		}
	}

	const getShareUrl = () => {
		if (!shareDetail?.share_token) return ''
		return `${window.location.origin}?share=${shareDetail.share_token}`
	}

	const handleCopy = () => {
		const url = getShareUrl()
		if (url) {
			void navigator.clipboard.writeText(url)
			setCopied(true)
			showToast({ type: 'success', message: t('app:shareModal.copiedLinkToast') })
			setTimeout(() => setCopied(false), 2000)
		}
	}

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
			<div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-neutral-900 dark:border dark:border-neutral-800">
				{/* Header */}
				<div className="flex items-center justify-between border-b border-gray-100 p-5 dark:border-neutral-800">
					<div className="flex items-center gap-3">
						{isFolder ? (
							<Folder className="size-6 shrink-0 text-amber-500" />
						) : (
							<FileText className="size-6 shrink-0 text-indigo-500" />
						)}
						<div>
							<h3 className="text-base font-bold text-gray-900 dark:text-white">
								{t('app:shareModal.title', { name: nodeName })}
							</h3>
							<p className="text-xs text-gray-500 dark:text-neutral-400">
								{t('app:shareModal.nodeMeta', {
									type: isFolder ? t('app:shareModal.folderType') : t('app:shareModal.fileType'),
									id: nodeId
								})}
							</p>
						</div>
					</div>
					<button
						type="button"
						onClick={onClose}
						aria-label={t('common:actions.close')}
						className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-neutral-800 dark:hover:text-white"
					>
						<X className="size-4" />
					</button>
				</div>

				{/* Tabs */}
				<div className="flex border-b border-gray-100 bg-gray-50/60 p-2 dark:border-neutral-800 dark:bg-neutral-900/60">
					<button
						type="button"
						onClick={() => {
							setActiveTab('PUBLIC_LINK')
							setError(null)
							setSuccessMsg(null)
						}}
						className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
							activeTab === 'PUBLIC_LINK'
								? 'bg-white text-indigo-600 shadow-sm dark:bg-neutral-800 dark:text-white'
								: 'text-gray-500 hover:text-gray-900 dark:text-neutral-400 dark:hover:text-white'
						}`}
					>
						<Link2 className="size-3.5" />
						<span>{t('app:shareModal.tabs.publicLink')}</span>
					</button>
					<button
						type="button"
						onClick={() => {
							setActiveTab('USER_GROUP')
							setError(null)
							setSuccessMsg(null)
						}}
						className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
							activeTab === 'USER_GROUP'
								? 'bg-white text-indigo-600 shadow-sm dark:bg-neutral-800 dark:text-white'
								: 'text-gray-500 hover:text-gray-900 dark:text-neutral-400 dark:hover:text-white'
						}`}
					>
						<Users className="size-3.5" />
						<span>{t('app:shareModal.tabs.userGroup')}</span>
					</button>
				</div>

				{/* Body Content */}
				<div className="flex-1 overflow-y-auto p-5 space-y-4">
					{error && (
						<div className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
							{error}
						</div>
					)}
					{successMsg && (
						<div className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
							{successMsg}
						</div>
					)}

					{loading ? (
						<div className="py-8 text-center text-xs text-gray-400">{t('app:shareModal.loading')}</div>
					) : (
						<>
							{shareDetail?.is_inherited && (
								<div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-xs text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-200">
									{t('app:shareModal.inheritedNotice')}{' '}
									<strong>{shareDetail.inherited_from_node_name || `#${shareDetail.inherited_from_node_id}`}</strong>.
									{' '}{t('app:shareModal.inheritedNoticeSuffix')}
								</div>
							)}
							{!shareDetail?.is_inherited && shareDetail?.has_parent_share && (
								<div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
									{t('app:shareModal.overrideNotice')}{' '}
									<strong>{shareDetail.parent_share_node_name || `#${shareDetail.parent_share_node_id}`}</strong>).
								</div>
							)}
							{activeTab === 'PUBLIC_LINK' ? (
						/* ================= TAB 1: PUBLIC LINK ================= */
						<div className="space-y-4">
							{shareDetail?.share_mode === 'PUBLIC_LINK' && shareDetail.share_token ? (
								<div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4 dark:border-indigo-950 dark:bg-indigo-950/20">
									<label htmlFor="share-public-url" className="block text-xs font-semibold text-indigo-900 dark:text-indigo-300">
										{t('app:shareModal.publicUrlLabel')}
									</label>
									<div className="mt-1.5 flex items-center gap-2">
										<input
											id="share-public-url"
											type="text"
											readOnly
											value={getShareUrl()}
											className="flex-1 rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs font-mono text-gray-700 outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
										/>
										<button
											type="button"
											onClick={handleCopy}
											className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700"
										>
											{copied ? (
												<span className="inline-flex items-center gap-1">
													<Check className="size-3.5" />
													<span>{t('common:actions.copied')}</span>
												</span>
											) : (
												t('common:actions.copy')
											)}
										</button>
									</div>
									<div className="mt-2 flex flex-wrap gap-2 text-[11px] text-gray-500 dark:text-neutral-400">
										<span>
											{t('app:shareModal.permissionSummary')}{' '}
											<strong>
												{shareDetail.permission === 'EDIT'
													? t('common:permissions.edit')
													: t('common:permissions.view')}
											</strong>
										</span>
										{shareDetail.is_inherited && (
											<span>{t('app:shareModal.inheritedBadge')}</span>
										)}
										{shareDetail.expires_at && (
											<span>{t('app:shareModal.expiresAt', { date: formatDateTime(shareDetail.expires_at, locale) })}</span>
										)}
									</div>
								</div>
							) : (
								<p className="text-xs text-gray-500 dark:text-neutral-400">
									{t('app:shareModal.publicHint')}
								</p>
							)}

							<div>
								<label htmlFor="share-public-permission" className="block text-xs font-semibold text-gray-700 dark:text-neutral-300">
									{t('app:shareModal.publicPermissionLabel')}
								</label>
								<select
									id="share-public-permission"
									value={publicPermission}
									onChange={(e) => setPublicPermission(e.target.value as 'VIEW' | 'EDIT')}
									className="mt-1.5 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"
								>
									<option value="VIEW">{t('app:shareModal.permissionViewOption')}</option>
									<option value="EDIT">{t('app:shareModal.permissionEditOption')}</option>
								</select>
							</div>

							{/* Expiration date */}
							<div className="grid grid-cols-2 gap-3">
								<div>
									<label htmlFor="share-expires-at" className="block text-xs font-semibold text-gray-700 dark:text-neutral-300">
										{t('app:shareModal.expiresAtLabel')}
									</label>
									<input
										id="share-expires-at"
										type="datetime-local"
										value={expiresAt}
										onChange={(e) => setExpiresAt(e.target.value)}
										className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-xs outline-none focus:border-indigo-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"
									/>
								</div>
								<div>
									<label htmlFor="share-max-access" className="block text-xs font-semibold text-gray-700 dark:text-neutral-300">
										{t('app:shareModal.maxAccessLabel')}
									</label>
									<input
										id="share-max-access"
										type="number"
										min={1}
										placeholder={t('app:shareModal.unlimitedPlaceholder')}
										value={maxAccessCount ?? ''}
										onChange={(e) => setMaxAccessCount(e.target.value ? Number(e.target.value) : undefined)}
										className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-xs outline-none focus:border-indigo-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"
									/>
								</div>
							</div>

							{isFolder && !shareDetail?.is_inherited && !shareDetail?.has_parent_share && (
								<p className="text-[11px] text-gray-500 dark:text-neutral-400">
									{t('app:shareModal.folderCascadeHint')}
								</p>
							)}

							<button
								type="button"
								disabled={saving}
								onClick={handleSavePublicLink}
								className="w-full rounded-xl bg-indigo-600 py-2.5 text-xs font-semibold text-white shadow-md shadow-indigo-600/20 hover:bg-indigo-700 disabled:opacity-50"
							>
								{saving
									? t('common:actions.saving')
									: shareDetail?.is_inherited
										? t('app:shareModal.overridePublicButton')
										: shareDetail?.share_mode === 'PUBLIC_LINK'
											? t('app:shareModal.updateLinkButton')
											: t('app:shareModal.createLinkButton')}
							</button>
						</div>
					) : (
						/* ================= TAB 2: USER GROUP ================= */
						<div className="space-y-4">
							{shareDetail?.share_mode === 'USER_GROUP' && shareDetail.share_token && (
								<div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4 dark:border-indigo-950 dark:bg-indigo-950/20">
									<label htmlFor="share-group-url" className="block text-xs font-semibold text-indigo-900 dark:text-indigo-300">
										{t('app:shareModal.groupUrlLabel')}
									</label>
									<div className="mt-1.5 flex items-center gap-2">
										<input
											id="share-group-url"
											type="text"
											readOnly
											value={getShareUrl()}
											className="flex-1 rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs font-mono text-gray-700 outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
										/>
										<button
											type="button"
											onClick={handleCopy}
											className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700"
										>
											{copied ? (
												<span className="inline-flex items-center gap-1">
													<Check className="size-3.5" />
													<span>{t('common:actions.copied')}</span>
												</span>
											) : (
												t('common:actions.copy')
											)}
										</button>
									</div>
									<div className="mt-2 flex flex-wrap gap-2 text-[11px] text-gray-500 dark:text-neutral-400">
										<span>
											{t('app:shareModal.permissionSummary')}{' '}
											<strong>
												{shareDetail.permission === 'EDIT'
													? t('common:permissions.edit')
													: t('common:permissions.view')}
											</strong>
										</span>
										<span>{t('app:shareModal.allowedUsersCount', { count: (shareDetail.users || []).length })}</span>
										<span>{t('app:shareModal.loginRequiredBadge')}</span>
										{shareDetail.is_inherited && (
											<span>{t('app:shareModal.inheritedBadge')}</span>
										)}
									</div>
								</div>
							)}

							<div>
								<label htmlFor="share-user-search" className="block text-xs font-semibold text-gray-700 dark:text-neutral-300">
									{t('app:shareModal.searchUserLabel')}
								</label>
								<div className="relative mt-1.5">
									<input
										id="share-user-search"
										type="text"
										value={userSearchQuery}
										onChange={(e) => setUserSearchQuery(e.target.value)}
										placeholder={t('app:shareModal.searchUserPlaceholder')}
										className="w-full rounded-xl border border-gray-300 bg-white px-3.5 py-2 text-xs outline-none focus:border-indigo-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"
									/>
									{isSearching && (
										<Loader2 className="absolute right-3 top-2.5 size-4 animate-spin text-gray-400" />
									)}
								</div>

								{/* Search Results Dropdown */}
								{searchResults.length > 0 && (
									<div className="mt-1.5 max-h-40 overflow-y-auto rounded-xl border border-gray-200 bg-white shadow-lg dark:border-neutral-700 dark:bg-neutral-800">
										{searchResults.map((u) => (
											<button
												key={u.id}
												type="button"
												onClick={() => handleAddUser(u)}
												className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-indigo-50 dark:hover:bg-neutral-700"
											>
												<div>
													<div className="font-semibold text-gray-900 dark:text-white">{u.username}</div>
													<div className="text-[11px] text-gray-500 dark:text-neutral-400">{u.email}</div>
												</div>
												<span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">{t('common:actions.add')}</span>
											</button>
										))}
									</div>
								)}
							</div>

							<div>
								<label htmlFor="share-user-permission" className="block text-xs font-semibold text-gray-700 dark:text-neutral-300">
									{t('app:shareModal.groupPermissionLabel')}
								</label>
								<select
									id="share-user-permission"
									value={userPermission}
									onChange={(e) => setUserPermission(e.target.value as 'VIEW' | 'EDIT')}
									className="mt-1.5 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"
								>
									<option value="VIEW">{t('app:shareModal.permissionViewOption')}</option>
									<option value="EDIT">{t('app:shareModal.permissionUserEditOption')}</option>
								</select>
							</div>

							{/* Selected users list */}
							<div>
								<label className="block text-xs font-semibold text-gray-700 dark:text-neutral-300">
									{t('app:shareModal.selectedUsersLabel', { count: selectedUsers.length })}
								</label>
								{selectedUsers.length === 0 ? (
									<div className="mt-1 rounded-xl border border-dashed border-gray-200 p-4 text-center text-xs text-gray-400 dark:border-neutral-800">
										{t('app:shareModal.noUsersSelected')}
									</div>
								) : (
									<div className="mt-1.5 max-h-36 overflow-y-auto space-y-1.5">
										{selectedUsers.map((u) => (
											<div
												key={u.id}
												className="flex items-center justify-between rounded-xl bg-gray-50 px-3 py-2 text-xs dark:bg-neutral-800"
											>
												<div className="flex items-center gap-2">
													<div className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-100 text-[10px] font-bold text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300">
														{u.username.charAt(0).toUpperCase()}
													</div>
													<div>
														<span className="font-semibold text-gray-800 dark:text-neutral-200">{u.username}</span>
														{u.email && <span className="ml-1 text-[11px] text-gray-400">({u.email})</span>}
													</div>
												</div>
												<button
													type="button"
													onClick={() => handleRemoveUser(u.id)}
													className="text-xs text-rose-500 hover:text-rose-700"
												>
													{t('common:actions.delete')}
												</button>
											</div>
										))}
									</div>
								)}
							</div>

							{isFolder && !shareDetail?.is_inherited && !shareDetail?.has_parent_share && (
								<p className="text-[11px] text-gray-500 dark:text-neutral-400">
									{t('app:shareModal.folderCascadeHint')}
								</p>
							)}

							<button
								type="button"
								disabled={saving || selectedUsers.length === 0}
								onClick={handleSaveUserGroup}
								className="w-full rounded-xl bg-indigo-600 py-2.5 text-xs font-semibold text-white shadow-md shadow-indigo-600/20 hover:bg-indigo-700 disabled:opacity-50"
							>
								{saving
									? t('common:actions.saving')
									: shareDetail?.is_inherited
										? t('app:shareModal.overrideUserButton')
										: t('app:shareModal.saveUserButton')}
							</button>
						</div>
					)}
						</>
					)}
				</div>

				{/* Footer */}
				<div className="flex items-center justify-between border-t border-gray-100 bg-gray-50/50 p-4 dark:border-neutral-800 dark:bg-neutral-900/50">
					{shareDetail?.share_mode && shareDetail.share_mode !== 'PRIVATE' ? (
						<button
							type="button"
							onClick={handleRevokeShare}
							disabled={saving}
							className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600 hover:text-rose-700 dark:text-rose-400"
						>
							<Lock className="size-3.5" />
							<span>
								{!shareDetail.is_inherited && shareDetail.has_parent_share
									? t('app:shareModal.reuseParentButton', {
											parentName: shareDetail.parent_share_node_name || t('app:shareModal.parentFolderFallback')
										})
									: t('app:shareModal.revokeToPrivateButton')}
							</span>
						</button>
					) : (
						<span className="text-[11px] text-gray-400">{t('app:shareModal.privateStatus')}</span>
					)}
					<button
						type="button"
						onClick={onClose}
						className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
					>
						{t('common:actions.close')}
					</button>
				</div>
			</div>
		</div>
	)
}
