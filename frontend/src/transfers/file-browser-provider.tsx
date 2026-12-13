import { ChevronDown, ChevronUp, Download, Pause, Play, X } from 'lucide-react'
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { PropsWithChildren } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { getFileBrowserBasename } from '../core/path'
import { i18n, type SupportedLocale } from '../i18n'
import { TransferManager } from './transfer-manager'
import { ResponsiveDialog, useNarrowViewport } from '../components/responsive'
import type {
	BulkDownloadJob,
	ResumeRestoredUploadInput,
	TransferManagerOptions,
	TransferSnapshot,
	UploadErrorNotice,
	UploadTransfer,
	UploadTransferGroup
} from './transfer-manager'

const TransferContext = createContext<TransferManager | null>(null)
const WIDGET_CONTROL_MOTION =
	'transition-[background-color,border-color,color,box-shadow,opacity] duration-150 ease-out motion-reduce:transition-none'
const WIDGET_SURFACE_MOTION =
	'transition-[background-color,border-color,box-shadow,opacity] duration-200 ease-out motion-reduce:transition-none'
const WIDGET_TOUCH_CONTROL =
	'min-h-[calc(var(--fb-gap)*11)] min-w-[calc(var(--fb-gap)*11)] shrink-0 whitespace-nowrap sm:min-h-7 sm:min-w-7 [@media(pointer:coarse)]:min-h-[calc(var(--fb-gap)*11)] [@media(pointer:coarse)]:min-w-[calc(var(--fb-gap)*11)]'

export type FileBrowserProviderProps = PropsWithChildren<{
	manager?: TransferManager
	options?: TransferManagerOptions
	resolveRestoredUpload?: (
		upload: UploadTransfer
	) => Omit<ResumeRestoredUploadInput, 'id'> | Promise<Omit<ResumeRestoredUploadInput, 'id'> | undefined> | undefined
	showFloatingWidget?: boolean
	locale?: SupportedLocale
}>

export function FileBrowserProvider({
	children,
	manager,
	options,
	resolveRestoredUpload,
	showFloatingWidget = true,
	locale
}: FileBrowserProviderProps) {
	useEffect(() => {
		if (locale && i18n.language !== locale) {
			void i18n.changeLanguage(locale)
		}
	}, [locale])
	const [providerManager] = useState(() => manager ?? new TransferManager(withDefaultStorage(options)))
	const transferManager = manager ?? providerManager
	const snapshot = useTransfersSnapshot(transferManager)
	const [resumePromptDismissed, setResumePromptDismissed] = useState(false)
	const restorableUploads = transferManager.getRestorableUploads()

	useBeforeUnloadGuard(transferManager)

	async function resumeRestoredUploads(uploads: UploadTransfer[]) {
		for (const upload of uploads) {
			if (upload.adapter && upload.file) {
				await transferManager.resumeUpload(upload.id)
				continue
			}

			const resolved = await resolveRestoredUpload?.(upload)
			if (resolved) {
				await transferManager.resumeRestoredUpload({
					id: upload.id,
					...resolved
				})
			}
		}
		setResumePromptDismissed(true)
	}

	return (
		<TransferContext.Provider value={transferManager}>
			{children}
			{showFloatingWidget ? <FloatingTransferWidget manager={transferManager} snapshot={snapshot} /> : null}
			{!resumePromptDismissed && restorableUploads.length > 0 ? (
				<ResumeUploadsPrompt
					count={restorableUploads.length}
					onDismiss={() => {
						transferManager.dismissRestoredUploads(restorableUploads.map((upload) => upload.id))
						setResumePromptDismissed(true)
					}}
					onResume={() => {
						void resumeRestoredUploads(restorableUploads)
					}}
				/>
			) : null}
		</TransferContext.Provider>
	)
}

export function useTransfers(): TransferManager {
	const manager = useContext(TransferContext)
	return manager ?? fallbackTransferManager
}

export function useTransferSnapshot(): TransferSnapshot {
	return useTransfersSnapshot(useTransfers())
}

function useTransfersSnapshot(manager: TransferManager): TransferSnapshot {
	return useSyncExternalStore(
		(listener) => manager.subscribe(listener),
		() => manager.getSnapshot(),
		() => ({ uploads: [], downloads: [], uploadErrors: [] })
	)
}

