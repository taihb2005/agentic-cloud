import React, { useEffect, useState, useCallback, useRef } from 'react'
import { AlertTriangle, FileText, Folder, Loader2, RefreshCw, RotateCcw, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { apiClient } from '../../adapters/agentic-cloud/api-client'
import { getActiveLocale, i18n } from '../../i18n'
import { formatDateTime } from '../../i18n/format'
import { useAuth } from '../context/AuthContext'
import { useNotification } from '../context/NotificationContext'
import type { NodeResponse } from '../../adapters/agentic-cloud/types'

function formatBytes(bytes?: number | null): string {
	if (!bytes || bytes <= 0) return '0 B'
	const units = ['B', 'KB', 'MB', 'GB', 'TB']
	const i = Math.floor(Math.log(bytes) / Math.log(1024))
	return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`
}

const APP_COMMON_NS = ['app', 'common'] as const

export const TrashView: React.FC<{ onRestored?: () => void }> = ({ onRestored }) => {
	const { t } = useTranslation(APP_COMMON_NS, { i18n })
	const locale = getActiveLocale(i18n)
	const { refreshQuota } = useAuth()
	const { showToast, confirm } = useNotification()
	const [items, setItems] = useState<NodeResponse[]>([])
	const [loading, setLoading] = useState(true)
	const [error, setError] = useState<string | null>(null)
	const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
	const [pendingDeleteIds, setPendingDeleteIds] = useState<Set<string>>(new Set())
	const [actionLoading, setActionLoading] = useState(false)
	const [confirmEmpty, setConfirmEmpty] = useState(false)
	const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const isMountedRef = useRef(true)

	useEffect(() => {
		isMountedRef.current = true
		return () => {
			isMountedRef.current = false
			if (pollTimerRef.current) {
				clearTimeout(pollTimerRef.current)
			}
		}
	}, [])

	const loadTrash = useCallback(async () => {
		setLoading(true)
		setError(null)
		try {
			const res = await apiClient.getTrash({ page: 0, size: 200, sort: 'deleted_at,desc' })
			if (res.success && res.data) {
				setItems(res.data.content || [])
			} else {
				throw new Error(res.message || i18n.t('app:trash.loadError'))
			}
		} catch (err: unknown) {
			setError(err instanceof Error ? err.message : i18n.t('app:trash.loadErrorFallback'))
		} finally {
			setLoading(false)
		}
	}, [])

	useEffect(() => {
		loadTrash()
	}, [loadTrash])

	const toggleSelect = (id: string | number) => {
		const strId = String(id)
		const next = new Set(selectedIds)
		if (next.has(strId)) {
			next.delete(strId)
		} else {
			next.add(strId)
		}
		setSelectedIds(next)
	}

	const toggleSelectAll = () => {
		if (selectedIds.size === items.length) {
			setSelectedIds(new Set())
		} else {
			setSelectedIds(new Set(items.map((i) => String(i.id))))
		}
	}

	// Khôi phục (Restore)
	const handleRestore = async (nodeIds: string[]) => {
		if (nodeIds.length === 0) return
		const originalNameById = new Map(items.map((item) => [String(item.id), item.name]))
		setActionLoading(true)
		try {
			const res = await apiClient.restoreTrash(nodeIds)
			if (res.success) {
				setSelectedIds(new Set())
				await loadTrash()
				await refreshQuota()
				onRestored?.()

				const succeeded = res.data?.succeeded ?? []
				const failed = res.data?.failed ?? []
				const renamedItems = succeeded.filter((item) => {
					const orig = item.original_name ?? originalNameById.get(String(item.id))
					return Boolean(item.renamed || (orig && item.name !== orig))
				})

				if (succeeded.length === 0 && failed.length > 0) {
					showToast({
						type: 'error',
						message: failed[0]?.message || t('app:trash.restoreFailed')
					})
					return
				}

				if (succeeded.length === 1 && failed.length === 0) {
					const item = succeeded[0]
					const orig = item.original_name ?? originalNameById.get(String(item.id))
					const isRenamed = Boolean(item.renamed || (orig && item.name !== orig))
					showToast({
						type: 'success',
						message:
							isRenamed && orig
								? t('app:trash.restoredRenamedSingle', { orig, name: item.name })
								: t('app:trash.restoredSingle', { name: item.name })
					})
					return
				}

				if (failed.length > 0) {
					const renameNote =
						renamedItems.length > 0 ? t('app:trash.restoredPartialRenameNote', { count: renamedItems.length }) : ''
					showToast({
						type: 'info',
						message: t('app:trash.restoredPartial', {
							succeeded: succeeded.length,
							renameNote,
							failed: failed.length
						})
					})
					return
				}

				if (renamedItems.length === 1) {
					const renamedItem = renamedItems[0]
					const orig = renamedItem.original_name ?? originalNameById.get(String(renamedItem.id))
					showToast({
						type: 'success',
						message: orig
							? t('app:trash.restoredBatchWithSingleRenameOrig', {
									count: succeeded.length,
									orig,
									name: renamedItem.name
								})
							: t('app:trash.restoredBatchWithSingleRename', {
									count: succeeded.length,
									name: renamedItem.name
								})
					})
					return
				}

				if (renamedItems.length > 1) {
					showToast({
						type: 'success',
						message: t('app:trash.restoredBatchWithMultiRename', {
							count: succeeded.length,
							renamedCount: renamedItems.length
						})
					})
					return
				}

				showToast({
					type: 'success',
					message: t('app:trash.restoredBatch', { count: succeeded.length || nodeIds.length })
				})
			} else {
				throw new Error(res.message || t('app:trash.restoreFailed'))
			}
		} catch (err: unknown) {
			showToast({
				type: 'error',
				message: err instanceof Error ? err.message : t('app:trash.restoreFailed')
			})
		} finally {
			setActionLoading(false)
		}
	}

	// Xóa vĩnh viễn (Permanent Delete)
	const handlePermanentDelete = async (nodeIds: string[], isAll = false) => {
		const targetIds = isAll ? items.map((item) => String(item.id)) : nodeIds
		if (targetIds.length === 0) return

		const confirmed = await confirm({
			title: isAll ? t('app:trash.confirmEmptyTitle') : t('app:trash.confirmDeleteTitle'),
			message: isAll
				? t('app:trash.confirmEmptyMessage')
				: t('app:trash.confirmDeleteMessage', { count: targetIds.length }),
			type: 'danger',
			confirmText: isAll ? t('app:trash.confirmEmptyTitle') : t('app:trash.confirmDeleteTitle'),
			cancelText: t('common:actions.cancel')
		})
		if (!confirmed) return

		setActionLoading(true)
		try {
			const res = await apiClient.permanentDeleteTrash(targetIds)
			if (res.success) {
				setSelectedIds(new Set())
				setConfirmEmpty(false)
				const targetSet = new Set(targetIds)
				setPendingDeleteIds(targetSet)
				setActionLoading(false)

				// Xóa vĩnh viễn xử lý bất đồng bộ qua Outbox -> Kafka -> Consumer,
				// nên poll định kỳ cho tới khi các node biến mất khỏi thùng rác.
				const maxAttempts = 15
				const pollIntervalMs = 1000

				const pollUntilDeleted = async (attempt: number) => {
					if (!isMountedRef.current) return
					try {
						const trashRes = await apiClient.getTrash({ page: 0, size: 200, sort: 'deleted_at,desc' })
						if (!isMountedRef.current) return
						const latestItems = trashRes.success && trashRes.data ? trashRes.data.content || [] : []
						const remainingTargets = latestItems.filter((item) => targetSet.has(String(item.id)))

						if (remainingTargets.length === 0) {
							setItems(latestItems)
							setPendingDeleteIds(new Set())
							await refreshQuota()
							showToast({
								type: 'success',
								message: isAll
									? t('app:trash.emptySuccess')
									: t('app:trash.permanentDeleteSuccess', { count: targetIds.length })
							})
							return
						}

						if (attempt < maxAttempts) {
							pollTimerRef.current = setTimeout(() => {
								void pollUntilDeleted(attempt + 1)
							}, pollIntervalMs)
							return
						}

						setItems(latestItems)
						setPendingDeleteIds(new Set())
						await refreshQuota()
						showToast({
							type: 'info',
							message: t('app:trash.permanentDeleteProcessing')
						})
					} catch {
						if (!isMountedRef.current) return
						if (attempt < maxAttempts) {
							pollTimerRef.current = setTimeout(() => {
								void pollUntilDeleted(attempt + 1)
							}, pollIntervalMs)
						} else {
							setPendingDeleteIds(new Set())
							void loadTrash()
						}
					}
				}

				pollTimerRef.current = setTimeout(() => {
					void pollUntilDeleted(1)
				}, pollIntervalMs)
			} else {
				throw new Error(res.message || t('app:trash.permanentDeleteFailed'))
			}
		} catch (err: unknown) {
			setActionLoading(false)
			showToast({
				type: 'error',
				message: err instanceof Error ? err.message : t('app:trash.permanentDeleteFailed')
			})
		}
	}

	return (
		<div className="flex h-full w-full flex-col min-h-0 overflow-hidden bg-white p-6 dark:bg-neutral-900">
			{/* Top Bar */}
			<div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-gray-100 pb-4 dark:border-neutral-800">
				<div>
					<h2 className="text-xl font-bold tracking-tight text-gray-900 dark:text-white flex items-center gap-2">
						<Trash2 className="size-6 text-gray-700 dark:text-neutral-200" />
						<span>{t('app:trash.title')}</span>
					</h2>
					<p className="mt-1 text-xs text-gray-500 dark:text-neutral-400">
						{t('app:trash.subtitle')}
					</p>
				</div>

				<div className="flex flex-wrap items-center gap-2">
					<button
						type="button"
						onClick={loadTrash}
						disabled={loading || actionLoading}
						className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300 transition"
					>
						<RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
						<span>{t('common:actions.refresh')}</span>
					</button>

					{selectedIds.size > 0 && (
						<>
							<button
								type="button"
								onClick={() => handleRestore(Array.from(selectedIds))}
								disabled={actionLoading || pendingDeleteIds.size > 0}
								className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--fb-accent)] px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-[var(--fb-accent-hover)] disabled:opacity-50"
							>
								<RotateCcw size={14} />
								<span>{t('app:trash.restoreButton', { count: selectedIds.size })}</span>
							</button>

							<button
								type="button"
								onClick={() => handlePermanentDelete(Array.from(selectedIds))}
								disabled={actionLoading}
								className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-rose-700 disabled:opacity-50"
							>
								<Trash2 size={14} />
								<span>{t('app:trash.permanentDeleteButton', { count: selectedIds.size })}</span>
							</button>
						</>
					)}

					{items.length > 0 && (
						<button
							type="button"
							onClick={() => handlePermanentDelete(items.map((item) => String(item.id)), true)}
							disabled={actionLoading}
							className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300 transition"
						>
							<AlertTriangle size={14} />
							<span>{t('app:trash.emptyTrashButton')}</span>
						</button>
					)}
				</div>
			</div>

			{error && (
				<div role="alert" className="mb-4 rounded-xl bg-rose-50 p-3 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
					{error}
				</div>
			)}

			{(pendingDeleteIds.size > 0 || (loading && items.length > 0)) && (
				<div
					role="status"
					aria-live="polite"
					className="mb-4 flex items-center gap-2 rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface-2)] px-3.5 py-2.5 text-xs font-medium text-[var(--fb-text)]"
				>
					<Loader2 className="size-4 animate-spin text-[var(--fb-accent)]" />
					<span>
						{pendingDeleteIds.size > 0
							? t('app:trash.processingRequest')
							: t('app:trash.updatingData')}
					</span>
				</div>
			)}

			{/* Main Table / List */}
			<div className="flex-1 min-h-0 overflow-y-auto">
				{loading && items.length === 0 ? (
					<div role="status" aria-live="polite" className="flex h-48 items-center justify-center gap-2 text-xs text-[var(--fb-muted)]">
						<Loader2 className="size-4 animate-spin text-[var(--fb-accent)]" />
						<span>{t('app:trash.loading')}</span>
					</div>
				) : items.length === 0 ? (
					<div className="flex h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--fb-border)] text-center">
						<Trash2 className="size-10 text-[var(--fb-muted)] opacity-50" />
						<p className="mt-2 text-sm font-semibold text-[var(--fb-text)]">
							{t('app:trash.emptyTitle')}
						</p>
						<p className="text-xs text-[var(--fb-muted)]">
							{t('app:trash.emptyDescription')}
						</p>
					</div>
				) : (
					<div className="w-full overflow-x-auto">
						<table className="w-full text-left border-collapse">
							<thead>
								<tr className="border-b border-gray-200 text-xs font-semibold text-gray-500 dark:border-neutral-800 dark:text-neutral-400">
									<th className="py-2.5 px-3 w-10">
										<input
											type="checkbox"
											aria-label={t('app:trash.selectAllAria')}
											checked={items.length > 0 && selectedIds.size === items.length}
											onChange={toggleSelectAll}
											className="rounded text-indigo-600 cursor-pointer"
										/>
									</th>
									<th className="py-2.5 px-3">{t('app:trash.columns.name')}</th>
									<th className="py-2.5 px-3">{t('app:trash.columns.size')}</th>
									<th className="py-2.5 px-3">{t('app:trash.columns.deletedAt')}</th>
									<th className="py-2.5 px-3 text-right">{t('app:trash.columns.actions')}</th>
								</tr>
							</thead>
							<tbody className="divide-y divide-gray-100 text-xs dark:divide-neutral-800">
								{items.map((node) => {
									const isChecked = selectedIds.has(String(node.id))
									return (
										<tr
											key={node.id}
											className={`transition hover:bg-gray-50 dark:hover:bg-neutral-800/50 ${
												isChecked ? 'bg-indigo-50/50 dark:bg-indigo-950/20' : ''
											}`}
										>
											<td className="py-3 px-3">
												<input
													type="checkbox"
													aria-label={t('app:trash.selectItemAria', { name: node.name })}
													checked={isChecked}
													onChange={() => toggleSelect(node.id)}
													className="rounded text-indigo-600 cursor-pointer"
												/>
											</td>
											<td className="py-3 px-3 font-medium text-gray-900 dark:text-white">
												<div className="flex items-center gap-2.5">
													{node.is_folder ? (
														<Folder className="size-5 shrink-0 text-amber-500" />
													) : (
														<FileText className="size-5 shrink-0 text-indigo-500" />
													)}
													<span className="truncate max-w-xs">{node.name}</span>
												</div>
											</td>
											<td className="py-3 px-3 text-gray-500 dark:text-neutral-400">
												{node.is_folder ? '--' : formatBytes(node.size_bytes)}
											</td>
											<td className="py-3 px-3 text-gray-500 dark:text-neutral-400">
												{node.deleted_at
													? formatDateTime(node.deleted_at, locale)
													: '--'}
											</td>
											<td className="py-3 px-3 text-right">
												<div className="inline-flex items-center gap-1.5">
													<button
														type="button"
														onClick={() => handleRestore([String(node.id)])}
														disabled={actionLoading}
														className="rounded-lg p-1.5 text-gray-500 hover:bg-indigo-50 hover:text-indigo-600 dark:text-neutral-400 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-400 transition"
														title={t('app:trash.restoreItemTitle')}
													>
														<RotateCcw size={15} />
													</button>
													<button
														type="button"
														onClick={() => handlePermanentDelete([String(node.id)])}
														disabled={actionLoading}
														className="rounded-lg p-1.5 text-gray-500 hover:bg-rose-50 hover:text-rose-600 dark:text-neutral-400 dark:hover:bg-rose-950/60 dark:hover:text-rose-400 transition"
														title={t('app:trash.deleteItemTitle')}
													>
														<Trash2 size={15} />
													</button>
												</div>
											</td>
										</tr>
									)
								})}
							</tbody>
						</table>
					</div>
				)}
			</div>
		</div>
	)
}
