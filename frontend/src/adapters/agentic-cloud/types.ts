export interface ApiResponse<T = unknown> {
	success: boolean
	message?: string
	code: number
	data: T
	error?: string
	timestamp?: string
}

export interface PagedResponse<T = unknown> {
	content: T[]
	page: number
	size: number
	total_elements: number
	total_pages: number
	last: boolean
}

export interface NodeResponse {
	id: number | string
	parent_id?: number | string | null
	path?: string
	name: string
	is_folder: boolean
	node_status?: string
	mime_type?: string | null
	size_bytes?: number | null
	etag?: string | null
	file_hash?: string | null
	is_starred?: boolean
	created_at?: string
	updated_at?: string
	deleted_at?: string | null
}

export interface MultipartPartUrlResponse {
	part_number: number
	url: string
	expires_at: string
}

export interface MultipartCompletedPartDto {
	part_number: number
	etag: string
	size?: number
}

export interface RefreshPartUrlsResponse {
	node_id: string | number
	upload_id: string
	parts: MultipartPartUrlResponse[]
}

export interface UploadUrlItemResponse {
	node_id: string | number
	name?: string
	original_name?: string
	renamed?: boolean
	url?: string | null
	instant_uploaded: boolean
	expires_at?: string | null
	is_multipart?: boolean
	upload_id?: string
	part_size?: number
	total_parts?: number
	parts?: MultipartPartUrlResponse[]
	uploaded_parts?: MultipartCompletedPartDto[]
}

export interface UploadUrlsResponse {
	presigned_urls: UploadUrlItemResponse[]
}

export interface OperationFailureItem<TData = unknown> {
	code?: string
	message: string
	data?: TData
}

export interface BatchOperationResponse<TSuccess = unknown, TFailure = unknown> {
	total_requested: number
	success_count: number
	failed_count: number
	succeeded: TSuccess[]
	failed: OperationFailureItem<TFailure>[]
}

export interface RestoreResultItem {
	id: string
	parent_id?: string | null
	name: string
	original_name?: string
	renamed?: boolean
	is_folder?: boolean
	node_status?: string
	restored_count?: number | null
}

export interface MoveResultItem {
	node_id: string
	parent_id?: string | null
	name?: string
	original_name?: string
	renamed?: boolean
}

export interface DownloadUrlItemResponse {
	node_id: string | number
	file_name: string
	url: string
	expires_at: string
	mime_type?: string
	size_bytes?: number
}

export interface DownloadUrlsResponse {
	download_urls: DownloadUrlItemResponse[]
}

export interface UserQuotaResponse {
	user_id: string
	storage_id: string
	current_quota: number
	max_quota: number
	unit: string
	usage_percentage: number
	status: string
}

export interface UserStorageResponse {
	user_id: string
	storage_prefix: string
	storage_bucket_name: string
	storage_max_quota_bytes: number
	storage_current_quota_bytes: number
	root_node_id: number | string
	root_node_name: string
	root_node_path: string
}

export interface AuthResponseData {
	access_token: string
	refresh_token: string
	token_type: string
	user_id: string
	username: string
	email: string
	roles?: string[]
}

export interface UserResponse {
	id: string
	username: string
	email: string
	roles?: string[]
	storage?: UserStorageResponse
	enabled?: boolean
	created_at?: string
}

export interface UserSearchResponse {
	id: string
	username: string
	email: string
	created_at?: string
}

export interface SharedUserItemResponse {
	user_id: string
	username: string
	email?: string
	permission?: string
	shared_at?: string
}

export interface ConfigureShareRequest {
	share_mode: 'PUBLIC_LINK' | 'USER_GROUP' | 'PRIVATE'
	permission: 'VIEW' | 'EDIT'
	user_ids?: string[]
	expires_at?: string
	max_access_count?: number
	override_existing?: boolean
}

export interface NodeShareDetailResponse {
	node_id: number | string
	node_name: string
	is_folder: boolean
	share_mode: 'PUBLIC_LINK' | 'USER_GROUP' | 'PRIVATE'
	permission: 'VIEW' | 'EDIT'
	shared_url?: string
	share_token?: string
	expires_at?: string
	max_access_count?: number
	access_count?: number
	status?: string
	is_inherited?: boolean
	inherited_from_node_id?: number | string | null
	inherited_from_node_name?: string | null
	has_parent_share?: boolean
	parent_share_node_id?: number | string | null
	parent_share_node_name?: string | null
	users?: SharedUserItemResponse[]
	created_at?: string
	updated_at?: string
}