function useBeforeUnloadGuard(manager: TransferManager): void {
	useEffect(() => {
		const listener = (event: BeforeUnloadEvent) => {
			if (!manager.hasActiveTransfers()) {
				return
			}
			event.preventDefault()
			event.returnValue = ''
		}
		window.addEventListener('beforeunload', listener)
		return () => window.removeEventListener('beforeunload', listener)
	}, [manager])
}

function withDefaultStorage(options: TransferManagerOptions | undefined): TransferManagerOptions {
	if (options?.storage !== undefined) {
		return options
	}

	const storage = typeof window === 'undefined' ? undefined : window.localStorage
	if (!storage) {
		return options ?? {}
	}

	return {
		...options,
		storage
	}
}

const TRANSFERS_COMMON_NS = ['transfers', 'common'] as const

function FloatingTransferWidget({ manager, snapshot }: { manager: TransferManager; snapshot: TransferSnapshot }) {
	const { t } = useTranslation(TRANSFERS_COMMON_NS, { i18n })
	const narrow = useNarrowViewport()
	const [expanded, setExpanded] = useState<boolean | null>(null)
	const [dismissed, setDismissed] = useState(false)
	const isExpanded = expanded ?? !narrow
	const activeUploads = snapshot.uploads.filter(isVisibleUpload)
	const uploadGroups = getActiveUploadGroups(snapshot.uploads)
	const groupedUploadIds = new Set(uploadGroups.flatMap((group) => group.activeUploads.map((upload) => upload.id)))
	const standaloneUploads = activeUploads.filter((upload) => !groupedUploadIds.has(upload.id))
	const downloads = snapshot.downloads.filter((download) =>
		['preparing', 'warning', 'ready', 'failed'].includes(download.status)
	)
	const uploadErrors = snapshot.uploadErrors

	// Tự động hiển thị lại khi có tiến trình tải lên/xuống hoặc lỗi mới
	const totalTransfers = activeUploads.length + downloads.length + uploadErrors.length
	const prevCountRef = useRef(totalTransfers)
	useEffect(() => {
		if (totalTransfers > prevCountRef.current) {
			setDismissed(false)
		}
		prevCountRef.current = totalTransfers
	}, [totalTransfers])

	if (dismissed || (activeUploads.length === 0 && downloads.length === 0 && uploadErrors.length === 0)) {
		return null
	}

	const activeCount = activeUploads.length + downloads.length
	const headerSummary =
		activeCount > 0 && uploadErrors.length > 0
			? t('transfers:widget.summaryActiveAndErrors', { activeCount, errorCount: uploadErrors.length })
			: activeCount > 0
				? t('transfers:widget.summaryActive', { activeCount })
				: t('transfers:widget.summaryErrors', { errorCount: uploadErrors.length })

	const content = (
		<aside
			aria-label={t('transfers:widget.ariaLabel')}
			className={`fixed bottom-[calc(env(safe-area-inset-bottom)+var(--fb-gap)*28)] right-[max(calc(var(--fb-gap)*3),env(safe-area-inset-right))] z-50 flex max-h-[50dvh] max-w-[calc(100%-var(--fb-gap)*6)] flex-col rounded-[calc(var(--fb-radius)+2px)] border border-[var(--fb-border)] bg-[var(--fb-surface)] px-4 py-3.5 text-[13px] text-[var(--fb-text)] shadow-[0_12px_32px_color-mix(in_oklch,var(--fb-text)_12%,transparent)] sm:bottom-[calc(env(safe-area-inset-bottom)+var(--fb-gap)*5)] sm:right-[max(calc(var(--fb-gap)*5),env(safe-area-inset-right))] ${isExpanded ? 'w-[320px]' : 'w-auto'} ${WIDGET_SURFACE_MOTION}`}
		>
			<div className="flex shrink-0 items-center justify-between gap-2">
				<div className="font-bold">{t('transfers:widget.title')}</div>
				<div className="ml-auto text-[12px] text-[var(--fb-muted)]">{headerSummary}</div>
				<button
					aria-expanded={isExpanded}
					aria-label={isExpanded ? t('transfers:widget.collapseAria') : t('transfers:widget.expandAria')}
					className={widgetIconButton()}
					onClick={() => setExpanded(!isExpanded)}
					type="button"
				>
					{isExpanded ? (
						<ChevronDown aria-hidden="true" className="size-4" />
					) : (
						<ChevronUp aria-hidden="true" className="size-4" />
					)}
				</button>
				<button
					aria-label={t('transfers:widget.closeAria')}
					title={t('transfers:widget.closeTitle')}
					className={widgetIconButton()}
					onClick={() => {
						if (activeCount === 0) {
							manager.clearUploadErrors()
						}
						setDismissed(true)
					}}
					type="button"
				>
					<X aria-hidden="true" className="size-4" />
				</button>
			</div>
			{isExpanded ? (
				<div className="mt-2.5 flex min-h-0 min-w-0 flex-col gap-3.5 overflow-y-auto overscroll-contain [overflow-wrap:anywhere]">
					{uploadErrors.length > 0 ? (
						<div className="flex flex-col gap-2">
							{uploadErrors.length > 1 ? (
								<div className="flex items-center justify-between gap-2 text-[12px]">
									<span className="font-semibold text-[var(--fb-danger)]">
										{t('transfers:widget.failedGroupTitle', { count: uploadErrors.length })}
									</span>
									<button
										className="text-[12px] font-medium text-[var(--fb-muted)] underline-offset-2 hover:text-[var(--fb-text)] hover:underline"
										onClick={() => manager.clearUploadErrors()}
										type="button"
									>
										{t('transfers:widget.clearAllErrors')}
									</button>
								</div>
							) : null}
							{uploadErrors.map((errorNotice) => (
								<UploadErrorRow key={errorNotice.id} manager={manager} notice={errorNotice} />
							))}
						</div>
					) : null}
					{uploadGroups.map((group) => (
						<UploadGroupCard group={group} key={group.group.id} manager={manager} />
					))}
					{standaloneUploads.map((upload) => (
						<UploadTransferRow key={upload.id} manager={manager} upload={upload} />
					))}
					{downloads.map((download) => (
						<div className="text-[12px] text-[var(--fb-muted)]" key={download.id}>
							{download.status === 'ready' && download.url ? (
								<div className="flex items-center justify-between gap-2 rounded-[var(--fb-radius)] bg-[var(--fb-ok-soft)] py-1 pl-1 pr-1.5">
									<a
										aria-label={t('transfers:widget.openDownloadAria')}
										className={`inline-flex min-h-[calc(var(--fb-gap)*11)] min-w-0 items-center gap-1.5 rounded-[calc(var(--fb-radius)-2px)] px-2 py-1 font-semibold text-[color-mix(in_oklch,var(--fb-ok)_85%,var(--fb-text))] hover:bg-[color-mix(in_oklch,var(--fb-ok-soft)_60%,var(--fb-surface))] sm:min-h-8 [@media(pointer:coarse)]:min-h-[calc(var(--fb-gap)*11)] ${WIDGET_CONTROL_MOTION}`}
										download={download.fileName || true}
										href={download.url}
										onClick={() => manager.dismissDownload(download.id)}
									>
										<Download aria-hidden="true" className="size-3.5 shrink-0" />
										<span className="truncate">{formatDownloadReadyLabel(download, t)}</span>
									</a>
									<button
										aria-label={t('transfers:widget.dismissDownloadAria')}
										className={widgetIconButton()}
										onClick={() => manager.dismissDownload(download.id)}
										type="button"
									>
										<X aria-hidden="true" className="size-3.5" />
									</button>
								</div>
							) : null}
							{download.status === 'warning' ? (
								<div className="flex items-center justify-between gap-2">
									<span>{t('transfers:widget.largeZipWarning')}</span>
									<button
										className={widgetTextButton()}
										onClick={() =>
											void manager.confirmBulkDownload(download.id).then((job) => {
												if (job) {
													const fallbackFilename =
														job.paths.length === 1
															? `${getFileBrowserBasename(job.paths[0]) || 'download'}.zip`
															: 'download.zip'
													completePreparedDownload(manager, job, job.fileName ?? fallbackFilename)
												}
											})
										}
										type="button"
									>
										{t('common:actions.continue')}
									</button>
								</div>
							) : null}
							{download.status === 'preparing' ? (
								<div className="flex flex-col gap-1.5">
									<span className="font-semibold text-[var(--fb-text)]">{t('transfers:widget.preparingZip')}</span>
									<span className="relative h-1.5 overflow-hidden rounded-full bg-[var(--fb-surface-2)]">
										<span className="absolute inset-y-0 left-[20%] w-[30%] animate-pulse rounded-full bg-[var(--fb-accent)] motion-reduce:animate-none" />
									</span>
								</div>
							) : null}
							{download.status === 'failed' ? (
								<span className="text-[var(--fb-danger)]">{download.error ?? t('transfers:widget.downloadFailed')}</span>
							) : null}
						</div>
					))}
				</div>
			) : null}
		</aside>
	)

	return createPortal(content, document.body)
}

