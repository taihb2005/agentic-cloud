import {
	FileBrowserAdapterError,
	type FileBrowserAdapter,
	type FileBrowserListOptions,
	type FileBrowserListResult,
	type FileBrowserMovedItemRename,
	type FileBrowserMoveResult,
	type FileBrowserUploadOptions,
	type FileNode,
	type MultipartUploadPart
} from '../../core/types'
import {
	getFileBrowserBasename,
	getFileBrowserDirname,
	joinFileBrowserPath,
	normalizeFileBrowserPath,
	ROOT_PATH
} from '../../core/path'
import { ApiClient, apiClient as defaultApiClient } from './api-client'
import { getActiveLocale, i18n, type SupportedLocale } from '../../i18n'
import { calculateSha256 } from './hash'
import type {
	DownloadUrlsResponse,
	MoveResultItem,
	NodeResponse,
	PagedResponse,
	RefreshPartUrlsResponse,
	UploadUrlsResponse
} from './types'

const MULTIPART_THRESHOLD_BYTES = 100 * 1024 * 1024
const MULTIPART_PART_CONCURRENCY = 4

type MultipartSessionState = {
	nodeId: string
	path: string
	fileName: string
	mimeType: string
	size: number
	partUrls: Map<number, { url: string; expiresAtMs: number }>
}

export interface AgenticCloudAdapterOptions {
	client?: ApiClient
	rootNodeId?: string | number
	baseUrl?: string
}

export class AgenticCloudStorageAdapter implements FileBrowserAdapter<Record<string, unknown>> {
	private readonly client: ApiClient
	private rootNodeId: string | null = null
	private readonly pathToId = new Map<string, string>()
	private readonly idToPath = new Map<string, string>()
	private readonly pathToKind = new Map<string, 'file' | 'folder'>()
	private readonly multipartSessions = new Map<string, MultipartSessionState>()

	constructor(options: AgenticCloudAdapterOptions = {}) {
		if (options.client) {
			this.client = options.client
		} else if (options.baseUrl) {
			this.client = new ApiClient(options.baseUrl)
		} else {
			this.client = defaultApiClient
		}

		if (options.rootNodeId) {
			this.setRootNodeId(String(options.rootNodeId))
		}
	}

	private get t() {
		return i18n.getFixedT(this.client.getLocale(), 'adapters')
	}

	setRootNodeId(id: string): void {
		this.rootNodeId = id
		this.pathToId.set(ROOT_PATH, id)
		this.idToPath.set(id, ROOT_PATH)
		this.pathToKind.set(ROOT_PATH, 'folder')
	}

	getRootNodeId(): string | null {
		return this.rootNodeId
	}

	getNodeIdByPath(path: string): string | undefined {
		return this.pathToId.get(normalizeFileBrowserPath(path))
	}

	/**
	 * Resolves a node by ID, populating ancestor path caches so FileBrowser
	 * can immediately navigate to the node's folder (and open it if it is a file).
	 */
	async resolveNodeById(nodeId: string): Promise<{
		path: string
		parentPath: string
		isFolder: boolean
		node: NodeResponse
	}> {
		const normalizedId = String(nodeId).trim()
		if (!normalizedId) {
			throw new FileBrowserAdapterError('not_found', this.t('storage.invalidNodeId'))
		}

		await this.ensureRootNodeId()

		const res = await this.client.get<NodeResponse>(`/api/v1/storage-service/nodes/${encodeURIComponent(normalizedId)}`)
		if (!res.success || !res.data) {
			throw new FileBrowserAdapterError('not_found', res.message || this.t('storage.nodeNotFound', { id: normalizedId }))
		}

		const node = res.data
		const resolvedId = String(node.id)
		const isRoot =
			node.path === 'root' ||
			(this.rootNodeId !== null && resolvedId === this.rootNodeId) ||
			(node.parent_id == null && node.name === 'root')

		if (isRoot) {
			this.setRootNodeId(resolvedId)
			return {
				path: ROOT_PATH,
				parentPath: ROOT_PATH,
				isFolder: true,
				node
			}
		}

		const ancestorIds = (node.path || '')
			.split('.')
			.map((part) => part.trim())
			.filter((part) => part.length > 0 && part !== 'root' && part !== this.rootNodeId && part !== resolvedId)

		const ancestorNames = new Map<string, string>()
		const missingAncestorIds: string[] = []
		for (const ancestorId of ancestorIds) {
			const cachedPath = this.idToPath.get(ancestorId)
			if (cachedPath) {
				ancestorNames.set(ancestorId, getFileBrowserBasename(cachedPath))
			} else {
				missingAncestorIds.push(ancestorId)
			}
		}

		if (missingAncestorIds.length > 0) {
			const ancestorResponses = await Promise.all(
				missingAncestorIds.map(async (ancestorId) => {
					const ancestorRes = await this.client.get<NodeResponse>(
						`/api/v1/storage-service/nodes/${encodeURIComponent(ancestorId)}`
					)
					if (!ancestorRes.success || !ancestorRes.data) {
						throw new FileBrowserAdapterError(
							'not_found',
							ancestorRes.message || this.t('storage.ancestorNotFound', { id: ancestorId })
						)
					}
					return { id: ancestorId, name: ancestorRes.data.name }
				})
			)
			for (const entry of ancestorResponses) {
				ancestorNames.set(entry.id, entry.name)
			}
		}

		let accPath = ROOT_PATH
		for (const ancestorId of ancestorIds) {
			const ancestorName = ancestorNames.get(ancestorId)
			if (!ancestorName) continue
			accPath = joinFileBrowserPath(accPath, ancestorName)
			this.pathToId.set(accPath, ancestorId)
			this.idToPath.set(ancestorId, accPath)
			this.pathToKind.set(accPath, 'folder')
		}

		const parentPath = accPath
		const fullPath = joinFileBrowserPath(parentPath, node.name)
		this.pathToId.set(fullPath, resolvedId)
		this.idToPath.set(resolvedId, fullPath)
		this.pathToKind.set(fullPath, node.is_folder ? 'folder' : 'file')

		return {
			path: fullPath,
			parentPath,
			isFolder: Boolean(node.is_folder),
			node
		}
	}

