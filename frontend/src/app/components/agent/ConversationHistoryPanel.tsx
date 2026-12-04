import React, { useState } from 'react'
import { Check, Loader2, MessageSquare, MessageSquarePlus, Pencil, Trash2, X } from 'lucide-react'
import type { ConversationSummaryDto } from '../../../adapters/agentic-cloud/types'

function formatRelativeDate(iso?: string | null): string {
	if (!iso) return ''
	try {
		return new Date(iso).toLocaleDateString('vi-VN', {
			day: '2-digit',
			month: '2-digit',
			hour: '2-digit',
			minute: '2-digit'
		})
	} catch {
		return ''
	}
}

export const ConversationHistoryPanel: React.FC<{
	conversations: ConversationSummaryDto[]
	activeConversationId: string | null
	isLoading: boolean
	onSelect: (conversationId: string) => void
	onNewConversation: () => void
	onRename: (conversationId: string, title: string) => Promise<void>
	onDelete: (conversationId: string) => Promise<void>
}> = ({ conversations, activeConversationId, isLoading, onSelect, onNewConversation, onRename, onDelete }) => {
	const [editingId, setEditingId] = useState<string | null>(null)
	const [editingTitle, setEditingTitle] = useState('')

	const startEditing = (conv: ConversationSummaryDto, event: React.MouseEvent) => {
		event.stopPropagation()
		setEditingId(conv.id)
		setEditingTitle(conv.title || '')
	}

	const cancelEditing = (event?: React.MouseEvent) => {
		event?.stopPropagation()
		setEditingId(null)
		setEditingTitle('')
	}

	const saveEditing = async (conversationId: string, event?: React.MouseEvent | React.FormEvent) => {
		event?.stopPropagation()
		event?.preventDefault()
		const trimmed = editingTitle.trim()
		if (!trimmed) {
			cancelEditing()
			return
		}
		await onRename(conversationId, trimmed)
		setEditingId(null)
		setEditingTitle('')
	}

	return (
		<div className="flex flex-1 flex-col min-h-0 bg-[var(--fb-bg)]">
			<div className="border-b border-[var(--fb-border)] bg-[var(--fb-surface)] p-3">
				<button
					type="button"
					onClick={onNewConversation}
					className="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--fb-accent)] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[var(--fb-accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
				>
					<MessageSquarePlus className="size-4" />
					<span>Cuộc hội thoại mới</span>
				</button>
			</div>

			<div className="flex-1 overflow-y-auto p-2">
				{isLoading ? (
					<div className="flex h-32 items-center justify-center gap-2 text-xs text-[var(--fb-muted)]">
						<Loader2 className="size-4 animate-spin text-[var(--fb-accent)]" />
						<span>Đang tải lịch sử hội thoại...</span>
					</div>
				) : conversations.length === 0 ? (
					<div className="flex h-48 flex-col items-center justify-center px-4 text-center">
						<MessageSquare className="size-8 text-[var(--fb-muted)] opacity-50" />
						<p className="mt-2 text-xs font-semibold text-[var(--fb-text)]">Chưa có lịch sử hội thoại</p>
						<p className="mt-1 text-[11px] text-[var(--fb-muted)]">
							Bắt đầu trò chuyện với AI Agent để quản lý kho lưu trữ của bạn.
						</p>
					</div>
				) : (
					<div className="space-y-1">
						{conversations.map((conv) => {
							const isActive = conv.id === activeConversationId
							const isEditing = editingId === conv.id
							const dateText = formatRelativeDate(conv.last_message_at || conv.updated_at || conv.created_at)

							return (
								<div
									key={conv.id}
									className={`group flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs transition-colors ${
										isActive
											? 'bg-[var(--fb-accent-soft)] text-[var(--fb-accent)] ring-1 ring-[var(--fb-accent)]/30'
											: 'text-[var(--fb-text)] hover:bg-[var(--fb-surface)]'
									}`}
								>
									{isEditing ? (
										<form onSubmit={(e) => void saveEditing(conv.id, e)} className="flex flex-1 items-center gap-1.5">
											<input
												type="text"
												autoFocus
												aria-label="Tên hội thoại"
												value={editingTitle}
												onChange={(e) => setEditingTitle(e.target.value)}
												onKeyDown={(e) => {
													if (e.key === 'Escape') {
														cancelEditing()
													}
												}}
												className="min-w-0 flex-1 rounded-lg border border-[var(--fb-accent)] bg-[var(--fb-surface)] px-2 py-1 text-xs text-[var(--fb-text)] focus:ring-2 focus:ring-[var(--fb-accent-soft)] focus:outline-none"
											/>
											<button
												type="submit"
												aria-label="Lưu tên hội thoại"
												className="rounded-md p-1 text-emerald-600 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] dark:text-emerald-400 dark:hover:bg-emerald-950/50"
												title="Lưu"
											>
												<Check className="size-3.5" />
											</button>
											<button
												type="button"
												aria-label="Hủy đổi tên"
												onClick={(e) => cancelEditing(e)}
												className="rounded-md p-1 text-[var(--fb-muted)] hover:bg-[var(--fb-surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
												title="Hủy"
											>
												<X className="size-3.5" />
											</button>
										</form>
									) : (
										<>
											<button
												type="button"
												onClick={() => onSelect(conv.id)}
												className="min-w-0 flex-1 rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
											>
												<div className="truncate font-semibold">{conv.title || 'Hội thoại không tiêu đề'}</div>
												{dateText && (
													<div className="mt-0.5 text-[10px] text-[var(--fb-muted)]">{dateText}</div>
												)}
											</button>

											<div className="flex shrink-0 items-center gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
												<button
													type="button"
													aria-label="Đổi tên hội thoại"
													onClick={(e) => startEditing(conv, e)}
													className="rounded-md p-1 text-[var(--fb-muted)] hover:bg-[var(--fb-surface-2)] hover:text-[var(--fb-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
													title="Đổi tên hội thoại"
												>
													<Pencil className="size-3.5" />
												</button>
												<button
													type="button"
													aria-label="Xóa hội thoại"
													onClick={(e) => {
														e.stopPropagation()
														void onDelete(conv.id)
													}}
													className="rounded-md p-1 text-[var(--fb-muted)] hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
													title="Xóa hội thoại"
												>
													<Trash2 className="size-3.5" />
												</button>
											</div>
										</>
									)}
								</div>
							)
						})}
					</div>
				)}
			</div>
		</div>
	)
}
