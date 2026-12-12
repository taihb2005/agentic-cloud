import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ApiClient, apiClient } from '@/adapters/agentic-cloud/api-client'
import type {
	AgentChatResponse,
	ApiResponse,
	ConversationDetailDto,
	ConversationSummaryDto,
	NodeResponse,
	PagedResponse,
	PublicShareInfoResponse,
	SpringPageResponse,
	UserQuotaResponse,
	UserResponse
} from '@/adapters/agentic-cloud/types'
import { InMemoryFileBrowserAdapter } from '@/adapters/in-memory'
import { AuthModal } from '@/app/components/AuthModal'
import { Header } from '@/app/components/Header'
import { PublicShareView } from '@/app/components/PublicShareView'
import { AgentChatDrawer } from '@/app/components/agent/AgentChatDrawer'
import { AgentChatProvider } from '@/app/context/AgentChatContext'
import { AuthProvider } from '@/app/context/AuthContext'
import { NotificationProvider } from '@/app/context/NotificationContext'
import { FileBrowser } from '@/components/file-browser'
import { LOCALE_STORAGE_KEY, LocaleProvider, detectRegionLocale, i18n } from '@/index'
import {
	formatConversationDate,
	formatDateTime,
	formatRelativeModified,
	formatShortDate,
	formatTime
} from '@/i18n/format'
import { FileBrowserProvider } from '@/transfers/file-browser-provider'

const MOCK_USER: UserResponse = {
	id: 'u1',
	username: 'alice',
	email: 'alice@example.com',
	storage: {
		user_id: 'u1',
		storage_prefix: 'users/alice',
		storage_bucket_name: 'bucket',
		storage_max_quota_bytes: 1024 * 1024,
		storage_current_quota_bytes: 512,
		root_node_id: 'root-1',
		root_node_name: 'root',
		root_node_path: '/'
	}
}

const MOCK_QUOTA: UserQuotaResponse = {
	user_id: 'u1',
	storage_id: 'storage-1',
	current_quota: 512,
	max_quota: 1024 * 1024,
	unit: 'B',
	usage_percentage: 0.1,
	status: 'ACTIVE'
}

function okResponse<T>(data: T): Promise<ApiResponse<T>> {
	return Promise.resolve({
		success: true,
		code: 200,
		message: 'OK',
		data,
		timestamp: '2026-01-01T00:00:00Z'
	})
}

async function selectLanguageOption(user: ReturnType<typeof userEvent.setup>, optionLabel: RegExp) {
	const trigger = await screen.findByRole('button', { name: /Select display language|Chọn ngôn ngữ/i })
	await user.click(trigger)
	const menuItem = await screen.findByRole('menuitemradio', { name: optionLabel })
	await user.click(menuItem)
}

