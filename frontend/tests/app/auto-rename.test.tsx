import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { AgenticCloudStorageAdapter } from '@/adapters/agentic-cloud/agentic-adapter'
import { apiClient, ApiClient } from '@/adapters/agentic-cloud/api-client'
import * as hashModule from '@/adapters/agentic-cloud/hash'
import type {
	ApiResponse,
	BatchOperationResponse,
	MoveResultItem,
	NodeResponse,
	PagedResponse,
	RestoreResultItem,
	UploadUrlsResponse
} from '@/adapters/agentic-cloud/types'
import { TrashView } from '@/app/components/TrashView'
import { AuthProvider } from '@/app/context/AuthContext'
import { NotificationProvider } from '@/app/context/NotificationContext'
import { FileBrowser } from '@/components/file-browser'
import type { FileBrowserAdapter } from '@/core/types'
import { i18n } from '@/i18n'
import { FileBrowserProvider } from '@/transfers/file-browser-provider'

function okResponse<T>(data: T, message = 'OK'): ApiResponse<T> {
	return {
		success: true,
		code: 200,
		message,
		data,
		timestamp: '2026-01-01T00:00:00Z'
	}
}

describe('Auto-rename frontend integration', () => {
	beforeEach(async () => {
		localStorage.clear()
		await i18n.changeLanguage('vi')
		vi.spyOn(hashModule, 'calculateSha256').mockResolvedValue('mock-sha256')
	})

	afterEach(() => {
		vi.restoreAllMocks()
		localStorage.clear()
	})

	test('AgenticCloudStorageAdapter uses server-assigned name and path on createFolder, move, and instant upload', async () => {
		const client = new ApiClient('http://localhost:8089')
		const adapter = new AgenticCloudStorageAdapter({ client, rootNodeId: '1' })

		vi.spyOn(client, 'get').mockResolvedValue(
			okResponse<PagedResponse<NodeResponse>>({
				content: [
					{ id: 10, parent_id: 1, name: 'Docs', is_folder: true },
					{ id: 11, parent_id: 1, name: 'report.pdf', is_folder: false, size_bytes: 120 }
				],
				page: 0,
				size: 200,
				total_elements: 2,
				total_pages: 1,
				last: true
			})
		)
		await adapter.list('/')

		// 1. createFolder trùng tên -> backend trả về "Docs (1)"
		vi.spyOn(client, 'post').mockResolvedValueOnce(
			okResponse<NodeResponse>({
				id: 12,
				parent_id: 1,
				name: 'Docs (1)',
				is_folder: true
			})
		)
		const created = await adapter.createFolder('/Docs')
		expect(created.name).toBe('Docs (1)')
		expect(created.path).toBe('/Docs (1)')
		expect(adapter.getNodeIdByPath('/Docs')).toBe('10')
		expect(adapter.getNodeIdByPath('/Docs (1)')).toBe('12')

		// 2. move vào /Docs -> backend trả về "report (1).pdf"
		vi.spyOn(client, 'moveNodes').mockResolvedValueOnce(
			okResponse<BatchOperationResponse<MoveResultItem>>({
				total_requested: 1,
				success_count: 1,
				failed_count: 0,
				succeeded: [
					{
						node_id: '11',
						parent_id: '10',
						name: 'report (1).pdf',
						original_name: 'report.pdf',
						renamed: true
					}
				],
				failed: []
			})
		)
		const moveResult = await adapter.move(['/report.pdf'], '/Docs')
		expect(moveResult.renamed).toEqual([
			{
				fromPath: '/report.pdf',
				toPath: '/Docs/report (1).pdf',
				originalName: 'report.pdf',
				name: 'report (1).pdf'
			}
		])
		expect(adapter.getNodeIdByPath('/Docs/report (1).pdf')).toBe('11')
		expect(adapter.getNodeIdByPath('/report.pdf')).toBeUndefined()

		// 3. upload trùng tên (instant_uploaded=true) -> backend trả về "report (1).pdf"
		vi.spyOn(client, 'post').mockResolvedValueOnce(
			okResponse<UploadUrlsResponse>({
				presigned_urls: [
					{
						node_id: '15',
						name: 'report (1).pdf',
						original_name: 'report.pdf',
						renamed: true,
						instant_uploaded: true
					}
				]
			})
		)
		const uploaded = await adapter.upload(
			'/report.pdf',
			new File(['hello'], 'report.pdf', { type: 'application/pdf' }),
			{ onConflict: 'keep-both' }
		)
		expect(uploaded.name).toBe('report (1).pdf')
		expect(uploaded.path).toBe('/report (1).pdf')
		expect(adapter.getNodeIdByPath('/report (1).pdf')).toBe('15')
	})

	test('FileBrowser keeps existing folder and shows renamed folder notice when creating duplicate folder', async () => {
		const user = userEvent.setup()
		const items = [
			{
				id: '10',
				name: 'Docs',
				path: '/Docs',
				kind: 'folder' as const
			}
		]
		const adapter: FileBrowserAdapter = {
			list: vi.fn().mockImplementation(async () => ({ items: [...items] })),
			createFolder: vi.fn().mockImplementation(async () => {
				const created = {
					id: '11',
					name: 'Docs (1)',
					path: '/Docs (1)',
					kind: 'folder' as const
				}
				items.push(created)
				return created
			}),
			delete: vi.fn(),
			signedUrl: vi.fn(),
			upload: vi.fn()
		}

		render(
			<FileBrowserProvider>
				<FileBrowser adapter={adapter} />
			</FileBrowserProvider>
		)

		await screen.findByText('Docs')

		await user.click(screen.getByRole('button', { name: 'Thư mục mới' }))
		const input = await screen.findByLabelText('Tên thư mục')
		await user.type(input, 'Docs')
		await user.click(screen.getByRole('button', { name: 'Tạo thư mục' }))

		await screen.findByText('Docs (1)')
		expect(screen.getByText('Docs')).toBeInTheDocument()
		expect(await screen.findAllByText('Đã tạo thư mục "Docs (1)" (đổi tên do trùng)')).not.toHaveLength(0)
	})

	test('TrashView displays renamed toast and invokes onRestored when backend renames restored node', async () => {
		const user = userEvent.setup()
		const onRestored = vi.fn()

		vi.spyOn(apiClient, 'getTrash')
			.mockResolvedValueOnce(
				okResponse<PagedResponse<NodeResponse>>({
					content: [
						{
							id: 20,
							parent_id: 1,
							name: 'report.pdf',
							is_folder: false,
							size_bytes: 512,
							deleted_at: '2026-12-08T10:00:00Z'
						}
					],
					page: 0,
					size: 200,
					total_elements: 1,
					total_pages: 1,
					last: true
				})
			)
			.mockResolvedValueOnce(
				okResponse<PagedResponse<NodeResponse>>({
					content: [],
					page: 0,
					size: 200,
					total_elements: 0,
					total_pages: 1,
					last: true
				})
			)

		vi.spyOn(apiClient, 'restoreTrash').mockResolvedValueOnce(
			okResponse<BatchOperationResponse<RestoreResultItem>>({
				total_requested: 1,
				success_count: 1,
				failed_count: 0,
				succeeded: [
					{
						id: '20',
						parent_id: null,
						name: 'report (1).pdf',
						original_name: 'report.pdf',
						renamed: true,
						is_folder: false,
						node_status: 'ACTIVE'
					}
				],
				failed: []
			})
		)

		render(
			<NotificationProvider>
				<AuthProvider>
					<TrashView onRestored={onRestored} />
				</AuthProvider>
			</NotificationProvider>
		)

		await screen.findByText('report.pdf')
		await user.click(screen.getByTitle('Khôi phục mục này'))

		await waitFor(() => {
			expect(onRestored).toHaveBeenCalledTimes(1)
		})
		expect(
			await screen.findByText('Đã khôi phục "report.pdf" thành "report (1).pdf" (do trùng tên)')
		).toBeInTheDocument()
	})
})
