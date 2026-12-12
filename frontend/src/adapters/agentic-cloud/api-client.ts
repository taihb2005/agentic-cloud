import type {
	AgentChatRequest,
	AgentChatResponse,
	ApiResponse,
	AuthResponseData,
	BatchOperationResponse,
	CancelAgentChatRequest,
	CancelAgentChatResponse,
	ConfirmActionRequest,
	ConfirmActionResponse,
	ConfigureShareRequest,
	ConversationDetailDto,
	ConversationSummaryDto,
	DownloadedArchive,
	MoveResultItem,
	NodeResponse,
	NodeShareDetailResponse,
	PagedResponse,
	PresignedDownloadResponse,
	PublicShareInfoResponse,
	RestoreResultItem,
	SharedWithMeNodeResponse,
	SpringPageResponse,
	TurnUndoResponse,
	UndoActionResponse,
	UploadUrlsResponse,
	UserQuotaResponse,
	UserResponse,
	UserSearchResponse
} from './types'

import { i18n } from '../../i18n'
import {
	detectRegionLocale,
	getClientTimeZone,
	getStoredLocaleOverride,
	setStoredLocaleOverride,
	type SupportedLocale
} from '../../i18n/locale-detection'

export { detectRegionLocale, getClientTimeZone, type SupportedLocale }

export class ApiRequestError extends Error {
	readonly status: number
	readonly code?: number

	constructor(message: string, status: number, code?: number) {
		super(message)
		this.name = 'ApiRequestError'
		this.status = status
		this.code = code
	}
}

/**
 * Trích xuất tên tệp từ header Content-Disposition (ưu tiên RFC 5987 filename*=UTF-8''...).
 */
