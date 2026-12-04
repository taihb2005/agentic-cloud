import { afterEach, describe, expect, test, vi } from 'vitest'
import { ApiClient } from '@/adapters/agentic-cloud/api-client'
import * as hashModule from '@/adapters/agentic-cloud/hash'
import { AgenticCloudStarredAdapter } from '@/adapters/agentic-cloud/starred-adapter'
import type { ApiResponse, NodeResponse, PagedResponse } from '@/adapters/agentic-cloud/types'
import { FileBrowserAdapterError } from '@/core/types'

function okResponse<T>(data: T, message = 'OK'): ApiResponse<T> {
	return {
		success: true,
		code: 200,
		message,
		data,
		timestamp: '2026-01-01T00:00:00Z'
	}
}

function paged<T>(content: T[], page = 0, last = true): ApiResponse<PagedResponse<T>> {
	return okResponse({
		content,
		page,
		size: 200,
		total_elements: content.length,
		total_pages: last ? page + 1 : page + 2,
		last
	})
}

function makeNode(overrides: Partial<NodeResponse> & Pick<NodeResponse, 'id' | 'name' | 'is_folder'>): NodeResponse {
	return {
		parent_id: '1',
		node_status: 'ACTIVE',
		is_starred: false,
		size_bytes: overrides.is_folder ? 0 : 128,
		mime_type: overrides.is_folder ? null : 'text/plain',
		created_at: '2026-01-01T00:00:00Z',
		updated_at: '2026-01-02T00:00:00Z',
		...overrides
	}
}

