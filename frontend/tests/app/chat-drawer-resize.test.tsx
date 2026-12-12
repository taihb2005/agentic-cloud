import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ApiClient } from '@/adapters/agentic-cloud/api-client'
import type { SpringPageResponse, ConversationSummaryDto, UserQuotaResponse, UserResponse } from '@/adapters/agentic-cloud/types'
import { AgentChatDrawer } from '@/app/components/agent/AgentChatDrawer'
import { Header } from '@/app/components/Header'
import { AgentChatProvider } from '@/app/context/AgentChatContext'
import { AuthProvider } from '@/app/context/AuthContext'
import { NotificationProvider } from '@/app/context/NotificationContext'
import { i18n } from '@/i18n'

const MOCK_USER: UserResponse = {
	id: 'user-123',
	username: 'alice',
	email: 'alice@example.com'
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

function okResponse<T>(data: T) {
	return Promise.resolve({
		success: true,
		code: 200,
		message: 'OK',
		data
	})
}

describe('AgentChatDrawer resize & fullscreen', () => {
	beforeEach(async () => {
		await i18n.changeLanguage('vi')
		localStorage.clear()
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

	test('supports horizontal drag resizing, keyboard resizing, double-click reset, and fullscreen toggle', async () => {
		const user = userEvent.setup()

		render(
			<NotificationProvider>
				<AuthProvider>
					<AgentChatProvider currentPath="/">
						<Header />
						<AgentChatDrawer />
					</AgentChatProvider>
				</AuthProvider>
			</NotificationProvider>
		)

		const toggleBtn = await screen.findByRole('button', { name: /Trợ lý/i })
		await user.click(toggleBtn)

		const drawer = screen.getByRole('complementary', { name: 'Trợ lý AI Agent' })
		const separator = screen.getByRole('separator', { name: 'Thay đổi độ rộng khung chat' })

		expect(drawer.style.getPropertyValue('--chat-width')).toBe('420px')

		// Kéo sang trái 120px để mở rộng khung chat lên 540px
		fireEvent.mouseDown(separator, { button: 0, clientX: 600 })
		fireEvent.mouseMove(window, { clientX: 480 })
		fireEvent.mouseUp(window)

		expect(drawer.style.getPropertyValue('--chat-width')).toBe('540px')
		expect(localStorage.getItem('agentic_cloud_chat_width')).toBe('540')

		// Bàn phím ArrowLeft tăng 24px, Home đặt lại mặc định 420px
		fireEvent.keyDown(separator, { key: 'ArrowLeft' })
		expect(drawer.style.getPropertyValue('--chat-width')).toBe('564px')

		fireEvent.doubleClick(separator)
		expect(drawer.style.getPropertyValue('--chat-width')).toBe('420px')

		// Bật toàn màn hình
		const fullscreenBtn = screen.getByRole('button', { name: 'Mở rộng toàn màn hình' })
		await user.click(fullscreenBtn)

		expect(drawer.className).toContain('fixed inset-0 z-50')
		expect(screen.queryByRole('separator', { name: 'Thay đổi độ rộng khung chat' })).not.toBeInTheDocument()
		expect(screen.getByRole('button', { name: 'Thu nhỏ khung chat' })).toHaveAttribute('aria-pressed', 'true')

		// Nhấn Escape thoát toàn màn hình
		fireEvent.keyDown(window, { key: 'Escape' })
		expect(drawer.className).not.toContain('fixed inset-0 z-50')
		expect(screen.getByRole('separator', { name: 'Thay đổi độ rộng khung chat' })).toBeInTheDocument()
	})
})
