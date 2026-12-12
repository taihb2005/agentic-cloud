import {
	FileBrowserAdapterError,
	type FileBrowserAdapter,
	type FileBrowserListOptions,
	type FileBrowserListResult,
	type FileBrowserUploadOptions,
	type FileNode
} from '../../core/types'
import {
	getFileBrowserBasename,
	getFileBrowserDirname,
	joinFileBrowserPath,
	normalizeFileBrowserPath,
	replaceFileBrowserPathPrefix,
	ROOT_PATH
} from '../../core/path'
import { ApiClient, apiClient as defaultApiClient } from './api-client'
import { calculateSha256 } from './hash'
import type { DownloadUrlsResponse, NodeResponse, PagedResponse, UploadUrlsResponse } from './types'
import { i18n } from '../../i18n'

export type AgenticCloudStarredAdapterOptions = {
	client?: ApiClient
	baseUrl?: string
	onStorageMutated?: () => void
}

export class AgenticCloudStarredAdapter implements FileBrowserAdapter<Record<string, unknown>> {
	private readonly client: ApiClient
	private readonly onStorageMutated?: () => void
	private readonly pathToId = new Map<string, string>()
	private readonly idToPath = new Map<string, string>()
	private readonly pathToKind = new Map<string, 'file' | 'folder'>()
	private readonly pathToParentId = new Map<string, string | null>()
	private readonly pathToName = new Map<string, string>()
	private readonly pathToStarred = new Map<string, boolean>()

	constructor(options: AgenticCloudStarredAdapterOptions = {}) {
		if (options.client) {
			this.client = options.client
		} else if (options.baseUrl) {
			this.client = new ApiClient(options.baseUrl)
		} else {
			this.client = defaultApiClient
		}
		this.onStorageMutated = options.onStorageMutated
	}

	private get t() {
		return i18n.getFixedT(this.client.getLocale(), 'adapters')
	}

	clearPathCache(): void {
		this.pathToId.clear()
		this.idToPath.clear()
		this.pathToKind.clear()
		this.pathToParentId.clear()
		this.pathToName.clear()
		this.pathToStarred.clear()
	}

	setStarredState(path: string, starred: boolean): void {
		const normalized = normalizeFileBrowserPath(path)
		if (this.pathToId.has(normalized)) {
			this.pathToStarred.set(normalized, starred)
		}
	}

	private registerNode(
		itemPath: string,
		node: NodeResponse,
		starredFallback: boolean
	): FileNode<Record<string, unknown>> {
		const nodeId = String(node.id)
		const kind = node.is_folder ? 'folder' : 'file'
		const parentId = node.parent_id !== null && node.parent_id !== undefined ? String(node.parent_id) : null
		const isStarred = node.is_starred ?? starredFallback

		this.pathToId.set(itemPath, nodeId)
		this.idToPath.set(nodeId, itemPath)
		this.pathToKind.set(itemPath, kind)
		this.pathToParentId.set(itemPath, parentId)
		this.pathToName.set(itemPath, node.name)
		this.pathToStarred.set(itemPath, isStarred)

		return {
			id: nodeId,
			name: node.name,
			path: itemPath,
			kind,
			size: node.size_bytes ?? undefined,
			mimeType: node.mime_type ?? undefined,
			modifiedAt: node.updated_at || node.created_at,
			etag: node.etag ?? undefined,
			metadata: {
				nodeStatus: node.node_status,
				isStarred,
				fileHash: node.file_hash,
				parentId: parentId ?? undefined
			}
		}
	}

	private deleteCacheEntry(itemPath: string): void {
		const id = this.pathToId.get(itemPath)
		this.pathToId.delete(itemPath)
		this.pathToKind.delete(itemPath)
		this.pathToParentId.delete(itemPath)
		this.pathToName.delete(itemPath)
		this.pathToStarred.delete(itemPath)
		if (id && this.idToPath.get(id) === itemPath) {
			this.idToPath.delete(id)
		}
	}

	private evictSubtree(targetPath: string, includeSelf = true): void {
		const prefix = `${targetPath}/`
		for (const cachedPath of Array.from(this.pathToId.keys())) {
			if ((includeSelf && cachedPath === targetPath) || cachedPath.startsWith(prefix)) {
				this.deleteCacheEntry(cachedPath)
			}
		}
	}