	/**
	 * Ensures a human-readable folder path (e.g. /Docs/Sub) is resolved in pathToId
	 * when accessed directly (cold reload with ?path=...).
	 */
	private async resolveFolderPath(path: string): Promise<string | undefined> {
		const normalized = normalizeFileBrowserPath(path)
		if (normalized === ROOT_PATH) {
			return this.rootNodeId ?? undefined
		}
		const cached = this.pathToId.get(normalized)
		if (cached) {
			return cached
		}

		const segments = normalized.split('/').filter(Boolean)
		let current = ROOT_PATH
		let currentId: string | undefined = this.rootNodeId ?? undefined

		for (const segment of segments) {
			const nextPath = joinFileBrowserPath(current, segment)
			let nextId = this.pathToId.get(nextPath)
			if (!nextId) {
				const queryParams: Record<string, string | number | undefined> = {
					page: 0,
					size: 200,
					sort: 'name,asc'
				}
				if (currentId) {
					queryParams.parent_id = currentId
				}
				const res = await this.client.get<PagedResponse<NodeResponse>>(
					'/api/v1/storage-service/nodes',
					queryParams
				)
				if (!res.success || !res.data) {
					return undefined
				}
				for (const item of res.data.content) {
					const itemPath = joinFileBrowserPath(current, item.name)
					const itemId = String(item.id)
					this.pathToId.set(itemPath, itemId)
					this.idToPath.set(itemId, itemPath)
					this.pathToKind.set(itemPath, item.is_folder ? 'folder' : 'file')
				}
				nextId = this.pathToId.get(nextPath)
			}
			if (!nextId) {
				return undefined
			}
			current = nextPath
			currentId = nextId
		}

		return currentId
	}

	clearPathCache(): void {
		this.pathToId.clear()
		this.idToPath.clear()
		this.pathToKind.clear()
		if (this.rootNodeId) {
			this.pathToId.set(ROOT_PATH, this.rootNodeId)
			this.idToPath.set(this.rootNodeId, ROOT_PATH)
			this.pathToKind.set(ROOT_PATH, 'folder')
		}
	}

	private async ensureRootNodeId(): Promise<string | null> {
		if (this.rootNodeId) {
			return this.rootNodeId
		}

		try {
			const meRes = await this.client.getMe()
			if (meRes.success && meRes.data?.storage?.root_node_id) {
				const rootId = String(meRes.data.storage.root_node_id)
				this.setRootNodeId(rootId)
				return rootId
			}
		} catch {
			// fallback
		}

		return null
	}

