import { FileBrowserAdapterError, type FileBrowserUploadOptions } from '../../core/types'
import { getFileBrowserBasename, getFileBrowserDirname, joinFileBrowserPath } from '../../core/path'
import { getActiveLocale, i18n, type SupportedLocale } from '../../i18n'

/**
 * Tải tệp trực tiếp lên URL đã ký (MinIO/S3) với theo dõi tiến trình và hủy qua AbortSignal.
 */
export async function putToPresignedUrl(
	url: string,
	file: File,
	opts?: FileBrowserUploadOptions,
	locale?: SupportedLocale
): Promise<void> {
	const t = i18n.getFixedT(locale ?? getActiveLocale(i18n), 'adapters')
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
				reject(new FileBrowserAdapterError('access_denied', t('share.uploadFailedStatus', { status: xhr.status })))
			}
		}

		xhr.onerror = () => {
			reject(new FileBrowserAdapterError('access_denied', t('share.uploadNetworkError')))
		}

		xhr.onabort = () => {
			reject(new FileBrowserAdapterError('aborted', t('share.uploadAborted')))
		}

		xhr.send(file)
	})
}

/**
 * Tạo đường dẫn duy nhất khi gặp trùng tên ở chế độ keep-both.
 */
export function nextAvailableSharePath(
	path: string,
	hasPath: (candidate: string) => boolean,
	startIndex = 1,
	locale?: SupportedLocale
): string {
	const dir = getFileBrowserDirname(path)
	const basename = getFileBrowserBasename(path)
	const dotIndex = basename.lastIndexOf('.')
	const hasExtension = dotIndex > 0
	const rawStem = hasExtension ? basename.slice(0, dotIndex) : basename
	const stem = rawStem.replace(/\s+\(\d+\)$/, '')
	const extension = hasExtension ? basename.slice(dotIndex) : ''

	for (let index = startIndex; index < Number.MAX_SAFE_INTEGER; index += 1) {
		const candidate = joinFileBrowserPath(dir, `${stem} (${index})${extension}`)
		if (!hasPath(candidate)) {
			return candidate
		}
	}

	const t = i18n.getFixedT(locale ?? getActiveLocale(i18n), 'adapters')
	throw new FileBrowserAdapterError('conflict', t('share.allocateNameFailed', { path }))
}
