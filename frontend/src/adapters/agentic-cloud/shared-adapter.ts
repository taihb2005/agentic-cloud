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
	ROOT_PATH
} from '../../core/path'
import { type ApiClient, apiClient as defaultApiClient } from './api-client'
import { calculateSha256 } from './hash'
import { putToPresignedUrl } from './share-adapter-utils'
import type { DownloadUrlsResponse, NodeResponse, SharedWithMeNodeResponse } from './types'
import { i18n } from '../../i18n'

export type SharedPermission = 'VIEW' | 'EDIT'

export type SharedItemMetadata = {
	nodeId: string
	permission: SharedPermission
	shareToken?: string | null
	sharedUrl?: string | null
	ownerUsername?: string | null
	sharedAt?: string | null
	parentId?: string
}

type CachedSharedEntry = {
	nodeId: string
	kind: 'file' | 'folder'
	name: string
	parentId: string | null
	permission: SharedPermission
	shareToken: string | null
	sharedUrl: string | null
	ownerUsername: string | null
	sharedAt: string | null
}

export type AgenticCloudSharedAdapterOptions = {
	client?: ApiClient
	onStorageMutated?: () => void
}

/**
 * Adapter FileBrowser cho màn hình "Được chia sẻ với tôi".
 * Hỗ trợ liệt kê root từ /nodes/shared-with-me, duyệt thư mục con qua shareToken
 * và các thao tác tải xuống, tạo thư mục, tải lên, sửa tệp theo quyền VIEW/EDIT.
 */
export class AgenticCloudSharedAdapter implements FileBrowserAdapter<SharedItemMetadata> {
	private readonly client: ApiClient
	private readonly onStorageMutated?: () => void
	private readonly entries = new Map<string, CachedSharedEntry>()

	constructor(options: AgenticCloudSharedAdapterOptions = {}) {
		this.client = options.client ?? defaultApiClient
		this.onStorageMutated = options.onStorageMutated
	}

	private get t() {
		return i18n.getFixedT(this.client.getLocale(), 'adapters')
	}

	clearPathCache(): void {
		this.entries.clear()
	}

	getDirectoryPermission(path: string): SharedPermission {
		const normalized = normalizeFileBrowserPath(path)
		if (normalized === ROOT_PATH) return 'VIEW'
		return this.entries.get(normalized)?.permission ?? 'VIEW'
	}

	getEntry(path: string): CachedSharedEntry | undefined {
		return this.entries.get(normalizeFileBrowserPath(path))
	}

	private evictSubtree(targetPath: string, includeSelf = false): void {
		const prefix = targetPath === ROOT_PATH ? '/' : `${targetPath}/`
		for (const cachedPath of Array.from(this.entries.keys())) {
			if ((includeSelf && cachedPath === targetPath) || (targetPath === ROOT_PATH ? cachedPath !== ROOT_PATH : cachedPath.startsWith(prefix))) {
				this.entries.delete(cachedPath)
			}
		}
	}

	private registerSharedRootItem(
		itemPath: string,
		item: SharedWithMeNodeResponse
	): FileNode<SharedItemMetadata> {
		const nodeId = String(item.node_id)
		const kind = item.is_folder ? 'folder' : 'file'
		const permission: SharedPermission = item.permission === 'EDIT' ? 'EDIT' : 'VIEW'
		const entry: CachedSharedEntry = {
			nodeId,
			kind,
			name: item.name,
			parentId: null,
			permission,
			shareToken: item.share_token ?? null,
			sharedUrl: item.shared_url ?? null,
			ownerUsername: item.owner?.username ?? null,
			sharedAt: item.shared_at ?? null
		}
		this.entries.set(itemPath, entry)

		return {
			id: nodeId,
			name: item.name,
			path: itemPath,
			kind,
			size: item.size_bytes ?? undefined,
			mimeType: item.mime_type ?? undefined,
			modifiedAt: item.shared_at ?? undefined,
			metadata: {
				nodeId,
				permission,
				shareToken: entry.shareToken,
				sharedUrl: entry.sharedUrl,
				ownerUsername: entry.ownerUsername,
				sharedAt: entry.sharedAt
			}
		}
	}