type ActiveUploadGroup = {
	group: UploadTransferGroup
	uploads: UploadTransfer[]
	activeUploads: UploadTransfer[]
	completedCount: number
}

function UploadGroupCard({ group, manager }: { group: ActiveUploadGroup; manager: TransferManager }) {
	const { t } = useTranslation(TRANSFERS_COMMON_NS, { i18n })
	return (
		<div className={WIDGET_SURFACE_MOTION}>
			<div className="flex items-center justify-between gap-2">
				<div className="min-w-0">
					<div className="truncate font-semibold">{t('transfers:widget.uploadingGroup', { name: group.group.name })}</div>
					<div className="text-[12px] text-[var(--fb-muted)]">{formatUploadGroupSummary(group, t)}</div>
				</div>
				<button
					aria-label={t('transfers:widget.cancelGroupAria', { name: group.group.name })}
					className={widgetIconButton()}
					onClick={() => {
						for (const upload of group.activeUploads) {
							void manager.cancelUpload(upload.id)
						}
					}}
					title={t('common:actions.cancel')}
					type="button"
				>
					<X aria-hidden="true" className="size-3.5" />
				</button>
			</div>
			<div
				className={`mt-2.5 flex flex-col gap-2.5 border-l-2 border-[var(--fb-border)] pl-3 ${WIDGET_SURFACE_MOTION}`}
			>
				{group.activeUploads.map((upload) => (
					<UploadTransferRow compact key={upload.id} manager={manager} upload={upload} />
				))}
			</div>
		</div>
	)
}