	async list(path: string, _opts?: FileBrowserListOptions): Promise<FileBrowserListResult<Record<string, unknown>>> {
		const normalized = normalizeFileBrowserPath(path)
		await this.ensureRootNodeId()

		let parentId: string | undefined

		if (normalized === ROOT_PATH) {
			parentId = this.rootNodeId ?? undefined
		} else {
			parentId = this.pathToId.get(normalized) ?? (await this.resolveFolderPath(normalized))
			if (!parentId) {
				throw new FileBrowserAdapterError('not_found', this.t('storage.folderNotFound', { path: normalized }))
			}
		}

		const queryParams: Record<string, string | number | undefined> = {
			page: 0,
			size: 200,
			sort: 'name,asc'
		}

		if (parentId) {
			queryParams.parent_id = parentId
		}

		const response = await this.client.get<PagedResponse<NodeResponse>>(
			'/api/v1/storage-service/nodes',
			queryParams
		)

		if (!response.success || !response.data) {
			throw new FileBrowserAdapterError('not_found', response.message || this.t('storage.listFailed'))
		}

		const items: FileNode<Record<string, unknown>>[] = []

		for (const node of response.data.content) {
			const childPath = joinFileBrowserPath(normalized, node.name)
			const nodeId = String(node.id)

			this.pathToId.set(childPath, nodeId)
			this.idToPath.set(nodeId, childPath)
			this.pathToKind.set(childPath, node.is_folder ? 'folder' : 'file')

			items.push({
				id: nodeId,
				name: node.name,
				path: childPath,
				kind: node.is_folder ? 'folder' : 'file',
				size: node.size_bytes ?? undefined,
				mimeType: node.mime_type ?? undefined,
				modifiedAt: node.updated_at || node.created_at,
				etag: node.etag ?? undefined,
				metadata: {
					nodeStatus: node.node_status,
					isStarred: node.is_starred,
					fileHash: node.file_hash
				}
			})
		}

		return { items }
	}

	async createFolder(path: string): Promise<FileNode<Record<string, unknown>>> {
		const normalized = normalizeFileBrowserPath(path)
		const parentPath = getFileBrowserDirname(normalized)
		const folderName = getFileBrowserBasename(normalized)

		await this.ensureRootNodeId()
		const parentId = parentPath === ROOT_PATH ? this.rootNodeId : this.pathToId.get(parentPath)

		const res = await this.client.post<NodeResponse>('/api/v1/storage-service/nodes/folders', {
			name: folderName,
			parent_id: parentId ? String(parentId) : null
		})

		if (!res.success || !res.data) {
			throw new FileBrowserAdapterError('conflict', res.message || this.t('storage.createFolderFailed'))
		}

		const node = res.data
		const nodeId = String(node.id)
		const actualPath = joinFileBrowserPath(parentPath, node.name)
		this.pathToId.set(actualPath, nodeId)
		this.idToPath.set(nodeId, actualPath)
		this.pathToKind.set(actualPath, 'folder')

		return {
			id: nodeId,
			name: node.name,
			path: actualPath,
			kind: 'folder',
			modifiedAt: node.updated_at || node.created_at,
			metadata: {
				nodeStatus: node.node_status,
				isStarred: node.is_starred,
				originalName: folderName,
				renamed: node.name !== folderName
			}
		}
	}

	async rename(path: string, newName: string): Promise<FileNode<Record<string, unknown>>> {
		const normalized = normalizeFileBrowserPath(path)
		const nodeId = this.pathToId.get(normalized)
		if (!nodeId) {
			throw new FileBrowserAdapterError('not_found', this.t('storage.renameTargetNotFound', { path: normalized }))
		}

		const res = await this.client.patch<NodeResponse>(`/api/v1/storage-service/nodes/${nodeId}`, {
			name: newName
		})

		if (!res.success || !res.data) {
			throw new FileBrowserAdapterError('conflict', res.message || this.t('storage.renameFailed'))
		}

		const parentPath = getFileBrowserDirname(normalized)
		const newPath = joinFileBrowserPath(parentPath, newName)

		const prevKind = this.pathToKind.get(normalized)
		this.pathToId.delete(normalized)
		this.pathToId.set(newPath, nodeId)
		this.idToPath.set(nodeId, newPath)
		this.pathToKind.delete(normalized)
		this.pathToKind.set(newPath, res.data.is_folder ? 'folder' : (prevKind ?? 'file'))

		const node = res.data
		return {
			id: nodeId,
			name: node.name,
			path: newPath,
			kind: node.is_folder ? 'folder' : 'file',
			size: node.size_bytes ?? undefined,
			mimeType: node.mime_type ?? undefined,
			modifiedAt: node.updated_at || node.created_at,
			metadata: {
				nodeStatus: node.node_status,
				isStarred: node.is_starred
			}
		}
	}

