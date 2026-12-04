import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ApiRequestError, apiClient } from '@/adapters/agentic-cloud/api-client'
import * as hashModule from '@/adapters/agentic-cloud/hash'
import type {
	ApiResponse,
	NodeResponse,
	NodeShareDetailResponse,
	PagedResponse,
	PublicShareInfoResponse,
	UploadUrlsResponse,
	UserQuotaResponse,
	UserResponse,
	UserSearchResponse
} from '@/adapters/agentic-cloud/types'
import { PublicShareView } from '@/app/components/PublicShareView'
import { ShareModal } from '@/app/components/ShareModal'
import { AuthProvider } from '@/app/context/AuthContext'
import { NotificationProvider } from '@/app/context/NotificationContext'

const MOCK_OWNER: UserResponse = {
	id: 'owner-1',
	username: 'alice',
	email: 'alice@example.com'
}

const MOCK_QUOTA: UserQuotaResponse = {
	user_id: 'owner-1',
	storage_id: 'storage-1',
	current_quota: 0,
	max_quota: 1024 * 1024,
	unit: 'B',
	usage_percentage: 0,
	status: 'ACTIVE'
}

function okResponse<T>(data: T, message = 'OK'): ApiResponse<T> {
	return {
		success: true,
		code: 200,
		message,
		data,
		timestamp: '2026-01-01T00:00:00Z'
	}
}

function renderWithProviders(ui: React.ReactElement) {
	return render(
		<NotificationProvider>
			<AuthProvider>{ui}</AuthProvider>
		</NotificationProvider>
	)
}

