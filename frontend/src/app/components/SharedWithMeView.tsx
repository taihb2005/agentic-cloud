import React, { useEffect, useState, useCallback } from 'react'
import { ArrowRight, Download, FileText, Folder, FolderOpen, Loader2, RefreshCw } from 'lucide-react'
import { apiClient, triggerBlobDownload } from '../../adapters/agentic-cloud/api-client'
import { useNotification } from '../context/NotificationContext'
import type { DownloadUrlsResponse, SharedWithMeNodeResponse } from '../../adapters/agentic-cloud/types'

function formatBytes(bytes?: number | null): string {
	if (!bytes || bytes <= 0) return '0 B'
	const units = ['B', 'KB', 'MB', 'GB', 'TB']
	const i = Math.floor(Math.log(bytes) / Math.log(1024))
	return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`
}

export const SharedWithMeView: React.FC<{
	onOpenShareLink?: (shareToken: string) => void
}> = ({ onOpenShareLink }) => {
	const { showToast } = useNotification()
	const [items, setItems] = useState<SharedWithMeNodeResponse[]>([])
	const [loading, setLoading] = useState(true)
	const [error, setError] = useState<string | null>(null)
	const [searchName, setSearchName] = useState('')
	const [selectedIds, setSelectedIds] = useState<string[]>([])
	const [downloadingZip, setDownloadingZip] = useState(false)

	const loadSharedNodes = useCallback(async () => {
		setLoading(true)
		setError(null)
		try {
			const res = await apiClient.getSharedWithMe({
				name: searchName.trim() || undefined
			})
			if (res.success && res.data) {
				const loaded = res.data.content || []
				setItems(loaded)
				const validIds = new Set(loaded.map((item) => String(item.node_id)))
				setSelectedIds((prev) => prev.filter((id) => validIds.has(id)))
			}
		} catch (err: unknown) {
			setError(err instanceof Error ? err.message : 'Không thể tải danh sách chia sẻ')
		} finally {
			setLoading(false)
		}
	}, [searchName])

	useEffect(() => {
		void loadSharedNodes()
	}, [loadSharedNodes])

	const toggleSelect = (nodeId: number | string) => {
		const key = String(nodeId)
		setSelectedIds((prev) => (prev.includes(key) ? prev.filter((id) => id !== key) : [...prev, key]))
	}

	const toggleSelectAll = () => {
		if (items.length === 0) return
		const allSelected = items.every((item) => selectedIds.includes(String(item.node_id)))
		if (allSelected) {
			setSelectedIds([])
		} else {
			setSelectedIds(items.map((item) => String(item.node_id)))
		}
	}

	const handleDownloadFile = async (node: SharedWithMeNodeResponse) => {
		try {
			showToast({
				type: 'info',
				message: `Bắt đầu tải về "${node.name}"...`
			})
			const res = await apiClient.post<DownloadUrlsResponse>(
				'/api/v1/storage-service/files/download-urls',
				{ files: [{ node_id: String(node.node_id) }] },
				{
					'Content-Disposition': 'attachment',
					'X-Download': 'true'
				}
			)
			if (res.success && res.data?.download_urls?.length) {
				const downloadUrl = res.data.download_urls[0].url
				const a = document.createElement('a')
				a.href = downloadUrl
				a.download = node.name
				a.target = '_blank'
				document.body.appendChild(a)
				a.click()
				a.remove()
				showToast({
					type: 'success',
					message: `Tải xuống hoàn tất: ${node.name}`
				})
			}
		} catch (err: unknown) {
			showToast({
				type: 'error',
				message: err instanceof Error ? err.message : 'Tải xuống thất bại'
			})
		}
	}

	const handleDownloadFolder = async (node: SharedWithMeNodeResponse) => {
		if (downloadingZip) return
		setDownloadingZip(true)
		try {
			showToast({
				type: 'info',
				message: `Đang nén và tải thư mục "${node.name}"...`
			})
			const archive = await apiClient.downloadFolderZip(node.node_id)
			triggerBlobDownload(archive.blob, archive.fileName)
			showToast({
				type: 'success',
				message: `Tải xuống hoàn tất: ${archive.fileName}`
			})
		} catch (err: unknown) {
			showToast({
				type: 'error',
				message: err instanceof Error ? err.message : 'Tải thư mục thất bại'
			})
		} finally {
			setDownloadingZip(false)
		}
	}

	const handleDownloadSelected = async () => {
		if (selectedIds.length === 0 || downloadingZip) return
		setDownloadingZip(true)
		try {
			showToast({
				type: 'info',
				message: `Đang đóng gói ${selectedIds.length} mục thành tệp ZIP...`
			})
			const archive = await apiClient.downloadNodesZip(selectedIds)
			triggerBlobDownload(archive.blob, archive.fileName)
			showToast({
				type: 'success',
				message: `Tải xuống hoàn tất: ${archive.fileName}`
			})
			setSelectedIds([])
		} catch (err: unknown) {
			showToast({
				type: 'error',
				message: err instanceof Error ? err.message : 'Tải nhiều tệp thất bại'
			})
		} finally {
			setDownloadingZip(false)
		}
	}

	return (
		<div className="flex h-full w-full flex-col overflow-hidden bg-white p-6 dark:bg-neutral-900">
			{/* Top bar */}
			<div className="mb-6 flex flex-wrap items-center justify-between gap-4">
				<div>
					<h2 className="text-xl font-bold tracking-tight text-gray-900 dark:text-white">
						Được chia sẻ với tôi
					</h2>
					<p className="mt-1 text-xs text-gray-500 dark:text-neutral-400">
						Các tệp và thư mục người khác đã chia sẻ cho bạn
					</p>
				</div>

				<div className="flex flex-wrap items-center gap-2">
					{selectedIds.length > 0 && (
						<>
							<button
								type="button"
								onClick={() => setSelectedIds([])}
								className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
							>
								Bỏ chọn ({selectedIds.length})
							</button>
							<button
								type="button"
								onClick={() => {
									void handleDownloadSelected()
								}}
								disabled={downloadingZip}
								className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
							>
								<Download className="size-3.5" />
								<span>{downloadingZip ? 'Đang tải...' : `Tải đã chọn (${selectedIds.length}) (.zip)`}</span>
							</button>
						</>
					)}
					{items.length > 0 && (
						<button
							type="button"
							onClick={toggleSelectAll}
							className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
						>
							{items.every((item) => selectedIds.includes(String(item.node_id)))
								? 'Bỏ chọn tất cả'
								: 'Chọn tất cả'}
						</button>
					)}
					<input
						type="text"
						placeholder="Tìm kiếm tệp được chia sẻ..."
						value={searchName}
						onChange={(e) => setSearchName(e.target.value)}
						className="rounded-xl border border-gray-300 bg-white px-3.5 py-2 text-xs outline-none focus:border-indigo-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"
					/>
					<button
						type="button"
						disabled={loading}
						onClick={() => {
							void loadSharedNodes()
						}}
						className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--fb-text)] transition-colors hover:bg-[var(--fb-surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] disabled:opacity-60"
					>
						<RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
						<span>Làm mới</span>
					</button>
				</div>
			</div>

			{error && (
				<div role="alert" className="mb-4 rounded-xl bg-rose-50 p-3 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
					{error}
				</div>
			)}

			{loading && items.length > 0 && (
				<div role="status" aria-live="polite" className="mb-3 flex items-center gap-2 text-xs font-medium text-[var(--fb-muted)]">
					<Loader2 className="size-3.5 animate-spin text-[var(--fb-accent)]" />
					<span>Đang cập nhật danh sách được chia sẻ...</span>
				</div>
			)}

			{/* List */}
			<div className="flex-1 min-h-0 overflow-y-auto">
				{loading && items.length === 0 ? (
					<div role="status" aria-live="polite" className="flex h-48 items-center justify-center gap-2 text-xs text-[var(--fb-muted)]">
						<Loader2 className="size-4 animate-spin text-[var(--fb-accent)]" />
						<span>Đang tải danh sách được chia sẻ...</span>
					</div>
				) : items.length === 0 ? (
					<div className="flex h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 text-center dark:border-neutral-800">
						<FolderOpen className="size-10 text-gray-400 dark:text-neutral-500" />
						<p className="mt-2 text-sm font-semibold text-gray-700 dark:text-neutral-300">
							Chưa có tệp nào được chia sẻ với bạn
						</p>
						<p className="text-xs text-gray-400">
							Tài liệu người khác chia sẻ cho bạn sẽ hiện ở đây.
						</p>
					</div>
				) : (
					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
						{items.map((item) => {
							const isSelected = selectedIds.includes(String(item.node_id))
							return (
								<div
									key={item.node_id}
									className={`flex flex-col justify-between rounded-2xl border bg-white p-4 shadow-sm transition hover:shadow-md dark:bg-neutral-800/60 ${
										isSelected
											? 'border-indigo-500 ring-1 ring-indigo-500 dark:border-indigo-400'
											: 'border-gray-200 dark:border-neutral-800'
									}`}
								>
									<div>
										<div className="flex items-start justify-between gap-2">
											<div className="flex items-center gap-2.5">
												<input
													type="checkbox"
													checked={isSelected}
													onChange={() => toggleSelect(item.node_id)}
													aria-label={`Chọn ${item.name}`}
													className="size-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
												/>
												{item.is_folder ? (
													<Folder className="size-6 shrink-0 text-amber-500" />
												) : (
													<FileText className="size-6 shrink-0 text-indigo-500" />
												)}
												<div>
													<h4 className="text-sm font-semibold text-gray-900 line-clamp-1 dark:text-white" title={item.name}>
														{item.name}
													</h4>
													<div className="text-[11px] text-gray-400">
														{item.is_folder ? 'Thư mục' : formatBytes(item.size_bytes)}
													</div>
												</div>
											</div>
											<span
												className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
													item.permission === 'EDIT'
														? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
														: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
												}`}
											>
												{item.permission === 'EDIT' ? 'Chỉnh sửa' : 'Chỉ xem'}
											</span>
										</div>

										<div className="mt-4 border-t border-gray-100 pt-3 text-[11px] text-gray-500 dark:border-neutral-700 dark:text-neutral-400 space-y-1">
											<div>
												Người chia sẻ:{' '}
												<strong className="text-gray-800 dark:text-neutral-200">
													{item.owner?.username || 'Chủ sở hữu'}
												</strong>
											</div>
											{item.shared_at && (
												<div>
													Ngày chia sẻ: {new Date(item.shared_at).toLocaleDateString('vi-VN')}
												</div>
											)}
										</div>
									</div>

									<div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3 dark:border-neutral-700">
										{item.is_folder ? (
											<div className="flex flex-wrap items-center gap-2">
												{item.share_token && onOpenShareLink && (
													<button
														type="button"
														onClick={() => onOpenShareLink(item.share_token!)}
														className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300"
													>
														<span>Mở thư mục</span>
														<ArrowRight className="size-3.5" />
													</button>
												)}
												<button
													type="button"
													onClick={() => {
														void handleDownloadFolder(item)
													}}
													disabled={downloadingZip}
													className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
												>
													<Download className="size-3.5" />
													<span>Tải thư mục (.zip)</span>
												</button>
											</div>
										) : (
											<div className="flex flex-wrap items-center gap-2">
												{item.share_token && onOpenShareLink && (
													<button
														type="button"
														onClick={() => onOpenShareLink(item.share_token!)}
														className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300"
													>
														<span>Mở liên kết</span>
														<ArrowRight className="size-3.5" />
													</button>
												)}
												<button
													type="button"
													onClick={() => {
														void handleDownloadFile(item)
													}}
													className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
												>
													<span>Tải xuống</span>
													<Download className="size-3.5" />
												</button>
											</div>
										)}
									</div>
								</div>
							)
						})}
					</div>
				)}
			</div>
		</div>
	)
}