export interface SharedWithMeNodeResponse {
	node_id: number | string
	name: string
	is_folder: boolean
	mime_type?: string
	size_bytes?: number
	permission: 'VIEW' | 'EDIT'
	share_token?: string
	shared_url?: string
	owner?: {
		id?: string
		user_id?: string
		username: string
		email?: string | null
	}
	shared_at?: string
}

export interface PublicShareInfoResponse {
	share_token?: string
	node_id?: number | string
	node_name: string
	is_folder: boolean
	size_bytes?: number
	mime_type?: string
	share_mode?: 'PUBLIC_LINK' | 'USER_GROUP'
	permission: 'VIEW' | 'EDIT'
	is_owner?: boolean
	owner_display_name?: string
	owner_name?: string
	expires_at?: string
}

export interface PresignedDownloadResponse {
	node_id: number | string
	file_name: string
	download_url?: string
	url?: string
	expires_in_seconds?: number
	expires_at?: string
	mime_type?: string
	size_bytes?: number
}

export type DownloadedArchive = {
	blob: Blob
	fileName: string
	fileCount?: number
	totalBytes?: number
	skippedCount?: number
}

// ==================== Agent Service Types ====================

export type SpringPageResponse<T = unknown> = {
	content: T[]
	number?: number
	page?: number
	size: number
	total_elements: number
	total_pages: number
	last: boolean
	first?: boolean
}

export type AgentChatRequest = {
	message: string
	conversation_id?: string | null
	confirmation_token?: string | null
	request_id?: string | null
}

export type ActionProposalDto = {
	proposal_id: string
	action_type: string
	target_node_ids?: string[]
	description: string
	confirmation_token?: string | null
	requires_explicit_confirmation?: boolean
}

export type AuditActionSummaryDto = {
	audit_log_id: string
	turn_id?: string | null
	message_id?: string | null
	tool_call_id?: string | null
	execution_order?: number | null
	action_type: string
	tool_name: string
	target_node_id?: string | null
	status: string
	hitl_status?: string | null
	undo_status?: string | null
	undone_at?: string | null
	undone_by_log_id?: string | null
	created_at?: string | null
}

export type AgentChatResponse = {
	conversation_id: string
	turn_id: string
	reply: string
	pending_proposals?: ActionProposalDto[] | null
	undoable_actions?: AuditActionSummaryDto[] | null
	cancelled?: boolean | null
	rolled_back_count?: number | null
	rollback_failed_count?: number | null
}

export type CancelAgentChatRequest = {
	request_id?: string | null
	conversation_id?: string | null
}

export type CancelAgentChatResponse = {
	request_id?: string | null
	conversation_id?: string | null
	turn_id?: string | null
	cancelled: boolean
	status: string
	message: string
}

export type ConfirmActionRequest = {
	proposal_id: string
	approved: boolean
}

export type ConfirmActionResponse = {
	proposal_id: string
	action_type: string
	target_node_id?: string | null
	approved: boolean
	status: string
	confirmation_token?: string | null
	message: string
}

export type ConversationSummaryDto = {
	id: string
	title: string
	status: string
	active_leaf_message_id?: string | null
	current_turn_number?: number | null
	last_message_at?: string | null
	created_at?: string | null
	updated_at?: string | null
}

export type ChatMessageDto = {
	id: string
	turn_id?: string | null
	turn_number?: number | null
	sequence_number?: number | null
	parent_message_id?: string | null
	role: string
	content: string
	tool_call_id?: string | null
	tool_name?: string | null
	status?: string | null
	created_at?: string | null
}

export type ConversationDetailDto = {
	id: string
	title: string
	status: string
	active_leaf_message_id?: string | null
	current_turn_number?: number | null
	last_message_at?: string | null
	created_at?: string | null
	updated_at?: string | null
	messages: ChatMessageDto[]
	audit_actions: AuditActionSummaryDto[]
}

export type UndoActionResponse = {
	audit_log_id: string
	compensating_log_id?: string | null
	action_type: string
	inverse_action_type?: string | null
	undo_status: string
	undone_at?: string | null
	message: string
}

export type TurnUndoResponse = {
	conversation_id: string
	turn_id: string
	total_actions: number
	undone_count: number
	failed_count: number
	conversation_rewound: boolean
	new_active_leaf_message_id?: string | null
	results: UndoActionResponse[]
	message: string
}