describe('ShareModal', () => {
	beforeEach(() => {
		localStorage.clear()
		vi.spyOn(apiClient, 'getShareDetail').mockResolvedValue(
			okResponse<NodeShareDetailResponse>({
				node_id: 10,
				node_name: 'Tai-lieu',
				is_folder: true,
				share_mode: 'PRIVATE',
				permission: 'VIEW',
				users: []
			})
		)
	})

	afterEach(() => {
		vi.restoreAllMocks()
		localStorage.clear()
	})

	test('does not render password protection controls on PUBLIC_LINK tab', async () => {
		renderWithProviders(
			<ShareModal nodeId={10} nodeName="Tai-lieu" isFolder={true} onClose={vi.fn()} />
		)

		expect(await screen.findByText('Tạo liên kết chia sẻ')).toBeInTheDocument()
		expect(screen.queryByText(/Bảo vệ bằng mật khẩu/i)).not.toBeInTheDocument()
		expect(screen.queryByPlaceholderText('Mật khẩu')).not.toBeInTheDocument()
	})

	test('USER_GROUP tab displays copyable share link after saving assigned users', async () => {
		const user = userEvent.setup()
		const bob: UserSearchResponse = {
			id: 'user-bob',
			username: 'bob',
			email: 'bob@example.com'
		}

		vi.spyOn(apiClient, 'searchUsers').mockResolvedValue(okResponse([bob]))
		const configureSpy = vi.spyOn(apiClient, 'configureShare').mockResolvedValue(
			okResponse<NodeShareDetailResponse>({
				node_id: 10,
				node_name: 'Tai-lieu',
				is_folder: true,
				share_mode: 'USER_GROUP',
				permission: 'EDIT',
				share_token: 'tok_group_abc',
				shared_url: 'http://localhost:5000/?share=tok_group_abc',
				users: [{ user_id: 'user-bob', username: 'bob', permission: 'EDIT' }]
			})
		)

		renderWithProviders(
			<ShareModal nodeId={10} nodeName="Tai-lieu" isFolder={true} onClose={vi.fn()} />
		)

		await screen.findByText('Tạo liên kết chia sẻ')
		await user.click(screen.getByRole('button', { name: /Gán người dùng/i }))

		const searchInput = await screen.findByPlaceholderText(/Gõ tên hoặc email người dùng/i)
		await user.type(searchInput, 'bob')
		await user.click(await screen.findByText('bob'))

		await user.selectOptions(screen.getByRole('combobox'), 'EDIT')
		await user.click(screen.getByRole('button', { name: /Lưu quyền chia sẻ người dùng/i }))

		expect(configureSpy).toHaveBeenCalledWith(10, {
			share_mode: 'USER_GROUP',
			permission: 'EDIT',
			user_ids: ['user-bob'],
			override_existing: true
		})

		expect(
			await screen.findByText(/Đường dẫn chia sẻ \(Chỉ người dùng được gán quyền mới truy cập được\)/i)
		).toBeInTheDocument()
		const linkInput = screen.getByDisplayValue(/\?share=tok_group_abc$/)
		expect(linkInput).toBeInTheDocument()
	})

	test('inherited child node displays source folder banner, direct child link, and revokes source folder after warning confirmation', async () => {
		const user = userEvent.setup()
		vi.spyOn(apiClient, 'getShareDetail').mockResolvedValue(
			okResponse<NodeShareDetailResponse>({
				node_id: 25,
				node_name: 'Child-Report.pdf',
				is_folder: false,
				share_mode: 'USER_GROUP',
				permission: 'EDIT',
				share_token: 'tok_child_25',
				shared_url: 'http://localhost:5000/?share=tok_child_25',
				is_inherited: true,
				inherited_from_node_id: 5,
				inherited_from_node_name: 'FolderA',
				has_parent_share: true,
				parent_share_node_id: 5,
				parent_share_node_name: 'FolderA',
				users: [{ user_id: 'user-bob', username: 'bob', permission: 'EDIT' }]
			})
		)
		const revokeSpy = vi.spyOn(apiClient, 'revokeShare').mockResolvedValue(okResponse<void>(undefined))

		renderWithProviders(
			<ShareModal nodeId={25} nodeName="Child-Report.pdf" isFolder={false} onClose={vi.fn()} />
		)

		expect(await screen.findByText(/Đang thừa kế quyền chia sẻ từ thư mục/i)).toBeInTheDocument()
		expect(screen.getByText('FolderA')).toBeInTheDocument()
		expect(screen.getByDisplayValue(/\?share=tok_child_25$/)).toBeInTheDocument()

		await user.click(screen.getByRole('button', { name: /Hủy chia sẻ \(Về riêng tư\)/i }))
		expect(await screen.findByText(/Không thể hủy lẻ mục này/i)).toBeInTheDocument()
		await user.click(screen.getByRole('button', { name: 'Hủy chia sẻ thư mục nguồn' }))

		await waitFor(() => {
			expect(revokeSpy).toHaveBeenCalledWith(5)
		})
	})

	test('overridden child node resets back to inherited parent config and preserves direct child link', async () => {
		const user = userEvent.setup()
		const detailSpy = vi
			.spyOn(apiClient, 'getShareDetail')
			.mockResolvedValueOnce(
				okResponse<NodeShareDetailResponse>({
					node_id: 26,
					node_name: 'Budget.xlsx',
					is_folder: false,
					share_mode: 'PUBLIC_LINK',
					permission: 'VIEW',
					share_token: 'tok_child_26',
					shared_url: 'http://localhost:5000/?share=tok_child_26',
					is_inherited: false,
					has_parent_share: true,
					parent_share_node_id: 5,
					parent_share_node_name: 'FolderA',
					users: []
				})
			)
			.mockResolvedValueOnce(
				okResponse<NodeShareDetailResponse>({
					node_id: 26,
					node_name: 'Budget.xlsx',
					is_folder: false,
					share_mode: 'USER_GROUP',
					permission: 'EDIT',
					share_token: 'tok_child_26',
					shared_url: 'http://localhost:5000/?share=tok_child_26',
					is_inherited: true,
					inherited_from_node_id: 5,
					inherited_from_node_name: 'FolderA',
					has_parent_share: true,
					parent_share_node_id: 5,
					parent_share_node_name: 'FolderA',
					users: [{ user_id: 'user-bob', username: 'bob', permission: 'EDIT' }]
				})
			)
		const revokeSpy = vi.spyOn(apiClient, 'revokeShare').mockResolvedValue(okResponse<void>(undefined))

		renderWithProviders(
			<ShareModal nodeId={26} nodeName="Budget.xlsx" isFolder={false} onClose={vi.fn()} />
		)

		expect(await screen.findByText(/Đang dùng cấu hình chia sẻ riêng/i)).toBeInTheDocument()
		await user.click(screen.getByRole('button', { name: /Đặt lại về thừa kế từ FolderA/i }))
		await user.click(await screen.findByRole('button', { name: 'Đặt lại về thừa kế' }))

		await waitFor(() => {
			expect(revokeSpy).toHaveBeenCalledWith(26)
			expect(detailSpy).toHaveBeenCalledTimes(2)
		})
		expect(await screen.findByText(/Đang thừa kế quyền chia sẻ từ thư mục/i)).toBeInTheDocument()
		expect(screen.getByDisplayValue(/\?share=tok_child_26$/)).toBeInTheDocument()
	})
})

