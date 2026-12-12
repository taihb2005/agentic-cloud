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
import type { NodeResponse, PublicShareInfoResponse } from './types'
import { i18n } from '../../i18n'

export type PublicShareItemMetadata = {
	nodeId: string
	parentId?: string
	canEdit: boolean
}

export type AgenticCloudPublicShareAdapterOptions = {
	client?: ApiClient
	shareToken: string
	rootInfo: PublicShareInfoResponse
	canEdit: boolean
	onStorageMutated?: () => void
}

/**
 * Adapter FileBrowser cho trang liên kết chia sẻ (công khai hoặc riêng tư).
 * Giao tiếp qua các endpoint /shares/{shareToken}/...
 */
export class AgenticCloudPublicShareAdapter implements FileBrowserAdapter<PublicShareItemMetadata> {
	private readonly client: ApiClient
	private readonly shareToken: string
	private readonly rootInfo: PublicShareInfoResponse
	private readonly canEdit: boolean
	private readonly onStorageMutated?: () => void
	private readonly pathToId = new Map<string, string>()
	private readonly pathToKind = new Map<string, 'file' | 'folder'>()
	private readonly pathToParentId = new Map<string, string | undefined>()

	constructor(options: AgenticCloudPublicShareAdapterOptions) {
		this.client = options.client ?? defaultApiClient
		this.shareToken = options.shareToken
		this.rootInfo = options.rootInfo
		this.canEdit = options.canEdit
		this.onStorageMutated = options.onStorageMutated
		this.pathToId.set(ROOT_PATH, String(options.rootInfo.node_id))
		this.pathToKind.set(ROOT_PATH, options.rootInfo.is_folder ? 'folder' : 'file')
	}

	private get t() {
		return i18n.getFixedT(this.client.getLocale(), 'adapters')
	}

	private evictSubtree(targetPath: string): void {
		const prefix = targetPath === ROOT_PATH ? '/' : `${targetPath}/`
		for (const cachedPath of Array.from(this.pathToId.keys())) {
			if (cachedPath === ROOT_PATH) continue
			if (targetPath === ROOT_PATH || cachedPath.startsWith(prefix)) {
				this.pathToId.delete(cachedPath)
				this.pathToKind.delete(cachedPath)
				this.pathToParentId.delete(cachedPath)
			}
		}
	}