function UploadErrorRow({ manager, notice }: { manager: TransferManager; notice: UploadErrorNotice }) {
	const { t } = useTranslation('transfers', { i18n })
	return (
		<div
			className={`flex items-start justify-between gap-2 rounded-[var(--fb-radius)] border border-[color-mix(in_oklch,var(--fb-danger)_28%,transparent)] bg-[color-mix(in_oklch,var(--fb-danger)_10%,var(--fb-surface))] px-2.5 py-2 ${WIDGET_SURFACE_MOTION}`}
			role="alert"
		>
			<div className="min-w-0">
				<div className="truncate font-semibold text-[var(--fb-text)]">{notice.name}</div>
				<div className="text-[12px] text-[var(--fb-danger)]">
					{t('widget.uploadFailedRemoved', { error: notice.error })}
				</div>
			</div>
			<button
				aria-label={t('widget.dismissErrorAria', { name: notice.name })}
				className={widgetIconButton()}
				onClick={() => manager.dismissUploadError(notice.id)}
				title={t('widget.dismissErrorTitle')}
				type="button"
			>
				<X aria-hidden="true" className="size-3.5" />
			</button>
		</div>
	)
}

function UploadTransferRow({
	compact = false,
	manager,
	upload
}: {
	compact?: boolean
	manager: TransferManager
	upload: UploadTransfer
}) {
	const { t } = useTranslation(TRANSFERS_COMMON_NS, { i18n })
	return (
		<div className={WIDGET_SURFACE_MOTION}>
			<div className="flex items-center justify-between gap-2">
				<div className="min-w-0">
					<span className="block truncate font-semibold">{upload.name}</span>
					<span
						className={`block text-[12px] ${
							upload.status === 'failed' ? 'text-[var(--fb-danger)]' : 'text-[var(--fb-muted)]'
						}`}
					>
						{formatUploadStatus(upload, t)}
					</span>
				</div>
				<div className="flex shrink-0 items-center gap-1">
					{['queued', 'uploading'].includes(upload.status) ? (
						<button
							aria-label={t('transfers:widget.pauseUploadAria', { name: upload.name })}
							className={widgetIconButton()}
							onClick={() => manager.pauseUpload(upload.id)}
							title={t('transfers:widget.pauseTitle')}
							type="button"
						>
							<Pause aria-hidden="true" className="size-3.5" />
						</button>
					) : null}
					{['failed', 'paused'].includes(upload.status) ? (
						<button
							aria-label={t('transfers:widget.resumeUploadAria', { name: upload.name })}
							className={widgetIconButton()}
							onClick={() => void manager.resumeUpload(upload.id)}
							title={t('transfers:widget.resumeTitle')}
							type="button"
						>
							<Play aria-hidden="true" className="size-3.5" />
						</button>
					) : null}
					<button
						aria-label={t('transfers:widget.cancelUploadAria', { name: upload.name })}
						className={widgetIconButton()}
						onClick={() => void manager.cancelUpload(upload.id)}
						title={t('common:actions.cancel')}
						type="button"
					>
						<X aria-hidden="true" className="size-3.5" />
					</button>
				</div>
			</div>
			<div
				className={`h-1.5 overflow-hidden rounded-full bg-[var(--fb-surface-2)] ${WIDGET_SURFACE_MOTION} ${
					compact ? 'mt-1' : 'mt-1.5'
				}`}
			>
				<div
					className="h-full rounded-full bg-[var(--fb-accent)] transition-[width] duration-300 ease-out motion-reduce:transition-none"
					style={{
						width: `${Math.min(100, upload.totalBytes ? (upload.loadedBytes / upload.totalBytes) * 100 : 0)}%`
					}}
				/>
			</div>
		</div>
	)
}