	async move(from: string[], toDir: string): Promise<FileBrowserMoveResult> {
		const targetPath = normalizeFileBrowserPath(toDir)
		await this.ensureRootNodeId()

		const targetParentId = targetPath === ROOT_PATH ? this.rootNodeId : this.pathToId.get(targetPath)
		if (!targetParentId) {
			throw new FileBrowserAdapterError('not_found', this.t('storage.destinationNotFound', { path: targetPath }))
		}

		const nodeIds: string[] = []
		for (const p of from) {
			const id = this.pathToId.get(normalizeFileBrowserPath(p))
			if (id) {
				nodeIds.push(id)
			}
		}

		if (nodeIds.length === 0) return { renamed: [] }

		const res = await this.client.moveNodes(nodeIds, String(targetParentId))

		if (!res.success) {
			throw new FileBrowserAdapterError('conflict', res.message || this.t('storage.moveFailed'))
		}

		const succeededItems = res.data?.succeeded ?? []
		const failedItems = res.data?.failed ?? []
		if (failedItems.length > 0 && succeededItems.length === 0) {
			throw new FileBrowserAdapterError('conflict', failedItems[0]?.message || this.t('storage.moveFailed'))
		}

		const succeededByNodeId = new Map<string, MoveResultItem>()
		for (const item of succeededItems) {
			if (item.node_id !== undefined && item.node_id !== null) {
				succeededByNodeId.set(String(item.node_id), item)
			}
		}

		const renamed: FileBrowserMovedItemRename[] = []

		// Update path cache theo tên thực tế sau khi auto-rename (nếu có)
		for (const p of from) {
			const norm = normalizeFileBrowserPath(p)
			const id = this.pathToId.get(norm)
			if (!id) continue

			if (succeededByNodeId.size > 0 && !succeededByNodeId.has(id)) {
				continue
			}

			const movedInfo = succeededByNodeId.get(id)
			const originalName = getFileBrowserBasename(norm)
			const actualName = movedInfo?.name?.trim() || originalName
			const nextPath = joinFileBrowserPath(targetPath, actualName)
			const kind = this.pathToKind.get(norm)
			this.pathToId.delete(norm)
			this.pathToId.set(nextPath, id)
			this.idToPath.set(id, nextPath)
			this.pathToKind.delete(norm)
			if (kind) {
				this.pathToKind.set(nextPath, kind)
			}

			if (movedInfo?.renamed || actualName !== originalName) {
				renamed.push({
					fromPath: norm,
					toPath: nextPath,
					originalName: movedInfo?.original_name || originalName,
					name: actualName
				})
			}
		}

		return { renamed }
	}

	async delete(paths: string[]): Promise<void> {
		const nodeIds: string[] = []
		for (const p of paths) {
			const norm = normalizeFileBrowserPath(p)
			const id = this.pathToId.get(norm)
			if (id) {
				nodeIds.push(id)
			}
		}

		if (nodeIds.length === 0) return

		const res = await this.client.delete('/api/v1/storage-service/nodes', {
			node_ids: nodeIds
		})

		if (!res.success) {
			throw new FileBrowserAdapterError('conflict', res.message || this.t('storage.deleteFailed'))
		}

		for (const p of paths) {
			const norm = normalizeFileBrowserPath(p)
			const id = this.pathToId.get(norm)
			if (id) {
				this.pathToId.delete(norm)
				this.idToPath.delete(id)
				this.pathToKind.delete(norm)
			}
		}
	}

	async bulkDownloadUrl(paths: string[]): Promise<{ url: string; expiresAt: string; fileName?: string }> {
		if (!paths || paths.length === 0) {
			throw new FileBrowserAdapterError('invalid_path', this.t('storage.downloadPathsEmpty'))
		}

		const normalizedPaths = paths.map((p) => normalizeFileBrowserPath(p))
		const nodeIds: string[] = []
		for (const normalized of normalizedPaths) {
			const nodeId = this.pathToId.get(normalized)
			if (!nodeId) {
				throw new FileBrowserAdapterError('not_found', this.t('storage.itemIdNotFound', { path: normalized }))
			}
			nodeIds.push(nodeId)
		}

		const isSingleFolder =
			nodeIds.length === 1 && this.pathToKind.get(normalizedPaths[0]) === 'folder'

		const archive = isSingleFolder
			? await this.client.downloadFolderZip(nodeIds[0])
			: await this.client.downloadNodesZip(nodeIds)

		return {
			url: URL.createObjectURL(archive.blob),
			fileName: archive.fileName,
			expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString()
		}
	}

	async signedUrl(path: string, opts?: { disposition?: 'inline' | 'attachment' }): Promise<string> {
		const normalized = normalizeFileBrowserPath(path)
		const nodeId = this.pathToId.get(normalized)
		if (!nodeId) {
			throw new FileBrowserAdapterError('not_found', this.t('storage.fileIdNotFound', { path: normalized }))
		}

		const isInline = opts?.disposition === 'inline'
		const endpoint = isInline
			? '/api/v1/storage-service/files/download-urls?disposition=inline'
			: '/api/v1/storage-service/files/download-urls'
		const headers: Record<string, string> = isInline
			? { 'Content-Disposition': 'inline' }
			: {
					'Content-Disposition': 'attachment',
					'X-Download': 'true'
				}

		const res = await this.client.post<DownloadUrlsResponse>(
			endpoint,
			{
				files: [{ node_id: nodeId }]
			},
			headers
		)

		if (!res.success || !res.data?.download_urls?.length) {
			throw new FileBrowserAdapterError('access_denied', res.message || this.t('storage.downloadUrlFailed'))
		}

		return res.data.download_urls[0].url
	}