export function parseContentDispositionFilename(header: string | null, fallbackName: string): string {
	if (!header) {
		return fallbackName
	}

	const utf8Match = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/i.exec(header)
	if (utf8Match?.[1]) {
		const raw = utf8Match[1].trim().replace(/^["']|["']$/g, '')
		try {
			const decoded = decodeURIComponent(raw)
				.replace(/[/\\]+/g, '_')
				.trim()
			if (decoded) {
				return decoded
			}
		} catch {
			// Fall back to standard filename attribute below
		}
	}

	const quotedMatch = /filename\s*=\s*"((?:\\"|[^"])*)"/i.exec(header)
	if (quotedMatch?.[1]) {
		const unescaped = quotedMatch[1]
			.replace(/\\"/g, '"')
			.replace(/[/\\]+/g, '_')
			.trim()
		if (unescaped) {
			return unescaped
		}
	}

	const plainMatch = /filename\s*=\s*([^;]+)/i.exec(header)
	if (plainMatch?.[1]) {
		const plain = plainMatch[1]
			.trim()
			.replace(/^["']|["']$/g, '')
			.replace(/[/\\]+/g, '_')
			.trim()
		if (plain) {
			return plain
		}
	}

	return fallbackName
}

/**
 * Kích hoạt trình duyệt lưu đối tượng Blob xuống máy với tên tệp chỉ định.
 */
export function triggerBlobDownload(blob: Blob, fileName: string): void {
	if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
		return
	}
	const objectUrl = URL.createObjectURL(blob)
	const anchor = document.createElement('a')
	anchor.href = objectUrl
	anchor.download = fileName
	anchor.rel = 'noopener noreferrer'
	anchor.style.display = 'none'
	document.body.appendChild(anchor)
	anchor.click()
	anchor.remove()
	setTimeout(() => {
		if (typeof URL.revokeObjectURL === 'function') {
			URL.revokeObjectURL(objectUrl)
		}
	}, 1000)
}

function parseOptionalHeaderInt(value: string | null): number | undefined {
	if (!value) return undefined
	const parsed = Number.parseInt(value, 10)
	return Number.isFinite(parsed) ? parsed : undefined
}

/**
 * Lấy URL của API Gateway từ biến môi trường .env (Vite / Node) hoặc fallback về http://localhost:8089.
 */
export function getEnvGatewayUrl(): string {
	// Vite client environment (import.meta.env)
	if (typeof import.meta !== 'undefined' && import.meta.env) {
		const envUrl =
			import.meta.env.VITE_API_GATEWAY_URL || import.meta.env.VITE_API_URL || import.meta.env.VITE_BACKEND_URL
		if (envUrl && typeof envUrl === 'string' && envUrl.trim()) {
			return envUrl.trim()
		}
	}

	// Node.js / process environment fallback
	if (typeof process !== 'undefined' && process.env) {
		const envUrl = process.env.VITE_API_GATEWAY_URL || process.env.VITE_API_URL || process.env.VITE_BACKEND_URL
		if (envUrl && typeof envUrl === 'string' && envUrl.trim()) {
			return envUrl.trim()
		}
	}

	return 'http://localhost:8089'
}

export class ApiClient {
	private baseUrl: string
	private isRefreshing = false
	private refreshSubscribers: Array<{ resolve: (token: string) => void; reject: (err: unknown) => void }> = []

	constructor(baseUrl?: string) {
		this.baseUrl = (baseUrl || getEnvGatewayUrl()).replace(/\/$/, '')
	}

	setBaseUrl(url: string) {
		this.baseUrl = url.replace(/\/$/, '')
	}

	getBaseUrl(): string {
		return this.baseUrl
	}

	getExplicitLocaleOverride(): SupportedLocale | null {
		return getStoredLocaleOverride()
	}

	setLocale(locale: SupportedLocale | null): void {
		setStoredLocaleOverride(locale)
	}

	getLocale(): SupportedLocale {
		return this.getExplicitLocaleOverride() ?? detectRegionLocale()
	}

	private applyLocaleHeaders(headers: Headers): void {
		if (!headers.has('Accept-Language')) {
			headers.set('Accept-Language', this.getLocale())
		}
		const timeZone = getClientTimeZone()
		if (timeZone && !headers.has('X-Timezone')) {
			headers.set('X-Timezone', timeZone)
		}
		const override = this.getExplicitLocaleOverride()
		if (override && !headers.has('X-Language')) {
			headers.set('X-Language', override)
		}
	}

	getAccessToken(): string | null {
		return localStorage.getItem('agentic_cloud_access_token')
	}

	getRefreshToken(): string | null {
		return localStorage.getItem('agentic_cloud_refresh_token')
	}

	getCurrentUser(): UserResponse | null {
		const raw = localStorage.getItem('agentic_cloud_user')
		if (!raw) return null
		try {
			return JSON.parse(raw) as UserResponse
		} catch {
			return null
		}
	}

	setSession(authData: AuthResponseData): void {
		localStorage.setItem('agentic_cloud_access_token', authData.access_token)
		localStorage.setItem('agentic_cloud_refresh_token', authData.refresh_token)
		const user: Partial<UserResponse> = {
			id: authData.user_id,
			username: authData.username,
			email: authData.email,
			roles: authData.roles
		}
		localStorage.setItem('agentic_cloud_user', JSON.stringify(user))
	}

	setCurrentUser(user: UserResponse): void {
		localStorage.setItem('agentic_cloud_user', JSON.stringify(user))
	}

	clearSession(): void {
		localStorage.removeItem('agentic_cloud_access_token')
		localStorage.removeItem('agentic_cloud_refresh_token')
		localStorage.removeItem('agentic_cloud_user')
	}

	isAuthenticated(): boolean {
		return !!this.getAccessToken()
	}

	private onRefreshed(token: string) {
		this.refreshSubscribers.forEach((cb) => cb.resolve(token))
		this.refreshSubscribers = []
	}

	private onRefreshFailed(err: unknown) {
		this.refreshSubscribers.forEach((cb) => cb.reject(err))
		this.refreshSubscribers = []
	}

	private addRefreshSubscriber(cb: { resolve: (token: string) => void; reject: (err: unknown) => void }) {
		this.refreshSubscribers.push(cb)
	}

	private async refreshAccessTokenOrThrow(refreshToken: string): Promise<string> {
		if (!this.isRefreshing) {
			this.isRefreshing = true
			try {
				const refreshRes = await this.refreshToken(refreshToken)
				if (refreshRes.success && refreshRes.data?.access_token) {
					localStorage.setItem('agentic_cloud_access_token', refreshRes.data.access_token)
					if (refreshRes.data.refresh_token) {
						localStorage.setItem('agentic_cloud_refresh_token', refreshRes.data.refresh_token)
					}
					this.onRefreshed(refreshRes.data.access_token)
					return refreshRes.data.access_token
				}
				this.clearSession()
				const expiredMessage = i18n.getFixedT(this.getLocale(), 'adapters')('apiClient.sessionExpired')
				const err = new ApiRequestError(expiredMessage, 401, 401)
				this.onRefreshFailed(err)
				throw err
			} catch (err) {
				this.clearSession()
				this.onRefreshFailed(err)
				throw err
			} finally {
				this.isRefreshing = false
			}
		}

		return new Promise<string>((resolve, reject) => {
			this.addRefreshSubscriber({ resolve, reject })
		})
	}

	async downloadBinary(
		endpoint: string,
		options: {
			method?: 'GET' | 'POST'
			body?: unknown
			query?: Record<string, string | number | boolean | undefined>
			extraHeaders?: Record<string, string>
			skipAuth?: boolean
			fallbackFileName?: string
		} = {},
		isRetry = false
	): Promise<DownloadedArchive> {
		const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`
		let path = cleanEndpoint
		if (options.query) {
			const params = new URLSearchParams()
			Object.entries(options.query).forEach(([key, value]) => {
				if (value !== undefined && value !== null && value !== '') {
					params.append(key, String(value))
				}
			})
			const qs = params.toString()
			if (qs) {
				path += (path.includes('?') ? '&' : '?') + qs
			}
		}

		const url = `${this.baseUrl}${path}`
		const headers = new Headers(options.extraHeaders || {})
		this.applyLocaleHeaders(headers)
		const hasBody = options.body !== undefined && options.body !== null
		if (hasBody && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
			headers.set('Content-Type', 'application/json')
		}

		if (!options.skipAuth) {
			const token = this.getAccessToken()
			if (token && !headers.has('Authorization')) {
				headers.set('Authorization', `Bearer ${token}`)
			}
		}

		const response = await fetch(url, {
			method: options.method ?? 'GET',
			body: hasBody ? (options.body instanceof FormData ? options.body : JSON.stringify(options.body)) : undefined,
			headers
		})

		if (response.status === 401 && !options.skipAuth && !isRetry) {
			const refreshToken = this.getRefreshToken()
			if (refreshToken) {
				const newToken = await this.refreshAccessTokenOrThrow(refreshToken)
				const nextHeaders = { ...options.extraHeaders, Authorization: `Bearer ${newToken}` }
				return this.downloadBinary(endpoint, { ...options, extraHeaders: nextHeaders }, true)
			}
		}

		const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
		if (!response.ok || contentType.includes('application/json')) {
			let errorBody: ApiResponse<unknown> | null = null
			try {
				errorBody = (await response.json()) as ApiResponse<unknown>
			} catch {
				// Non-json error body
			}
			const fallbackDownloadError = i18n.getFixedT(this.getLocale(), 'adapters')('apiClient.downloadArchiveFailed', {
				status: response.status,
				statusText: response.statusText
			})
			const message = errorBody?.message || errorBody?.error || fallbackDownloadError
			throw new ApiRequestError(message, response.status, errorBody?.code)
		}

		const blob = await response.blob()
		const fileName = parseContentDispositionFilename(
			response.headers.get('content-disposition'),
			options.fallbackFileName || 'download.zip'
		)

		return {
			blob,
			fileName,
			fileCount: parseOptionalHeaderInt(response.headers.get('x-zip-file-count')),
			totalBytes: parseOptionalHeaderInt(response.headers.get('x-zip-total-bytes')),
			skippedCount: parseOptionalHeaderInt(response.headers.get('x-zip-skipped-count'))
		}
	}

	async request<T>(endpoint: string, options: RequestInit = {}, isRetry = false): Promise<ApiResponse<T>> {
		const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`
		const url = `${this.baseUrl}${cleanEndpoint}`

		const headers = new Headers(options.headers || {})
		this.applyLocaleHeaders(headers)
		if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
			headers.set('Content-Type', 'application/json')
		}

		const token = this.getAccessToken()
		if (token && !headers.has('Authorization')) {
			headers.set('Authorization', `Bearer ${token}`)
		}

		const response = await fetch(url, {
			...options,
			headers
		})

		// Token expired (401) handling
		if (response.status === 401 && !isRetry) {
			const refreshToken = this.getRefreshToken()
			if (refreshToken) {
				const newToken = await this.refreshAccessTokenOrThrow(refreshToken)
				headers.set('Authorization', `Bearer ${newToken}`)
				return this.request<T>(endpoint, { ...options, headers }, true)
			}
		}

		if (!response.ok) {
			let errorBody: ApiResponse<T> | null = null
			try {
				errorBody = (await response.json()) as ApiResponse<T>
			} catch {
				// Non-json response
			}
			const fallbackRequestError = i18n.getFixedT(this.getLocale(), 'adapters')('apiClient.requestFailed', {
				status: response.status,
				statusText: response.statusText
			})
			const message = errorBody?.message || errorBody?.error || fallbackRequestError
			throw new ApiRequestError(message, response.status, errorBody?.code)
		}

		return (await response.json()) as ApiResponse<T>
	}

	async get<T>(
		endpoint: string,
		query?: Record<string, string | number | boolean | undefined>,
		extraHeaders?: Record<string, string>
	): Promise<ApiResponse<T>> {
		let path = endpoint
		if (query) {
			const params = new URLSearchParams()
			Object.entries(query).forEach(([key, value]) => {
				if (value !== undefined && value !== null && value !== '') {
					params.append(key, String(value))
				}
			})
			const qs = params.toString()
			if (qs) {
				path += (path.includes('?') ? '&' : '?') + qs
			}
		}
		return this.request<T>(path, {
			method: 'GET',
			headers: extraHeaders ? new Headers(extraHeaders) : undefined
		})
	}

	async post<T>(endpoint: string, body?: unknown, extraHeaders?: Record<string, string>): Promise<ApiResponse<T>> {
		return this.request<T>(endpoint, {
			method: 'POST',
			body: body ? JSON.stringify(body) : undefined,
			headers: extraHeaders ? new Headers(extraHeaders) : undefined
		})
	}

	async put<T>(endpoint: string, body?: unknown, extraHeaders?: Record<string, string>): Promise<ApiResponse<T>> {
		return this.request<T>(endpoint, {
			method: 'PUT',
			body: body ? JSON.stringify(body) : undefined,
			headers: extraHeaders ? new Headers(extraHeaders) : undefined
		})
	}

	async patch<T>(endpoint: string, body?: unknown): Promise<ApiResponse<T>> {
		return this.request<T>(endpoint, {
			method: 'PATCH',
			body: body ? JSON.stringify(body) : undefined
		})
	}

	async delete<T>(
		endpoint: string,
		body?: unknown,
		query?: Record<string, string | number | boolean | undefined>
	): Promise<ApiResponse<T>> {
		let path = endpoint
		if (query) {
			const params = new URLSearchParams()
			Object.entries(query).forEach(([key, value]) => {
				if (value !== undefined && value !== null && value !== '') {
					params.append(key, String(value))
				}
			})
			const qs = params.toString()
			if (qs) {
				path += (path.includes('?') ? '&' : '?') + qs
			}
		}
		return this.request<T>(path, {
			method: 'DELETE',
			body: body ? JSON.stringify(body) : undefined
		})
	}

	// ==================== User Service APIs ====================

	async login(username: string, password: string): Promise<ApiResponse<AuthResponseData>> {
		const res = await this.post<AuthResponseData>('/api/v1/user-service/auth/login', { username, password })
		if (res.success && res.data) {
			this.setSession(res.data)
		}
		return res
	}

	async register(username: string, email: string, password: string): Promise<ApiResponse<AuthResponseData>> {
		const res = await this.post<AuthResponseData>('/api/v1/user-service/auth/register', { username, email, password })
		if (res.success && res.data) {
			this.setSession(res.data)
		}
		return res
	}

	async refreshToken(refreshToken: string): Promise<ApiResponse<AuthResponseData>> {
		return this.request<AuthResponseData>(
			'/api/v1/user-service/auth/refresh',
			{
				method: 'POST',
				body: JSON.stringify({ refresh_token: refreshToken })
			},
			true
		)
	}

	async getMe(): Promise<ApiResponse<UserResponse>> {
		const res = await this.get<UserResponse>('/api/v1/user-service/users/me')
		if (res.success && res.data) {
			this.setCurrentUser(res.data)
		}
		return res
	}

	async searchUsers(query: string, limit = 10): Promise<ApiResponse<UserSearchResponse[]>> {
		return this.get<UserSearchResponse[]>('/api/v1/user-service/users/search', { q: query, limit })
	}

	// ==================== Storage Service APIs ====================

	async getUserQuota(userId: string): Promise<ApiResponse<UserQuotaResponse>> {
		return this.get<UserQuotaResponse>(`/api/v1/storage-service/storage/users/quota/${userId}`)
	}

	// ==================== Node Sharing & Permissions APIs ====================

	async configureShare(
		nodeId: number | string,
		data: ConfigureShareRequest
	): Promise<ApiResponse<NodeShareDetailResponse>> {
		return this.post<NodeShareDetailResponse>(`/api/v1/storage-service/nodes/${nodeId}/share`, data)
	}

	async getShareDetail(nodeId: number | string): Promise<ApiResponse<NodeShareDetailResponse>> {
		return this.get<NodeShareDetailResponse>(`/api/v1/storage-service/nodes/${nodeId}/share`)
	}

	async revokeShare(nodeId: number | string): Promise<ApiResponse<void>> {
		return this.delete<void>(`/api/v1/storage-service/nodes/${nodeId}/share`)
	}

	async updateUserGroupShare(
		nodeId: number | string,
		data: { user_ids: string[]; permission: 'VIEW' | 'EDIT' }
	): Promise<ApiResponse<NodeShareDetailResponse>> {
		return this.put<NodeShareDetailResponse>(`/api/v1/storage-service/nodes/${nodeId}/share/users`, data)
	}

	async revokeUserShare(nodeId: number | string, userId: string): Promise<ApiResponse<void>> {
		return this.delete<void>(`/api/v1/storage-service/nodes/${nodeId}/share/users/${userId}`)
	}

	async getSharedWithMe(params?: {
		nodeType?: 'FILE' | 'FOLDER'
		permission?: 'VIEW' | 'EDIT'
		name?: string
		page?: number
		size?: number
	}): Promise<ApiResponse<PagedResponse<SharedWithMeNodeResponse>>> {
		return this.get<PagedResponse<SharedWithMeNodeResponse>>('/api/v1/storage-service/nodes/shared-with-me', {
			node_type: params?.nodeType,
			permission: params?.permission,
			name: params?.name,
			page: params?.page ?? 0,
			size: params?.size ?? 50
		})
	}

	async downloadFolderZip(folderId: number | string): Promise<DownloadedArchive> {
		return this.downloadBinary(`/api/v1/storage-service/nodes/folders/${folderId}/download`, {
			method: 'GET',
			fallbackFileName: `folder-${folderId}.zip`
		})
	}

	async downloadNodesZip(nodeIds: Array<number | string>, archiveName?: string): Promise<DownloadedArchive> {
		return this.downloadBinary('/api/v1/storage-service/files/download-zip', {
			method: 'POST',
			body: {
				node_ids: nodeIds.map(String),
				...(archiveName ? { archive_name: archiveName } : {})
			},
			fallbackFileName: archiveName ? `${archiveName.replace(/\.zip$/i, '')}.zip` : 'download.zip'
		})
	}

	// ==================== Share Link APIs ====================

	async getPublicShareInfo(shareToken: string): Promise<ApiResponse<PublicShareInfoResponse>> {
		return this.get<PublicShareInfoResponse>(`/api/v1/storage-service/shares/${shareToken}`)
	}

	async getPublicShareNodes(shareToken: string, parentId?: string): Promise<ApiResponse<PagedResponse<NodeResponse>>> {
		return this.get<PagedResponse<NodeResponse>>(
			`/api/v1/storage-service/shares/${shareToken}/nodes`,
			parentId ? { parent_id: parentId } : undefined
		)
	}

	async getPublicDownloadUrl(
		shareToken: string,
		nodeId?: number | string
	): Promise<ApiResponse<PresignedDownloadResponse>> {
		const headers: Record<string, string> = {
			'Content-Disposition': 'attachment',
			'X-Download': 'true'
		}
		return this.post<PresignedDownloadResponse>(
			`/api/v1/storage-service/shares/${shareToken}/download`,
			nodeId !== undefined && nodeId !== null ? { node_id: Number(nodeId) } : {},
			headers
		)
	}

	async downloadPublicFolderZip(shareToken: string, nodeId?: number | string): Promise<DownloadedArchive> {
		return this.downloadBinary(`/api/v1/storage-service/shares/${shareToken}/download-folder`, {
			method: 'GET',
			query: nodeId !== undefined && nodeId !== null ? { node_id: nodeId } : undefined,
			fallbackFileName: 'shared-folder.zip'
		})
	}

	async downloadPublicNodesZip(
		shareToken: string,
		nodeIds?: Array<number | string>,
		archiveName?: string
	): Promise<DownloadedArchive> {
		return this.downloadBinary(`/api/v1/storage-service/shares/${shareToken}/download-zip`, {
			method: 'POST',
			body: {
				...(nodeIds && nodeIds.length > 0 ? { node_ids: nodeIds.map(String) } : {}),
				...(archiveName ? { archive_name: archiveName } : {})
			},
			fallbackFileName: archiveName ? `${archiveName.replace(/\.zip$/i, '')}.zip` : 'download.zip'
		})
	}

	async createSharedFolder(
		shareToken: string,
		name: string,
		parentId?: number | string
	): Promise<ApiResponse<NodeResponse>> {
		return this.post<NodeResponse>(`/api/v1/storage-service/shares/${shareToken}/nodes/folders`, {
			name,
			...(parentId !== undefined && parentId !== null ? { parent_id: String(parentId) } : {})
		})
	}

	async getSharedUploadUrls(
		shareToken: string,
		files: Array<{ name: string; size: number; hash: string; mime_type?: string; parent_id?: string }>
	): Promise<ApiResponse<UploadUrlsResponse>> {
		return this.post<UploadUrlsResponse>(`/api/v1/storage-service/shares/${shareToken}/files/upload-urls`, {
			files
		})
	}

	// ==================== Storage Service: Trash, Move, Star APIs ====================

	async moveNodes(
		srcNodeIds: string[],
		dstNodeId: string
	): Promise<ApiResponse<BatchOperationResponse<MoveResultItem>>> {
		return this.post<BatchOperationResponse<MoveResultItem>>('/api/v1/storage-service/nodes/move', {
			src_node_ids: srcNodeIds,
			dst_node_id: dstNodeId
		})
	}

	async softDeleteNodes(nodeIds: string[]): Promise<ApiResponse<unknown>> {
		return this.delete('/api/v1/storage-service/nodes', { node_ids: nodeIds })
	}

	async getTrash(params?: {
		page?: number
		size?: number
		sort?: string
	}): Promise<ApiResponse<PagedResponse<import('./types').NodeResponse>>> {
		return this.get<PagedResponse<import('./types').NodeResponse>>('/api/v1/storage-service/nodes/trash', params)
	}

	async restoreTrash(nodeIds: string[]): Promise<ApiResponse<BatchOperationResponse<RestoreResultItem>>> {
		return this.post<BatchOperationResponse<RestoreResultItem>>('/api/v1/storage-service/nodes/trash/restore', {
			node_ids: nodeIds
		})
	}

	async permanentDeleteTrash(nodeIds?: string[]): Promise<ApiResponse<unknown>> {
		return this.delete('/api/v1/storage-service/nodes/trash/permanent', { node_ids: nodeIds || [] })
	}

	async getStarredNodes(params?: {
		page?: number
		size?: number
		sort?: string
	}): Promise<ApiResponse<PagedResponse<import('./types').NodeResponse>>> {
		return this.get<PagedResponse<import('./types').NodeResponse>>('/api/v1/storage-service/nodes/starred', params)
	}

	async toggleStar(nodeId: string | number, starred: boolean): Promise<ApiResponse<import('./types').NodeResponse>> {
		return this.patch<import('./types').NodeResponse>(`/api/v1/storage-service/nodes/${nodeId}`, { starred })
	}

	// ==================== Agent Service APIs ====================

	async chatWithAgent(
		payload: AgentChatRequest,
		options?: { signal?: AbortSignal }
	): Promise<ApiResponse<AgentChatResponse>> {
		return this.request<AgentChatResponse>('/api/v1/agent-service/agent/chat', {
			method: 'POST',
			body: JSON.stringify(payload),
			signal: options?.signal
		})
	}

	async cancelAgentChat(payload: CancelAgentChatRequest): Promise<ApiResponse<CancelAgentChatResponse>> {
		return this.post<CancelAgentChatResponse>('/api/v1/agent-service/agent/chat/cancel', payload)
	}

	async confirmAgentAction(payload: ConfirmActionRequest): Promise<ApiResponse<ConfirmActionResponse>> {
		return this.post<ConfirmActionResponse>('/api/v1/agent-service/agent/actions/confirm', payload)
	}

	async listConversations(page = 0, size = 30): Promise<ApiResponse<SpringPageResponse<ConversationSummaryDto>>> {
		return this.get<SpringPageResponse<ConversationSummaryDto>>('/api/v1/agent-service/agent/conversations', {
			page,
			size
		})
	}

	async createConversation(title?: string): Promise<ApiResponse<ConversationSummaryDto>> {
		return this.post<ConversationSummaryDto>('/api/v1/agent-service/agent/conversations', title ? { title } : {})
	}

	async getConversationDetail(conversationId: string): Promise<ApiResponse<ConversationDetailDto>> {
		return this.get<ConversationDetailDto>(`/api/v1/agent-service/agent/conversations/${conversationId}`)
	}

	async updateConversation(
		conversationId: string,
		data: { title?: string; status?: string }
	): Promise<ApiResponse<ConversationSummaryDto>> {
		return this.patch<ConversationSummaryDto>(`/api/v1/agent-service/agent/conversations/${conversationId}`, data)
	}

	async deleteConversation(conversationId: string): Promise<ApiResponse<void>> {
		return this.delete<void>(`/api/v1/agent-service/agent/conversations/${conversationId}`)
	}

	async undoAgentAction(auditLogId: string): Promise<ApiResponse<UndoActionResponse>> {
		return this.post<UndoActionResponse>(`/api/v1/agent-service/agent/actions/${auditLogId}/undo`)
	}

	async undoAgentTurn(conversationId: string, turnId: string, rewind = true): Promise<ApiResponse<TurnUndoResponse>> {
		return this.post<TurnUndoResponse>(
			`/api/v1/agent-service/agent/conversations/${conversationId}/turns/${turnId}/undo?rewind=${rewind}`
		)
	}
}

export const apiClient = new ApiClient()