describe('i18n locale switching and formatting', () => {
	beforeEach(async () => {
		localStorage.clear()
		await i18n.changeLanguage('vi')
	})

	afterEach(() => {
		vi.restoreAllMocks()
		localStorage.clear()
	})

	test('LanguageSwitcher in Header switches live between VI, EN, and Auto and updates DOM & localStorage', async () => {
		const user = userEvent.setup()
		apiClient.setSession({
			access_token: 'tok',
			refresh_token: 'ref',
			token_type: 'Bearer',
			user_id: 'u1',
			username: 'alice',
			email: 'alice@example.com',
			roles: ['USER']
		})
		vi.spyOn(apiClient, 'getMe').mockImplementation(() => okResponse(MOCK_USER))
		vi.spyOn(apiClient, 'getUserQuota').mockImplementation(() => okResponse(MOCK_QUOTA))

		render(
			<LocaleProvider initialPreference="vi">
				<NotificationProvider>
					<AuthProvider>
						<Header />
					</AuthProvider>
				</NotificationProvider>
			</LocaleProvider>
		)

		expect(await screen.findByRole('button', { name: 'Đăng xuất' })).toBeInTheDocument()
		expect(document.documentElement.lang).toBe('vi')

		await selectLanguageOption(user, /^English$/i)

		await waitFor(() => {
			expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
		})
		expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en')
		expect(document.documentElement.lang).toBe('en')
		expect(document.title).toBe('Agentic Cloud: Intelligent Cloud Storage Platform')

		await selectLanguageOption(user, /^Tiếng Việt$/i)

		await waitFor(() => {
			expect(screen.getByRole('button', { name: 'Đăng xuất' })).toBeInTheDocument()
		})
		expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('vi')
		expect(document.documentElement.lang).toBe('vi')
		expect(document.title).toBe('Agentic Cloud: Nền tảng lưu trữ đám mây thông minh')

		await selectLanguageOption(user, /^(?:Tự động|Auto)\b/i)

		await waitFor(() => {
			expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBeNull()
		})
		expect(document.documentElement.lang).toBe(detectRegionLocale())
	})

	test('AuthModal and PublicShareView expose LanguageSwitcher and update copy live', async () => {
		const user = userEvent.setup()

		const authRender = render(
			<LocaleProvider initialPreference="vi">
				<NotificationProvider>
					<AuthProvider>
						<AuthModal />
					</AuthProvider>
				</NotificationProvider>
			</LocaleProvider>
		)

		expect(await screen.findByRole('button', { name: 'Đăng nhập' })).toBeInTheDocument()
		await selectLanguageOption(user, /^English$/i)
		await waitFor(() => {
			expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
		})
		expect(screen.getByLabelText('Username')).toBeInTheDocument()
		authRender.unmount()

		vi.spyOn(apiClient, 'getPublicShareInfo').mockImplementation(() =>
			okResponse<PublicShareInfoResponse>({
				share_token: 'tok-public',
				node_id: 10,
				node_name: 'PublicDocs',
				is_folder: true,
				share_mode: 'PUBLIC_LINK',
				permission: 'VIEW',
				is_owner: false,
				owner_display_name: 'alice'
			})
		)
		vi.spyOn(apiClient, 'getPublicShareNodes').mockImplementation(() =>
			okResponse<PagedResponse<NodeResponse>>({
				content: [],
				page: 0,
				size: 20,
				total_elements: 0,
				total_pages: 1,
				last: true
			})
		)

		render(
			<LocaleProvider initialPreference="en">
				<NotificationProvider>
					<AuthProvider>
						<PublicShareView shareToken="tok-public" onBackHome={vi.fn()} />
					</AuthProvider>
				</NotificationProvider>
			</LocaleProvider>
		)

		expect(await screen.findByText('View only')).toBeInTheDocument()
		expect(screen.getByText('Shared by alice · Public')).toBeInTheDocument()
		await selectLanguageOption(user, /^Tiếng Việt$/i)
		await waitFor(() => {
			expect(screen.getByText('Chỉ xem')).toBeInTheDocument()
		})
		expect(screen.getByText('Chia sẻ bởi alice · Công khai')).toBeInTheDocument()
	})

	test('FileBrowser and AgentChatDrawer switch languages live', async () => {
		const user = userEvent.setup()
		const adapter = new InMemoryFileBrowserAdapter()
		await adapter.createFolder?.('/docs')

		localStorage.setItem('agentic_cloud_access_token', 'tok')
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

		render(
			<LocaleProvider initialPreference="vi">
				<NotificationProvider>
					<AuthProvider>
						<FileBrowserProvider>
							<AgentChatProvider currentPath="/docs">
								<Header />
								<FileBrowser adapter={adapter} />
								<AgentChatDrawer />
							</AgentChatProvider>
						</FileBrowserProvider>
					</AuthProvider>
				</NotificationProvider>
			</LocaleProvider>
		)

		expect(await screen.findByRole('button', { name: 'Thư mục mới' })).toBeInTheDocument()
		await user.click(screen.getByRole('button', { name: /Trợ lý/i }))
		expect(await screen.findByText('Trợ lý AI Agent')).toBeInTheDocument()
		expect(screen.getByRole('button', { name: /Hội thoại mới/i })).toBeInTheDocument()

		await selectLanguageOption(user, /^English$/i)

		await waitFor(() => {
			expect(screen.getByRole('button', { name: 'New folder' })).toBeInTheDocument()
		})
		expect(screen.getByText('AI Agent Assistant')).toBeInTheDocument()
		expect(screen.getByRole('button', { name: /New conversation/i })).toBeInTheDocument()
	})

	test('ApiClient sends Accept-Language and X-Language headers synchronized with locale preference', async () => {
		const capturedHeaders: Headers[] = []
		vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) => {
			capturedHeaders.push(new Headers(init?.headers))
			return Promise.resolve(
				new Response(JSON.stringify({ success: true, code: 200, data: { ok: true } }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				})
			)
		})

		const client = new ApiClient('http://localhost:8089')

		client.setLocale('en')
		await client.get('/api/v1/test')
		expect(capturedHeaders[0].get('Accept-Language')).toBe('en')
		expect(capturedHeaders[0].get('X-Language')).toBe('en')

		client.setLocale(null)
		await client.get('/api/v1/test')
		expect(capturedHeaders[1].get('Accept-Language')).toBe(detectRegionLocale())
		expect(capturedHeaders[1].has('X-Language')).toBe(false)
	})

	test('AgentChatContext parses both Vietnamese and English folder context prefixes and sends localized prefix', async () => {
		const user = userEvent.setup()
		localStorage.setItem('agentic_cloud_access_token', 'tok')
		localStorage.setItem('agentic_cloud_user', JSON.stringify(MOCK_USER))

		vi.spyOn(ApiClient.prototype, 'getMe').mockImplementation(() => okResponse(MOCK_USER))
		vi.spyOn(ApiClient.prototype, 'getUserQuota').mockImplementation(() => okResponse(MOCK_QUOTA))
		vi.spyOn(ApiClient.prototype, 'listConversations').mockImplementation(() =>
			okResponse<SpringPageResponse<ConversationSummaryDto>>({
				content: [
					{
						id: 'conv-dual',
						title: 'Dual prefix',
						status: 'ACTIVE',
						created_at: '2026-01-01T00:00:00Z',
						updated_at: '2026-01-01T00:00:00Z'
					}
				],
				number: 0,
				size: 30,
				total_elements: 1,
				total_pages: 1,
				last: true
			})
		)
		vi.spyOn(ApiClient.prototype, 'getConversationDetail').mockImplementation(() =>
			okResponse<ConversationDetailDto>({
				id: 'conv-dual',
				title: 'Dual prefix',
				status: 'ACTIVE',
				created_at: '2026-01-01T00:00:00Z',
				updated_at: '2026-01-01T00:00:00Z',
				messages: [
					{
						id: 'u-vi',
						role: 'USER',
						content: '[Thư mục hiện tại: /tai-lieu]\nCâu hỏi tiếng Việt'
					},
					{
						id: 'u-en',
						role: 'USER',
						content: '[Current folder: /docs]\nEnglish question'
					}
				],
				audit_actions: []
			})
		)
		const chatSpy = vi.spyOn(ApiClient.prototype, 'chatWithAgent').mockImplementation(() =>
			okResponse<AgentChatResponse>({
				conversation_id: 'conv-dual',
				turn_id: 'turn-3',
				reply: 'Done',
				pending_proposals: null,
				undoable_actions: null
			})
		)

		render(
			<LocaleProvider initialPreference="en">
				<NotificationProvider>
					<AuthProvider>
						<AgentChatProvider currentPath="/projects">
							<Header />
							<AgentChatDrawer />
						</AgentChatProvider>
					</AuthProvider>
				</NotificationProvider>
			</LocaleProvider>
		)

		await user.click(await screen.findByRole('button', { name: /Assistant/i }))
		await user.click(await screen.findByRole('button', { name: /History/i }))
		await user.click(await screen.findByText('Dual prefix'))

		expect(await screen.findByText('Câu hỏi tiếng Việt')).toBeInTheDocument()
		expect(screen.getByText('English question')).toBeInTheDocument()
		expect(screen.getByText('/tai-lieu')).toBeInTheDocument()
		expect(screen.getByText('/docs')).toBeInTheDocument()

		const input = screen.getByRole('textbox')
		await user.type(input, 'Summarize folder')
		await user.keyboard('{Enter}')

		await waitFor(() => {
			expect(chatSpy).toHaveBeenCalledTimes(1)
		})
		expect(chatSpy.mock.calls[0]?.[0]?.message).toBe('[Current folder: /projects]\nSummarize folder')
	})

	test('date formatting helpers follow active locale', () => {
		const iso = '2026-06-15T14:30:00.000Z'
		const viDateTime = formatDateTime(iso, 'vi')
		const enDateTime = formatDateTime(iso, 'en')

		expect(viDateTime.length).toBeGreaterThan(0)
		expect(enDateTime.length).toBeGreaterThan(0)
		expect(formatTime(iso, 'en').length).toBeGreaterThan(0)
		expect(formatShortDate(iso, 'vi')).toBe('15/6')
		expect(formatShortDate(iso, 'en')).toBe('6/15')
		expect(formatConversationDate(iso, 'en').length).toBeGreaterThan(0)

		const yesterdayIso = new Date(Date.now() - 86_400_000).toISOString()
		const tVi = i18n.getFixedT('vi', 'fileBrowser')
		const tEn = i18n.getFixedT('en', 'fileBrowser')
		expect(formatRelativeModified(yesterdayIso, 'vi', tVi)).toBe('Hôm qua')
		expect(formatRelativeModified(yesterdayIso, 'en', tEn)).toBe('Yesterday')
	})
})