	shouldUseMultipart(size: number): boolean {
		return size >= MULTIPART_THRESHOLD_BYTES
	}

	async createMultipartUpload(
		path: string,
		size: number,
		opts?: { file?: File; onConflict?: FileBrowserUploadOptions['onConflict'] }
	): Promise<{
		uploadId: string
		partSize: number
		completedParts?: MultipartUploadPart[]
		instantNode?: FileNode<Record<string, unknown>>
	}> {
		const file = opts?.file
		if (!file) {
			throw new FileBrowserAdapterError('not_supported', this.t('storage.multipartRequiresFile'))
		}

		let normalized = normalizeFileBrowserPath(path)
		const parentPath = getFileBrowserDirname(normalized)
		await this.ensureRootNodeId()
		const parentId = parentPath === ROOT_PATH ? this.rootNodeId : this.pathToId.get(parentPath)

		if (this.pathToId.has(normalized) && opts?.onConflict === 'replace') {
			await this.delete([normalized])
		}

		let fileName = getFileBrowserBasename(normalized) || file.name
		const hash = await calculateSha256(file)
		const res = await this.requestUploadUrl(parentId, fileName, file, hash, normalized)
		normalized = res.normalizedPath
		fileName = res.fileName

		const presigned = res.presigned
		const nodeId = String(presigned.node_id)
		this.pathToId.set(normalized, nodeId)
		this.idToPath.set(nodeId, normalized)
		this.pathToKind.set(normalized, 'file')

		if (presigned.instant_uploaded) {
			return {
				uploadId: '',
				partSize: size,
				instantNode: {
					id: nodeId,
					name: fileName,
					path: normalized,
					kind: 'file',
					size: file.size,
					mimeType: file.type || 'application/octet-stream',
					modifiedAt: new Date().toISOString(),
					metadata: {
						nodeStatus: 'ACTIVE',
						instantUploaded: true,
						originalName: presigned.original_name ?? file.name,
						renamed: Boolean(presigned.renamed ?? fileName !== file.name)
					}
				}
			}
		}

		if (!presigned.is_multipart || !presigned.upload_id || !presigned.part_size) {
			throw new FileBrowserAdapterError('conflict', this.t('storage.missingMultipartSession'))
		}

		const compositeUploadId = `${nodeId}:${presigned.upload_id}`
		const partUrls = new Map<number, { url: string; expiresAtMs: number }>()
		for (const part of presigned.parts ?? []) {
			const expiresAtMs = part.expires_at ? Date.parse(part.expires_at) : Date.now() + 3600_000
			partUrls.set(part.part_number, { url: part.url, expiresAtMs })
		}

		this.multipartSessions.set(compositeUploadId, {
			nodeId,
			path: normalized,
			fileName,
			mimeType: file.type || 'application/octet-stream',
			size: file.size,
			partUrls
		})

		const completedParts: MultipartUploadPart[] = (presigned.uploaded_parts ?? []).map((p) => ({
			partNumber: p.part_number,
			etag: cleanEtagHeader(p.etag)
		}))

		return {
			uploadId: compositeUploadId,
			partSize: presigned.part_size,
			completedParts
		}
	}

	async uploadPart(args: {
		uploadId: string
		partNumber: number
		chunk: Blob
		signal?: AbortSignal
		onProgress?: (loaded: number) => void
	}): Promise<{ etag: string }> {
		const { nodeId, minioUploadId } = parseCompositeUploadId(args.uploadId, this.client.getLocale())
		const partUrl = await this.ensurePartUrl(args.uploadId, nodeId, minioUploadId, args.partNumber)

		try {
			return await this.putChunkToMinio(partUrl, args.chunk, args.signal, args.onProgress)
		} catch (err) {
			if (err instanceof FileBrowserAdapterError && err.code === 'aborted') {
				throw err
			}
			// Nếu URL hết hạn (403) hoặc lỗi mạng tạm thời, xin lại URL mới và thử lại 1 lần
			const refreshedUrl = await this.refreshSinglePartUrl(args.uploadId, nodeId, minioUploadId, args.partNumber)
			return this.putChunkToMinio(refreshedUrl, args.chunk, args.signal, args.onProgress)
		}
	}

