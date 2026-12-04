import React, { useEffect, useState, useCallback, useRef } from 'react'
import {
	AlertTriangle,
	ArrowLeft,
	ArrowRight,
	Cloud,
	Download,
	FileText,
	Folder,
	FolderPlus,
	Loader2,
	LogOut,
	ShieldAlert,
	Upload
} from 'lucide-react'
import { ApiRequestError, apiClient, triggerBlobDownload } from '../../adapters/agentic-cloud/api-client'
import { calculateSha256 } from '../../adapters/agentic-cloud/hash'
import { useAuth } from '../context/AuthContext'
import { useNotification } from '../context/NotificationContext'
import { AuthModal } from './AuthModal'
import type { NodeResponse, PublicShareInfoResponse } from '../../adapters/agentic-cloud/types'

function formatBytes(bytes?: number | null): string {
	if (!bytes || bytes <= 0) return '0 B'
	const units = ['B', 'KB', 'MB', 'GB', 'TB']
	const i = Math.floor(Math.log(bytes) / Math.log(1024))
	return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`
}

export const PublicShareView: React.FC<{
	shareToken: string
	onBackHome: () => void
}> = ({ shareToken, onBackHome }) => {
	const { user, isLoading: authLoading, logout } = useAuth()
	const { showToast } = useNotification()
	const [info, setInfo] = useState<PublicShareInfoResponse | null>(null)
	const [loading, setLoading] = useState(true)
	const [authRequired, setAuthRequired] = useState(false)
	const [accessDenied, setAccessDenied] = useState<string | null>(null)
	const [error, setError] = useState<string | null>(null)

	// Folder browsing & ZIP download state (if shared item is a folder)
	const [folderNodes, setFolderNodes] = useState<NodeResponse[]>([])
	const [loadingNodes, setLoadingNodes] = useState(false)
	const [currentFolderId, setCurrentFolderId] = useState<string | undefined>(undefined)
	const [folderStack, setFolderStack] = useState<Array<{ id: string; name: string }>>([])
	const [selectedIds, setSelectedIds] = useState<string[]>([])
	const [downloadingZip, setDownloadingZip] = useState(false)

	// EDIT actions state (create folder + upload files)
	const [showCreateFolder, setShowCreateFolder] = useState(false)
	const [newFolderName, setNewFolderName] = useState('')
	const [creatingFolder, setCreatingFolder] = useState(false)
	const [uploadingFiles, setUploadingFiles] = useState(false)
	const fileInputRef = useRef<HTMLInputElement | null>(null)
	const uploadRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

	const viewerKey = user?.id ?? 'anonymous'
	const lastViewerKeyRef = useRef<string>(viewerKey)
	const canEdit = Boolean(info?.is_owner || info?.permission === 'EDIT')

	// Load share info (waits until auth state initialization settles)
	const loadShareInfo = useCallback(async () => {
		if (authLoading) return
		if (lastViewerKeyRef.current !== viewerKey) {
			lastViewerKeyRef.current = viewerKey
			setCurrentFolderId(undefined)
			setFolderStack([])
			setFolderNodes([])
			setSelectedIds([])
			setShowCreateFolder(false)
			setNewFolderName('')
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
				throw new Error(res.message || 'Không tìm thấy liên kết chia sẻ hoặc đã hết hạn')
			}
		} catch (err: unknown) {
			if (err instanceof ApiRequestError) {
				if (err.status === 401) {
					setAuthRequired(true)
					return
				}
				if (err.status === 403) {
					setAccessDenied(err.message || 'Bạn không có quyền truy cập liên kết chia sẻ này')
					return
				}
			}
			setError(err instanceof Error ? err.message : 'Liên kết không tồn tại hoặc đã hết hạn')
		} finally {
			setLoading(false)
		}
	}, [shareToken, authLoading, viewerKey])

	useEffect(() => {
		setCurrentFolderId(undefined)
		setFolderStack([])
		setSelectedIds([])
		setShowCreateFolder(false)
		setNewFolderName('')
	}, [shareToken])

	useEffect(() => {
		void loadShareInfo()
	}, [loadShareInfo])

	useEffect(() => {
		return () => {
			if (uploadRefreshTimerRef.current) {
				clearTimeout(uploadRefreshTimerRef.current)
			}
		}
	}, [])

	// Load child nodes if it's a folder
	const loadNodes = useCallback(async () => {
		if (!info?.is_folder) return
		setLoadingNodes(true)
		try {
			const res = await apiClient.getPublicShareNodes(shareToken, currentFolderId)
			if (res.success && res.data) {
				const loaded = res.data.content || []
				setFolderNodes(loaded)
				const validIds = new Set(loaded.map((node) => String(node.id)))
				setSelectedIds((prev) => prev.filter((id) => validIds.has(id)))
			}
		} catch (err: unknown) {
			console.error('Lỗi tải danh sách tệp con:', err)
		} finally {
			setLoadingNodes(false)
		}
	}, [info?.is_folder, shareToken, currentFolderId])

	useEffect(() => {
		void loadNodes()
	}, [loadNodes])

	const toggleSelect = (nodeId: number | string) => {
		const key = String(nodeId)
		setSelectedIds((prev) => (prev.includes(key) ? prev.filter((id) => id !== key) : [...prev, key]))
	}

	const toggleSelectAll = () => {
		if (folderNodes.length === 0) return
		const allSelected = folderNodes.every((child) => selectedIds.includes(String(child.id)))
		setSelectedIds(allSelected ? [] : folderNodes.map((child) => String(child.id)))
	}

	const enterSubfolder = (child: NodeResponse) => {
		const childId = String(child.id)
		setFolderStack((prev) => [...prev, { id: childId, name: child.name }])
		setCurrentFolderId(childId)
		setSelectedIds([])
	}

	const navigateBack = () => {
		setSelectedIds([])
		setFolderStack((prev) => {
			const next = prev.slice(0, -1)
			const top = next[next.length - 1]
			setCurrentFolderId(top?.id)
			return next
		})
	}

	const navigateRoot = () => {
		setFolderStack([])
		setCurrentFolderId(undefined)
		setSelectedIds([])
	}

	// Download single file
	const handleDownload = async (nodeId?: number | string) => {
		if (!info) return
		try {
			const targetId = nodeId ?? info.node_id
			showToast({ type: 'info', message: 'Đang tạo liên kết tải xuống...' })
			const res = await apiClient.getPublicDownloadUrl(shareToken, targetId)
			const downloadUrl = res.data?.download_url ?? res.data?.url
			if (res.success && downloadUrl) {
				const a = document.createElement('a')
				a.href = downloadUrl
				a.download = res.data?.file_name || info.node_name || 'download'
				a.target = '_blank'
				document.body.appendChild(a)
				a.click()
				a.remove()
				showToast({ type: 'success', message: 'Bắt đầu tải xuống tệp' })
			}
		} catch (err: unknown) {
			showToast({ type: 'error', message: err instanceof Error ? err.message : 'Tải xuống thất bại' })
		}
	}

	const handleDownloadFolder = async (subFolderId?: number | string, label?: string) => {
		if (downloadingZip) return
		setDownloadingZip(true)
		try {
			const targetLabel = label || folderStack[folderStack.length - 1]?.name || info?.node_name || 'folder'
			showToast({ type: 'info', message: `Đang nén và tải thư mục "${targetLabel}"...` })
			const archive = await apiClient.downloadPublicFolderZip(shareToken, subFolderId)
			triggerBlobDownload(archive.blob, archive.fileName)
			showToast({ type: 'success', message: `Tải xuống hoàn tất: ${archive.fileName}` })
		} catch (err: unknown) {
			showToast({ type: 'error', message: err instanceof Error ? err.message : 'Tải thư mục thất bại' })
		} finally {
			setDownloadingZip(false)
		}
	}

	const handleDownloadSelected = async () => {
		if (selectedIds.length === 0 || downloadingZip) return
		setDownloadingZip(true)
		try {
			const archiveBase = folderStack[folderStack.length - 1]?.name || info?.node_name
			showToast({ type: 'info', message: `Đang đóng gói ${selectedIds.length} mục thành tệp ZIP...` })
			const archive = await apiClient.downloadPublicNodesZip(shareToken, selectedIds, archiveBase)
			triggerBlobDownload(archive.blob, archive.fileName)
			showToast({ type: 'success', message: `Tải xuống hoàn tất: ${archive.fileName}` })
			setSelectedIds([])
		} catch (err: unknown) {
			showToast({ type: 'error', message: err instanceof Error ? err.message : 'Tải nhiều tệp thất bại' })
		} finally {
			setDownloadingZip(false)
		}
	}

	// Create subfolder (EDIT permission)
	const handleCreateFolderSubmit = async (e: React.FormEvent) => {
		e.preventDefault()
		const trimmed = newFolderName.trim()
		if (!trimmed || creatingFolder) return
		setCreatingFolder(true)
		try {
			const parentId = currentFolderId ?? info?.node_id
			const res = await apiClient.createSharedFolder(shareToken, trimmed, parentId)
			if (res.success) {
				showToast({ type: 'success', message: `Đã tạo thư mục "${trimmed}"` })
				setNewFolderName('')
				setShowCreateFolder(false)
				await loadNodes()
			}
		} catch (err: unknown) {
			showToast({ type: 'error', message: err instanceof Error ? err.message : 'Tạo thư mục thất bại' })
		} finally {
			setCreatingFolder(false)
		}
	}

	// Upload files (EDIT permission)
	const handleFileUploadChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
		const files = e.target.files ? Array.from(e.target.files) : []
		e.target.value = ''
		if (files.length === 0 || uploadingFiles) return

		setUploadingFiles(true)
		try {
			const targetParentId = currentFolderId ?? (info?.node_id !== undefined ? String(info.node_id) : undefined)
			const fileMeta = await Promise.all(
				files.map(async (file) => ({
					name: file.name,
					size: file.size,
					hash: await calculateSha256(file),
					mime_type: file.type || 'application/octet-stream',
					...(targetParentId ? { parent_id: targetParentId } : {})
				}))
			)

			const res = await apiClient.getSharedUploadUrls(shareToken, fileMeta)
			const presignedList = res.data?.presigned_urls || []
			let hadAsyncUpload = false

			for (let idx = 0; idx < files.length; idx++) {
				const file = files[idx]
				const item = presignedList[idx]
				if (item && !item.instant_uploaded && item.url) {
					hadAsyncUpload = true
					const putRes = await fetch(item.url, {
						method: 'PUT',
						headers: {
							'Content-Type': file.type || 'application/octet-stream'
						},
						body: file
					})
					if (!putRes.ok) {
						throw new Error(`Tải lên tệp "${file.name}" thất bại (${putRes.status})`)
					}
				}
			}

			showToast({
				type: 'success',
				message: files.length === 1 ? `Đã tải lên "${files[0].name}"` : `Đã tải lên ${files.length} tệp thành công`
			})
			await loadNodes()
			if (hadAsyncUpload) {
				if (uploadRefreshTimerRef.current) {
					clearTimeout(uploadRefreshTimerRef.current)
				}
				uploadRefreshTimerRef.current = setTimeout(() => {
					void loadNodes()
				}, 800)
			}
		} catch (err: unknown) {
			showToast({ type: 'error', message: err instanceof Error ? err.message : 'Tải tệp lên thất bại' })
		} finally {
			setUploadingFiles(false)
		}
	}

	const permissionLabel = info?.is_owner
		? 'Chủ sở hữu (Toàn quyền)'
		: info?.permission === 'EDIT'
			? 'Cho phép chỉnh sửa'
			: 'Chỉ xem'

	return (
		<div className="flex min-h-screen w-full flex-col bg-gray-50 dark:bg-neutral-950">
			{/* Navbar */}
			<header className="flex h-16 items-center justify-between border-b border-gray-200 bg-white px-6 dark:border-neutral-800 dark:bg-neutral-900">
				<div className="flex items-center gap-3">
					<div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 font-bold text-white shadow-md shadow-indigo-600/30">
						<Cloud className="size-5" />
					</div>
					<div>
						<h1 className="text-base font-bold text-gray-900 dark:text-white">Agentic Cloud - Lưu trữ đám mây</h1>
						<p className="text-xs text-gray-400">
							{info?.share_mode === 'USER_GROUP' || authRequired || accessDenied
								? 'Liên kết chia sẻ riêng tư (kiểm tra quyền)'
								: 'Liên kết chia sẻ công khai'}
						</p>
					</div>
				</div>

				<div className="flex items-center gap-2">
					{user && (
						<span className="hidden text-xs text-gray-500 sm:inline dark:text-neutral-400">
							Tài khoản: <strong className="text-gray-700 dark:text-neutral-200">{user.username}</strong>
						</span>
					)}
					<button
						type="button"
						onClick={onBackHome}
						className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 px-3.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
					>
						<span>Về trang chủ</span>
						<ArrowRight className="size-3.5" />
					</button>
				</div>
			</header>

			{/* Main Content */}
			<main className="flex flex-1 items-center justify-center p-6">
				{authLoading || loading ? (
					<div className="text-center text-xs text-gray-400">
						<div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-4 border-indigo-600 border-t-transparent" />
						Đang kiểm tra liên kết chia sẻ...
					</div>
				) : authRequired ? (
					<div className="flex w-full max-w-md flex-col items-center gap-4">
						<div className="w-full rounded-2xl border border-indigo-200 bg-indigo-50 p-4 text-center text-xs text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-200">
							Liên kết này chỉ dành cho người dùng được cấp quyền. Vui lòng đăng nhập để kiểm tra quyền truy cập.
						</div>
						<AuthModal />
					</div>
				) : accessDenied ? (
					<div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-8 text-center shadow-lg dark:border-neutral-800 dark:bg-neutral-900">
						<ShieldAlert className="mx-auto size-10 text-rose-500" />
						<h2 className="mt-3 text-lg font-bold text-gray-900 dark:text-white">Bạn không có quyền truy cập</h2>
						<p className="mt-1 text-xs text-gray-500 dark:text-neutral-400">{accessDenied}</p>
						{user?.username && (
							<p className="mt-2 text-[11px] text-gray-400">
								Đang đăng nhập với tài khoản: <strong>{user.username}</strong>
							</p>
						)}
						<div className="mt-6 flex flex-wrap items-center justify-center gap-2">
							<button
								type="button"
								onClick={() => {
									logout()
								}}
								className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
							>
								<LogOut className="size-3.5" />
								<span>Đăng nhập tài khoản khác</span>
							</button>
							<button
								type="button"
								onClick={onBackHome}
								className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
							>
								Về trang chủ
							</button>
						</div>
					</div>
				) : error ? (
					<div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-8 text-center shadow-lg dark:border-neutral-800 dark:bg-neutral-900">
						<AlertTriangle className="mx-auto size-10 text-amber-500" />
						<h2 className="mt-3 text-lg font-bold text-gray-900 dark:text-white">Không thể truy cập</h2>
						<p className="mt-1 text-xs text-gray-500 dark:text-neutral-400">{error}</p>
						<button
							type="button"
							onClick={onBackHome}
							className="mt-6 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
						>
							Quay lại trang chủ
						</button>
					</div>
				) : info ? (
					/* Shared Item Content */
					<div className="w-full max-w-2xl rounded-2xl border border-gray-200 bg-white p-6 shadow-xl dark:border-neutral-800 dark:bg-neutral-900">
						{/* Item Header */}
						<div className="flex flex-wrap items-start justify-between gap-4 border-b border-gray-100 pb-5 dark:border-neutral-800">
							<div className="flex items-center gap-3">
								{info.is_folder ? (
									<Folder className="size-10 shrink-0 text-amber-500" />
								) : (
									<FileText className="size-10 shrink-0 text-indigo-500" />
								)}
								<div>
									<h2 className="text-lg font-bold text-gray-900 dark:text-white">{info.node_name}</h2>
									<div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-neutral-400">
										<span>{info.is_folder ? 'Thư mục' : formatBytes(info.size_bytes)}</span>
										<span>• Chia sẻ bởi: <strong className="text-gray-700 dark:text-neutral-200">{info.owner_display_name || info.owner_name || 'Người dùng'}</strong></span>
										<span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
											{permissionLabel}
										</span>
									</div>
								</div>
							</div>

							<div className="flex flex-wrap items-center gap-2">
								{info.is_folder && canEdit && (
									<>
										<button
											type="button"
											onClick={() => setShowCreateFolder((prev) => !prev)}
											className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300"
										>
											<FolderPlus className="size-3.5" />
											<span>Tạo thư mục mới</span>
										</button>
										<button
											type="button"
											disabled={uploadingFiles}
											onClick={() => fileInputRef.current?.click()}
											className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300"
										>
											{uploadingFiles ? (
												<Loader2 className="size-3.5 animate-spin" />
											) : (
												<Upload className="size-3.5" />
											)}
											<span>{uploadingFiles ? 'Đang tải lên...' : 'Tải tệp lên'}</span>
										</button>
										<input
											ref={fileInputRef}
											type="file"
											multiple
											onChange={handleFileUploadChange}
											className="hidden"
											aria-label="Chọn tệp để tải lên"
										/>
									</>
								)}

								{!info.is_folder ? (
									<button
										type="button"
										onClick={() => {
											void handleDownload()
										}}
										className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-600/20 hover:bg-indigo-700"
									>
										<span>Tải xuống</span>
										<Download className="size-3.5" />
									</button>
								) : (
									<button
										type="button"
										onClick={() => {
											void handleDownloadFolder(currentFolderId)
										}}
										disabled={downloadingZip}
										className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-600/20 hover:bg-indigo-700 disabled:opacity-50"
									>
										<Download className="size-3.5" />
										<span>{downloadingZip ? 'Đang tải...' : 'Tải thư mục (.zip)'}</span>
									</button>
								)}
							</div>
						</div>

						{/* Inline Create Folder Form (EDIT only) */}
						{info.is_folder && canEdit && showCreateFolder && (
							<form
								onSubmit={handleCreateFolderSubmit}
								className="mt-4 flex items-center gap-2 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3 dark:border-indigo-950 dark:bg-indigo-950/20"
							>
								<input
									type="text"
									required
									autoFocus
									placeholder="Nhập tên thư mục mới..."
									value={newFolderName}
									onChange={(e) => setNewFolderName(e.target.value)}
									className="flex-1 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-indigo-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"
								/>
								<button
									type="submit"
									disabled={creatingFolder || !newFolderName.trim()}
									className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
								>
									{creatingFolder ? 'Đang tạo...' : 'Tạo'}
								</button>
								<button
									type="button"
									onClick={() => {
										setShowCreateFolder(false)
										setNewFolderName('')
									}}
									className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-600 hover:bg-gray-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
								>
									Hủy
								</button>
							</form>
						)}

						{/* Folder children list */}
						{info.is_folder && (
							<div className="mt-5">
								<div className="mb-3 flex flex-wrap items-center justify-between gap-2">
									<div className="flex flex-wrap items-center gap-2 text-xs">
										{folderStack.length > 0 && (
											<button
												type="button"
												onClick={navigateBack}
												className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1 font-semibold text-gray-700 hover:bg-gray-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
											>
												<ArrowLeft className="size-3" />
												<span>Quay lại</span>
											</button>
										)}
										<button
											type="button"
											onClick={navigateRoot}
											className="font-semibold text-gray-700 hover:text-indigo-600 dark:text-neutral-300"
										>
											{info.node_name}
										</button>
										{folderStack.map((segment) => (
											<span key={segment.id} className="text-gray-400">
												/ <span className="font-medium text-gray-600 dark:text-neutral-300">{segment.name}</span>
											</span>
										))}
										<span className="text-gray-400">({folderNodes.length} mục)</span>
									</div>

									{folderNodes.length > 0 && (
										<div className="flex flex-wrap items-center gap-2">
											<button
												type="button"
												onClick={toggleSelectAll}
												className="rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
											>
												{folderNodes.every((child) => selectedIds.includes(String(child.id)))
													? 'Bỏ chọn tất cả'
													: 'Chọn tất cả'}
											</button>
											{selectedIds.length > 0 && (
												<button
													type="button"
													onClick={() => {
														void handleDownloadSelected()
													}}
													disabled={downloadingZip}
													className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
												>
													<Download className="size-3" />
													<span>{downloadingZip ? 'Đang tải...' : `Tải đã chọn (${selectedIds.length}) (.zip)`}</span>
												</button>
											)}
										</div>
									)}
								</div>

								{loadingNodes ? (
									<div className="py-8 text-center text-xs text-gray-400">Đang tải danh sách tệp...</div>
								) : folderNodes.length === 0 ? (
									<div className="rounded-xl border border-dashed border-gray-200 p-8 text-center text-xs text-gray-400 dark:border-neutral-800">
										Thư mục này hiện đang trống.
									</div>
								) : (
									<div className="divide-y divide-gray-100 rounded-xl border border-gray-200 dark:divide-neutral-800 dark:border-neutral-800">
										{folderNodes.map((child) => {
											const isSelected = selectedIds.includes(String(child.id))
											return (
												<div
													key={child.id}
													className="flex items-center justify-between gap-2 p-3 text-xs transition hover:bg-gray-50 dark:hover:bg-neutral-800/60"
												>
													<div className="flex items-center gap-2.5">
														<input
															type="checkbox"
															checked={isSelected}
															onChange={() => toggleSelect(child.id)}
															aria-label={`Chọn ${child.name}`}
															className="size-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
														/>
														{child.is_folder ? (
															<Folder className="size-4 shrink-0 text-amber-500" />
														) : (
															<FileText className="size-4 shrink-0 text-indigo-500" />
														)}
														<div>
															<div className="font-semibold text-gray-900 dark:text-white">{child.name}</div>
															<div className="text-[11px] text-gray-400">
																{child.is_folder ? 'Thư mục' : formatBytes(child.size_bytes)}
															</div>
														</div>
													</div>

													{child.is_folder ? (
														<div className="flex items-center gap-2">
															<button
																type="button"
																onClick={() => {
																	void handleDownloadFolder(child.id, child.name)
																}}
																disabled={downloadingZip}
																className="inline-flex items-center gap-1 rounded-lg bg-gray-100 px-2.5 py-1 text-xs font-semibold text-gray-700 hover:bg-indigo-50 hover:text-indigo-600 disabled:opacity-50 dark:bg-neutral-800 dark:text-neutral-300"
															>
																<span>Tải ZIP</span>
																<Download className="size-3" />
															</button>
															<button
																type="button"
																onClick={() => enterSubfolder(child)}
																className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
															>
																<span>Mở</span>
																<ArrowRight className="size-3" />
															</button>
														</div>
													) : (
														<button
															type="button"
															onClick={() => {
																void handleDownload(child.id)
															}}
															className="inline-flex items-center gap-1 rounded-lg bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-700 hover:bg-indigo-50 hover:text-indigo-600 dark:bg-neutral-800 dark:text-neutral-300"
														>
															<span>Tải về</span>
															<Download className="size-3" />
														</button>
													)}
												</div>
											)
										})}
									</div>
								)}
							</div>
						)}
					</div>
				) : null}
			</main>
		</div>
	)
}