describe('PublicShareView', () => {
	beforeEach(() => {
		localStorage.clear()
		vi.spyOn(apiClient, 'getMe').mockResolvedValue(okResponse(MOCK_OWNER))
		vi.spyOn(apiClient, 'getUserQuota').mockResolvedValue(okResponse(MOCK_QUOTA))
	})

	afterEach(() => {
		vi.restoreAllMocks()
		localStorage.clear()
	})

	test('shows inline login prompt on 401 without leaking share metadata', async () => {
		vi.spyOn(apiClient, 'getPublicShareInfo').mockRejectedValue(
			new ApiRequestError('Vui lòng đăng nhập để kiểm tra quyền truy cập.', 401, 401)
		)

		renderWithProviders(<PublicShareView shareToken="tok_private" onBackHome={vi.fn()} />)

		expect(
			await screen.findByText(/Liên kết này chỉ dành cho người dùng được cấp quyền/i)
		).toBeInTheDocument()
		expect(screen.getByPlaceholderText('Tên đăng nhập')).toBeInTheDocument()
		expect(screen.queryByText(/Tạo thư mục mới/i)).not.toBeInTheDocument()
	})

	test('shows access denied view with switch-account button on 403', async () => {
		localStorage.setItem('agentic_cloud_access_token', 'tok')
		localStorage.setItem('agentic_cloud_user', JSON.stringify(MOCK_OWNER))

		vi.spyOn(apiClient, 'getPublicShareInfo').mockRejectedValue(
			new ApiRequestError('Bạn không có quyền truy cập liên kết chia sẻ này', 403, 403)
		)

		renderWithProviders(<PublicShareView shareToken="tok_private" onBackHome={vi.fn()} />)

		expect(await screen.findByText('Bạn không có quyền truy cập')).toBeInTheDocument()
		expect(screen.getByRole('button', { name: /Đăng nhập tài khoản khác/i })).toBeInTheDocument()
	})

	test('hides create-folder and upload buttons when permission is VIEW', async () => {
		vi.spyOn(apiClient, 'getPublicShareInfo').mockResolvedValue(
			okResponse<PublicShareInfoResponse>({
				share_token: 'tok_pub_view',
				node_id: 5,
				node_name: 'Public-Docs',
				is_folder: true,
				share_mode: 'PUBLIC_LINK',
				permission: 'VIEW',
				is_owner: false,
				owner_display_name: 'alice'
			})
		)
		vi.spyOn(apiClient, 'getPublicShareNodes').mockResolvedValue(
			okResponse<PagedResponse<NodeResponse>>({
				content: [
					{
						id: 9,
						name: 'spec.pdf',
						is_folder: false,
						size_bytes: 2048
					}
				],
				page: 0,
				size: 20,
				total_elements: 1,
				total_pages: 1,
				last: true
			})
		)

		renderWithProviders(<PublicShareView shareToken="tok_pub_view" onBackHome={vi.fn()} />)

		expect(await screen.findByText('spec.pdf')).toBeInTheDocument()
		expect(screen.queryByRole('button', { name: /Tạo thư mục mới/i })).not.toBeInTheDocument()
		expect(screen.queryByRole('button', { name: /Tải tệp lên/i })).not.toBeInTheDocument()
	})

	test('shows create-folder and upload actions and invokes APIs when permission is EDIT', async () => {
		const user = userEvent.setup()
		localStorage.setItem('agentic_cloud_access_token', 'tok')
		localStorage.setItem('agentic_cloud_user', JSON.stringify(MOCK_OWNER))

		vi.spyOn(apiClient, 'getPublicShareInfo').mockResolvedValue(
			okResponse<PublicShareInfoResponse>({
				share_token: 'tok_grp_edit',
				node_id: 5,
				node_name: 'Team-Docs',
				is_folder: true,
				share_mode: 'USER_GROUP',
				permission: 'EDIT',
				is_owner: false,
				owner_display_name: 'owner'
			})
		)
		vi.spyOn(apiClient, 'getPublicShareNodes').mockResolvedValue(
			okResponse<PagedResponse<NodeResponse>>({
				content: [],
				page: 0,
				size: 20,
				total_elements: 0,
				total_pages: 1,
				last: true
			})
		)
		const createFolderSpy = vi.spyOn(apiClient, 'createSharedFolder').mockResolvedValue(
			okResponse<NodeResponse>({
				id: 21,
				name: 'Sprint-1',
				is_folder: true
			})
		)
		vi.spyOn(hashModule, 'calculateSha256').mockResolvedValue('mock-sha256')
		const uploadUrlsSpy = vi.spyOn(apiClient, 'getSharedUploadUrls').mockResolvedValue(
			okResponse<UploadUrlsResponse>({
				presigned_urls: [
					{
						node_id: '22',
						url: 'http://minio.local/put',
						instant_uploaded: false,
						expires_at: '2026-01-01T01:00:00Z'
					}
				]
			})
		)
		const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }))

		renderWithProviders(<PublicShareView shareToken="tok_grp_edit" onBackHome={vi.fn()} />)

		const newFolderBtn = await screen.findByRole('button', { name: /Tạo thư mục mới/i })
		expect(screen.getByRole('button', { name: /Tải tệp lên/i })).toBeInTheDocument()

		await user.click(newFolderBtn)
		await user.type(screen.getByPlaceholderText('Nhập tên thư mục mới...'), 'Sprint-1')
		await user.click(screen.getByRole('button', { name: 'Tạo' }))

		await waitFor(() => {
			expect(createFolderSpy).toHaveBeenCalledWith('tok_grp_edit', 'Sprint-1', 5)
		})

		const fileInput = screen.getByLabelText('Chọn tệp để tải lên') as HTMLInputElement
		const file = new File(['hello'], 'notes.txt', { type: 'text/plain' })
		await user.upload(fileInput, file)

		await waitFor(() => {
			expect(uploadUrlsSpy).toHaveBeenCalledWith('tok_grp_edit', [
				{
					name: 'notes.txt',
					size: 5,
					hash: 'mock-sha256',
					mime_type: 'text/plain',
					parent_id: '5'
				}
			])
			expect(fetchSpy).toHaveBeenCalledWith(
				'http://minio.local/put',
				expect.objectContaining({ method: 'PUT' })
			)
		})
	})
})