	async completeMultipartUpload(args: {
		uploadId: string
		parts: MultipartUploadPart[]
	}): Promise<FileNode<Record<string, unknown>>> {
		const { nodeId, minioUploadId } = parseCompositeUploadId(args.uploadId, this.client.getLocale())
		const session = this.multipartSessions.get(args.uploadId)

		const res = await this.client.post<NodeResponse>('/api/v1/storage-service/files/multipart/complete', {
			node_id: nodeId,
			upload_id: minioUploadId,
			parts: args.parts.map((p) => ({
				part_number: p.partNumber,
				etag: p.etag
			}))
		})

		if (!res.success || !res.data) {
			throw new FileBrowserAdapterError('conflict', res.message || this.t('storage.completeMultipartFailed'))
		}

		this.multipartSessions.delete(args.uploadId)
		const basePath = session?.path ?? this.idToPath.get(nodeId) ?? `/${res.data.name}`
		const nodePath = joinFileBrowserPath(getFileBrowserDirname(basePath), res.data.name)
		this.pathToId.set(nodePath, String(res.data.id))
		this.idToPath.set(String(res.data.id), nodePath)
		this.pathToKind.set(nodePath, 'file')

		return {
			id: String(res.data.id),
			name: res.data.name,
			path: nodePath,
			kind: 'file',
			size: res.data.size_bytes ?? session?.size,
			mimeType: res.data.mime_type ?? session?.mimeType,
			etag: res.data.etag ?? undefined,
			modifiedAt: res.data.updated_at ?? res.data.created_at ?? new Date().toISOString(),
			metadata: {
				nodeStatus: res.data.node_status ?? 'ACTIVE'
			}
		}
	}

	async abortMultipartUpload(uploadId: string): Promise<void> {
		if (!uploadId) return
		const { nodeId, minioUploadId } = parseCompositeUploadId(uploadId, this.client.getLocale())
		this.multipartSessions.delete(uploadId)
		try {
			await this.client.post('/api/v1/storage-service/files/multipart/abort', {
				node_id: nodeId,
				upload_id: minioUploadId
			})
		} catch {
			// Bỏ qua lỗi dọn dẹp khi hủy
		}
	}

	private async ensurePartUrl(
		compositeUploadId: string,
		nodeId: string,
		minioUploadId: string,
		partNumber: number
	): Promise<string> {
		const session = this.multipartSessions.get(compositeUploadId)
		const cached = session?.partUrls.get(partNumber)
		if (cached && cached.expiresAtMs - Date.now() > 30_000) {
			return cached.url
		}
		return this.refreshSinglePartUrl(compositeUploadId, nodeId, minioUploadId, partNumber)
	}

	private async refreshSinglePartUrl(
		compositeUploadId: string,
		nodeId: string,
		minioUploadId: string,
		partNumber: number
	): Promise<string> {
		const res = await this.client.post<RefreshPartUrlsResponse>(
			'/api/v1/storage-service/files/multipart/part-urls',
			{
				node_id: nodeId,
				upload_id: minioUploadId,
				part_numbers: [partNumber]
			}
		)
		const first = res.data?.parts?.find((p) => p.part_number === partNumber) ?? res.data?.parts?.[0]
		if (!res.success || !first?.url) {
			throw new FileBrowserAdapterError('conflict', res.message || this.t('storage.partUrlFailed', { partNumber }))
		}
		const session = this.multipartSessions.get(compositeUploadId)
		if (session) {
			session.partUrls.set(partNumber, {
				url: first.url,
				expiresAtMs: first.expires_at ? Date.parse(first.expires_at) : Date.now() + 3600_000
			})
		}
		return first.url
	}

	private putChunkToMinio(
		url: string,
		chunk: Blob,
		signal?: AbortSignal,
		onProgress?: (loaded: number) => void
	): Promise<{ etag: string }> {
		return new Promise<{ etag: string }>((resolve, reject) => {
			const xhr = new XMLHttpRequest()
			xhr.open('PUT', url)

			if (signal) {
				if (signal.aborted) {
					reject(new FileBrowserAdapterError('aborted', this.t('storage.uploadAborted')))
					return
				}
				signal.addEventListener('abort', () => xhr.abort(), { once: true })
			}

			xhr.upload.onprogress = (evt) => {
				if (evt.lengthComputable && onProgress) {
					onProgress(evt.loaded)
				}
			}

			xhr.onload = () => {
				if (xhr.status >= 200 && xhr.status < 300) {
					const rawEtag = xhr.getResponseHeader('ETag') ?? xhr.getResponseHeader('etag') ?? ''
					const etag = cleanEtagHeader(rawEtag)
					if (!etag) {
						reject(new FileBrowserAdapterError('access_denied', this.t('storage.missingEtag')))
						return
					}
					resolve({ etag })
				} else {
					reject(new FileBrowserAdapterError('access_denied', `MinIO upload part failed with status ${xhr.status}`))
				}
			}

			xhr.onerror = () => {
				reject(new FileBrowserAdapterError('access_denied', this.t('storage.partNetworkError')))
			}

			xhr.onabort = () => {
				reject(new FileBrowserAdapterError('aborted', this.t('storage.uploadAborted')))
			}

			xhr.send(chunk)
		})
	}