describe('AgenticCloudStarredAdapter', () => {
	afterEach(() => {
		vi.restoreAllMocks()
	})

	test('lists paginated starred nodes at root and preserves isStarred metadata', async () => {
		const client = new ApiClient('http://localhost:8089')
		const starredSpy = vi
			.spyOn(client, 'getStarredNodes')
			.mockResolvedValueOnce(
				paged(
					[
						makeNode({ id: '10', name: 'Projects', is_folder: true, is_starred: true }),
						makeNode({ id: '11', name: 'notes.txt', is_folder: false, is_starred: true, size_bytes: 256 })
					],
					0,
					false
				)
			)
			.mockResolvedValueOnce(
				paged(
					[makeNode({ id: '12', name: 'summary.md', is_folder: false, is_starred: true, size_bytes: 512 })],
					1,
					true
				)
			)

		const adapter = new AgenticCloudStarredAdapter({ client })
		const firstPage = await adapter.list('/')

		expect(starredSpy).toHaveBeenCalledWith({ page: 0, size: 200, sort: 'updated_at,desc' })
		expect(firstPage.cursor).toBe('1')
		expect(firstPage.items).toEqual([
			expect.objectContaining({
				id: '10',
				name: 'Projects',
				path: '/Projects',
				kind: 'folder',
				metadata: expect.objectContaining({ isStarred: true })
			}),
			expect.objectContaining({
				id: '11',
				name: 'notes.txt',
				path: '/notes.txt',
				kind: 'file',
				size: 256,
				metadata: expect.objectContaining({ isStarred: true })
			})
		])

		const secondPage = await adapter.list('/', { cursor: firstPage.cursor })
		expect(starredSpy).toHaveBeenLastCalledWith({ page: 1, size: 200, sort: 'updated_at,desc' })
		expect(secondPage.cursor).toBeUndefined()
		expect(secondPage.items).toHaveLength(1)
		expect(secondPage.items[0]).toMatchObject({
			id: '12',
			name: 'summary.md',
			path: '/summary.md'
		})
	})

	test('disambiguates duplicate starred names across different parent folders while preserving real name and IDs', async () => {
		const client = new ApiClient('http://localhost:8089')
		vi.spyOn(client, 'getStarredNodes').mockResolvedValue(
			paged([
				makeNode({ id: '101', parent_id: '10', name: 'notes.txt', is_folder: false, is_starred: true }),
				makeNode({ id: '202', parent_id: '20', name: 'notes.txt', is_folder: false, is_starred: true }),
				makeNode({ id: '301', parent_id: '10', name: 'Docs', is_folder: true, is_starred: true }),
				makeNode({ id: '302', parent_id: '20', name: 'Docs', is_folder: true, is_starred: true })
			])
		)
		const postSpy = vi.spyOn(client, 'post').mockResolvedValue(
			okResponse({
				download_urls: [
					{
						node_id: '202',
						file_name: 'notes.txt',
						url: 'https://cdn.example.com/notes-202.txt',
						expires_at: '2026-01-01T01:00:00Z'
					}
				]
			})
		)
		const getSpy = vi
			.spyOn(client, 'get')
			.mockResolvedValue(
				paged([makeNode({ id: '401', parent_id: '302', name: 'inside-302.md', is_folder: false, is_starred: false })])
			)
		const multiZipSpy = vi.spyOn(client, 'downloadNodesZip').mockResolvedValue({
			blob: new Blob(['zip'], { type: 'application/zip' }),
			fileName: 'download.zip'
		})
		vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:http://localhost/dup-zip')

		const adapter = new AgenticCloudStarredAdapter({ client })
		const root = await adapter.list('/')

		expect(root.items.map((item) => ({ path: item.path, name: item.name, id: item.id }))).toEqual([
			{ path: '/notes.txt', name: 'notes.txt', id: '101' },
			{ path: '/notes.txt (#202)', name: 'notes.txt', id: '202' },
			{ path: '/Docs', name: 'Docs', id: '301' },
			{ path: '/Docs (#302)', name: 'Docs', id: '302' }
		])

		const url = await adapter.signedUrl('/notes.txt (#202)')
		expect(url).toBe('https://cdn.example.com/notes-202.txt')
		expect(postSpy).toHaveBeenCalledWith(
			'/api/v1/storage-service/files/download-urls',
			{ files: [{ node_id: '202' }] },
			{ 'Content-Disposition': 'attachment', 'X-Download': 'true' }
		)

		const subItems = await adapter.list('/Docs (#302)')
		expect(getSpy).toHaveBeenCalledWith('/api/v1/storage-service/nodes', {
			parent_id: '302',
			page: 0,
			size: 200,
			sort: 'name,asc'
		})
		expect(subItems.items[0]).toMatchObject({
			id: '401',
			name: 'inside-302.md',
			path: '/Docs (#302)/inside-302.md'
		})

		await adapter.bulkDownloadUrl(['/notes.txt', '/notes.txt (#202)'])
		expect(multiZipSpy).toHaveBeenCalledWith(['101', '202'])
	})

	test('browses nested starred subfolders and routes single folder vs multi-item bulk downloads', async () => {
		const client = new ApiClient('http://localhost:8089')
		vi.spyOn(client, 'getStarredNodes').mockResolvedValue(
			paged([makeNode({ id: '10', name: 'Projects', is_folder: true, is_starred: true })])
		)
		const getSpy = vi
			.spyOn(client, 'get')
			.mockResolvedValueOnce(
				paged([
					makeNode({ id: '11', parent_id: '10', name: 'Sub', is_folder: true, is_starred: false }),
					makeNode({ id: '12', parent_id: '10', name: 'plan.txt', is_folder: false, is_starred: false })
				])
			)
			.mockResolvedValueOnce(
				paged([makeNode({ id: '13', parent_id: '11', name: 'deep.md', is_folder: false, is_starred: true })])
			)
		const folderZipSpy = vi.spyOn(client, 'downloadFolderZip').mockResolvedValue({
			blob: new Blob(['folder-zip'], { type: 'application/zip' }),
			fileName: 'Sub.zip'
		})
		const multiZipSpy = vi.spyOn(client, 'downloadNodesZip').mockResolvedValue({
			blob: new Blob(['multi-zip'], { type: 'application/zip' }),
			fileName: 'download.zip'
		})
		vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:http://localhost/zip-1')

		const adapter = new AgenticCloudStarredAdapter({ client })
		await adapter.list('/')
		const level1 = await adapter.list('/Projects')
		expect(level1.items.map((item) => item.path)).toEqual(['/Projects/Sub', '/Projects/plan.txt'])
		expect(level1.items[0]?.metadata).toMatchObject({ isStarred: false })

		const level2 = await adapter.list('/Projects/Sub')
		expect(getSpy).toHaveBeenLastCalledWith('/api/v1/storage-service/nodes', {
			parent_id: '11',
			page: 0,
			size: 200,
			sort: 'name,asc'
		})
		expect(level2.items[0]).toMatchObject({
			id: '13',
			name: 'deep.md',
			path: '/Projects/Sub/deep.md',
			metadata: expect.objectContaining({ isStarred: true })
		})

		const folderArchive = await adapter.bulkDownloadUrl(['/Projects/Sub'])
		expect(folderZipSpy).toHaveBeenCalledWith('11')
		expect(folderArchive.fileName).toBe('Sub.zip')

		const multiArchive = await adapter.bulkDownloadUrl(['/Projects/Sub', '/Projects/plan.txt'])
		expect(multiZipSpy).toHaveBeenCalledWith(['11', '12'])
		expect(multiArchive.fileName).toBe('download.zip')
	})

	test('rejects createFolder at root and allows createFolder inside a starred subfolder', async () => {
		const client = new ApiClient('http://localhost:8089')
		vi.spyOn(client, 'getStarredNodes').mockResolvedValue(
			paged([makeNode({ id: '10', name: 'Projects', is_folder: true, is_starred: true })])
		)
		const postSpy = vi
			.spyOn(client, 'post')
			.mockResolvedValue(okResponse(makeNode({ id: '99', parent_id: '10', name: 'Archive', is_folder: true })))

		const adapter = new AgenticCloudStarredAdapter({ client })
		await adapter.list('/')

		await expect(adapter.createFolder('/NewFolder')).rejects.toThrow(FileBrowserAdapterError)
		await expect(adapter.createFolder('/NewFolder')).rejects.toMatchObject({ code: 'not_supported' })

		const created = await adapter.createFolder('/Projects/Archive')
		expect(postSpy).toHaveBeenCalledWith('/api/v1/storage-service/nodes/folders', {
			name: 'Archive',
			parent_id: '10'
		})
		expect(created).toMatchObject({
			id: '99',
			name: 'Archive',
			path: '/Projects/Archive',
			kind: 'folder'
		})
	})

	test('renames nodes including cached descendants and notifies onStorageMutated on delete', async () => {
		const onStorageMutated = vi.fn()
		const client = new ApiClient('http://localhost:8089')
		vi.spyOn(client, 'getStarredNodes').mockResolvedValue(
			paged([makeNode({ id: '10', name: 'Projects', is_folder: true, is_starred: true })])
		)
		vi.spyOn(client, 'get').mockResolvedValue(
			paged([makeNode({ id: '11', parent_id: '10', name: 'spec.txt', is_folder: false })])
		)
		const patchSpy = vi
			.spyOn(client, 'patch')
			.mockResolvedValue(okResponse(makeNode({ id: '10', name: 'Work', is_folder: true, is_starred: true })))
		const postDownloadSpy = vi.spyOn(client, 'post').mockResolvedValue(
			okResponse({
				download_urls: [
					{
						node_id: '11',
						file_name: 'spec.txt',
						url: 'https://cdn.example.com/spec.txt',
						expires_at: '2026-01-01T01:00:00Z'
					}
				]
			})
		)
		const deleteSpy = vi.spyOn(client, 'delete').mockResolvedValue(okResponse({}))

		const adapter = new AgenticCloudStarredAdapter({ client, onStorageMutated })
		await adapter.list('/')
		await adapter.list('/Projects')

		const renamed = await adapter.rename('/Projects', 'Work')
		expect(patchSpy).toHaveBeenCalledWith('/api/v1/storage-service/nodes/10', { name: 'Work' })
		expect(renamed).toMatchObject({ id: '10', name: 'Work', path: '/Work' })

		// Cached descendant path should be migrated from /Projects/spec.txt -> /Work/spec.txt
		const signed = await adapter.signedUrl('/Work/spec.txt')
		expect(signed).toBe('https://cdn.example.com/spec.txt')
		expect(postDownloadSpy).toHaveBeenCalledWith(
			'/api/v1/storage-service/files/download-urls',
			{ files: [{ node_id: '11' }] },
			{ 'Content-Disposition': 'attachment', 'X-Download': 'true' }
		)

		await adapter.delete(['/Work/spec.txt'])
		expect(deleteSpy).toHaveBeenCalledWith('/api/v1/storage-service/nodes', { node_ids: ['11'] })
		expect(onStorageMutated).toHaveBeenCalledTimes(1)
	})

	test('rejects new uploads at root, supports in-place replace at root with re-starring, and uploads into subfolders', async () => {
		const onStorageMutated = vi.fn()
		const client = new ApiClient('http://localhost:8089')
		vi.spyOn(hashModule, 'calculateSha256').mockResolvedValue('sha256-test')
		vi.spyOn(client, 'getStarredNodes').mockResolvedValue(
			paged([
				makeNode({ id: '101', parent_id: '50', name: 'notes.txt', is_folder: false, is_starred: true }),
				makeNode({ id: '202', parent_id: '60', name: 'notes.txt', is_folder: false, is_starred: true }),
				makeNode({ id: '300', parent_id: '1', name: 'Projects', is_folder: true, is_starred: true })
			])
		)
		const deleteSpy = vi.spyOn(client, 'delete').mockResolvedValue(okResponse({}))
		const postSpy = vi
			.spyOn(client, 'post')
			.mockResolvedValueOnce(
				okResponse({
					presigned_urls: [
						{
							node_id: '901',
							url: 'https://minio.test/upload-1',
							instant_uploaded: true,
							expires_at: '2026-01-01T01:00:00Z'
						}
					]
				})
			)
			.mockResolvedValueOnce(
				okResponse({
					presigned_urls: [
						{
							node_id: '902',
							url: 'https://minio.test/upload-2',
							instant_uploaded: true,
							expires_at: '2026-01-01T01:00:00Z'
						}
					]
				})
			)
		const toggleStarSpy = vi
			.spyOn(client, 'toggleStar')
			.mockResolvedValue(
				okResponse(makeNode({ id: '901', parent_id: '60', name: 'notes.txt', is_folder: false, is_starred: true }))
			)

		const adapter = new AgenticCloudStarredAdapter({ client, onStorageMutated })
		await adapter.list('/')

		const freshFile = new File(['hello'], 'new.txt', { type: 'text/plain' })
		await expect(adapter.upload('/new.txt', freshFile)).rejects.toMatchObject({ code: 'not_supported' })

		// Replace disambiguated root item /notes.txt (#202) -> uploads with real name notes.txt under parent_id 60 and re-stars
		const editedFile = new File(['updated'], 'notes.txt', { type: 'text/plain' })
		const replaced = await adapter.upload('/notes.txt (#202)', editedFile, { onConflict: 'replace' })

		expect(deleteSpy).toHaveBeenCalledWith('/api/v1/storage-service/nodes', { node_ids: ['202'] })
		expect(postSpy).toHaveBeenNthCalledWith(1, '/api/v1/storage-service/files/upload-urls', {
			files: [
				{
					parent_id: '60',
					name: 'notes.txt',
					size: editedFile.size,
					mime_type: 'text/plain',
					hash: 'sha256-test'
				}
			]
		})
		expect(toggleStarSpy).toHaveBeenCalledWith('901', true)
		expect(replaced).toMatchObject({
			id: '901',
			name: 'notes.txt',
			path: '/notes.txt (#202)',
			metadata: expect.objectContaining({ isStarred: true, parentId: '60' })
		})

		// Upload inside starred subfolder /Projects
		const subFile = new File(['sub-data'], 'draft.txt', { type: 'text/plain' })
		const uploaded = await adapter.upload('/Projects/draft.txt', subFile)
		expect(postSpy).toHaveBeenNthCalledWith(2, '/api/v1/storage-service/files/upload-urls', {
			files: [
				{
					parent_id: '300',
					name: 'draft.txt',
					size: subFile.size,
					mime_type: 'text/plain',
					hash: 'sha256-test'
				}
			]
		})
		expect(uploaded).toMatchObject({
			id: '902',
			name: 'draft.txt',
			path: '/Projects/draft.txt'
		})
		expect(onStorageMutated).toHaveBeenCalledTimes(2)
	})
})