	private registerNode(itemPath: string, node: NodeResponse): FileNode<PublicShareItemMetadata> {
		const nodeId = String(node.id)
		const kind = node.is_folder ? 'folder' : 'file'
		const parentId = node.parent_id !== null && node.parent_id !== undefined ? String(node.parent_id) : undefined
		this.pathToId.set(itemPath, nodeId)
		this.pathToKind.set(itemPath, kind)
		this.pathToParentId.set(itemPath, parentId)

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
				parentId,
				canEdit: this.canEdit
			}
		}
	}

	async list(path: string, opts?: FileBrowserListOptions): Promise<FileBrowserListResult<PublicShareItemMetadata>> {
		const normalized = normalizeFileBrowserPath(path)
		const parentId = normalized === ROOT_PATH ? undefined : this.pathToId.get(normalized)

		if (normalized !== ROOT_PATH && !parentId) {
			throw new FileBrowserAdapterError('not_found', this.t('storage.folderNotFound', { path: normalized }))
		}

		const res = await this.client.getPublicShareNodes(this.shareToken, parentId)
		if (!res.success || !res.data) {
			throw new FileBrowserAdapterError('not_found', res.message || this.t('storage.listFailed'))
		}

		if (!opts?.cursor) {
			this.evictSubtree(normalized)
		}

		const items = (res.data.content ?? []).map((node) => {
			const childPath = joinFileBrowserPath(normalized, node.name)
			return this.registerNode(childPath, node)
		})

		return {
			items,
			cursor: undefined
		}
	}

	async signedUrl(path: string): Promise<string> {
		const normalized = normalizeFileBrowserPath(path)
		const nodeId = this.pathToId.get(normalized) ?? (normalized === `/${this.rootInfo.node_name}` ? String(this.rootInfo.node_id) : undefined)
		if (!nodeId) {
			throw new FileBrowserAdapterError('not_found', this.t('share.fileNotFound', { path: normalized }))
		}

		const res = await this.client.getPublicDownloadUrl(this.shareToken, nodeId)
		const downloadUrl = res.data?.download_url ?? res.data?.url
		if (!res.success || !downloadUrl) {
			throw new FileBrowserAdapterError('access_denied', res.message || this.t('storage.downloadUrlFailed'))
		}

		return downloadUrl
	}

	async bulkDownloadUrl(paths: string[]): Promise<{ url: string; expiresAt: string; fileName?: string }> {
		if (!paths || paths.length === 0) {
			throw new FileBrowserAdapterError('invalid_path', this.t('share.noItemsSelectedForDownload'))
		}

		const normalizedPaths = paths.map((p) => normalizeFileBrowserPath(p))
		const nodeIds = normalizedPaths.map((p) => {
			const id = this.pathToId.get(p)
			if (!id) {
				throw new FileBrowserAdapterError('not_found', this.t('share.itemNotFound', { path: p }))
			}
			return id
		})

		const isSingleFolder = normalizedPaths.length === 1 && this.pathToKind.get(normalizedPaths[0]) === 'folder'
		const archive = isSingleFolder
			? await this.client.downloadPublicFolderZip(this.shareToken, nodeIds[0])
			: await this.client.downloadPublicNodesZip(this.shareToken, nodeIds, this.rootInfo.node_name)

		return {
			url: URL.createObjectURL(archive.blob),
			fileName: archive.fileName,
			expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString()
		}
	}

	async createFolder(path: string): Promise<FileNode<PublicShareItemMetadata>> {
		if (!this.canEdit) {
			throw new FileBrowserAdapterError('access_denied', this.t('share.readOnlyShareLink'))
		}

		const normalized = normalizeFileBrowserPath(path)
		const parentPath = getFileBrowserDirname(normalized)
		const folderName = getFileBrowserBasename(normalized)
		const parentId = parentPath === ROOT_PATH ? String(this.rootInfo.node_id) : this.pathToId.get(parentPath)

		if (!parentId) {
			throw new FileBrowserAdapterError('not_found', this.t('share.parentFolderNotFound', { path: parentPath }))
		}

		const res = await this.client.createSharedFolder(this.shareToken, folderName, parentId)
		if (!res.success || !res.data) {
			throw new FileBrowserAdapterError('conflict', res.message || this.t('storage.createFolderFailed'))
		}

		this.onStorageMutated?.()
		const actualPath = joinFileBrowserPath(parentPath, res.data.name)
		return this.registerNode(actualPath, res.data)
	}

	async upload(
		path: string,
		file: File,
		opts?: FileBrowserUploadOptions
	): Promise<FileNode<PublicShareItemMetadata>> {
		if (!this.canEdit) {
			throw new FileBrowserAdapterError('access_denied', this.t('share.readOnlyShareLink'))
		}

		let normalized = normalizeFileBrowserPath(path)
		const parentPath = getFileBrowserDirname(normalized)
		const parentId =
			parentPath === ROOT_PATH
				? String(this.rootInfo.node_id)
				: (this.pathToId.get(parentPath) ?? this.pathToParentId.get(normalized))

		if (!parentId) {
			throw new FileBrowserAdapterError('not_found', this.t('storage.destinationNotFound', { path: parentPath }))
		}

		const hash = await calculateSha256(file)
		const initialFileName = getFileBrowserBasename(normalized)
		const res = await this.client.getSharedUploadUrls(this.shareToken, [
			{
				name: initialFileName,
				size: file.size,
				hash,
				mime_type: file.type || 'application/octet-stream',
				parent_id: parentId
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

		const nodeId = String(presigned.node_id ?? this.rootInfo.node_id)
		this.pathToId.set(normalized, nodeId)
		this.pathToKind.set(normalized, 'file')
		this.pathToParentId.set(normalized, parentId)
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
				parentId,
				canEdit: this.canEdit
			}
		}
	}

	async delete(): Promise<void> {
		throw new FileBrowserAdapterError('not_supported', this.t('share.deleteNotSupported'))
	}
}
