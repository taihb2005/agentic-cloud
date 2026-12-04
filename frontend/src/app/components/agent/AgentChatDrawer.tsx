import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Bot, History, Loader2, SquarePen, X } from 'lucide-react'
import type { AuditActionSummaryDto } from '../../../adapters/agentic-cloud/types'
import { useAgentChat } from '../../context/AgentChatContext'
import { ChatComposer } from './ChatComposer'
import { ChatMessageBubble } from './ChatMessageBubble'
import { ConversationHistoryPanel } from './ConversationHistoryPanel'

function isDisplayableAuditAction(action: AuditActionSummaryDto): boolean {
	if (action.tool_name === 'createActionProposal' || action.tool_name === 'confirmAction') {
		return false
	}
	if (action.tool_name.startsWith('undo:')) {
		return false
	}
	return action.undo_status === 'UNDOABLE' || action.undo_status === 'UNDONE' || action.undo_status === 'UNDO_FAILED'
}

export const AgentChatDrawer: React.FC = () => {
	const {
		isDrawerOpen,
		closeDrawer,
		conversations,
		isLoadingConversations,
		activeConversationId,
		messages,
		auditActions,
		isLoadingDetail,
		isSending,
		isCancelling,
		currentPath,
		proposalStatuses,
		undoingIds,
		selectConversation,
		startNewConversation,
		renameConversation,
		deleteConversation,
		sendMessage,
		cancelCurrentExecution,
		handleProposalDecision,
		undoTurn
	} = useAgentChat()

	const [showHistory, setShowHistory] = useState(false)
	const messagesEndRef = useRef<HTMLDivElement | null>(null)

	const activeConversation = useMemo(
		() => conversations.find((c) => c.id === activeConversationId) ?? null,
		[conversations, activeConversationId]
	)

	const auditActionsByTurn = useMemo(() => {
		const map = new Map<string, AuditActionSummaryDto[]>()
		for (const action of auditActions) {
			if (!action.turn_id || !isDisplayableAuditAction(action)) continue
			const list = map.get(action.turn_id)
			if (list) {
				list.push(action)
			} else {
				map.set(action.turn_id, [action])
			}
		}
		return map
	}, [auditActions])

	useEffect(() => {
		if (!showHistory && isDrawerOpen) {
			messagesEndRef.current?.scrollIntoView?.({ behavior: 'smooth' })
		}
	}, [messages, isSending, showHistory, isDrawerOpen])

	useEffect(() => {
		if (!isDrawerOpen || !isSending || isCancelling) return
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				event.preventDefault()
				void cancelCurrentExecution()
			}
		}
		window.addEventListener('keydown', handleKeyDown)
		return () => window.removeEventListener('keydown', handleKeyDown)
	}, [isDrawerOpen, isSending, isCancelling, cancelCurrentExecution])

	if (!isDrawerOpen) {
		return null
	}

	return (
		<aside
			aria-label="Trợ lý AI Agent"
			className="fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l border-[var(--fb-border)] bg-[var(--fb-surface)] shadow-xl sm:static sm:z-auto sm:w-[420px] sm:shrink-0 sm:shadow-none"
		>
			{/* Drawer Header */}
			<div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--fb-border)] px-3.5">
				<div className="flex min-w-0 items-center gap-2.5">
					{showHistory ? (
						<button
							type="button"
							onClick={() => setShowHistory(false)}
							aria-label="Quay lại khung chat"
							className="rounded-lg p-1.5 text-[var(--fb-muted)] transition-colors hover:bg-[var(--fb-surface-2)] hover:text-[var(--fb-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
							title="Quay lại khung chat"
						>
							<ArrowLeft className="size-4" />
						</button>
					) : (
						<Bot className="size-5 shrink-0 text-[var(--fb-accent)]" aria-hidden="true" />
					)}
					<div className="min-w-0">
						<h2 className="truncate text-sm font-bold text-[var(--fb-text)]">
							{showHistory ? 'Lịch sử hội thoại' : activeConversation?.title || 'Trợ lý AI Agent'}
						</h2>
						<p className="truncate text-[11px] text-[var(--fb-muted)]">
							{showHistory ? `${conversations.length} cuộc trò chuyện` : 'Quản lý và thao tác tệp thông minh'}
						</p>
					</div>
				</div>

				<div className="flex shrink-0 items-center gap-1">
					<button
						type="button"
						onClick={() => setShowHistory((prev) => !prev)}
						aria-label="Lịch sử hội thoại"
						aria-pressed={showHistory}
						className={`rounded-lg p-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] ${
							showHistory
								? 'bg-[var(--fb-accent-soft)] text-[var(--fb-accent)]'
								: 'text-[var(--fb-muted)] hover:bg-[var(--fb-surface-2)] hover:text-[var(--fb-text)]'
						}`}
						title="Lịch sử hội thoại"
					>
						<History className="size-4" />
					</button>

					<button
						type="button"
						onClick={() => {
							startNewConversation()
							setShowHistory(false)
						}}
						aria-label="Hội thoại mới"
						className="rounded-lg p-1.5 text-[var(--fb-muted)] transition-colors hover:bg-[var(--fb-surface-2)] hover:text-[var(--fb-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
						title="Hội thoại mới"
					>
						<SquarePen className="size-4" />
					</button>

					<button
						type="button"
						onClick={closeDrawer}
						aria-label="Đóng trợ lý AI"
						title="Đóng (Ctrl+K)"
						className="rounded-lg p-1.5 text-[var(--fb-muted)] transition-colors hover:bg-[var(--fb-surface-2)] hover:text-[var(--fb-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
					>
						<X className="size-4" />
					</button>
				</div>
			</div>

			{/* Drawer Body */}
			{showHistory ? (
				<ConversationHistoryPanel
					conversations={conversations}
					activeConversationId={activeConversationId}
					isLoading={isLoadingConversations}
					onSelect={(id) => {
						setShowHistory(false)
						void selectConversation(id)
					}}
					onNewConversation={() => {
						startNewConversation()
						setShowHistory(false)
					}}
					onRename={renameConversation}
					onDelete={deleteConversation}
				/>
			) : (
				<>
					<div className="flex-1 overflow-y-auto bg-[var(--fb-bg)] p-3.5">
						{isLoadingDetail ? (
							<div className="flex h-full items-center justify-center gap-2 text-xs text-[var(--fb-muted)]">
								<Loader2 className="size-4 animate-spin text-[var(--fb-accent)]" />
								<span>Đang tải nội dung hội thoại...</span>
							</div>
						) : messages.length === 0 ? (
							<div className="flex h-full flex-col items-center justify-center px-4 text-center">
								<Bot className="size-8 text-[var(--fb-accent)]" aria-hidden="true" />
								<h3 className="mt-3 text-sm font-bold text-[var(--fb-text)]">
									Xin chào! Tôi có thể giúp gì cho bạn?
								</h3>
								<p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[var(--fb-muted)]">
									Hãy yêu cầu tôi tìm kiếm tệp, tạo thư mục, sắp xếp tài liệu hoặc chia sẻ dữ liệu trong kho lưu trữ của
									bạn.
								</p>
							</div>
						) : (
							<div className="space-y-4">
								{messages.map((msg) => {
									const turnAuditActions = msg.turnId ? (auditActionsByTurn.get(msg.turnId) ?? []) : []
									return (
										<ChatMessageBubble
											key={msg.id}
											message={msg}
											turnAuditActions={turnAuditActions}
											proposalStatuses={proposalStatuses}
											undoingIds={undoingIds}
											isSending={isSending}
											onApproveProposal={(proposal) => void handleProposalDecision(proposal, true)}
											onRejectProposal={(proposal) => void handleProposalDecision(proposal, false)}
											onUndoTurn={(turnId) => void undoTurn(turnId, true)}
										/>
									)
								})}

								{isSending && (
									<div className="flex items-start gap-2.5">
										<div className="inline-flex items-center gap-2 rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] px-3.5 py-2.5 text-xs text-[var(--fb-muted)] shadow-2xs">
											<Loader2 className="size-3.5 animate-spin text-[var(--fb-accent)]" />
											<span>{isCancelling ? 'Đang hủy và hoàn tác thao tác...' : 'Agent đang suy nghĩ và xử lý...'}</span>
											<button
												type="button"
												disabled={isCancelling}
												onClick={() => void cancelCurrentExecution()}
												className="ml-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-600 transition-colors hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] disabled:cursor-not-allowed disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-400 dark:hover:bg-rose-950/70"
											>
												Hủy
											</button>
										</div>
									</div>
								)}

								<div ref={messagesEndRef} />
							</div>
						)}
					</div>

					<ChatComposer
						currentPath={currentPath}
						isSending={isSending}
						isCancelling={isCancelling}
						showSuggestions={messages.length === 0 && !isLoadingDetail}
						onSend={sendMessage}
						onCancel={cancelCurrentExecution}
					/>
				</>
			)}
		</aside>
	)
}