	private registerChildNode(
		itemPath: string,
		node: NodeResponse,
		inherited: CachedSharedEntry
	): FileNode<SharedItemMetadata> {
		const nodeId = String(node.id)
		const kind = node.is_folder ? 'folder' : 'file'
		const parentId = node.parent_id !== null && node.parent_id !== undefined ? String(node.parent_id) : inherited.nodeId
		const entry: CachedSharedEntry = {
			nodeId,
			kind,
			name: node.name,
			parentId,
			permission: inherited.permission,
			shareToken: inherited.shareToken,
			sharedUrl: inherited.sharedUrl,
			ownerUsername: inherited.ownerUsername,
			sharedAt: inherited.sharedAt
		}
		this.entries.set(itemPath, entry)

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
				nodeId,
				permission: entry.permission,
				shareToken: entry.shareToken,
				sharedUrl: entry.sharedUrl,
				ownerUsername: entry.ownerUsername,
				sharedAt: entry.sharedAt,
				parentId
			}
		}
	}

	async list(path: string, opts?: FileBrowserListOptions): Promise<FileBrowserListResult<SharedItemMetadata>> {
		const normalized = normalizeFileBrowserPath(path)
		const page = opts?.cursor ? Number.parseInt(opts.cursor, 10) : 0

		if (normalized === ROOT_PATH) {
			const res = await this.client.getSharedWithMe({ page, size: 200 })
			if (!res.success || !res.data) {
				throw new FileBrowserAdapterError('not_found', res.message || this.t('share.sharedListFailed'))
			}

			if (page === 0) {
				this.entries.clear()
			}

			const usedPaths = new Set<string>(page > 0 ? Array.from(this.entries.keys()) : [])
			const items: FileNode<SharedItemMetadata>[] = []

			for (const sharedItem of res.data.content ?? []) {
				let itemPath = joinFileBrowserPath(ROOT_PATH, sharedItem.name)
				let dedupIndex = 2
				while (usedPaths.has(itemPath)) {
					itemPath = joinFileBrowserPath(
						ROOT_PATH,
						dedupIndex === 2 ? `${sharedItem.name} (#${sharedItem.node_id})` : `${sharedItem.name} (${dedupIndex})`
					)
					dedupIndex += 1
				}
				usedPaths.add(itemPath)
				items.push(this.registerSharedRootItem(itemPath, sharedItem))
			}

			return {
				items,
				cursor: res.data.last === false ? String(page + 1) : undefined
			}
		}

		const parentEntry = this.entries.get(normalized)
		if (!parentEntry) {
			throw new FileBrowserAdapterError('not_found', this.t('storage.folderNotFound', { path: normalized }))
		}
		if (!parentEntry.shareToken) {
			throw new FileBrowserAdapterError('not_supported', this.t('share.sharedFolderNoSubtreeLink'))
		}

		const res = await this.client.getPublicShareNodes(parentEntry.shareToken, parentEntry.nodeId)
		if (!res.success || !res.data) {
			throw new FileBrowserAdapterError('not_found', res.message || this.t('share.folderContentsFailed'))
		}

		if (page === 0) {
			this.evictSubtree(normalized, false)
		}

		const items = (res.data.content ?? []).map((node) => {
			const childPath = joinFileBrowserPath(normalized, node.name)
			return this.registerChildNode(childPath, node, parentEntry)
		})

		return {
			items,
			cursor: undefined
		}
	}

	async signedUrl(path: string): Promise<string> {
		const normalized = normalizeFileBrowserPath(path)
		const entry = this.entries.get(normalized)
		if (!entry) {
			throw new FileBrowserAdapterError('not_found', this.t('share.fileNotFound', { path: normalized }))
		}

		if (entry.shareToken) {
			const res = await this.client.getPublicDownloadUrl(entry.shareToken, entry.nodeId)
			const downloadUrl = res.data?.download_url ?? res.data?.url
			if (!res.success || !downloadUrl) {
				throw new FileBrowserAdapterError('access_denied', res.message || this.t('storage.downloadUrlFailed'))
			}
			return downloadUrl
		}

		const res = await this.client.post<DownloadUrlsResponse>(
			'/api/v1/storage-service/files/download-urls',
			{ files: [{ node_id: entry.nodeId }] },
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

	async bulkDownloadUrl(paths: string[]): Promise<{ url: string; expiresAt: string; fileName?: string }> {
		if (!paths || paths.length === 0) {
			throw new FileBrowserAdapterError('invalid_path', this.t('share.noItemsSelectedForDownload'))
		}

		const normalizedPaths = paths.map((p) => normalizeFileBrowserPath(p))
		const selectedEntries = normalizedPaths.map((p) => {
			const entry = this.entries.get(p)
			if (!entry) {
				throw new FileBrowserAdapterError('not_found', this.t('share.itemNotFound', { path: p }))
			}
			return entry
		})

		const shareTokens = new Set(selectedEntries.map((e) => e.shareToken).filter(Boolean))
		const singleToken = shareTokens.size === 1 && selectedEntries.every((e) => e.shareToken)
			? selectedEntries[0].shareToken
			: null

		const isSingleFolder = selectedEntries.length === 1 && selectedEntries[0].kind === 'folder'
		const nodeIds = selectedEntries.map((e) => e.nodeId)

		const archive = singleToken
			? isSingleFolder
				? await this.client.downloadPublicFolderZip(singleToken, nodeIds[0])
				: await this.client.downloadPublicNodesZip(singleToken, nodeIds)
			: isSingleFolder
				? await this.client.downloadFolderZip(nodeIds[0])
				: await this.client.downloadNodesZip(nodeIds)

		return {
			url: URL.createObjectURL(archive.blob),
			fileName: archive.fileName,
			expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString()
		}
	}

	async createFolder(path: string): Promise<FileNode<SharedItemMetadata>> {
		const normalized = normalizeFileBrowserPath(path)
		const parentPath = getFileBrowserDirname(normalized)
		const folderName = getFileBrowserBasename(normalized)

		if (parentPath === ROOT_PATH) {
			throw new FileBrowserAdapterError('not_supported', this.t('share.createFolderAtRootNotSupported'))
		}

		const parentEntry = this.entries.get(parentPath)
		if (!parentEntry) {
			throw new FileBrowserAdapterError('not_found', this.t('share.parentFolderNotFound', { path: parentPath }))
		}
		if (parentEntry.permission !== 'EDIT' || !parentEntry.shareToken) {
			throw new FileBrowserAdapterError('access_denied', this.t('share.readOnlyFolder'))
		}

		const res = await this.client.createSharedFolder(parentEntry.shareToken, folderName, parentEntry.nodeId)
		if (!res.success || !res.data) {
			throw new FileBrowserAdapterError('conflict', res.message || this.t('storage.createFolderFailed'))
		}

		this.onStorageMutated?.()
		const actualPath = joinFileBrowserPath(parentPath, res.data.name)
		return this.registerChildNode(actualPath, res.data, parentEntry)
	}

	async upload(
		path: string,
		file: File,
		opts?: FileBrowserUploadOptions
	): Promise<FileNode<SharedItemMetadata>> {
		let normalized = normalizeFileBrowserPath(path)
		const parentPath = getFileBrowserDirname(normalized)

		if (parentPath === ROOT_PATH) {
			const existingEntry = this.entries.get(normalized)
			if (opts?.onConflict !== 'replace' || !existingEntry) {
				throw new FileBrowserAdapterError('not_supported', this.t('share.uploadAtRootNotSupported'))
			}
			if (existingEntry.permission !== 'EDIT' || !existingEntry.shareToken) {
				throw new FileBrowserAdapterError('access_denied', this.t('share.readOnlyFile'))
			}

			const hash = await calculateSha256(file)
			const res = await this.client.getSharedUploadUrls(existingEntry.shareToken, [
				{
					name: existingEntry.name,
					size: file.size,
					hash,
					mime_type: file.type || 'application/octet-stream',
					parent_id: existingEntry.parentId ?? undefined
				}
			])
			if (!res.success || !res.data?.presigned_urls?.length) {
				throw new FileBrowserAdapterError('conflict', res.message || this.t('share.createUploadUrlFailed'))
			}

			const presigned = res.data.presigned_urls[0]
			if (presigned.instant_uploaded) {
				opts?.onProgress?.(file.size, file.size)
			} else if (presigned.url) {
				await putToPresignedUrl(presigned.url, file, opts, this.client.getLocale())
			} else {
				throw new FileBrowserAdapterError('conflict', this.t('storage.missingUploadUrl'))
			}

			this.onStorageMutated?.()
			return {
				id: String(presigned.node_id ?? existingEntry.nodeId),
				name: existingEntry.name,
				path: normalized,
				kind: 'file',
				size: file.size,
				mimeType: file.type || 'application/octet-stream',
				modifiedAt: new Date().toISOString(),
				metadata: {
					nodeId: String(presigned.node_id ?? existingEntry.nodeId),
					permission: existingEntry.permission,
					shareToken: existingEntry.shareToken,
					sharedUrl: existingEntry.sharedUrl,
					ownerUsername: existingEntry.ownerUsername,
					sharedAt: existingEntry.sharedAt
				}
			}
		}

		const parentEntry = this.entries.get(parentPath)
		if (!parentEntry) {
			throw new FileBrowserAdapterError('not_found', this.t('storage.destinationNotFound', { path: parentPath }))
		}
		if (parentEntry.permission !== 'EDIT' || !parentEntry.shareToken) {
			throw new FileBrowserAdapterError('access_denied', this.t('share.readOnlyFolder'))
		}

		const hash = await calculateSha256(file)
		const initialFileName = getFileBrowserBasename(normalized)
		const res = await this.client.getSharedUploadUrls(parentEntry.shareToken, [
			{
				name: initialFileName,
				size: file.size,
				hash,
				mime_type: file.type || 'application/octet-stream',
				parent_id: parentEntry.nodeId
			}
		])
		if (!res.success || !res.data?.presigned_urls?.length) {
			throw new FileBrowserAdapterError('conflict', res.message || this.t('share.createUploadUrlFailed'))
		}
		const presigned = res.data.presigned_urls[0]
		const fileName = presigned.name?.trim() || initialFileName
		normalized = joinFileBrowserPath(parentPath, fileName)

		if (presigned.instant_uploaded) {
			opts?.onProgress?.(file.size, file.size)
		} else if (presigned.url) {
			await putToPresignedUrl(presigned.url, file, opts, this.client.getLocale())
		} else {
			throw new FileBrowserAdapterError('conflict', this.t('storage.missingUploadUrl'))
		}

		const nodeId = String(presigned.node_id)
		const entry: CachedSharedEntry = {
			nodeId,
			kind: 'file',
			name: fileName,
			parentId: parentEntry.nodeId,
			permission: parentEntry.permission,
			shareToken: parentEntry.shareToken,
			sharedUrl: parentEntry.sharedUrl,
			ownerUsername: parentEntry.ownerUsername,
			sharedAt: parentEntry.sharedAt
		}
		this.entries.set(normalized, entry)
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
				nodeId,
				permission: entry.permission,
				shareToken: entry.shareToken,
				sharedUrl: entry.sharedUrl,
				ownerUsername: entry.ownerUsername,
				sharedAt: entry.sharedAt,
				parentId: parentEntry.nodeId
			}
		}
	}

	async delete(): Promise<void> {
		throw new FileBrowserAdapterError('not_supported', this.t('share.deleteSharedNotSupported'))
	}
}
