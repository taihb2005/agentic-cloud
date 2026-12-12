import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { apiClient } from '@/adapters/agentic-cloud/api-client'
import type {
	ApiResponse,
	NodeResponse,
	PagedResponse,
	PublicShareInfoResponse
} from '@/adapters/agentic-cloud/types'
import { PublicShareView } from '@/app/components/PublicShareView'
import { AuthProvider } from '@/app/context/AuthContext'
import { NotificationProvider } from '@/app/context/NotificationContext'
import { i18n } from '@/i18n'

function okResponse<T>(data: T, message = 'OK'): Promise<ApiResponse<T>> {
	return Promise.resolve({
		success: true,
		code: 200,
		message,
		data,
		timestamp: '2026-01-01T00:00:00Z'
	})
}

function renderPublicShare(shareToken: string, onBackHome = vi.fn()) {
	return {
		onBackHome,
		...render(
			<NotificationProvider>
				<AuthProvider>
					<PublicShareView shareToken={shareToken} onBackHome={onBackHome} />
				</AuthProvider>
			</NotificationProvider>
		)
	}
}

describe('PublicShareView full-screen workspace & single-file view', () => {
	beforeEach(async () => {
		localStorage.clear()
		await i18n.changeLanguage('vi')
	})

	afterEach(() => {
		vi.restoreAllMocks()
		localStorage.clear()
	})

	test('renders full-screen FileBrowser without sidebar for shared folder and respects EDIT/VIEW in ... menu', async () => {
		const user = userEvent.setup()
		vi.spyOn(apiClient, 'getPublicShareInfo').mockResolvedValue(
			okResponse<PublicShareInfoResponse>({
				share_token: 'tok_folder_edit',
				node_id: 50,
				node_name: 'Shared-Workspace',
				is_folder: true,
				share_mode: 'PUBLIC_LINK',
				permission: 'EDIT',
				is_owner: false,
				owner_display_name: 'alice'
			})
		)
		vi.spyOn(apiClient, 'getPublicShareNodes').mockResolvedValue(
			okResponse<PagedResponse<NodeResponse>>({
				content: [
					{
						id: 51,
						parent_id: 50,
						name: 'readme.md',
						is_folder: false,
						mime_type: 'text/markdown',
						size_bytes: 256
					}
				],
				page: 0,
				size: 20,
				total_elements: 1,
				total_pages: 1,
				last: true
			})
		)

		renderPublicShare('tok_folder_edit')

		expect(await screen.findByText('readme.md')).toBeInTheDocument()
		// No sidebar navigation tabs
		expect(screen.queryByText('Được chia sẻ với tôi')).not.toBeInTheDocument()
		expect(screen.queryByText('Thùng rác')).not.toBeInTheDocument()

		// Full-screen folder workspace shows EDIT controls
		expect(screen.getByRole('button', { name: 'Thư mục mới' })).toBeInTheDocument()
		expect(screen.getByRole('button', { name: 'Tải lên' })).toBeInTheDocument()

		// '...' menu shows Chỉnh sửa, Xem trước, Tải xuống — no Xóa
		await user.click(screen.getByRole('button', { name: 'Thêm thao tác cho readme.md' }))
		const menu = await screen.findByRole('menu')
		expect(within(menu).getByRole('menuitem', { name: 'Xem trước' })).toBeInTheDocument()
		expect(within(menu).getByRole('menuitem', { name: 'Chỉnh sửa' })).toBeInTheDocument()
		expect(within(menu).getByRole('menuitem', { name: 'Tải xuống' })).toBeInTheDocument()
		expect(within(menu).queryByRole('menuitem', { name: 'Xóa' })).not.toBeInTheDocument()
	})

	test('renders only the single file full-screen via FileView when shared node is a file', async () => {
		vi.spyOn(apiClient, 'getPublicShareInfo').mockResolvedValue(
			okResponse<PublicShareInfoResponse>({
				share_token: 'tok_file_only',
				node_id: 77,
				node_name: 'contract.md',
				is_folder: false,
				size_bytes: 12,
				mime_type: 'text/markdown',
				share_mode: 'PUBLIC_LINK',
				permission: 'VIEW',
				is_owner: false,
				owner_display_name: 'alice'
			})
		)
		vi.spyOn(apiClient, 'getPublicDownloadUrl').mockResolvedValue(
			okResponse({
				url: 'http://minio.local/contract.md',
				download_url: 'http://minio.local/contract.md',
				file_name: 'contract.md'
			})
		)
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('# Hello Contract', { status: 200 }))

		renderPublicShare('tok_file_only')

		expect(await screen.findByText('Hello Contract')).toBeInTheDocument()
		expect(screen.getByRole('button', { name: /Tải xuống/i })).toBeInTheDocument()
		// Does not render folder toolbar/list controls
		expect(screen.queryByRole('button', { name: 'Thư mục mới' })).not.toBeInTheDocument()
		expect(screen.queryByRole('button', { name: 'Tải lên' })).not.toBeInTheDocument()
	})
})