	async upload(path: string, file: File, opts?: FileBrowserUploadOptions): Promise<FileNode<Record<string, unknown>>> {
		let normalized = normalizeFileBrowserPath(path)
		const parentPath = getFileBrowserDirname(normalized)

		await this.ensureRootNodeId()
		const parentId = parentPath === ROOT_PATH ? this.rootNodeId : this.pathToId.get(parentPath)

		// Handle conflict resolution before requesting presigned upload URL
		if (this.pathToId.has(normalized) && opts?.onConflict === 'replace') {
			await this.delete([normalized])
		}

		let fileName = getFileBrowserBasename(normalized) || file.name

		// 1. Calculate file SHA-256 hash
		const hash = await calculateSha256(file)

		// 2. Request Presigned Upload URL (backend tự phân giải tên mới nếu trùng)
		const res = await this.requestUploadUrl(parentId, fileName, file, hash, normalized)
		normalized = res.normalizedPath
		fileName = res.fileName

		const presigned = res.presigned
		const nodeId = String(presigned.node_id)
		this.pathToId.set(normalized, nodeId)
		this.idToPath.set(nodeId, normalized)
		this.pathToKind.set(normalized, 'file')

		// 3. Instant upload check (deduplication)
		if (presigned.instant_uploaded) {
			opts?.onProgress?.(file.size, file.size)
			return {
				id: nodeId,
				name: fileName,
				path: normalized,
				kind: 'file',
				size: file.size,
				mimeType: file.type || 'application/octet-stream',
				modifiedAt: new Date().toISOString(),
				metadata: {
					nodeStatus: 'ACTIVE',
					instantUploaded: true,
					originalName: presigned.original_name ?? file.name,
					renamed: Boolean(presigned.renamed ?? fileName !== file.name)
				}
			}
		}

		// 4. Nếu là file lớn (>= 100 MB), chạy multipart upload
		if (presigned.is_multipart && presigned.upload_id && presigned.part_size) {
			const created = await this.createMultipartUpload(normalized, file.size, {
				file,
				onConflict: opts?.onConflict
			})
			if (created.instantNode) {
				opts?.onProgress?.(file.size, file.size)
				return created.instantNode
			}
			const partSize = created.partSize
			const totalParts = Math.ceil(file.size / partSize)
			const completedMap = new Map<number, MultipartUploadPart>()
			for (const part of created.completedParts ?? []) {
				completedMap.set(part.partNumber, part)
			}
			let completedBytes = Array.from(completedMap.keys()).reduce((sum, partNumber) => {
				const start = (partNumber - 1) * partSize
				const end = Math.min(start + partSize, file.size)
				return sum + Math.max(0, end - start)
			}, 0)
			opts?.onProgress?.(completedBytes, file.size)

			const pendingPartNumbers: number[] = []
			for (let partNumber = 1; partNumber <= totalParts; partNumber += 1) {
				if (!completedMap.has(partNumber)) {
					pendingPartNumbers.push(partNumber)
				}
			}

			const inFlightLoaded = new Map<number, number>()
			const sumInFlight = () => {
				let sum = 0
				for (const loaded of inFlightLoaded.values()) {
					sum += loaded
				}
				return sum
			}

			let nextIndex = 0
			const workerCount = Math.min(MULTIPART_PART_CONCURRENCY, pendingPartNumbers.length)
			const runWorker = async () => {
				while (nextIndex < pendingPartNumbers.length) {
					if (opts?.signal?.aborted) {
						throw new FileBrowserAdapterError('aborted', this.t('storage.uploadAborted'))
					}
					const partNumber = pendingPartNumbers[nextIndex]
					nextIndex += 1
					const start = (partNumber - 1) * partSize
					const end = Math.min(start + partSize, file.size)
					const chunk = file.slice(start, end)
					inFlightLoaded.set(partNumber, 0)
					try {
						const resPart = await this.uploadPart({
							uploadId: created.uploadId,
							partNumber,
							chunk,
							signal: opts?.signal,
							onProgress: (loaded) => {
								inFlightLoaded.set(partNumber, loaded)
								opts?.onProgress?.(completedBytes + sumInFlight(), file.size)
							}
						})
						inFlightLoaded.delete(partNumber)
						completedMap.set(partNumber, { partNumber, etag: resPart.etag })
						completedBytes += end - start
						opts?.onProgress?.(completedBytes + sumInFlight(), file.size)
					} catch (error) {
						inFlightLoaded.delete(partNumber)
						throw error
					}
				}
			}

			if (workerCount > 0) {
				await Promise.all(Array.from({ length: workerCount }, () => runWorker()))
			}

			return this.completeMultipartUpload({
				uploadId: created.uploadId,
				parts: Array.from(completedMap.values()).sort((a, b) => a.partNumber - b.partNumber)
			})
		}

		if (!presigned.url) {
			throw new FileBrowserAdapterError('conflict', this.t('storage.missingUploadUrl'))
		}

		// 5. Direct PUT upload to MinIO with progress (file < 100 MB)
		await new Promise<void>((resolve, reject) => {
			const xhr = new XMLHttpRequest()
			xhr.open('PUT', presigned.url!)
			xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream')

			if (opts?.signal) {
				opts.signal.addEventListener('abort', () => xhr.abort())
			}

			xhr.upload.onprogress = (evt) => {
				if (evt.lengthComputable && opts?.onProgress) {
					opts.onProgress(evt.loaded, evt.total)
				}
			}

			xhr.onload = () => {
				if (xhr.status >= 200 && xhr.status < 300) {
					resolve()
				} else {
					reject(new FileBrowserAdapterError('access_denied', `MinIO upload failed with status ${xhr.status}`))
				}
			}

			xhr.onerror = () => {
				reject(new FileBrowserAdapterError('access_denied', this.t('storage.uploadNetworkError')))
			}

			xhr.onabort = () => {
				reject(new FileBrowserAdapterError('aborted', this.t('storage.uploadAborted')))
			}

			xhr.send(file)
		})

		return {
			id: nodeId,
			name: fileName,
			path: normalized,
			kind: 'file',
			size: file.size,
			mimeType: file.type || 'application/octet-stream',
			modifiedAt: new Date().toISOString(),
			metadata: {
				nodeStatus: 'ACTIVE',
				originalName: presigned.original_name ?? file.name,
				renamed: Boolean(presigned.renamed ?? fileName !== file.name)
			}
		}
	}