	async list(path: string, opts?: FileBrowserListOptions): Promise<FileBrowserListResult<Record<string, unknown>>> {
		const normalized = normalizeFileBrowserPath(path)
		const parsedPage = opts?.cursor ? Number.parseInt(opts.cursor, 10) : 0
		const page = Number.isFinite(parsedPage) && parsedPage >= 0 ? parsedPage : 0

		if (normalized === ROOT_PATH) {
			const response = await this.client.getStarredNodes({
				page,
				size: 200,
				sort: 'updated_at,desc'
			})

			if (!response.success || !response.data) {
				throw new FileBrowserAdapterError('not_found', response.message || this.t('starred.listFailed'))
			}

			if (page === 0) {
				this.clearPathCache()
			}

			const usedPaths = new Set<string>()
			if (page > 0) {
				for (const cachedPath of this.pathToId.keys()) {
					if (getFileBrowserDirname(cachedPath) === ROOT_PATH) {
						usedPaths.add(cachedPath)
					}
				}
			}

			const items: FileNode<Record<string, unknown>>[] = []
			for (const node of response.data.content ?? []) {
				const nodeId = String(node.id)
				const basePath = joinFileBrowserPath(ROOT_PATH, node.name)
				let itemPath = basePath
				if (usedPaths.has(itemPath)) {
					itemPath = joinFileBrowserPath(ROOT_PATH, `${node.name} (#${nodeId})`)
				}
				let dedupIndex = 1
				while (usedPaths.has(itemPath)) {
					itemPath = joinFileBrowserPath(ROOT_PATH, `${node.name} (#${nodeId}-${dedupIndex})`)
					dedupIndex += 1
				}
				usedPaths.add(itemPath)
				items.push(this.registerNode(itemPath, node, true))
			}

			return {
				items,
				cursor: response.data.last === false ? String(page + 1) : undefined
			}
		}

		const parentId = this.pathToId.get(normalized)
		if (!parentId) {
			throw new FileBrowserAdapterError('not_found', this.t('storage.folderNotFound', { path: normalized }))
		}

		const response = await this.client.get<PagedResponse<NodeResponse>>('/api/v1/storage-service/nodes', {
			parent_id: parentId,
			page,
			size: 200,
			sort: 'name,asc'
		})

		if (!response.success || !response.data) {
			throw new FileBrowserAdapterError('not_found', response.message || this.t('storage.listFailed'))
		}

		if (page === 0) {
			this.evictSubtree(normalized, false)
		}

		const items: FileNode<Record<string, unknown>>[] = []
		for (const node of response.data.content ?? []) {
			const childPath = joinFileBrowserPath(normalized, node.name)
			items.push(this.registerNode(childPath, node, false))
		}

		return {
			items,
			cursor: response.data.last === false ? String(page + 1) : undefined
		}
	}

	async createFolder(path: string): Promise<FileNode<Record<string, unknown>>> {
		const normalized = normalizeFileBrowserPath(path)
		const parentPath = getFileBrowserDirname(normalized)
		const folderName = getFileBrowserBasename(normalized)

		if (parentPath === ROOT_PATH) {
			throw new FileBrowserAdapterError('not_supported', this.t('starred.createFolderAtRootNotSupported'))
		}

		const parentId = this.pathToId.get(parentPath)
		if (!parentId) {
			throw new FileBrowserAdapterError('not_found', this.t('share.parentFolderNotFound', { path: parentPath }))
		}

		const res = await this.client.post<NodeResponse>('/api/v1/storage-service/nodes/folders', {
			name: folderName,
			parent_id: String(parentId)
		})

		if (!res.success || !res.data) {
			throw new FileBrowserAdapterError('conflict', res.message || this.t('storage.createFolderFailed'))
		}

		return this.registerNode(normalized, res.data, false)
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

		const node = res.data
		const parentPath = getFileBrowserDirname(normalized)
		let newPath = joinFileBrowserPath(parentPath, node.name)
		if (parentPath === ROOT_PATH) {
			const candidate = joinFileBrowserPath(ROOT_PATH, node.name)
			const hasCollision = Array.from(this.pathToId.keys()).some(
				(existing) => existing !== normalized && existing === candidate
			)
			if (hasCollision) {
				newPath = joinFileBrowserPath(ROOT_PATH, `${node.name} (#${nodeId})`)
			}
		}

		const fallbackStarred = this.pathToStarred.get(normalized) ?? parentPath === ROOT_PATH
		if (normalized !== newPath) {
			const prefix = `${normalized}/`
			const entriesToMigrate = Array.from(this.pathToId.keys()).filter(
				(cachedPath) => cachedPath === normalized || cachedPath.startsWith(prefix)
			)

			const snapshots = entriesToMigrate.map((cachedPath) => ({
				oldPath: cachedPath,
				nextPath: replaceFileBrowserPathPrefix(cachedPath, normalized, newPath),
				id: this.pathToId.get(cachedPath) ?? '',
				kind: this.pathToKind.get(cachedPath) ?? 'file',
				parentId: this.pathToParentId.get(cachedPath) ?? null,
				name: this.pathToName.get(cachedPath) ?? getFileBrowserBasename(cachedPath),
				starred: this.pathToStarred.get(cachedPath) ?? false
			}))

			for (const entry of snapshots) {
				this.deleteCacheEntry(entry.oldPath)
			}

			for (const entry of snapshots) {
				if (!entry.id) continue
				this.pathToId.set(entry.nextPath, entry.id)
				this.idToPath.set(entry.id, entry.nextPath)
				this.pathToKind.set(entry.nextPath, entry.kind)
				this.pathToParentId.set(entry.nextPath, entry.parentId)
				this.pathToName.set(entry.nextPath, entry.name)
				this.pathToStarred.set(entry.nextPath, entry.starred)
			}
		}

		return this.registerNode(newPath, node, fallbackStarred)
	}

