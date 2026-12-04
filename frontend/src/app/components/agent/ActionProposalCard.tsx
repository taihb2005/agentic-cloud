import React from 'react'
import { Check, CheckCircle2, Loader2, ShieldAlert, X, XCircle } from 'lucide-react'
import type { ActionProposalDto } from '../../../adapters/agentic-cloud/types'
import type { ProposalDecisionStatus } from '../../context/AgentChatContext'

const ACTION_TYPE_LABELS: Record<string, string> = {
	HARD_DELETE: 'Xóa vĩnh viễn',
	PUBLIC_SHARE: 'Chia sẻ công khai',
	SENSITIVE_ACTION: 'Thao tác nhạy cảm'
}

export const ActionProposalCard: React.FC<{
	proposal: ActionProposalDto
	status: ProposalDecisionStatus
	disabled?: boolean
	onApprove: (proposal: ActionProposalDto) => void
	onReject: (proposal: ActionProposalDto) => void
}> = ({ proposal, status, disabled = false, onApprove, onReject }) => {
	const actionLabel = ACTION_TYPE_LABELS[proposal.action_type] || proposal.action_type
	const isDanger = proposal.action_type === 'HARD_DELETE'
	const isSubmitting = status === 'SUBMITTING'

	const containerClasses =
		status === 'APPROVED'
			? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-800/60 dark:bg-emerald-950/30'
			: status === 'REJECTED'
				? 'border-gray-200 bg-gray-50/80 dark:border-neutral-700 dark:bg-neutral-800/50'
				: isDanger
					? 'border-rose-200 bg-rose-50/80 dark:border-rose-900/60 dark:bg-rose-950/30'
					: 'border-amber-200 bg-amber-50/80 dark:border-amber-900/60 dark:bg-amber-950/30'

	return (
		<div className={`mt-2.5 rounded-xl border p-3 text-xs transition ${containerClasses}`}>
			<div className="flex items-start gap-2.5">
				<div
					className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
						status === 'APPROVED'
							? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300'
							: status === 'REJECTED'
								? 'bg-gray-200 text-gray-600 dark:bg-neutral-700 dark:text-neutral-300'
								: isDanger
									? 'bg-rose-100 text-rose-700 dark:bg-rose-900/60 dark:text-rose-300'
									: 'bg-amber-100 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300'
					}`}
				>
					{status === 'APPROVED' ? (
						<CheckCircle2 className="size-4" />
					) : status === 'REJECTED' ? (
						<XCircle className="size-4" />
					) : (
						<ShieldAlert className="size-4" />
					)}
				</div>

				<div className="min-w-0 flex-1">
					<div className="flex flex-wrap items-center gap-1.5">
						<span className="font-bold text-[var(--fb-text)]">Yêu cầu xác nhận: {actionLabel}</span>
					</div>

					{proposal.description && (
						<p className="mt-1 leading-relaxed text-gray-700 dark:text-neutral-300">{proposal.description}</p>
					)}

					{proposal.target_node_ids && proposal.target_node_ids.length > 0 && (
						<div className="mt-1.5 flex flex-wrap items-center gap-1">
							<span className="text-[11px] text-gray-500 dark:text-neutral-400">Đối tượng:</span>
							{proposal.target_node_ids.map((nodeId) => (
								<code
									key={nodeId}
									className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[10px] text-gray-700 ring-1 ring-black/10 dark:bg-neutral-900/70 dark:text-neutral-300 dark:ring-white/10"
								>
									#{nodeId}
								</code>
							))}
						</div>
					)}

					{status === 'PENDING' || status === 'SUBMITTING' ? (
						<div className="mt-2.5 flex flex-wrap items-center gap-2">
							<button
								type="button"
								disabled={isSubmitting || disabled}
								onClick={() => onApprove(proposal)}
								className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] disabled:cursor-not-allowed disabled:opacity-50 ${
									isDanger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-[var(--fb-accent)] hover:bg-[var(--fb-accent-hover)]'
								}`}
							>
								{isSubmitting ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
								<span>Xác nhận thực thi</span>
							</button>

							<button
								type="button"
								disabled={isSubmitting || disabled}
								onClick={() => onReject(proposal)}
								className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--fb-border-strong)] bg-[var(--fb-surface)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--fb-text)] transition-colors hover:bg-[var(--fb-surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] disabled:cursor-not-allowed disabled:opacity-50"
							>
								<X className="size-3.5" />
								<span>Từ chối</span>
							</button>
						</div>
					) : status === 'APPROVED' ? (
						<div className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
							<CheckCircle2 className="size-3.5" />
							<span>Đã xác nhận</span>
						</div>
					) : (
						<div className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-gray-500 dark:text-neutral-400">
							<XCircle className="size-3.5" />
							<span>Đã hủy bỏ</span>
						</div>
					)}
				</div>
			</div>
		</div>
	)
}
