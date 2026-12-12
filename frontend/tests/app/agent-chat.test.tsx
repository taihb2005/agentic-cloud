import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ApiClient } from '@/adapters/agentic-cloud/api-client'
import type {
	AgentChatResponse,
	CancelAgentChatResponse,
	ConfirmActionResponse,
	ConversationDetailDto,
	ConversationSummaryDto,
	SpringPageResponse,
	TurnUndoResponse,
	UserQuotaResponse,
	UserResponse
} from '@/adapters/agentic-cloud/types'
import { AgentChatDrawer } from '@/app/components/agent/AgentChatDrawer'
import { Header } from '@/app/components/Header'
import { AgentChatProvider } from '@/app/context/AgentChatContext'
import { AuthProvider } from '@/app/context/AuthContext'
import { NotificationProvider } from '@/app/context/NotificationContext'
import { i18n } from '@/i18n'

const MOCK_USER: UserResponse = {
	id: 'user-123',
	username: 'alice',
	email: 'alice@example.com',
	storage: {
		user_id: 'user-123',
		storage_prefix: 'users/alice',
		storage_bucket_name: 'bucket',
		storage_max_quota_bytes: 1024 * 1024 * 100,
		storage_current_quota_bytes: 1024,
		root_node_id: 'root-1',
		root_node_name: 'root',
		root_node_path: '/'
	}
}

const MOCK_QUOTA: UserQuotaResponse = {
	user_id: 'user-123',
	storage_id: 'storage-1',
	current_quota: 1024,
	max_quota: 1024 * 1024 * 100,
	unit: 'B',
	usage_percentage: 1,
	status: 'ACTIVE'
}

function okResponse<T>(data: T, message = 'OK') {
	return Promise.resolve({
		success: true,
		code: 200,
		message,
		data
	})
}

function renderChatShell(options?: { currentPath?: string; onStorageMutated?: () => void }) {
	const onStorageMutated = options?.onStorageMutated ?? vi.fn()
	const utils = render(
		<NotificationProvider>
			<AuthProvider>
				<AgentChatProvider currentPath={options?.currentPath ?? '/'} onStorageMutated={onStorageMutated}>
					<Header />
					<AgentChatDrawer />
				</AgentChatProvider>
			</AuthProvider>
		</NotificationProvider>
	)
	return { ...utils, onStorageMutated }
}

