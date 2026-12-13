import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type {
	ActionProposalDto,
	AuditActionSummaryDto,
	ChatMessageDto,
	ConversationSummaryDto
} from '../../adapters/agentic-cloud/types'
import { useAuth } from './AuthContext'
import { useNotification } from './NotificationContext'
import { i18n } from '../../i18n'

export type ProposalDecisionStatus = 'PENDING' | 'SUBMITTING' | 'APPROVED' | 'REJECTED'

export type AgentUIMessage = {
	id: string
	turnId?: string | null
	role: 'USER' | 'ASSISTANT'
	content: string
	contextPath?: string | null
	createdAt?: string | null
	pendingProposals?: ActionProposalDto[]
	isError?: boolean
	isCancelled?: boolean
}

export type SendMessageOptions = {
	confirmationToken?: string
	includeCurrentPath?: boolean
	displayMessage?: string
}

export type AgentChatContextType = {
	isDrawerOpen: boolean
	openDrawer: () => void
	closeDrawer: () => void
	toggleDrawer: () => void
	conversations: ConversationSummaryDto[]
	isLoadingConversations: boolean
	activeConversationId: string | null
	messages: AgentUIMessage[]
	auditActions: AuditActionSummaryDto[]
	isLoadingDetail: boolean
	isSending: boolean
	isCancelling: boolean
	error: string | null
	currentPath: string
	proposalStatuses: Record<string, ProposalDecisionStatus>
	undoingIds: Set<string>
	loadConversations: () => Promise<void>
	selectConversation: (conversationId: string) => Promise<void>
	startNewConversation: () => void
	renameConversation: (conversationId: string, title: string) => Promise<void>
	deleteConversation: (conversationId: string) => Promise<void>
	sendMessage: (rawText: string, options?: SendMessageOptions) => Promise<void>
	cancelCurrentExecution: () => Promise<void>
	handleProposalDecision: (proposal: ActionProposalDto, approved: boolean) => Promise<void>
	undoSingleAction: (auditLogId: string) => Promise<void>
	undoTurn: (turnId: string, rewind?: boolean) => Promise<void>
	navigateToNode: (nodeId: string) => void
}

const AgentChatContext = createContext<AgentChatContextType | undefined>(undefined)

const CONTEXT_PREFIX_REGEX = /^\[(?:Thư mục hiện tại|Current folder):\s*([^\]]+)\]\r?\n([\s\S]*)$/

function generateRequestId(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return crypto.randomUUID()
	}
	return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function isAbortError(err: unknown): boolean {
	if (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'AbortError') {
		return true
	}
	if (err instanceof Error && err.name === 'AbortError') {
		return true
	}
	return false
}

function extractContextPath(rawContent: string): { content: string; contextPath: string | null } {
	const match = CONTEXT_PREFIX_REGEX.exec(rawContent)
	if (!match) {
		return { content: rawContent, contextPath: null }
	}
	return {
		contextPath: match[1].trim(),
		content: match[2]
	}
}

function normalizeProposal(raw: ActionProposalDto & Record<string, unknown>): ActionProposalDto {
	return {
		proposal_id:
			typeof raw.proposal_id === 'string' ? raw.proposal_id : typeof raw.proposalId === 'string' ? raw.proposalId : '',
		action_type:
			typeof raw.action_type === 'string'
				? raw.action_type
				: typeof raw.actionType === 'string'
					? raw.actionType
					: 'SENSITIVE_ACTION',
		target_node_ids: Array.isArray(raw.target_node_ids)
			? (raw.target_node_ids as string[])
			: Array.isArray(raw.targetNodeIds)
				? (raw.targetNodeIds as string[])
				: undefined,
		description: typeof raw.description === 'string' ? raw.description : '',
		confirmation_token:
			typeof raw.confirmation_token === 'string'
				? raw.confirmation_token
				: typeof raw.confirmationToken === 'string'
					? raw.confirmationToken
					: null,
		requires_explicit_confirmation:
			typeof raw.requires_explicit_confirmation === 'boolean'
				? raw.requires_explicit_confirmation
				: typeof raw.requiresExplicitConfirmation === 'boolean'
					? raw.requiresExplicitConfirmation
					: true
	}
}

