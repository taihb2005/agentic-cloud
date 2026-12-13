import React, { useState } from 'react'
import { AlertCircle, Ban, Bot, Check, Copy, FolderOpen, Loader2, Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ActionProposalDto, AuditActionSummaryDto } from '../../../adapters/agentic-cloud/types'
import { getActiveLocale, i18n } from '../../../i18n'
import { formatTime } from '../../../i18n/format'
import { useOptionalAgentChat, type AgentUIMessage, type ProposalDecisionStatus } from '../../context/AgentChatContext'
import { ActionProposalCard } from './ActionProposalCard'
import { ChatContentRenderer } from './ChatContentRenderer'

const AGENT_COMMON_NS = ['agent', 'common'] as const

export const ChatMessageBubble: React.FC<{
	message: AgentUIMessage
	turnAuditActions: AuditActionSummaryDto[]
	proposalStatuses: Record<string, ProposalDecisionStatus>
	undoingIds: Set<string>
	isSending: boolean
	onApproveProposal: (proposal: ActionProposalDto) => void
	onRejectProposal: (proposal: ActionProposalDto) => void
	onUndoTurn: (turnId: string) => void
}> = ({
	message,
	turnAuditActions,
	proposalStatuses,
	undoingIds,
	isSending,
	onApproveProposal,
	onRejectProposal,
	onUndoTurn
}) => {
	const { t } = useTranslation(AGENT_COMMON_NS, { i18n })
	const locale = getActiveLocale(i18n)
	const [copied, setCopied] = useState(false)
	const agentChat = useOptionalAgentChat()
	const isUser = message.role === 'USER'
	const timeLabel = formatTime(message.createdAt, locale)
	const turnId = message.turnId
	const hasUndoable = Boolean(turnId && turnAuditActions.some((a) => a.undo_status === 'UNDOABLE'))
	const isTurnUndoing = Boolean(turnId && undoingIds.has(turnId))

	const handleCopy = () => {
		if (!message.content) return
		void navigator.clipboard.writeText(message.content).then(() => {
			setCopied(true)
			setTimeout(() => setCopied(false), 1800)
		})
	}

	if (isUser) {
		return (
			<div className="flex flex-col items-end gap-1">
				{message.contextPath && (
					<span className="inline-flex max-w-[85%] items-center gap-1 rounded-full bg-[var(--fb-accent-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--fb-accent)]">
						<FolderOpen className="size-3 shrink-0" />
						<span className="truncate">{message.contextPath}</span>
					</span>
				)}
				<div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[var(--fb-accent)] px-3.5 py-2.5 text-xs leading-relaxed text-white shadow-2xs">
					<ChatContentRenderer
						content={message.content}
						variant="user"
						onNavigateToNode={agentChat?.navigateToNode}
					/>
				</div>
				{timeLabel && <span className="px-1 text-[10px] text-[var(--fb-muted)]">{timeLabel}</span>}
			</div>
		)
	}

	return (
		<div className="group flex items-start gap-2.5">
			<div
				aria-hidden="true"
				className={`mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
					message.isError
						? 'bg-rose-100 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400'
						: message.isCancelled
							? 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400'
							: 'bg-[var(--fb-accent-soft)] text-[var(--fb-accent)]'
				}`}
			>
				{message.isError ? (
					<AlertCircle className="size-3.5" />
				) : message.isCancelled ? (
					<Ban className="size-3.5" />
				) : (
					<Bot className="size-3.5" />
				)}
			</div>

			<div className="min-w-0 flex-1">
				<div
					className={`rounded-2xl rounded-tl-sm border px-3.5 py-2.5 ${
						message.isError
							? 'border-rose-200 bg-rose-50/70 text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300'
							: message.isCancelled
								? 'border-amber-200/80 bg-amber-50/50 text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/20 dark:text-amber-200'
								: 'border-[var(--fb-border)] bg-[var(--fb-surface)] shadow-2xs'
					}`}
				>
					{message.isError || message.isCancelled ? (
						<p className="whitespace-pre-wrap text-xs leading-relaxed">{message.content}</p>
					) : (
						<ChatContentRenderer
							content={message.content}
							variant="assistant"
							onNavigateToNode={agentChat?.navigateToNode}
						/>
					)}

					{message.pendingProposals && message.pendingProposals.length > 0 && (
						<div className="space-y-2">
							{message.pendingProposals.map((proposal) => (
								<ActionProposalCard
									key={proposal.proposal_id}
									proposal={proposal}
									status={proposalStatuses[proposal.proposal_id] || 'PENDING'}
									disabled={isSending}
									onApprove={onApproveProposal}
									onReject={onRejectProposal}
								/>
							))}
						</div>
					)}
				</div>

				<div className="mt-1 flex items-center gap-1.5 px-1">
					{timeLabel && <span className="text-[10px] text-[var(--fb-muted)]">{timeLabel}</span>}
					{hasUndoable && turnId && (
						<button
							type="button"
							disabled={isTurnUndoing || isSending}
							onClick={() => onUndoTurn(turnId)}
							className="inline-flex items-center justify-center rounded-md p-1 text-[var(--fb-muted)] transition-colors hover:bg-[var(--fb-accent-soft)] hover:text-[var(--fb-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] disabled:cursor-not-allowed disabled:opacity-50"
							title={t('agent:message.undoTitle')}
							aria-label={t('agent:message.undoTitle')}
						>
							{isTurnUndoing ? <Loader2 className="size-3.5 animate-spin" /> : <Undo2 className="size-3.5" />}
						</button>
					)}
					{!message.isError && !message.isCancelled && message.content && (
						<button
							type="button"
							onClick={handleCopy}
							className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[10px] text-[var(--fb-muted)] opacity-100 transition-opacity hover:bg-[var(--fb-surface-2)] hover:text-[var(--fb-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
							title={t('agent:message.copyTitle')}
						>
							{copied ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
							<span>{copied ? t('common:actions.copied') : t('common:actions.copy')}</span>
						</button>
					)}
				</div>
			</div>
		</div>
	)
}
