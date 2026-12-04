import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { AgenticCloudStorageAdapter } from '@/adapters/agentic-cloud/agentic-adapter'
import { ApiClient, parseContentDispositionFilename } from '@/adapters/agentic-cloud/api-client'

describe('parseContentDispositionFilename', () => {
	test('extracts UTF-8 filename* per RFC 5987', () => {
		const header = "attachment; filename=\"fallback.zip\"; filename*=UTF-8''T%C3%A0i%20li%E1%BB%87u%20Q3.zip"
		expect(parseContentDispositionFilename(header, 'download.zip')).toBe('Tài liệu Q3.zip')
	})

	test('extracts quoted and plain filenames and neutralizes path separators', () => {
		expect(parseContentDispositionFilename('attachment; filename="folder/../../evil.zip"', 'fallback.zip')).toBe(
			'folder_.._.._evil.zip'
		)
		expect(parseContentDispositionFilename('attachment; filename=bundle.zip', 'fallback.zip')).toBe('bundle.zip')
		expect(parseContentDispositionFilename(null, 'fallback.zip')).toBe('fallback.zip')
	})
})

describe('ApiClient binary ZIP downloads', () => {
	let client: ApiClient

	beforeEach(() => {
		client = new ApiClient('http://localhost:8089')
		localStorage.clear()
		localStorage.setItem('agentic_cloud_access_token', 'tok-initial')
		localStorage.setItem('agentic_cloud_refresh_token', 'ref-initial')
	})

	afterEach(() => {
		vi.restoreAllMocks()
		localStorage.clear()
	})

	test('downloadFolderZip parses blob, filename and X-Zip headers', async () => {
		const fetchMock = vi.fn().mockResolvedValue(
			new Response(new Blob(['zip-bytes'], { type: 'application/zip' }), {
				status: 200,
				headers: {
					'Content-Type': 'application/zip',
					'Content-Disposition': "attachment; filename*=UTF-8''Projects.zip",
					'X-Zip-File-Count': '4',
					'X-Zip-Total-Bytes': '2048',
					'X-Zip-Skipped-Count': '1'
				}
			})
		)
		vi.stubGlobal('fetch', fetchMock)

		const archive = await client.downloadFolderZip('10')

		expect(archive.fileName).toBe('Projects.zip')
		expect(archive.fileCount).toBe(4)
		expect(archive.totalBytes).toBe(2048)
		expect(archive.skippedCount).toBe(1)
		expect(archive.blob.size).toBeGreaterThan(0)

		const [calledUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit]
		expect(calledUrl).toBe('http://localhost:8089/api/v1/storage-service/nodes/folders/10/download')
		expect(init.method).toBe('GET')
		const headers = init.headers as Headers
		expect(headers.get('Authorization')).toBe('Bearer tok-initial')
		expect(headers.get('X-Share-Access-Token')).toBeNull()
	})

	test('downloadPublicFolderZip includes Authorization header when logged in and omits when logged out', async () => {
		const fetchMock = vi.fn().mockImplementation(() =>
			Promise.resolve(
				new Response(new Blob(['zip-bytes'], { type: 'application/zip' }), {
					status: 200,
					headers: {
						'Content-Type': 'application/zip',
						'Content-Disposition': 'attachment; filename="shared.zip"'
					}
				})
			)
		)
		vi.stubGlobal('fetch', fetchMock)

		await client.downloadPublicFolderZip('tok_shared', '5')
		const [url1, init1] = fetchMock.mock.calls[0] as [string, RequestInit]
		expect(url1).toBe('http://localhost:8089/api/v1/storage-service/shares/tok_shared/download-folder?node_id=5')
		expect((init1.headers as Headers).get('Authorization')).toBe('Bearer tok-initial')

		localStorage.clear()
		await client.downloadPublicFolderZip('tok_shared')
		const [url2, init2] = fetchMock.mock.calls[1] as [string, RequestInit]
		expect(url2).toBe('http://localhost:8089/api/v1/storage-service/shares/tok_shared/download-folder')
		expect((init2.headers as Headers).get('Authorization')).toBeNull()
	})

	test('downloadBinary throws server message when JSON error returned even with HTTP 200', async () => {
		const fetchMock = vi.fn().mockResolvedValue(
			new Response(
				JSON.stringify({
					success: false,
					code: 403,
					message: 'Thiếu mật khẩu mở khóa thư mục'
				}),
				{
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				}
			)
		)
		vi.stubGlobal('fetch', fetchMock)

		await expect(client.downloadFolderZip('10')).rejects.toThrow('Thiếu mật khẩu mở khóa thư mục')
	})

	test('downloadBinary throws server message on HTTP 413 and 429', async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(JSON.stringify({ success: false, code: 413, message: 'Vượt quá giới hạn 500 MB' }), {
					status: 413,
					headers: { 'Content-Type': 'application/json' }
				})
			)
			.mockResolvedValueOnce(
				new Response(JSON.stringify({ success: false, code: 429, message: 'Quá nhiều lượt tải đồng thời' }), {
					status: 429,
					headers: { 'Content-Type': 'application/json' }
				})
			)
		vi.stubGlobal('fetch', fetchMock)

		await expect(client.downloadNodesZip(['1', '2'])).rejects.toThrow('Vượt quá giới hạn 500 MB')
		await expect(client.downloadNodesZip(['1', '2'])).rejects.toThrow('Quá nhiều lượt tải đồng thời')
	})

	test('downloadBinary refreshes access token on 401 and retries once', async () => {
		const refreshSpy = vi.spyOn(client, 'refreshToken').mockResolvedValue({
			success: true,
			code: 200,
			data: {
				access_token: 'tok-refreshed',
				refresh_token: 'ref-next',
				token_type: 'Bearer',
				user_id: 'u1',
				username: 'alice',
				email: 'alice@example.com',
				roles: ['USER']
			},
			timestamp: new Date().toISOString()
		})

		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(new Response(null, { status: 401 }))
			.mockResolvedValueOnce(
				new Response(new Blob(['ok-zip'], { type: 'application/zip' }), {
					status: 200,
					headers: {
						'Content-Type': 'application/zip',
						'Content-Disposition': 'attachment; filename="retry.zip"'
					}
				})
			)
		vi.stubGlobal('fetch', fetchMock)

		const archive = await client.downloadFolderZip('99')

		expect(refreshSpy).toHaveBeenCalledWith('ref-initial')
		expect(fetchMock).toHaveBeenCalledTimes(2)
		const secondHeaders = (fetchMock.mock.calls[1] as [string, RequestInit])[1].headers as Headers
		expect(secondHeaders.get('Authorization')).toBe('Bearer tok-refreshed')
		expect(archive.fileName).toBe('retry.zip')
	})
})

