import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Bot, History, Loader2, Maximize2, Minimize2, SquarePen, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AuditActionSummaryDto } from '../../../adapters/agentic-cloud/types'
import { i18n } from '../../../i18n'
import { useAgentChat } from '../../context/AgentChatContext'
import { ChatComposer } from './ChatComposer'
import { ChatMessageBubble } from './ChatMessageBubble'
import { ConversationHistoryPanel } from './ConversationHistoryPanel'

const CHAT_WIDTH_STORAGE_KEY = 'agentic_cloud_chat_width'
const DEFAULT_CHAT_WIDTH = 420
const MIN_CHAT_WIDTH = 320
const MAX_CHAT_WIDTH = 960

function clampChatWidth(width: number): number {
	const viewportCap =
		typeof window !== 'undefined' && window.innerWidth > 0
			? Math.max(MIN_CHAT_WIDTH, Math.min(MAX_CHAT_WIDTH, window.innerWidth - 260))
			: MAX_CHAT_WIDTH
	return Math.round(Math.min(viewportCap, Math.max(MIN_CHAT_WIDTH, width)))
}

function loadSavedChatWidth(): number {
	if (typeof window === 'undefined') return DEFAULT_CHAT_WIDTH
	try {
		const raw = window.localStorage.getItem(CHAT_WIDTH_STORAGE_KEY)
		if (!raw) return DEFAULT_CHAT_WIDTH
		const parsed = Number.parseInt(raw, 10)
		return Number.isFinite(parsed) ? clampChatWidth(parsed) : DEFAULT_CHAT_WIDTH
	} catch {
		return DEFAULT_CHAT_WIDTH
	}
}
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
	const { t } = useTranslation('agent', { i18n })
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
	const [isFullscreen, setIsFullscreen] = useState(false)
	const [drawerWidth, setDrawerWidth] = useState<number>(() => loadSavedChatWidth())
	const [isResizing, setIsResizing] = useState(false)
	const messagesEndRef = useRef<HTMLDivElement | null>(null)
	const drawerWidthRef = useRef(drawerWidth)
	drawerWidthRef.current = drawerWidth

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
		if (!isDrawerOpen) return
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return
			if (isSending && !isCancelling) {
				event.preventDefault()
				void cancelCurrentExecution()
				return
			}
			if (isFullscreen) {
				event.preventDefault()
				setIsFullscreen(false)
			}
		}
		window.addEventListener('keydown', handleKeyDown)
		return () => window.removeEventListener('keydown', handleKeyDown)
	}, [isDrawerOpen, isSending, isCancelling, isFullscreen, cancelCurrentExecution])

	const persistWidth = useCallback((width: number) => {
		if (typeof window === 'undefined') return
		try {
			window.localStorage.setItem(CHAT_WIDTH_STORAGE_KEY, String(width))
		} catch {
			// Bỏ qua lỗi lưu localStorage
		}
	}, [])

	const handleResizeStart = useCallback(
		(event: React.MouseEvent<HTMLDivElement>) => {
			if (isFullscreen || event.button !== 0) return
			event.preventDefault()
			const startX = event.clientX
			const startWidth = drawerWidthRef.current
			setIsResizing(true)

			const prevUserSelect = document.body.style.userSelect
			const prevCursor = document.body.style.cursor
			document.body.style.userSelect = 'none'
			document.body.style.cursor = 'col-resize'

			const handleMouseMove = (moveEvent: MouseEvent) => {
				const delta = startX - moveEvent.clientX
				const nextWidth = clampChatWidth(startWidth + delta)
				setDrawerWidth(nextWidth)
			}

			const handleMouseUp = () => {
				setIsResizing(false)
				document.body.style.userSelect = prevUserSelect
				document.body.style.cursor = prevCursor
				persistWidth(drawerWidthRef.current)
				window.removeEventListener('mousemove', handleMouseMove)
				window.removeEventListener('mouseup', handleMouseUp)
			}

			window.addEventListener('mousemove', handleMouseMove)
			window.addEventListener('mouseup', handleMouseUp)
		},
		[isFullscreen, persistWidth]
	)

	const handleResizeKeyDown = useCallback(
		(event: React.KeyboardEvent<HTMLDivElement>) => {
			if (isFullscreen) return
			let nextWidth: number | null = null
			if (event.key === 'ArrowLeft') {
				nextWidth = clampChatWidth(drawerWidthRef.current + 24)
			} else if (event.key === 'ArrowRight') {
				nextWidth = clampChatWidth(drawerWidthRef.current - 24)
			} else if (event.key === 'Home') {
				nextWidth = DEFAULT_CHAT_WIDTH
			}
			if (nextWidth !== null) {
				event.preventDefault()
				setDrawerWidth(nextWidth)
				persistWidth(nextWidth)
			}
		},
		[isFullscreen, persistWidth]
	)

	if (!isDrawerOpen) {
		return null
	}

	return (
		<aside
			aria-label={t('drawer.ariaLabel')}
			style={
				!isFullscreen
					? ({ '--chat-width': `${drawerWidth}px` } as React.CSSProperties)
					: undefined
			}
			className={
				isFullscreen
					? 'fixed inset-0 z-50 flex w-full flex-col bg-[var(--fb-surface)]'
					: `fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l border-[var(--fb-border)] bg-[var(--fb-surface)] shadow-xl sm:relative sm:z-auto sm:w-[var(--chat-width,420px)] sm:shrink-0 sm:shadow-none ${
							isResizing ? '' : 'sm:transition-[width] sm:duration-150 sm:ease-out'
						}`
			}
		>
			{!isFullscreen && (
				<div
					role="separator"
					aria-orientation="vertical"
					aria-label={t('drawer.resizeAria')}
					aria-valuemin={MIN_CHAT_WIDTH}
					aria-valuemax={MAX_CHAT_WIDTH}
					aria-valuenow={drawerWidth}
					tabIndex={0}
					title={t('drawer.resizeTitle')}
					onMouseDown={handleResizeStart}
					onDoubleClick={() => {
						setDrawerWidth(DEFAULT_CHAT_WIDTH)
						persistWidth(DEFAULT_CHAT_WIDTH)
					}}
					onKeyDown={handleResizeKeyDown}
					className={`hidden sm:flex absolute inset-y-0 left-0 z-10 w-1.5 -translate-x-1/2 cursor-col-resize items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-[var(--fb-accent)] ${
						isResizing ? 'bg-[var(--fb-accent)]/60' : 'hover:bg-[var(--fb-accent)]/40'
					}`}
				/>
			)}
			{/* Drawer Header */}
			<div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--fb-border)] px-3.5">
				<div className="flex min-w-0 items-center gap-2.5">
					{showHistory ? (
						<button
							type="button"
							onClick={() => setShowHistory(false)}
							aria-label={t('drawer.backToChat')}
							className="rounded-lg p-1.5 text-[var(--fb-muted)] transition-colors hover:bg-[var(--fb-surface-2)] hover:text-[var(--fb-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
							title={t('drawer.backToChat')}
						>
							<ArrowLeft className="size-4" />
						</button>
					) : (
						<Bot className="size-5 shrink-0 text-[var(--fb-accent)]" aria-hidden="true" />
					)}
					<div className="min-w-0">
						<h2 className="truncate text-sm font-bold text-[var(--fb-text)]">
							{showHistory ? t('drawer.historyTitle') : activeConversation?.title || t('drawer.title')}
						</h2>
						<p className="truncate text-[11px] text-[var(--fb-muted)]">
							{showHistory ? t('drawer.conversationCount', { count: conversations.length }) : t('drawer.subtitle')}
						</p>
					</div>
				</div>

				<div className="flex shrink-0 items-center gap-1">
					<button
						type="button"
						onClick={() => setShowHistory((prev) => !prev)}
						aria-label={t('drawer.historyTitle')}
						aria-pressed={showHistory}
						className={`rounded-lg p-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] ${
							showHistory
								? 'bg-[var(--fb-accent-soft)] text-[var(--fb-accent)]'
								: 'text-[var(--fb-muted)] hover:bg-[var(--fb-surface-2)] hover:text-[var(--fb-text)]'
						}`}
						title={t('drawer.historyTitle')}
					>
						<History className="size-4" />
					</button>

					<button
						type="button"
						onClick={() => {
							startNewConversation()
							setShowHistory(false)
						}}
						aria-label={t('drawer.newConversation')}
						className="rounded-lg p-1.5 text-[var(--fb-muted)] transition-colors hover:bg-[var(--fb-surface-2)] hover:text-[var(--fb-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
						title={t('drawer.newConversation')}
					>
						<SquarePen className="size-4" />
					</button>

					<button
						type="button"
						onClick={() => setIsFullscreen((prev) => !prev)}
						aria-label={isFullscreen ? t('drawer.minimize') : t('drawer.maximize')}
						aria-pressed={isFullscreen}
						title={isFullscreen ? t('drawer.minimizeTitle') : t('drawer.maximizeTitle')}
						className={`rounded-lg p-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] ${
							isFullscreen
								? 'bg-[var(--fb-accent-soft)] text-[var(--fb-accent)]'
								: 'text-[var(--fb-muted)] hover:bg-[var(--fb-surface-2)] hover:text-[var(--fb-text)]'
						}`}
					>
						{isFullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
					</button>

					<button
						type="button"
						onClick={closeDrawer}
						aria-label={t('drawer.closeAria')}
						title={t('drawer.closeTitle')}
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
								<span>{t('drawer.loadingConversation')}</span>
							</div>
						) : messages.length === 0 ? (
							<div className="flex h-full flex-col items-center justify-center px-4 text-center">
								<Bot className="size-8 text-[var(--fb-accent)]" aria-hidden="true" />
								<h3 className="mt-3 text-sm font-bold text-[var(--fb-text)]">
									{t('drawer.emptyTitle')}
								</h3>
								<p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[var(--fb-muted)]">
									{t('drawer.emptyDescription')}
								</p>
							</div>
						) : (
							<div className={isFullscreen ? 'mx-auto w-full max-w-4xl space-y-4' : 'space-y-4'}>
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
											<span>{isCancelling ? t('drawer.cancelling') : t('drawer.processing')}</span>
											<button
												type="button"
												disabled={isCancelling}
												onClick={() => void cancelCurrentExecution()}
												className="ml-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-600 transition-colors hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] disabled:cursor-not-allowed disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-400 dark:hover:bg-rose-950/70"
											>
												{t('drawer.cancelButton')}
											</button>
										</div>
									</div>
								)}

								<div ref={messagesEndRef} />
							</div>
						)}
					</div>

					<div className={isFullscreen ? 'mx-auto w-full max-w-4xl' : 'w-full'}>
						<ChatComposer
							currentPath={currentPath}
							isSending={isSending}
							isCancelling={isCancelling}
							showSuggestions={messages.length === 0 && !isLoadingDetail}
							onSend={sendMessage}
							onCancel={cancelCurrentExecution}
						/>
					</div>
				</>
			)}
		</aside>
	)
}