	private async deleteInternal(paths: string[], notify: boolean): Promise<void> {
		const normalizedPaths = paths.map((p) => normalizeFileBrowserPath(p))
		const nodeIds: string[] = []
		for (const norm of normalizedPaths) {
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

		for (const norm of normalizedPaths) {
			this.evictSubtree(norm, true)
		}

		if (notify) {
			this.onStorageMutated?.()
		}
	}

	async delete(paths: string[]): Promise<void> {
		await this.deleteInternal(paths, true)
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

		const isSingleFolder = nodeIds.length === 1 && this.pathToKind.get(normalizedPaths[0]) === 'folder'

		const archive = isSingleFolder
			? await this.client.downloadFolderZip(nodeIds[0])
			: await this.client.downloadNodesZip(nodeIds)

		return {
			url: URL.createObjectURL(archive.blob),
			fileName: archive.fileName,
			expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString()
		}
	}

	async signedUrl(path: string): Promise<string> {
		const normalized = normalizeFileBrowserPath(path)
		const nodeId = this.pathToId.get(normalized)
		if (!nodeId) {
			throw new FileBrowserAdapterError('not_found', this.t('storage.fileIdNotFound', { path: normalized }))
		}

		const res = await this.client.post<DownloadUrlsResponse>(
			'/api/v1/storage-service/files/download-urls',
			{
				files: [{ node_id: nodeId }]
			},
			{
				'Content-Disposition': 'attachment',
				'X-Download': 'true'
			}
		)

		if (!res.success || !res.data?.download_urls?.length) {
			throw new FileBrowserAdapterError('access_denied', res.message || this.t('storage.downloadUrlFailed'))
		}

		return res.data.download_urls[0].url
	}

	async upload(path: string, file: File, opts?: FileBrowserUploadOptions): Promise<FileNode<Record<string, unknown>>> {
		let normalized = normalizeFileBrowserPath(path)
		const parentPath = getFileBrowserDirname(normalized)

		if (parentPath === ROOT_PATH) {
			if (opts?.onConflict !== 'replace' || !this.pathToId.has(normalized)) {
				throw new FileBrowserAdapterError('not_supported', this.t('starred.uploadAtRootNotSupported'))
			}

			const realParentId = this.pathToParentId.get(normalized) ?? null
			const realName = this.pathToName.get(normalized) || file.name
			const wasStarred = this.pathToStarred.get(normalized) ?? true

			await this.deleteInternal([normalized], false)

			const hash = await calculateSha256(file)
			const res = await this.requestUploadUrl(realParentId, realName, file, hash, 'replace', normalized)
			const presigned = res.presigned
			const nodeId = String(presigned.node_id)

			if (presigned.instant_uploaded) {
				opts?.onProgress?.(file.size, file.size)
			} else if (presigned.url) {
				await this.putToMinio(presigned.url, file, opts)
			} else {
				throw new FileBrowserAdapterError('conflict', this.t('storage.missingUploadUrl'))
			}

			if (wasStarred) {
				await this.client.toggleStar(nodeId, true)
			}

			this.pathToId.set(normalized, nodeId)
			this.idToPath.set(nodeId, normalized)
			this.pathToKind.set(normalized, 'file')
			this.pathToParentId.set(normalized, realParentId)
			this.pathToName.set(normalized, realName)
			this.pathToStarred.set(normalized, wasStarred)
			this.onStorageMutated?.()

			return {
				id: nodeId,
				name: realName,
				path: normalized,
				kind: 'file',
				size: file.size,
				mimeType: file.type || 'application/octet-stream',
				modifiedAt: new Date().toISOString(),
				metadata: {
					nodeStatus: 'ACTIVE',
					isStarred: wasStarred,
					parentId: realParentId ?? undefined,
					...(presigned.instant_uploaded ? { instantUploaded: true } : {})
				}
			}
		}

		const parentId = this.pathToId.get(parentPath)
		if (!parentId) {
			throw new FileBrowserAdapterError('not_found', this.t('storage.folderNotFound', { path: parentPath }))
		}

		if (this.pathToId.has(normalized)) {
			if (opts?.onConflict === 'replace') {
				await this.deleteInternal([normalized], false)
			} else if (opts?.onConflict === 'keep-both') {
				normalized = this.nextAvailableUploadPath(normalized)
			}
		}

		let fileName = getFileBrowserBasename(normalized) || file.name
		const hash = await calculateSha256(file)

		const res = await this.requestUploadUrl(parentId, fileName, file, hash, opts?.onConflict, normalized)
		normalized = res.normalizedPath
		fileName = res.fileName

		const presigned = res.presigned
		const nodeId = String(presigned.node_id)

		if (presigned.instant_uploaded) {
			opts?.onProgress?.(file.size, file.size)
		} else if (presigned.url) {
			await this.putToMinio(presigned.url, file, opts)
		} else {
			throw new FileBrowserAdapterError('conflict', this.t('storage.missingUploadUrl'))
		}

		this.pathToId.set(normalized, nodeId)
		this.idToPath.set(nodeId, normalized)
		this.pathToKind.set(normalized, 'file')
		this.pathToParentId.set(normalized, parentId)
		this.pathToName.set(normalized, fileName)
		this.pathToStarred.set(normalized, false)
		this.onStorageMutated?.()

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
				isStarred: false,
				parentId,
				...(presigned.instant_uploaded ? { instantUploaded: true } : {})
			}
		}
	}

	private async putToMinio(url: string, file: File, opts?: FileBrowserUploadOptions): Promise<void> {
		await new Promise<void>((resolve, reject) => {
			const xhr = new XMLHttpRequest()
			xhr.open('PUT', url)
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
	}

	private nextAvailableUploadPath(path: string, startIndex = 1): string {
		const dir = getFileBrowserDirname(path)
		const basename = getFileBrowserBasename(path)
		const dotIndex = basename.lastIndexOf('.')
		const hasExtension = dotIndex > 0
		const rawStem = hasExtension ? basename.slice(0, dotIndex) : basename
		const stem = rawStem.replace(/\s+\(\d+\)$/, '')
		const extension = hasExtension ? basename.slice(dotIndex) : ''

		for (let index = startIndex; index < Number.MAX_SAFE_INTEGER; index += 1) {
			const candidate = joinFileBrowserPath(dir, `${stem} (${index})${extension}`)
			if (!this.pathToId.has(candidate)) {
				return candidate
			}
		}

		throw new FileBrowserAdapterError('conflict', this.t('starred.allocateUniqueNameFailed', { path }))
	}

	private async requestUploadUrl(
		parentId: string | null | undefined,
		initialFileName: string,
		file: File,
		hash: string,
		onConflict: FileBrowserUploadOptions['onConflict'],
		initialNormalizedPath: string
	): Promise<{
		presigned: UploadUrlsResponse['presigned_urls'][0]
		fileName: string
		normalizedPath: string
	}> {
		let currentPath = initialNormalizedPath
		let currentName = initialFileName
		const maxAttempts = onConflict === 'keep-both' ? 20 : 1

		for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
			try {
				const res = await this.client.post<UploadUrlsResponse>('/api/v1/storage-service/files/upload-urls', {
					files: [
						{
							parent_id: parentId ? String(parentId) : null,
							name: currentName,
							size: file.size,
							mime_type: file.type || 'application/octet-stream',
							hash
						}
					]
				})

				if (!res.success || !res.data?.presigned_urls?.length) {
					throw new FileBrowserAdapterError('conflict', res.message || this.t('storage.requestUploadUrlFailed'))
				}

				return {
					presigned: res.data.presigned_urls[0],
					fileName: currentName,
					normalizedPath: currentPath
				}
			} catch (err) {
				const msg = err instanceof Error ? err.message : String(err)
				const isNameCollision =
					msg.includes('đã tồn tại') || msg.includes('trùng lặp') || msg.toLowerCase().includes('already exists')
				if (onConflict === 'keep-both' && isNameCollision && attempt < maxAttempts) {
					currentPath = this.nextAvailableUploadPath(initialNormalizedPath, attempt)
					currentName = getFileBrowserBasename(currentPath)
					continue
				}
				throw err instanceof FileBrowserAdapterError ? err : new FileBrowserAdapterError('conflict', msg)
			}
		}

		throw new FileBrowserAdapterError('conflict', this.t('starred.uploadConflict'))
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

		return this.registerNode(normalized, res.data, this.pathToStarred.get(normalized) ?? false)
	}
}
