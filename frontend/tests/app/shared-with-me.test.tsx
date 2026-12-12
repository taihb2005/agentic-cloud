import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ApiClient } from '@/adapters/agentic-cloud/api-client'
import type {
	ApiResponse,
	NodeResponse,
	PagedResponse,
	SharedWithMeNodeResponse,
	UserQuotaResponse,
	UserResponse
} from '@/adapters/agentic-cloud/types'
import { SharedWithMeView } from '@/app/components/SharedWithMeView'
import { AuthProvider } from '@/app/context/AuthContext'
import { NotificationProvider } from '@/app/context/NotificationContext'
import { i18n } from '@/i18n'
import { FileBrowserProvider } from '@/transfers/file-browser-provider'

const MOCK_USER: UserResponse = {
	id: 'user-2',
	username: 'bob',
	email: 'bob@example.com',
	storage: {
		user_id: 'user-2',
		storage_prefix: 'users/bob',
		storage_bucket_name: 'bucket',
		storage_max_quota_bytes: 1024 * 1024 * 100,
		storage_current_quota_bytes: 1024,
		root_node_id: 'root-2',
		root_node_name: 'root',
		root_node_path: '/'
	}
}

const MOCK_QUOTA: UserQuotaResponse = {
	user_id: 'user-2',
	storage_id: 'storage-2',
	current_quota: 1024,
	max_quota: 1024 * 1024 * 100,
	unit: 'B',
	usage_percentage: 1,
	status: 'ACTIVE'
}

function okResponse<T>(data: T, message = 'OK'): Promise<ApiResponse<T>> {
	return Promise.resolve({
		success: true,
		code: 200,
		message,
		data,
		timestamp: '2026-01-01T00:00:00Z'
	})
}

function renderSharedWithMe(onOpenShareLink = vi.fn()) {
	return {
		onOpenShareLink,
		...render(
			<NotificationProvider>
				<AuthProvider>
					<FileBrowserProvider>
						<SharedWithMeView onOpenShareLink={onOpenShareLink} />
					</FileBrowserProvider>
				</AuthProvider>
			</NotificationProvider>
		)
	}
}