function mapBackendMessages(dtos: ChatMessageDto[]): AgentUIMessage[] {
	const mapped: AgentUIMessage[] = []
	for (const dto of dtos) {
		if (dto.status && dto.status.toUpperCase() === 'UNDONE') {
			continue
		}
		const upperRole = (dto.role || '').toUpperCase()
		if (upperRole !== 'USER' && upperRole !== 'AI' && upperRole !== 'ASSISTANT') {
			continue
		}
		const rawContent = dto.content || ''
		const parsed = upperRole === 'USER' ? extractContextPath(rawContent) : { content: rawContent, contextPath: null }
		mapped.push({
			id: dto.id,
			turnId: dto.turn_id ?? null,
			role: upperRole === 'USER' ? 'USER' : 'ASSISTANT',
			content: parsed.content,
			contextPath: parsed.contextPath,
			createdAt: dto.created_at ?? null
		})
	}
	return mapped
}

export const AgentChatProvider: React.FC<{
	children: React.ReactNode
	currentPath: string
	onStorageMutated?: () => void
	onNavigateToNode?: (nodeId: string) => void
}> = ({ children, currentPath, onStorageMutated, onNavigateToNode }) => {
	const { client, isAuthenticated, user } = useAuth()
	const { showToast, confirm } = useNotification()

	const [isDrawerOpen, setIsDrawerOpen] = useState(false)
	const [conversations, setConversations] = useState<ConversationSummaryDto[]>([])
	const [isLoadingConversations, setIsLoadingConversations] = useState(false)
	const [activeConversationId, setActiveConversationId] = useState<string | null>(null)
	const [messages, setMessages] = useState<AgentUIMessage[]>([])
	const [auditActions, setAuditActions] = useState<AuditActionSummaryDto[]>([])
	const [isLoadingDetail, setIsLoadingDetail] = useState(false)
	const [isSending, setIsSending] = useState(false)
	const [isCancelling, setIsCancelling] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [proposalStatuses, setProposalStatuses] = useState<Record<string, ProposalDecisionStatus>>({})
	const [undoingIds, setUndoingIds] = useState<Set<string>>(() => new Set())

	const activeConversationIdRef = useRef<string | null>(null)
	const hasLoadedConversationsRef = useRef(false)
	const activeRequestIdRef = useRef<string | null>(null)
	const activeAbortControllerRef = useRef<AbortController | null>(null)
	const isCancelRequestedRef = useRef(false)
	const cancelFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const isSendingRef = useRef(false)
	const userId = user?.id ?? null

	useEffect(() => {
		activeConversationIdRef.current = activeConversationId
	}, [activeConversationId])

	// Reset state when user logs out or changes
	useEffect(() => {
		if (cancelFallbackTimerRef.current) {
			clearTimeout(cancelFallbackTimerRef.current)
			cancelFallbackTimerRef.current = null
		}
		activeAbortControllerRef.current?.abort()
		activeAbortControllerRef.current = null
		activeRequestIdRef.current = null
		isCancelRequestedRef.current = false
		isSendingRef.current = false
		setIsSending(false)
		setIsCancelling(false)
		setIsDrawerOpen(false)
		setConversations([])
		setActiveConversationId(null)
		activeConversationIdRef.current = null
		setMessages([])
		setAuditActions([])
		setError(null)
		setProposalStatuses({})
		setUndoingIds(new Set())
		hasLoadedConversationsRef.current = false
	}, [isAuthenticated, userId])

	const openDrawer = useCallback(() => setIsDrawerOpen(true), [])
	const closeDrawer = useCallback(() => setIsDrawerOpen(false), [])
	const toggleDrawer = useCallback(() => setIsDrawerOpen((prev) => !prev), [])

	// Global Ctrl+K / Cmd+K shortcut to toggle drawer
	useEffect(() => {
		if (!isAuthenticated) return
		const handleKeyDown = (event: KeyboardEvent) => {
			if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
				event.preventDefault()
				setIsDrawerOpen((prev) => !prev)
			}
		}
		window.addEventListener('keydown', handleKeyDown)
		return () => window.removeEventListener('keydown', handleKeyDown)
	}, [isAuthenticated])

	const loadConversations = useCallback(async () => {
		if (!isAuthenticated) return
		setIsLoadingConversations(true)
		try {
			const res = await client.listConversations(0, 30)
			if (res.success && res.data) {
				setConversations(res.data.content || [])
				hasLoadedConversationsRef.current = true
			}
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : i18n.t('agent:context.loadConversationsError')
			showToast({ type: 'error', message: msg })
		} finally {
			setIsLoadingConversations(false)
		}
	}, [client, isAuthenticated, showToast])

	useEffect(() => {
		if (isDrawerOpen && isAuthenticated && !hasLoadedConversationsRef.current) {
			void loadConversations()
		}
	}, [isDrawerOpen, isAuthenticated, loadConversations])

	const selectConversation = useCallback(
		async (conversationId: string) => {
			setIsLoadingDetail(true)
			setError(null)
			try {
				const res = await client.getConversationDetail(conversationId)
				if (res.success && res.data) {
					setActiveConversationId(res.data.id)
					activeConversationIdRef.current = res.data.id
					setMessages(mapBackendMessages(res.data.messages || []))
					setAuditActions(res.data.audit_actions || [])
				} else {
					throw new Error(res.message || i18n.t('agent:context.loadDetailError'))
				}
			} catch (err: unknown) {
				const msg = err instanceof Error ? err.message : i18n.t('agent:context.loadDetailError')
				setError(msg)
				showToast({ type: 'error', message: msg })
			} finally {
				setIsLoadingDetail(false)
			}
		},
		[client, showToast]
	)

	const startNewConversation = useCallback(() => {
		setActiveConversationId(null)
		activeConversationIdRef.current = null
		setMessages([])
		setAuditActions([])
		setError(null)
	}, [])

	const renameConversation = useCallback(
		async (conversationId: string, title: string) => {
			const trimmed = title.trim()
			if (!trimmed) return
			try {
				const res = await client.updateConversation(conversationId, { title: trimmed })
				if (res.success && res.data) {
					setConversations((prev) => prev.map((conv) => (conv.id === conversationId ? res.data : conv)))
					showToast({ type: 'success', message: i18n.t('agent:context.renameSuccess') })
				} else {
					throw new Error(res.message || i18n.t('agent:context.renameError'))
				}
			} catch (err: unknown) {
				const msg = err instanceof Error ? err.message : i18n.t('agent:context.renameError')
				showToast({ type: 'error', message: msg })
			}
		},
		[client, showToast]
	)

	const deleteConversation = useCallback(
		async (conversationId: string) => {
			const confirmed = await confirm({
				title: i18n.t('agent:context.deleteConfirmTitle'),
				message: i18n.t('agent:context.deleteConfirmMessage'),
				type: 'danger',
				confirmText: i18n.t('agent:context.deleteConfirmButton'),
				cancelText: i18n.t('common:actions.cancel')
			})
			if (!confirmed) return

			try {
				const res = await client.deleteConversation(conversationId)
				if (res.success) {
					setConversations((prev) => prev.filter((c) => c.id !== conversationId))
					if (activeConversationIdRef.current === conversationId) {
						startNewConversation()
					}
					showToast({ type: 'success', message: i18n.t('agent:context.deleteSuccess') })
				} else {
					throw new Error(res.message || i18n.t('agent:context.deleteError'))
				}
			} catch (err: unknown) {
				const msg = err instanceof Error ? err.message : i18n.t('agent:context.deleteError')
				showToast({ type: 'error', message: msg })
			}
		},
		[client, confirm, showToast, startNewConversation]
	)

	const sendMessage = useCallback(
		async (rawText: string, options?: SendMessageOptions) => {
			const trimmed = rawText.trim()
			if (!trimmed || isSendingRef.current) return

			const shouldAttachPath = Boolean(options?.includeCurrentPath && currentPath && currentPath !== '/')
			const payloadMessage = shouldAttachPath
				? `${i18n.t('agent:contextPrefix', { path: currentPath })}\n${trimmed}`
				: trimmed

			const optimisticUserMsg: AgentUIMessage = {
				id: `temp-user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
				role: 'USER',
				content: options?.displayMessage ?? trimmed,
				contextPath: shouldAttachPath ? currentPath : null,
				createdAt: new Date().toISOString()
			}

			const requestId = generateRequestId()
			const abortController = new AbortController()
			activeRequestIdRef.current = requestId
			activeAbortControllerRef.current = abortController
			isCancelRequestedRef.current = false
			isSendingRef.current = true

			setMessages((prev) => [...prev, optimisticUserMsg])
			setIsSending(true)
			setIsCancelling(false)
			setError(null)

			const previousConvId = activeConversationIdRef.current

			try {
				const res = await client.chatWithAgent(
					{
						message: payloadMessage,
						conversation_id: previousConvId,
						confirmation_token: options?.confirmationToken ?? null,
						request_id: requestId
					},
					{ signal: abortController.signal }
				)

				if (!res.success || !res.data) {
					throw new Error(res.message || res.error || i18n.t('agent:context.noResponseError'))
				}

				const data = res.data
				const resolvedConvId = data.conversation_id

				if (resolvedConvId) {
					setActiveConversationId(resolvedConvId)
					activeConversationIdRef.current = resolvedConvId
				}

				if (data.cancelled) {
					const cancelNotice = data.reply || i18n.t('agent:context.cancelledNotice')
					const cancelledMsg: AgentUIMessage = {
						id: `cancelled-${data.turn_id || Date.now()}`,
						turnId: data.turn_id ?? null,
						role: 'ASSISTANT',
						content: cancelNotice,
						createdAt: new Date().toISOString(),
						isCancelled: true
					}
					setMessages((prev) => [...prev, cancelledMsg])

					if (!previousConvId || previousConvId !== resolvedConvId) {
						void loadConversations()
					}
					if ((data.rolled_back_count ?? 0) > 0) {
						onStorageMutated?.()
					}
					showToast({
						type: (data.rollback_failed_count ?? 0) > 0 ? 'warning' : 'info',
						message: cancelNotice
					})
					return
				}

				const normalizedProposals = (data.pending_proposals || []).map((p) =>
					normalizeProposal(p as ActionProposalDto & Record<string, unknown>)
				)

				if (normalizedProposals.length > 0) {
					setProposalStatuses((prev) => {
						const next = { ...prev }
						for (const proposal of normalizedProposals) {
							if (proposal.proposal_id && !next[proposal.proposal_id]) {
								next[proposal.proposal_id] = 'PENDING'
							}
						}
						return next
					})
				}

				const assistantMsg: AgentUIMessage = {
					id: `assistant-${data.turn_id || Date.now()}`,
					turnId: data.turn_id ?? null,
					role: 'ASSISTANT',
					content: data.reply || '',
					createdAt: new Date().toISOString(),
					pendingProposals: normalizedProposals.length > 0 ? normalizedProposals : undefined
				}

				setMessages((prev) => [...prev, assistantMsg])

				const newUndoables = data.undoable_actions || []
				if (newUndoables.length > 0) {
					setAuditActions((prev) => {
						const map = new Map(prev.map((item) => [item.audit_log_id, item]))
						for (const action of newUndoables) {
							map.set(action.audit_log_id, action)
						}
						return Array.from(map.values())
					})
				}

				if (!previousConvId || previousConvId !== resolvedConvId) {
					void loadConversations()
				}

				if (newUndoables.length > 0 || Boolean(options?.confirmationToken)) {
					onStorageMutated?.()
				}
			} catch (err: unknown) {
				if (isAbortError(err) || isCancelRequestedRef.current) {
					const cancelNotice = i18n.t('agent:context.cancelledNotice')
					setMessages((prev) => [
						...prev,
						{
							id: `cancelled-${Date.now()}`,
							role: 'ASSISTANT',
							content: cancelNotice,
							createdAt: new Date().toISOString(),
							isCancelled: true
						}
					])
					showToast({ type: 'info', message: cancelNotice })
					return
				}

				const msg = err instanceof Error ? err.message : i18n.t('agent:context.sendError')
				setError(msg)
				setMessages((prev) => [
					...prev,
					{
						id: `error-${Date.now()}`,
						role: 'ASSISTANT',
						content: msg,
						createdAt: new Date().toISOString(),
						isError: true
					}
				])
				showToast({ type: 'error', message: msg })
			} finally {
				if (cancelFallbackTimerRef.current) {
					clearTimeout(cancelFallbackTimerRef.current)
					cancelFallbackTimerRef.current = null
				}
				if (activeRequestIdRef.current === requestId) {
					activeRequestIdRef.current = null
					activeAbortControllerRef.current = null
					isCancelRequestedRef.current = false
					isSendingRef.current = false
					setIsSending(false)
					setIsCancelling(false)
				}
			}
		},
		[client, currentPath, loadConversations, onStorageMutated, showToast]
	)

	const cancelCurrentExecution = useCallback(async () => {
		if (!isSendingRef.current || isCancelRequestedRef.current) {
			return
		}
		isCancelRequestedRef.current = true
		setIsCancelling(true)

		const requestId = activeRequestIdRef.current
		const conversationId = activeConversationIdRef.current

		if (cancelFallbackTimerRef.current) {
			clearTimeout(cancelFallbackTimerRef.current)
		}
		cancelFallbackTimerRef.current = setTimeout(() => {
			activeAbortControllerRef.current?.abort()
		}, 8000)

		try {
			await client.cancelAgentChat({
				request_id: requestId,
				conversation_id: conversationId
			})
		} catch {
			activeAbortControllerRef.current?.abort()
		}
	}, [client])

	const handleProposalDecision = useCallback(
		async (proposal: ActionProposalDto, approved: boolean) => {
			const proposalId = proposal.proposal_id
			if (!proposalId) return

			setProposalStatuses((prev) => ({ ...prev, [proposalId]: 'SUBMITTING' }))
			try {
				const res = await client.confirmAgentAction({
					proposal_id: proposalId,
					approved
				})

				if (!res.success || !res.data) {
					throw new Error(res.message || i18n.t('agent:context.confirmError'))
				}

				if (!approved) {
					setProposalStatuses((prev) => ({ ...prev, [proposalId]: 'REJECTED' }))
					showToast({ type: 'info', message: res.data.message || i18n.t('agent:context.rejectedNotice') })
					return
				}

				setProposalStatuses((prev) => ({ ...prev, [proposalId]: 'APPROVED' }))
				showToast({ type: 'success', message: i18n.t('agent:context.approvedNotice') })

				if (res.data.confirmation_token) {
					await sendMessage(i18n.t('agent:confirmationMessage'), {
						confirmationToken: res.data.confirmation_token
					})
				}
			} catch (err: unknown) {
				setProposalStatuses((prev) => ({ ...prev, [proposalId]: 'PENDING' }))
				const msg = err instanceof Error ? err.message : i18n.t('agent:context.confirmProcessError')
				showToast({ type: 'error', message: msg })
			}
		},
		[client, sendMessage, showToast]
	)

	const undoSingleAction = useCallback(
		async (auditLogId: string) => {
			setUndoingIds((prev) => {
				const next = new Set(prev)
				next.add(auditLogId)
				return next
			})

			try {
				const res = await client.undoAgentAction(auditLogId)
				if (!res.success || !res.data) {
					throw new Error(res.message || i18n.t('agent:context.undoError'))
				}
				const result = res.data
				setAuditActions((prev) =>
					prev.map((item) =>
						item.audit_log_id === auditLogId
							? {
									...item,
									undo_status: result.undo_status,
									undone_at: result.undone_at ?? new Date().toISOString()
								}
							: item
					)
				)
				showToast({ type: 'success', message: result.message || i18n.t('agent:context.undoSuccess') })
				onStorageMutated?.()
			} catch (err: unknown) {
				const msg = err instanceof Error ? err.message : i18n.t('agent:context.undoError')
				showToast({ type: 'error', message: msg })
			} finally {
				setUndoingIds((prev) => {
					const next = new Set(prev)
					next.delete(auditLogId)
					return next
				})
			}
		},
		[client, onStorageMutated, showToast]
	)

	const undoTurn = useCallback(
		async (turnId: string, rewind = true) => {
			const convId = activeConversationIdRef.current
			if (!convId || !turnId) return

			if (rewind) {
				const confirmed = await confirm({
					title: i18n.t('agent:context.undoTurnConfirmTitle'),
					message: i18n.t('agent:context.undoTurnConfirmMessage'),
					type: 'warning',
					confirmText: i18n.t('agent:context.undoTurnConfirmButton'),
					cancelText: i18n.t('common:actions.cancel')
				})
				if (!confirmed) return
			}

			setUndoingIds((prev) => {
				const next = new Set(prev)
				next.add(turnId)
				return next
			})

			try {
				const res = await client.undoAgentTurn(convId, turnId, rewind)
				if (!res.success || !res.data) {
					throw new Error(res.message || i18n.t('agent:context.undoTurnError'))
				}
				showToast({
					type: res.data.failed_count > 0 ? 'warning' : 'success',
					message: res.data.message || i18n.t('agent:context.undoTurnSuccess')
				})
				await selectConversation(convId)
				onStorageMutated?.()
			} catch (err: unknown) {
				const msg = err instanceof Error ? err.message : i18n.t('agent:context.undoTurnError')
				showToast({ type: 'error', message: msg })
			} finally {
				setUndoingIds((prev) => {
					const next = new Set(prev)
					next.delete(turnId)
					return next
				})
			}
		},
		[client, confirm, onStorageMutated, selectConversation, showToast]
	)

	return (
		<AgentChatContext.Provider
			value={{
				isDrawerOpen,
				openDrawer,
				closeDrawer,
				toggleDrawer,
				conversations,
				isLoadingConversations,
				activeConversationId,
				messages,
				auditActions,
				isLoadingDetail,
				isSending,
				isCancelling,
				error,
				currentPath,
				proposalStatuses,
				undoingIds,
				loadConversations,
				selectConversation,
				startNewConversation,
				renameConversation,
				deleteConversation,
				sendMessage,
				cancelCurrentExecution,
				handleProposalDecision,
				undoSingleAction,
				undoTurn,
				navigateToNode: (nodeId: string) => onNavigateToNode?.(nodeId)
			}}
		>
			{children}
		</AgentChatContext.Provider>
	)
}

export function useAgentChat(): AgentChatContextType {
	const context = useContext(AgentChatContext)
	if (!context) {
		throw new Error('useAgentChat must be used within an AgentChatProvider')
	}
	return context
}

export function useOptionalAgentChat(): AgentChatContextType | undefined {
	return useContext(AgentChatContext)
}