	private async requestUploadUrl(
		parentId: string | null | undefined,
		initialFileName: string,
		file: File,
		hash: string,
		initialNormalizedPath: string
	): Promise<{
		presigned: UploadUrlsResponse['presigned_urls'][0]
		fileName: string
		normalizedPath: string
	}> {
		try {
			const res = await this.client.post<UploadUrlsResponse>('/api/v1/storage-service/files/upload-urls', {
				files: [
					{
						parent_id: parentId ? String(parentId) : null,
						name: initialFileName,
						size: file.size,
						mime_type: file.type || 'application/octet-stream',
						hash
					}
				]
			})

			if (!res.success || !res.data?.presigned_urls?.length) {
				throw new FileBrowserAdapterError('conflict', res.message || this.t('storage.requestUploadUrlFailed'))
			}

			const presigned = res.data.presigned_urls[0]
			const resolvedName = presigned.name?.trim() || initialFileName
			const parentDir = getFileBrowserDirname(initialNormalizedPath)
			const resolvedPath = joinFileBrowserPath(parentDir, resolvedName)

			return {
				presigned,
				fileName: resolvedName,
				normalizedPath: resolvedPath
			}
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err)
			throw err instanceof FileBrowserAdapterError ? err : new FileBrowserAdapterError('conflict', msg)
		}
	}

	async stat(path: string): Promise<FileNode<Record<string, unknown>>> {
		const normalized = normalizeFileBrowserPath(path)
		const nodeId = this.pathToId.get(normalized)
		if (!nodeId) {
			throw new FileBrowserAdapterError('not_found', this.t('storage.nodeNotFound', { id: normalized }))
		}

		const res = await this.client.get<NodeResponse>(`/api/v1/storage-service/nodes/${nodeId}`)
		if (!res.success || !res.data) {
			throw new FileBrowserAdapterError('not_found', res.message || this.t('storage.fileInfoNotFound'))
		}

		const node = res.data
		this.pathToKind.set(normalized, node.is_folder ? 'folder' : 'file')
		return {
			id: String(node.id),
			name: node.name,
			path: normalized,
			kind: node.is_folder ? 'folder' : 'file',
			size: node.size_bytes ?? undefined,
			mimeType: node.mime_type ?? undefined,
			modifiedAt: node.updated_at || node.created_at,
			metadata: {
				nodeStatus: node.node_status,
				isStarred: node.is_starred
			}
		}
	}
}

function parseCompositeUploadId(
	compositeUploadId: string,
	locale?: SupportedLocale
): { nodeId: string; minioUploadId: string } {
	const sep = compositeUploadId.indexOf(':')
	if (sep <= 0) {
		const t = i18n.getFixedT(locale ?? getActiveLocale(i18n), 'adapters')
		throw new FileBrowserAdapterError('conflict', t('storage.invalidMultipartId'))
	}
	return {
		nodeId: compositeUploadId.slice(0, sep),
		minioUploadId: compositeUploadId.slice(sep + 1)
	}
}

function cleanEtagHeader(etag: string): string {
	return etag.trim().replace(/^"|"$/g, '')
}