function ResumeUploadsPrompt({
	count,
	onDismiss,
	onResume
}: {
	count: number
	onDismiss: () => void
	onResume: () => void
}) {
	const { t } = useTranslation('transfers', { i18n })
	const narrow = useNarrowViewport()
	return createPortal(
		<ResponsiveDialog label={t('resumePrompt.label')} narrow={narrow} onClose={onDismiss}>
			<div
				className={`w-[min(400px,100%)] rounded-[calc(var(--fb-radius)+6px)] bg-[var(--fb-surface)] p-6 shadow-[0_24px_60px_color-mix(in_oklch,var(--fb-text)_28%,transparent)] ${WIDGET_SURFACE_MOTION}`}
			>
				<h2 className="m-0 text-[17px] font-bold">{t('resumePrompt.title')}</h2>
				<p className="mt-2 text-[14px] leading-relaxed text-[var(--fb-muted)]">
					{t('resumePrompt.message', { count })}
				</p>
				<div className="mt-6 flex flex-wrap justify-end gap-2">
					<button className={widgetTextButton()} onClick={onDismiss} type="button">
						{t('resumePrompt.dismiss')}
					</button>
					<button className={widgetPrimaryButton()} onClick={onResume} type="button">
						{t('resumePrompt.confirm')}
					</button>
				</div>
			</div>
		</ResponsiveDialog>,
		document.body
	)
}

const fallbackTransferManager = new TransferManager()

function widgetIconButton() {
	return `grid size-8 place-items-center rounded-[calc(var(--fb-radius)-2px)] border border-transparent bg-transparent text-[var(--fb-muted)] outline-none hover:bg-[var(--fb-surface-2)] hover:text-[var(--fb-text)] focus-visible:ring-[3px] focus-visible:ring-[color-mix(in_oklch,var(--fb-accent)_22%,transparent)] ${WIDGET_TOUCH_CONTROL} ${WIDGET_CONTROL_MOTION}`
}

function widgetTextButton() {
	return `inline-flex h-9 items-center justify-center rounded-[var(--fb-radius)] border border-[var(--fb-border)] bg-[var(--fb-surface)] px-3.5 text-[13px] font-semibold text-[var(--fb-text)] outline-none hover:bg-[var(--fb-surface-2)] focus-visible:ring-[3px] focus-visible:ring-[color-mix(in_oklch,var(--fb-accent)_22%,transparent)] ${WIDGET_TOUCH_CONTROL} ${WIDGET_CONTROL_MOTION}`
}

function widgetPrimaryButton() {
	return `inline-flex h-9 items-center justify-center rounded-[var(--fb-radius)] border border-transparent bg-[var(--fb-accent)] px-3.5 text-[13px] font-semibold text-[var(--fb-surface)] outline-none hover:bg-[color-mix(in_oklch,var(--fb-accent)_88%,var(--fb-text))] focus-visible:ring-[3px] focus-visible:ring-[color-mix(in_oklch,var(--fb-accent)_22%,transparent)] ${WIDGET_TOUCH_CONTROL} ${WIDGET_CONTROL_MOTION}`
}

function isVisibleUpload(upload: UploadTransfer): boolean {
	return ['queued', 'uploading', 'failed', 'paused'].includes(upload.status)
}