describe('AgentChatDrawer integration', () => {
	beforeEach(async () => {
		await i18n.changeLanguage('vi')
		localStorage.setItem('agentic_cloud_access_token', 'test-jwt-token')
		localStorage.setItem('agentic_cloud_user', JSON.stringify(MOCK_USER))

		vi.spyOn(ApiClient.prototype, 'getMe').mockImplementation(() => okResponse(MOCK_USER))
		vi.spyOn(ApiClient.prototype, 'getUserQuota').mockImplementation(() => okResponse(MOCK_QUOTA))
		vi.spyOn(ApiClient.prototype, 'listConversations').mockImplementation(() =>
			okResponse<SpringPageResponse<ConversationSummaryDto>>({
				content: [],
				number: 0,
				size: 30,
				total_elements: 0,
				total_pages: 0,
				last: true
			})
		)
	})

	afterEach(() => {
		vi.restoreAllMocks()
		localStorage.clear()
	})

	test('opens drawer from Header button, sends a message, and renders Markdown response', async () => {
		const user = userEvent.setup()
		const chatSpy = vi.spyOn(ApiClient.prototype, 'chatWithAgent').mockImplementation(() =>
			okResponse<AgentChatResponse>({
				conversation_id: 'conv-1',
				turn_id: 'turn-1',
				reply: 'Đã tìm thấy **báo cáo**:\n- `report.pdf`',
				pending_proposals: null,
				undoable_actions: null
			})
		)

		renderChatShell({ currentPath: '/TaiLieu' })

		const toggleBtn = await screen.findByRole('button', { name: /Trợ lý/i })
		await user.click(toggleBtn)

		expect(screen.getByRole('complementary', { name: 'Trợ lý AI Agent' })).toBeInTheDocument()

		const input = screen.getByPlaceholderText('Nhập yêu cầu cho AI Agent...')
		await user.type(input, 'Tìm file báo cáo{Enter}')

		await waitFor(() => {
			expect(chatSpy).toHaveBeenCalledWith(
				{
					message: '[Thư mục hiện tại: /TaiLieu]\nTìm file báo cáo',
					conversation_id: null,
					confirmation_token: null,
					request_id: expect.any(String)
				},
				{ signal: expect.any(AbortSignal) }
			)
		})

		expect(await screen.findByText('báo cáo', { selector: 'strong' })).toBeInTheDocument()
		expect(screen.getByText('report.pdf', { selector: 'code' })).toBeInTheDocument()
	})

	test('manages conversation history: select, rename, and delete', async () => {
		const user = userEvent.setup()
		const initialList: ConversationSummaryDto[] = [
			{
				id: 'conv-1',
				title: 'Tổ chức tài liệu',
				status: 'ACTIVE',
				current_turn_number: 1,
				last_message_at: '2026-12-01T10:00:00Z'
			}
		]

		vi.spyOn(ApiClient.prototype, 'listConversations').mockImplementation(() =>
			okResponse<SpringPageResponse<ConversationSummaryDto>>({
				content: initialList,
				number: 0,
				size: 30,
				total_elements: 1,
				total_pages: 1,
				last: true
			})
		)

		vi.spyOn(ApiClient.prototype, 'getConversationDetail').mockImplementation(() =>
			okResponse<ConversationDetailDto>({
				id: 'conv-1',
				title: 'Tổ chức tài liệu',
				status: 'ACTIVE',
				messages: [
					{ id: 'm1', turn_id: 't1', role: 'USER', content: 'Xin chào' },
					{ id: 'm2', turn_id: 't1', role: 'AI', content: 'Tôi có thể giúp gì?' }
				],
				audit_actions: []
			})
		)

		const updateSpy = vi.spyOn(ApiClient.prototype, 'updateConversation').mockImplementation((id, data) =>
			okResponse<ConversationSummaryDto>({
				id,
				title: data.title || 'Tài liệu 2026',
				status: 'ACTIVE'
			})
		)

		const deleteSpy = vi
			.spyOn(ApiClient.prototype, 'deleteConversation')
			.mockImplementation(() => okResponse<void>(undefined as unknown as void))

		renderChatShell()

		await user.click(await screen.findByRole('button', { name: /Trợ lý/i }))
		await user.click(screen.getByTitle('Lịch sử hội thoại'))

		expect(await screen.findByText('Tổ chức tài liệu')).toBeInTheDocument()

		// Select conversation
		await user.click(screen.getByText('Tổ chức tài liệu'))
		expect(await screen.findByText('Tôi có thể giúp gì?')).toBeInTheDocument()

		// Reopen history and rename
		await user.click(screen.getByTitle('Lịch sử hội thoại'))
		await user.click(screen.getByTitle('Đổi tên hội thoại'))
		const renameInput = screen.getByDisplayValue('Tổ chức tài liệu')
		await user.clear(renameInput)
		await user.type(renameInput, 'Tài liệu 2026{Enter}')

		await waitFor(() => {
			expect(updateSpy).toHaveBeenCalledWith('conv-1', { title: 'Tài liệu 2026' })
		})
		expect(await screen.findByText('Tài liệu 2026')).toBeInTheDocument()

		// Delete conversation via confirm modal
		await user.click(screen.getByTitle('Xóa hội thoại'))
		const deleteDialogButtons = await screen.findAllByRole('button', { name: 'Xóa hội thoại' })
		await user.click(deleteDialogButtons[deleteDialogButtons.length - 1])

		await waitFor(() => {
			expect(deleteSpy).toHaveBeenCalledWith('conv-1')
		})
	})

	test('handles HITL confirmation proposal and triggers onStorageMutated after execution', async () => {
		const user = userEvent.setup()
		const onStorageMutated = vi.fn()

		const chatSpy = vi
			.spyOn(ApiClient.prototype, 'chatWithAgent')
			.mockImplementationOnce(() =>
				okResponse<AgentChatResponse>({
					conversation_id: 'conv-hitl',
					turn_id: 'turn-1',
					reply: 'Hành động xóa vĩnh viễn cần bạn xác nhận.',
					pending_proposals: [
						{
							proposal_id: 'prop-1',
							action_type: 'HARD_DELETE',
							target_node_ids: ['node-99'],
							description: 'Xóa vĩnh viễn tệp secret.txt',
							requires_explicit_confirmation: true
						}
					],
					undoable_actions: null
				})
			)
			.mockImplementationOnce(() =>
				okResponse<AgentChatResponse>({
					conversation_id: 'conv-hitl',
					turn_id: 'turn-2',
					reply: 'Đã xóa vĩnh viễn secret.txt thành công.',
					pending_proposals: null,
					undoable_actions: null
				})
			)

		const confirmSpy = vi.spyOn(ApiClient.prototype, 'confirmAgentAction').mockImplementation(() =>
			okResponse<ConfirmActionResponse>({
				proposal_id: 'prop-1',
				action_type: 'HARD_DELETE',
				target_node_id: 'node-99',
				approved: true,
				status: 'APPROVED',
				confirmation_token: 'tok-xyz',
				message: 'Đã xác nhận'
			})
		)

		renderChatShell({ onStorageMutated })

		await user.click(await screen.findByRole('button', { name: /Trợ lý/i }))
		const input = screen.getByPlaceholderText('Nhập yêu cầu cho AI Agent...')
		await user.type(input, 'Xóa vĩnh viễn secret.txt{Enter}')

		expect(await screen.findByText('Xóa vĩnh viễn tệp secret.txt')).toBeInTheDocument()
		expect(onStorageMutated).not.toHaveBeenCalled()

		await user.click(screen.getByRole('button', { name: /Xác nhận thực thi/i }))

		await waitFor(() => {
			expect(confirmSpy).toHaveBeenCalledWith({
				proposal_id: 'prop-1',
				approved: true
			})
		})

		await waitFor(() => {
			expect(chatSpy).toHaveBeenLastCalledWith(
				{
					message: 'Tôi đã xác nhận thực thi hành động này.',
					conversation_id: 'conv-hitl',
					confirmation_token: 'tok-xyz',
					request_id: expect.any(String)
				},
				{ signal: expect.any(AbortSignal) }
			)
		})

		expect(await screen.findByText('Đã xóa vĩnh viễn secret.txt thành công.')).toBeInTheDocument()
		expect(onStorageMutated).toHaveBeenCalledTimes(1)
	})

	test('handles compact undo arrow button under reply and triggers onStorageMutated', async () => {
		const user = userEvent.setup()
		const onStorageMutated = vi.fn()

		vi.spyOn(ApiClient.prototype, 'chatWithAgent').mockImplementation(() =>
			okResponse<AgentChatResponse>({
				conversation_id: 'conv-undo',
				turn_id: 'turn-u1',
				reply: 'Đã tạo thư mục Dự án 2026.',
				pending_proposals: null,
				undoable_actions: [
					{
						audit_log_id: 'audit-1',
						turn_id: 'turn-u1',
						action_type: 'CREATE_FOLDER',
						tool_name: 'createFolder',
						target_node_id: 'node-200',
						status: 'SUCCESS',
						undo_status: 'UNDOABLE'
					},
					{
						audit_log_id: 'audit-2',
						turn_id: 'turn-u1',
						action_type: 'STAR',
						tool_name: 'toggleStar',
						target_node_id: 'node-200',
						status: 'SUCCESS',
						undo_status: 'UNDOABLE'
					}
				]
			})
		)

		const undoTurnSpy = vi.spyOn(ApiClient.prototype, 'undoAgentTurn').mockImplementation(() =>
			okResponse<TurnUndoResponse>({
				conversation_id: 'conv-undo',
				turn_id: 'turn-u1',
				total_actions: 2,
				undone_count: 2,
				failed_count: 0,
				conversation_rewound: true,
				results: [],
				message: 'Đã hoàn tác lượt hội thoại'
			})
		)

		vi.spyOn(ApiClient.prototype, 'getConversationDetail').mockImplementation(() =>
			okResponse<ConversationDetailDto>({
				id: 'conv-undo',
				title: 'Tạo thư mục',
				status: 'ACTIVE',
				messages: [],
				audit_actions: []
			})
		)

		renderChatShell({ onStorageMutated })

		await user.click(await screen.findByRole('button', { name: /Trợ lý/i }))
		const input = screen.getByPlaceholderText('Nhập yêu cầu cho AI Agent...')
		await user.type(input, 'Tạo thư mục Dự án 2026{Enter}')

		const undoBtn = await screen.findByRole('button', { name: 'Hoàn tác' })
		expect(screen.queryByText(/Đã thực hiện .* thao tác/)).not.toBeInTheDocument()
		expect(onStorageMutated).toHaveBeenCalledTimes(1)

		// Click the simple undo arrow button under assistant reply -> confirm modal
		await user.click(undoBtn)
		const confirmTurnBtn = await screen.findByRole('button', { name: 'Hoàn tác cả lượt' })
		await user.click(confirmTurnBtn)

		await waitFor(() => {
			expect(undoTurnSpy).toHaveBeenCalledWith('conv-undo', 'turn-u1', true)
		})
		expect(onStorageMutated).toHaveBeenCalledTimes(2)
	})

	test('cancels in-flight execution via Stop button, triggers rollback notification, and refreshes storage', async () => {
		const user = userEvent.setup()
		const onStorageMutated = vi.fn()

		let resolveChat!: (value: Awaited<ReturnType<typeof okResponse<AgentChatResponse>>>) => void
		let capturedRequestId: string | null | undefined

		vi.spyOn(ApiClient.prototype, 'chatWithAgent').mockImplementation((payload) => {
			capturedRequestId = payload.request_id
			return new Promise((resolve) => {
				resolveChat = resolve
			})
		})

		const cancelSpy = vi.spyOn(ApiClient.prototype, 'cancelAgentChat').mockImplementation((payload) => {
			resolveChat({
				success: true,
				code: 200,
				message: 'OK',
				data: {
					conversation_id: 'conv-cancel-1',
					turn_id: 'turn-cancel-1',
					reply: 'Đã hủy thực thi theo yêu cầu của bạn và đã tự động hoàn tác 2 thao tác.',
					cancelled: true,
					rolled_back_count: 2,
					rollback_failed_count: 0
				}
			})
			return okResponse<CancelAgentChatResponse>({
				request_id: payload.request_id ?? null,
				conversation_id: 'conv-cancel-1',
				turn_id: 'turn-cancel-1',
				cancelled: true,
				status: 'CANCELLING',
				message: 'Đã gửi yêu cầu hủy thực thi AI Agent.'
			})
		})

		renderChatShell({ onStorageMutated })

		await user.click(await screen.findByRole('button', { name: /Trợ lý/i }))
		const input = screen.getByPlaceholderText('Nhập yêu cầu cho AI Agent...')
		await user.type(input, 'Tạo cây thư mục và di chuyển file{Enter}')

		const stopButton = await screen.findByRole('button', { name: 'Hủy thực thi' })
		await user.click(stopButton)

		await waitFor(() => {
			expect(cancelSpy).toHaveBeenCalledWith({
				request_id: capturedRequestId,
				conversation_id: null
			})
		})

		expect(screen.getByText('Tạo cây thư mục và di chuyển file')).toBeInTheDocument()
		expect(
			(
				await screen.findAllByText(
					'Đã hủy thực thi theo yêu cầu của bạn và đã tự động hoàn tác 2 thao tác.'
				)
			).length
		).toBeGreaterThanOrEqual(1)
		expect(onStorageMutated).toHaveBeenCalledTimes(1)
	})

	test('cancels in-flight execution on Escape key and recovers cleanly if request aborts', async () => {
		const user = userEvent.setup()

		vi.spyOn(ApiClient.prototype, 'chatWithAgent').mockImplementation((_payload, options) => {
			return new Promise((_resolve, reject) => {
				options?.signal?.addEventListener('abort', () => {
					const abortErr = new Error('The operation was aborted')
					abortErr.name = 'AbortError'
					reject(abortErr)
				})
			})
		})

		const cancelSpy = vi
			.spyOn(ApiClient.prototype, 'cancelAgentChat')
			.mockRejectedValue(new Error('Network timeout'))

		renderChatShell()

		await user.click(await screen.findByRole('button', { name: /Trợ lý/i }))
		const input = screen.getByPlaceholderText('Nhập yêu cầu cho AI Agent...')
		await user.type(input, 'Xử lý hàng loạt{Enter}')

		expect(await screen.findByRole('button', { name: 'Hủy thực thi' })).toBeInTheDocument()

		await user.keyboard('{Escape}')

		await waitFor(() => {
			expect(cancelSpy).toHaveBeenCalledTimes(1)
		})

		expect((await screen.findAllByText('Đã hủy thực thi theo yêu cầu của bạn.')).length).toBeGreaterThanOrEqual(1)
		expect(input).not.toBeDisabled()
	})
})
