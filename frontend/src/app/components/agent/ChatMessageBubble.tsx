import React, { useState } from 'react'
import Markdown from 'react-markdown'
import { AlertCircle, Ban, Bot, Check, Copy, FolderOpen, Loader2, Undo2 } from 'lucide-react'
import type { ActionProposalDto, AuditActionSummaryDto } from '../../../adapters/agentic-cloud/types'
import { useOptionalAgentChat, type AgentUIMessage, type ProposalDecisionStatus } from '../../context/AgentChatContext'
import { ActionProposalCard } from './ActionProposalCard'

function extractNodeIdFromHref(href?: string): string | null {
	if (!href) return null
	try {
		const base = typeof window !== 'undefined' ? window.location.origin : 'http://localhost'
		const parsed = new URL(href, base)
		if (typeof window !== 'undefined' && parsed.origin !== window.location.origin) {
			return null
		}
		const pathMatch = /^\/(?:n|nodes)\/([^/?#]+)\/?$/.exec(parsed.pathname)
		if (pathMatch?.[1]) {
			return decodeURIComponent(pathMatch[1])
		}
		const queryNode = parsed.searchParams.get('node')
		if (queryNode) {
			return queryNode
		}
	} catch {
		const directMatch = /^\/?(?:n|nodes)\/([^/?#]+)\/?$/.exec(href.trim())
		if (directMatch?.[1]) {
			return decodeURIComponent(directMatch[1])
		}
	}
	return null
}

const MARKDOWN_CLASSES = [
	'text-xs leading-relaxed text-gray-800 dark:text-neutral-200 [overflow-wrap:anywhere]',
	'[&>*+*]:mt-2',
	'[&_h1]:text-sm [&_h1]:font-bold [&_h2]:text-[13px] [&_h2]:font-bold [&_h3]:text-xs [&_h3]:font-bold',
	'[&_ul]:list-disc [&_ul]:pl-4 [&_ol]:list-decimal [&_ol]:pl-4 [&_li]:my-0.5',
	'[&_code]:rounded [&_code]:bg-gray-100 [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[11px] dark:[&_code]:bg-neutral-800',
	'[&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-gray-900 [&_pre]:p-2.5 [&_pre]:text-gray-100 [&_pre_code]:bg-transparent [&_pre_code]:p-0',
	'[&_a]:text-[var(--fb-accent)] [&_a]:underline',
	'[&_blockquote]:border-l-2 [&_blockquote]:border-gray-300 [&_blockquote]:pl-2.5 [&_blockquote]:text-gray-600 dark:[&_blockquote]:border-neutral-700 dark:[&_blockquote]:text-neutral-400',
	'[&_table]:w-full [&_table]:border-collapse [&_th]:border [&_td]:border [&_th]:border-gray-200 [&_td]:border-gray-200 [&_th]:px-2 [&_td]:px-2 [&_th]:py-1 [&_td]:py-1 dark:[&_th]:border-neutral-700 dark:[&_td]:border-neutral-700'
].join(' ')

function formatTime(iso?: string | null): string {
	if (!iso) return ''
	try {
		return new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
	} catch {
		return ''
	}
}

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
	const [copied, setCopied] = useState(false)
	const agentChat = useOptionalAgentChat()
	const isUser = message.role === 'USER'
	const timeLabel = formatTime(message.createdAt)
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
					<p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{message.content}</p>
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
						<p className="text-xs leading-relaxed">{message.content}</p>
					) : (
						<div className={MARKDOWN_CLASSES}>
							<Markdown
								components={{
									a: ({ href, children, ...props }) => {
										const nodeId = extractNodeIdFromHref(href)
										if (nodeId && agentChat) {
											return (
												<a
													{...props}
													href={`/n/${encodeURIComponent(nodeId)}`}
													onClick={(e) => {
														e.preventDefault()
														agentChat.navigateToNode(nodeId)
													}}
													className="font-medium text-[var(--fb-accent)] underline underline-offset-2 hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
												>
													{children}
												</a>
											)
										}
										return (
											<a {...props} href={href} target="_blank" rel="noopener noreferrer">
												{children}
											</a>
										)
									}
								}}
							>
								{message.content}
							</Markdown>
						</div>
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
							title="Hoàn tác"
							aria-label="Hoàn tác"
						>
							{isTurnUndoing ? <Loader2 className="size-3.5 animate-spin" /> : <Undo2 className="size-3.5" />}
						</button>
					)}
					{!message.isError && !message.isCancelled && message.content && (
						<button
							type="button"
							onClick={handleCopy}
							className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[10px] text-[var(--fb-muted)] opacity-100 transition-opacity hover:bg-[var(--fb-surface-2)] hover:text-[var(--fb-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
							title="Sao chép nội dung"
						>
							{copied ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
							<span>{copied ? 'Đã chép' : 'Sao chép'}</span>
						</button>
					)}
				</div>
			</div>
		</div>
	)
}