function getActiveUploadGroups(uploads: UploadTransfer[]): ActiveUploadGroup[] {
	const groups = new Map<string, ActiveUploadGroup>()

	for (const upload of uploads) {
		if (!upload.group) {
			continue
		}

		const existing = groups.get(upload.group.id) ?? {
			group: upload.group,
			uploads: [],
			activeUploads: [],
			completedCount: 0
		}
		existing.uploads.push(upload)
		if (upload.status === 'completed') {
			existing.completedCount += 1
		}
		if (isVisibleUpload(upload)) {
			existing.activeUploads.push(upload)
		}
		groups.set(upload.group.id, existing)
	}

	return Array.from(groups.values()).filter((group) => group.activeUploads.length > 0)
}

function formatUploadGroupSummary(group: ActiveUploadGroup, t: TFunction<['transfers', 'common']>): string {
	const folders = group.group.createdFolders
	const files = t('transfers:groupSummary.files', {
		completed: group.completedCount,
		total: group.group.totalFiles,
		count: group.group.totalFiles
	})
	if (folders <= 0) {
		return files
	}

	return t('transfers:groupSummary.withFolders', { files, folders, count: folders })
}

function formatUploadStatus(upload: UploadTransfer, t: TFunction<['transfers', 'common']>): string {
	const knownStatuses = new Set(['queued', 'uploading', 'failed', 'paused', 'completed'])
	const statusLabel = knownStatuses.has(upload.status)
		? t(`transfers:status.${upload.status as 'queued' | 'uploading' | 'failed' | 'paused' | 'completed'}`)
		: upload.status

	if (upload.status === 'failed' && upload.error) {
		return t('transfers:status.failedWithError', { status: statusLabel, error: upload.error })
	}

	if (
		upload.status !== 'uploading' ||
		typeof upload.bytesPerSecond !== 'number' ||
		!Number.isFinite(upload.bytesPerSecond) ||
		upload.bytesPerSecond <= 0
	) {
		return statusLabel
	}

	return t('transfers:status.uploadingWithSpeed', {
		status: statusLabel,
		speed: formatTransferBytes(upload.bytesPerSecond)
	})
}

function formatTransferBytes(bytes: number): string {
	const units = ['B', 'KB', 'MB', 'GB', 'TB']
	let value = Math.max(0, bytes)
	let unitIndex = 0

	while (value >= 1024 && unitIndex < units.length - 1) {
		value /= 1024
		unitIndex += 1
	}

	const formatted = unitIndex === 0 || value >= 10 ? Math.round(value).toString() : value.toFixed(1)
	return `${formatted} ${units[unitIndex]}`
}

function formatDownloadReadyLabel(download: BulkDownloadJob, t: TFunction<['transfers', 'common']>): string {
	const expiresIn = download.expiresAt ? formatExpiresIn(download.expiresAt, t) : undefined
	if (download.fileName) {
		return expiresIn
			? t('transfers:download.readyNamedWithExpiry', { name: download.fileName, expiresIn })
			: t('transfers:download.readyNamed', { name: download.fileName })
	}

	return expiresIn
		? t('transfers:download.readyWithExpiry', { expiresIn })
		: t('transfers:download.ready')
}

function formatExpiresIn(expiresAt: string, t: TFunction<['transfers', 'common']>): string | undefined {
	const remainingMs = Date.parse(expiresAt) - Date.now()
	if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
		return undefined
	}

	if (remainingMs < 60 * 60 * 1000) {
		return t('transfers:download.minutes', { count: Math.ceil(remainingMs / (60 * 1000)) })
	}

	if (remainingMs < 24 * 60 * 60 * 1000) {
		return t('transfers:download.hours', { count: Math.ceil(remainingMs / (60 * 60 * 1000)) })
	}

	return t('transfers:download.days', { count: Math.ceil(remainingMs / (24 * 60 * 60 * 1000)) })
}

export function triggerBrowserDownload(url: string, filename?: string): void {
	if (typeof document === 'undefined') return
	const anchor = document.createElement('a')
	anchor.href = url
	anchor.download = filename ?? ''
	anchor.rel = 'noopener noreferrer'
	anchor.style.display = 'none'
	document.body.appendChild(anchor)
	anchor.click()
	anchor.remove()
}

export function completePreparedDownload(
	manager: Pick<TransferManager, 'dismissDownload'>,
	job: BulkDownloadJob,
	filename?: string
): void {
	if (job.status !== 'ready' || !job.url) return
	triggerBrowserDownload(job.url, filename)
	if (job.url.startsWith('blob:')) {
		setTimeout(() => manager.dismissDownload(job.id), 1000)
	} else {
		manager.dismissDownload(job.id)
	}
}