describe('AgenticCloudStorageAdapter.bulkDownloadUrl', () => {
	afterEach(() => {
		vi.restoreAllMocks()
	})

	test('routes single folder to downloadFolderZip and multi/mixed selection to downloadNodesZip', async () => {
		const client = new ApiClient('http://localhost:8089')
		vi.spyOn(client, 'get').mockResolvedValue({
			success: true,
			code: 200,
			data: {
				content: [
					{
						id: '10',
						parent_id: '1',
						name: 'Projects',
						is_folder: true,
						node_status: 'ACTIVE',
						is_starred: false,
						created_at: '2026-01-01T00:00:00Z'
					},
					{
						id: '11',
						parent_id: '1',
						name: 'notes.txt',
						is_folder: false,
						size_bytes: 120,
						node_status: 'ACTIVE',
						is_starred: false,
						created_at: '2026-01-01T00:00:00Z'
					}
				],
				number: 0,
				size: 200,
				total_elements: 2,
				total_pages: 1,
				last: true
			},
			timestamp: new Date().toISOString()
		})

		const folderZipSpy = vi.spyOn(client, 'downloadFolderZip').mockResolvedValue({
			blob: new Blob(['folder-zip'], { type: 'application/zip' }),
			fileName: 'Projects.zip'
		})
		const multiZipSpy = vi.spyOn(client, 'downloadNodesZip').mockResolvedValue({
			blob: new Blob(['multi-zip'], { type: 'application/zip' }),
			fileName: 'download.zip'
		})
		vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:http://localhost/archive-1')

		const adapter = new AgenticCloudStorageAdapter({ client, rootNodeId: '1' })
		await adapter.list('/')

		const singleFolderRes = await adapter.bulkDownloadUrl(['/Projects'])
		expect(folderZipSpy).toHaveBeenCalledWith('10')
		expect(multiZipSpy).not.toHaveBeenCalled()
		expect(singleFolderRes.url).toBe('blob:http://localhost/archive-1')
		expect(singleFolderRes.fileName).toBe('Projects.zip')

		const multiRes = await adapter.bulkDownloadUrl(['/Projects', '/notes.txt'])
		expect(multiZipSpy).toHaveBeenCalledWith(['10', '11'])
		expect(multiRes.url).toBe('blob:http://localhost/archive-1')
		expect(multiRes.fileName).toBe('download.zip')
	})
})
