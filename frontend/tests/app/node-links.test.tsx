import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { AgenticCloudStorageAdapter } from '@/adapters/agentic-cloud/agentic-adapter'
import { ApiClient } from '@/adapters/agentic-cloud/api-client'
import type { NodeResponse } from '@/adapters/agentic-cloud/types'
import { ChatMessageBubble } from '@/app/components/agent/ChatMessageBubble'
import { AgentChatProvider } from '@/app/context/AgentChatContext'
import { AuthProvider } from '@/app/context/AuthContext'
import { NotificationProvider } from '@/app/context/NotificationContext'
import { FileView } from '@/components/file-view'
import { imagePreviewer } from '@/components/file-plugins'
import type { FileBrowserAdapter } from '@/core/types'
import { i18n } from '@/i18n'

describe('Unified node links', () => {
	beforeEach(async () => {
		await i18n.changeLanguage('vi')
	})

	test('AgenticCloudStorageAdapter.resolveNodeById populates ancestor cache and returns paths', async () => {
		const client = new ApiClient('http://localhost:8089')
		vi.spyOn(client, 'getMe').mockResolvedValue({
			success: true,
			code: 200,
			data: {
				id: 'u1',
				username: 'alice',
				email: 'alice@example.com',
				storage: {
					user_id: 'u1',
					storage_prefix: 'users/alice',
					storage_bucket_name: 'bucket',
					storage_max_quota_bytes: 1000,
					storage_current_quota_bytes: 100,
					root_node_id: '1',
					root_node_name: 'root',
					root_node_path: '/'
				}
			}
		})

		vi.spyOn(client, 'get').mockImplementation(async (path: string) => {
			if (path === '/api/v1/storage-service/nodes/42') {
				const fileNode: NodeResponse = {
					id: 42,
					parent_id: 10,
					path: 'root.10.42',
					name: 'Bao_cao.pdf',
					is_folder: false
				}
				return { success: true, code: 200, data: fileNode }
			}
			if (path === '/api/v1/storage-service/nodes/10') {
				const folderNode: NodeResponse = {
					id: 10,
					parent_id: 1,
					path: 'root.10',
					name: 'Tai_Lieu',
					is_folder: true
				}
				return { success: true, code: 200, data: folderNode }
			}
			throw new Error(`Unexpected GET ${path}`)
		})

		const adapter = new AgenticCloudStorageAdapter({ client })
		const resolved = await adapter.resolveNodeById('42')

		expect(resolved.isFolder).toBe(false)
		expect(resolved.parentPath).toBe('/Tai_Lieu')
		expect(resolved.path).toBe('/Tai_Lieu/Bao_cao.pdf')
		expect(adapter.getNodeIdByPath('/Tai_Lieu')).toBe('10')
		expect(adapter.getNodeIdByPath('/Tai_Lieu/Bao_cao.pdf')).toBe('42')
	})

	test('ChatMessageBubble intercepts /n/:id links and calls navigateToNode in-app', async () => {
		const user = userEvent.setup()
		const onNavigateToNode = vi.fn()

		render(
			<NotificationProvider>
				<AuthProvider>
					<AgentChatProvider currentPath="/" onNavigateToNode={onNavigateToNode}>
						<ChatMessageBubble
							message={{
								id: 'm1',
								role: 'ASSISTANT',
								content: 'Tôi đã tìm thấy tệp [Bao_cao.pdf](/n/42) cho bạn.'
							}}
							turnAuditActions={[]}
							proposalStatuses={{}}
							undoingIds={new Set()}
							isSending={false}
							onApproveProposal={vi.fn()}
							onRejectProposal={vi.fn()}
							onUndoTurn={vi.fn()}
						/>
					</AgentChatProvider>
				</AuthProvider>
			</NotificationProvider>
		)

		const link = screen.getByRole('link', { name: 'Bao_cao.pdf' })
		expect(link.getAttribute('href')).toBe('/n/42')

		await user.click(link)
		expect(onNavigateToNode).toHaveBeenCalledTimes(1)
		expect(onNavigateToNode).toHaveBeenCalledWith('42')
	})

	test('FileView shows fallback without requesting signedUrl for unpreviewable files, and uses inline disposition for previewable files', async () => {
		const user = userEvent.setup()
		const signedUrl = vi.fn().mockResolvedValue('https://example.com/inline.png')
		const onDownload = vi.fn()
		const mockAdapter = {
			signedUrl
		} as unknown as FileBrowserAdapter

		const zipItem = {
			id: '99',
			name: 'archive.zip',
			path: '/archive.zip',
			kind: 'file' as const,
			size: 2048,
			mimeType: 'application/zip'
		}

		const { rerender } = render(
			<FileView
				adapter={mockAdapter}
				breadcrumbs={() => <span>/archive.zip</span>}
				initialMode="preview"
				item={zipItem}
				onClose={vi.fn()}
				onDownload={onDownload}
				onNavigate={vi.fn()}
				onSaved={vi.fn()}
			/>
		)

		expect(await screen.findByText('Không thể hiện bản xem trước')).toBeInTheDocument()
		expect(signedUrl).not.toHaveBeenCalled()

		await user.click(screen.getByRole('button', { name: 'Tải xuống archive.zip' }))
		expect(onDownload).toHaveBeenCalledTimes(1)

		const pngItem = {
			id: '100',
			name: 'photo.png',
			path: '/photo.png',
			kind: 'file' as const,
			size: 1024,
			mimeType: 'image/png'
		}

		rerender(
			<FileView
				adapter={mockAdapter}
				breadcrumbs={() => <span>/photo.png</span>}
				initialMode="preview"
				item={pngItem}
				key="png"
				onClose={vi.fn()}
				onDownload={onDownload}
				onNavigate={vi.fn()}
				onSaved={vi.fn()}
				previewer={imagePreviewer}
			/>
		)

		expect(await screen.findByRole('img', { name: 'photo.png' })).toBeInTheDocument()
		expect(signedUrl).toHaveBeenCalledWith('/photo.png', { disposition: 'inline' })
	})
})