describe('SharedWithMeView with FileBrowser', () => {
	beforeEach(async () => {
		localStorage.clear()
		await i18n.changeLanguage('vi')
		localStorage.setItem('agentic_cloud_access_token', 'tok')
		localStorage.setItem('agentic_cloud_user', JSON.stringify(MOCK_USER))

		vi.spyOn(ApiClient.prototype, 'getMe').mockResolvedValue(okResponse(MOCK_USER))
		vi.spyOn(ApiClient.prototype, 'getUserQuota').mockResolvedValue(okResponse(MOCK_QUOTA))
	})

	afterEach(() => {
		vi.restoreAllMocks()
		localStorage.clear()
	})

	test('renders shared items inside FileBrowser with permission badges and opens share link', async () => {
		const user = userEvent.setup()
		const sharedItems: SharedWithMeNodeResponse[] = [
			{
				node_id: 10,
				name: 'Project-Docs',
				is_folder: true,
				permission: 'EDIT',
				share_token: 'tok_edit_10',
				shared_url: 'http://localhost:3000/?share=tok_edit_10',
				owner: { user_id: 'u1', username: 'alice' }
			},
			{
				node_id: 11,
				name: 'Report.pdf',
				is_folder: false,
				mime_type: 'application/pdf',
				size_bytes: 2048,
				permission: 'VIEW',
				share_token: 'tok_view_11',
				shared_url: 'http://localhost:3000/?share=tok_view_11',
				owner: { user_id: 'u1', username: 'alice' }
			}
		]

		vi.spyOn(ApiClient.prototype, 'getSharedWithMe').mockResolvedValue(
			okResponse<PagedResponse<SharedWithMeNodeResponse>>({
				content: sharedItems,
				page: 0,
				size: 200,
				total_elements: 2,
				total_pages: 1,
				last: true
			})
		)

		const { onOpenShareLink } = renderSharedWithMe()

		expect(await screen.findByText('Project-Docs')).toBeInTheDocument()
		expect(screen.getByText('Report.pdf')).toBeInTheDocument()
		expect(screen.getByText('Chỉnh sửa')).toBeInTheDocument()
		expect(screen.getByText('Chỉ xem')).toBeInTheDocument()
		expect(screen.getAllByText('Từ alice')).toHaveLength(2)

		// Click "Mở liên kết" quick button on Project-Docs
		await user.click(screen.getByRole('button', { name: 'Mở liên kết Project-Docs' }))
		expect(onOpenShareLink).toHaveBeenCalledWith('tok_edit_10')
	})

	test('updates ... menu per item permission and enables upload/new-folder inside EDIT folder', async () => {
		const user = userEvent.setup()
		const sharedItems: SharedWithMeNodeResponse[] = [
			{
				node_id: 10,
				name: 'Edit-Folder',
				is_folder: true,
				permission: 'EDIT',
				share_token: 'tok_edit_10',
				owner: { user_id: 'u1', username: 'alice' }
			},
			{
				node_id: 11,
				name: 'ReadOnly.md',
				is_folder: false,
				mime_type: 'text/markdown',
				size_bytes: 128,
				permission: 'VIEW',
				share_token: 'tok_view_11',
				owner: { user_id: 'u1', username: 'alice' }
			}
		]

		vi.spyOn(ApiClient.prototype, 'getSharedWithMe').mockResolvedValue(
			okResponse<PagedResponse<SharedWithMeNodeResponse>>({
				content: sharedItems,
				page: 0,
				size: 200,
				total_elements: 2,
				total_pages: 1,
				last: true
			})
		)

		vi.spyOn(ApiClient.prototype, 'getPublicShareNodes').mockResolvedValue(
			okResponse<PagedResponse<NodeResponse>>({
				content: [
					{
						id: 101,
						parent_id: 10,
						name: 'notes.md',
						is_folder: false,
						mime_type: 'text/markdown',
						size_bytes: 64
					}
				],
				page: 0,
				size: 20,
				total_elements: 1,
				total_pages: 1,
				last: true
			})
		)

		renderSharedWithMe()

		expect(await screen.findByText('ReadOnly.md')).toBeInTheDocument()

		// At root '/', upload and new folder are disabled
		expect(screen.queryByRole('button', { name: 'Thư mục mới' })).not.toBeInTheDocument()
		expect(screen.queryByRole('button', { name: 'Tải lên' })).not.toBeInTheDocument()

		// Check '...' menu on VIEW item (ReadOnly.md): no Chỉnh sửa, no Xóa, no Đổi tên
		await user.click(screen.getByRole('button', { name: 'Thêm thao tác cho ReadOnly.md' }))
		const viewMenu = await screen.findByRole('menu')
		expect(within(viewMenu).getByRole('menuitem', { name: 'Xem trước' })).toBeInTheDocument()
		expect(within(viewMenu).getByRole('menuitem', { name: 'Sao chép đường dẫn' })).toBeInTheDocument()
		expect(within(viewMenu).getByRole('menuitem', { name: 'Tải xuống' })).toBeInTheDocument()
		expect(within(viewMenu).queryByRole('menuitem', { name: 'Chỉnh sửa' })).not.toBeInTheDocument()
		expect(within(viewMenu).queryByRole('menuitem', { name: 'Xóa' })).not.toBeInTheDocument()
		expect(within(viewMenu).queryByRole('menuitem', { name: 'Đổi tên' })).not.toBeInTheDocument()

		await user.keyboard('{Escape}')

		// Open EDIT folder -> toolbar enables Thư mục mới & Tải lên, and child file '...' has Chỉnh sửa (but not Xóa)
		await user.dblClick(screen.getByText('Edit-Folder'))
		expect(await screen.findByText('notes.md')).toBeInTheDocument()

		await waitFor(() => {
			expect(screen.getByRole('button', { name: 'Thư mục mới' })).toBeInTheDocument()
			expect(screen.getByRole('button', { name: 'Tải lên' })).toBeInTheDocument()
		})

		await user.click(screen.getByRole('button', { name: 'Thêm thao tác cho notes.md' }))
		const editMenu = await screen.findByRole('menu')
		expect(within(editMenu).getByRole('menuitem', { name: 'Xem trước' })).toBeInTheDocument()
		expect(within(editMenu).getByRole('menuitem', { name: 'Chỉnh sửa' })).toBeInTheDocument()
		expect(within(editMenu).getByRole('menuitem', { name: 'Tải xuống' })).toBeInTheDocument()
		expect(within(editMenu).queryByRole('menuitem', { name: 'Xóa' })).not.toBeInTheDocument()
	})
})
