import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ApiClient } from '@/adapters/agentic-cloud/api-client'
import type {
	ApiResponse,
	NodeResponse,
	PagedResponse,
	UserQuotaResponse,
	UserResponse
} from '@/adapters/agentic-cloud/types'
import { StarredView } from '@/app/components/StarredView'
import { AuthProvider } from '@/app/context/AuthContext'
import { NotificationProvider } from '@/app/context/NotificationContext'
import { i18n } from '@/i18n'
import { FileBrowserProvider } from '@/transfers/file-browser-provider'

const MOCK_USER: UserResponse = {
	id: 'user-1',
	username: 'alice',
	email: 'alice@example.com',
	storage: {
		user_id: 'user-1',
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
	user_id: 'user-1',
	storage_id: 'storage-1',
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

function paged<T>(content: T[]): Promise<ApiResponse<PagedResponse<T>>> {
	return okResponse({
		content,
		page: 0,
		size: 200,
		total_elements: content.length,
		total_pages: 1,
		last: true
	})
}

function makeNode(overrides: Partial<NodeResponse> & Pick<NodeResponse, 'id' | 'name' | 'is_folder'>): NodeResponse {
	return {
		parent_id: 'root-1',
		node_status: 'ACTIVE',
		is_starred: true,
		size_bytes: overrides.is_folder ? 0 : 128,
		mime_type: overrides.is_folder ? null : 'text/plain',
		created_at: '2026-01-01T00:00:00Z',
		updated_at: '2026-01-02T00:00:00Z',
		...overrides
	}
}

function renderStarredView(
	props: { onShare?: (target: { id: string | number; name: string; isFolder: boolean }) => void } = {}
) {
	const onShare = props.onShare ?? vi.fn()
	return {
		onShare,
		...render(
			<NotificationProvider>
				<AuthProvider>
					<FileBrowserProvider>
						<StarredView onShare={onShare} />
					</FileBrowserProvider>
				</AuthProvider>
			</NotificationProvider>
		)
	}
}

describe('StarredView with FileBrowser', () => {
	beforeEach(async () => {
		await i18n.changeLanguage('vi')
		localStorage.setItem('agentic_cloud_access_token', 'test-jwt')
		localStorage.setItem('agentic_cloud_user', JSON.stringify(MOCK_USER))

		vi.spyOn(ApiClient.prototype, 'getMe').mockImplementation(() => okResponse(MOCK_USER))
		vi.spyOn(ApiClient.prototype, 'getUserQuota').mockImplementation(() => okResponse(MOCK_QUOTA))
	})

	afterEach(() => {
		vi.restoreAllMocks()
		localStorage.clear()
	})

	test('renders FileBrowser chrome (breadcrumb, list/grid toggle, search, filter, sort) and hides Upload / New folder at root', async () => {
		const user = userEvent.setup()
		vi.spyOn(ApiClient.prototype, 'getStarredNodes').mockImplementation(() =>
			paged([
				makeNode({ id: '10', name: 'Projects', is_folder: true }),
				makeNode({ id: '11', name: 'notes.txt', is_folder: false })
			])
		)

		renderStarredView()

		expect(await screen.findByText('notes.txt')).toBeInTheDocument()
		expect(screen.getByRole('button', { name: 'Đã gắn sao' })).toBeInTheDocument()
		expect(screen.getByRole('button', { name: 'Dạng danh sách' })).toHaveAttribute('aria-pressed', 'true')
		expect(screen.getByRole('button', { name: 'Dạng lưới' })).toBeInTheDocument()
		expect(screen.getByRole('searchbox', { name: 'Tìm kiếm tệp' })).toBeInTheDocument()
		expect(screen.getByRole('combobox', { name: 'Lọc tệp' })).toBeInTheDocument()
		expect(screen.getByRole('combobox', { name: 'Sắp xếp tệp' })).toBeInTheDocument()
		expect(screen.queryByRole('button', { name: 'Tải lên' })).not.toBeInTheDocument()
		expect(screen.queryByRole('button', { name: 'Thư mục mới' })).not.toBeInTheDocument()

		await user.click(screen.getByRole('button', { name: 'Dạng lưới' }))
		expect(screen.getByRole('grid', { name: 'Đã gắn sao' })).toBeInTheDocument()

		await user.type(screen.getByRole('searchbox', { name: 'Tìm kiếm tệp' }), 'notes')
		expect(screen.getByText('notes.txt')).toBeInTheDocument()
		expect(screen.queryByText('Projects')).not.toBeInTheDocument()
	})

	test('browses into a starred folder, shows Quay lại bar plus Upload / New folder, and navigates back to root', async () => {
		const user = userEvent.setup()
		vi.spyOn(ApiClient.prototype, 'getStarredNodes').mockImplementation(() =>
			paged([
				makeNode({ id: '10', name: 'Projects', is_folder: true }),
				makeNode({ id: '11', name: 'notes.txt', is_folder: false })
			])
		)
		const getSpy = vi
			.spyOn(ApiClient.prototype, 'get')
			.mockImplementation(() =>
				paged([makeNode({ id: '21', parent_id: '10', name: 'roadmap.md', is_folder: false, is_starred: false })])
			)

		renderStarredView()

		const folderBtn = await screen.findByRole('button', { name: 'Projects' })
		await user.dblClick(folderBtn)

		expect(await screen.findByText('roadmap.md')).toBeInTheDocument()
		expect(getSpy).toHaveBeenCalledWith('/api/v1/storage-service/nodes', {
			parent_id: '10',
			page: 0,
			size: 200,
			sort: 'name,asc'
		})
		expect(screen.getByRole('button', { name: /Quay lại/i })).toBeInTheDocument()
		expect(screen.getByRole('button', { name: 'Tải lên' })).toBeInTheDocument()
		expect(screen.getByRole('button', { name: 'Thư mục mới' })).toBeInTheDocument()

		await user.click(screen.getByRole('button', { name: /Quay lại/i }))

		expect(await screen.findByText('notes.txt')).toBeInTheDocument()
		expect(screen.queryByRole('button', { name: 'Tải lên' })).not.toBeInTheDocument()
		expect(screen.queryByRole('button', { name: 'Thư mục mới' })).not.toBeInTheDocument()
	})

	test('opens FileView preview when double-clicking a starred file', async () => {
		const user = userEvent.setup()
		vi.spyOn(ApiClient.prototype, 'getStarredNodes').mockImplementation(() =>
			paged([makeNode({ id: '11', name: 'notes.txt', is_folder: false, size_bytes: 12 })])
		)
		vi.spyOn(ApiClient.prototype, 'get').mockImplementation((endpoint) => {
			if (endpoint === '/api/v1/storage-service/nodes/11') {
				return okResponse(makeNode({ id: '11', name: 'notes.txt', is_folder: false, size_bytes: 12 }))
			}
			return paged([])
		})
		vi.spyOn(ApiClient.prototype, 'post').mockImplementation(() =>
			okResponse({
				download_urls: [
					{
						node_id: '11',
						file_name: 'notes.txt',
						url: 'https://cdn.example.com/notes.txt',
						expires_at: '2026-01-01T01:00:00Z'
					}
				]
			})
		)
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValue(
				new Response('Hello starred world', {
					status: 200,
					headers: { 'Content-Type': 'text/plain' }
				})
			)
		)

		renderStarredView()

		await user.dblClick(await screen.findByRole('button', { name: 'notes.txt' }))

		await waitFor(() => {
			const preview = document.querySelector('[data-fb-file-view="preview"]')
			expect(preview).toBeInTheDocument()
			expect(preview).toHaveTextContent('Hello starred world')
		})
	})

	test('downloads single file, starred folder ZIP, and multi-selected items', async () => {
		const user = userEvent.setup()
		vi.spyOn(ApiClient.prototype, 'getStarredNodes').mockImplementation(() =>
			paged([
				makeNode({ id: '10', name: 'Projects', is_folder: true }),
				makeNode({ id: '11', name: 'notes.txt', is_folder: false, size_bytes: 120 })
			])
		)
		const postSpy = vi.spyOn(ApiClient.prototype, 'post').mockImplementation(() =>
			okResponse({
				download_urls: [
					{
						node_id: '11',
						file_name: 'notes.txt',
						url: 'https://cdn.example.com/notes.txt',
						expires_at: '2026-01-01T01:00:00Z'
					}
				]
			})
		)
		const folderZipSpy = vi.spyOn(ApiClient.prototype, 'downloadFolderZip').mockResolvedValue({
			blob: new Blob(['folder-zip'], { type: 'application/zip' }),
			fileName: 'Projects.zip'
		})
		const multiZipSpy = vi.spyOn(ApiClient.prototype, 'downloadNodesZip').mockResolvedValue({
			blob: new Blob(['multi-zip'], { type: 'application/zip' }),
			fileName: 'download.zip'
		})
		vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:http://localhost/starred-archive')

		const clickedDownloads: Array<{ href: string; download: string }> = []
		vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
			clickedDownloads.push({
				href: this.getAttribute('href') ?? '',
				download: this.download
			})
		})

		renderStarredView()
		await screen.findByText('notes.txt')

		// 1. Single file download from menu
		await user.click(screen.getByRole('button', { name: 'Thêm thao tác cho notes.txt' }))
		await user.click(screen.getByRole('menuitem', { name: 'Tải xuống' }))
		await waitFor(() => {
			expect(postSpy).toHaveBeenCalledWith(
				'/api/v1/storage-service/files/download-urls',
				{ files: [{ node_id: '11' }] },
				{ 'Content-Disposition': 'attachment', 'X-Download': 'true' }
			)
			expect(clickedDownloads).toContainEqual({
				href: 'https://cdn.example.com/notes.txt',
				download: 'notes.txt'
			})
		})

		// 2. Folder ZIP download from menu
		await user.click(screen.getByRole('button', { name: 'Thêm thao tác cho Projects' }))
		await user.click(screen.getByRole('menuitem', { name: 'Tải xuống' }))
		await waitFor(() => {
			expect(folderZipSpy).toHaveBeenCalledWith('10')
			expect(clickedDownloads).toContainEqual({
				href: 'blob:http://localhost/starred-archive',
				download: 'Projects.zip'
			})
		})

		// 3. Multi-select download from ActionBar
		await user.click(screen.getByRole('checkbox', { name: 'Chọn tất cả mục' }))
		await user.click(screen.getByRole('button', { name: 'Tải xuống' }))
		await waitFor(() => {
			expect(multiZipSpy).toHaveBeenCalledWith(['10', '11'])
			expect(clickedDownloads).toContainEqual({
				href: 'blob:http://localhost/starred-archive',
				download: 'download.zip'
			})
		})
	})

	test('unstars an item at root, reloads list while preserving grid view, and invokes onShare', async () => {
		const user = userEvent.setup()
		let starredList = [
			makeNode({ id: '10', name: 'Projects', is_folder: true }),
			makeNode({ id: '11', name: 'notes.txt', is_folder: false })
		]
		vi.spyOn(ApiClient.prototype, 'getStarredNodes').mockImplementation(() => paged(starredList))
		const toggleStarSpy = vi.spyOn(ApiClient.prototype, 'toggleStar').mockImplementation((nodeId, starred) => {
			if (!starred) {
				starredList = starredList.filter((item) => String(item.id) !== String(nodeId))
			}
			return okResponse(makeNode({ id: nodeId, name: 'notes.txt', is_folder: false, is_starred: starred }))
		})

		const onShare = vi.fn()
		renderStarredView({ onShare })

		await screen.findByText('notes.txt')
		await user.click(screen.getByRole('button', { name: 'Dạng lưới' }))
		expect(screen.getByRole('grid', { name: 'Đã gắn sao' })).toBeInTheDocument()

		await user.click(screen.getByRole('button', { name: 'Hủy gắn sao notes.txt' }))

		await waitFor(() => {
			expect(toggleStarSpy).toHaveBeenCalledWith('11', false)
			expect(screen.queryByText('notes.txt')).not.toBeInTheDocument()
		})
		expect(screen.getByRole('grid', { name: 'Đã gắn sao' })).toBeInTheDocument()
		expect(screen.getByText('Projects')).toBeInTheDocument()

		const shareButtons = screen.getAllByRole('button', { name: 'Chia sẻ' })
		await user.click(shareButtons[0])
		expect(onShare).toHaveBeenCalledWith({
			id: '10',
			name: 'Projects',
			isFolder: true
		})
	})
})
