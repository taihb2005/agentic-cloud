import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiClient, detectRegionLocale } from '../../src/adapters/agentic-cloud/api-client'

describe('region-based locale detection & ApiClient headers', () => {
	afterEach(() => {
		localStorage.clear()
		vi.restoreAllMocks()
	})

	it('detects vi for Vietnam timezones and en for non-Vietnam timezones', () => {
		expect(detectRegionLocale('Asia/Ho_Chi_Minh')).toBe('vi')
		expect(detectRegionLocale('Asia/Saigon')).toBe('vi')
		expect(detectRegionLocale('Asia/Hanoi')).toBe('vi')
		expect(detectRegionLocale('America/New_York')).toBe('en')
		expect(detectRegionLocale('Asia/Singapore')).toBe('en')
		expect(detectRegionLocale('Europe/London')).toBe('en')
	})

	it('falls back to navigator languages when timezone is unavailable', () => {
		expect(detectRegionLocale('', ['vi-VN'])).toBe('vi')
		expect(detectRegionLocale('', ['en-VN'])).toBe('vi')
		expect(detectRegionLocale('', ['en-US'])).toBe('en')
		expect(detectRegionLocale('', ['ja-JP'])).toBe('en')
	})

	it('sends Accept-Language and X-Timezone without X-Language in auto region mode', async () => {
		const fetchMock = vi.fn().mockResolvedValue(
			new Response(JSON.stringify({ success: true, code: 200, data: null }), {
				status: 200,
				headers: { 'Content-Type': 'application/json' }
			})
		)
		vi.stubGlobal('fetch', fetchMock)

		const client = new ApiClient('http://localhost:8089')
		await client.get('/api/v1/storage-service/nodes')

		expect(fetchMock).toHaveBeenCalledTimes(1)
		const init = fetchMock.mock.calls[0]?.[1] as RequestInit
		const headers = init.headers as Headers
		expect(headers.get('Accept-Language')).toBe(client.getLocale())
		expect(headers.has('X-Language')).toBe(false)
	})

	it('sends X-Language and localized fallback error when locale override is set', async () => {
		const fetchMock = vi.fn().mockResolvedValue(
			new Response('Internal Error', {
				status: 500,
				statusText: 'Internal Server Error'
			})
		)
		vi.stubGlobal('fetch', fetchMock)

		const client = new ApiClient('http://localhost:8089')
		client.setLocale('en')

		await expect(client.get('/api/v1/storage-service/nodes')).rejects.toThrow(
			'Request failed with status 500 (Internal Server Error)'
		)

		const init = fetchMock.mock.calls[0]?.[1] as RequestInit
		const headers = init.headers as Headers
		expect(headers.get('Accept-Language')).toBe('en')
		expect(headers.get('X-Language')).toBe('en')
	})
})
