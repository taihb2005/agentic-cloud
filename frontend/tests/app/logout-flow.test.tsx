import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { apiClient } from '@/adapters/agentic-cloud/api-client'
import { Header } from '@/app/components/Header'
import { AuthProvider } from '@/app/context/AuthContext'
import { NotificationProvider } from '@/app/context/NotificationContext'
import { i18n } from '@/i18n'

function seedAuthenticatedSession() {
	apiClient.setSession({
		access_token: 'test-access-token',
		refresh_token: 'test-refresh-token',
		user_id: 'u1',
		username: 'minh',
		email: 'minh@example.com',
		roles: ['USER']
	})
}

describe('Logout confirmation and notification flow', () => {
	beforeEach(async () => {
		localStorage.clear()
		await i18n.changeLanguage('vi')
		seedAuthenticatedSession()
		vi.spyOn(apiClient, 'getMe').mockResolvedValue({
			success: true,
			code: 200,
			data: {
				id: 'u1',
				username: 'minh',
				email: 'minh@example.com'
			}
		})
		vi.spyOn(apiClient, 'getUserQuota').mockResolvedValue({
			success: true,
			code: 200,
			data: {
				user_id: 'u1',
				storage_prefix: 'users/minh',
				storage_bucket_name: 'bucket',
				storage_max_quota_bytes: 1000,
				storage_current_quota_bytes: 100,
				root_node_id: '1',
				root_node_name: 'root',
				root_node_path: '/'
			}
		})
	})

	afterEach(() => {
		vi.restoreAllMocks()
		localStorage.clear()
	})

	test('opens confirm modal on logout click and keeps session when cancelled or Escape pressed', async () => {
		const user = userEvent.setup()
		const clearSessionSpy = vi.spyOn(apiClient, 'clearSession')

		render(
			<NotificationProvider>
				<AuthProvider>
					<Header />
				</AuthProvider>
			</NotificationProvider>
		)

		const logoutBtn = await screen.findByRole('button', { name: 'Đăng xuất' })
		await user.click(logoutBtn)

		const dialog = await screen.findByRole('dialog')
		expect(within(dialog).getByText('Xác nhận đăng xuất')).toBeInTheDocument()
		expect(within(dialog).getByText(/tài khoản minh/i)).toBeInTheDocument()
		expect(clearSessionSpy).not.toHaveBeenCalled()

		// Cancel via button
		await user.click(within(dialog).getByRole('button', { name: 'Ở lại' }))
		await waitFor(() => {
			expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
		})
		expect(clearSessionSpy).not.toHaveBeenCalled()
		expect(screen.queryByText('Đăng xuất thành công')).not.toBeInTheDocument()

		// Open again and cancel via Escape
		await user.click(screen.getByRole('button', { name: 'Đăng xuất' }))
		await screen.findByRole('dialog')
		await user.keyboard('{Escape}')
		await waitFor(() => {
			expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
		})
		expect(clearSessionSpy).not.toHaveBeenCalled()
	})

	test('logs out and shows top-left success toast after confirmation', async () => {
		const user = userEvent.setup()
		const clearSessionSpy = vi.spyOn(apiClient, 'clearSession')

		render(
			<NotificationProvider>
				<AuthProvider>
					<Header />
				</AuthProvider>
			</NotificationProvider>
		)

		await user.click(await screen.findByRole('button', { name: 'Đăng xuất' }))
		const dialog = await screen.findByRole('dialog')
		await user.click(within(dialog).getByRole('button', { name: 'Đăng xuất' }))

		await waitFor(() => {
			expect(clearSessionSpy).toHaveBeenCalledTimes(1)
		})

		const statusToast = await screen.findByRole('status')
		expect(within(statusToast).getByText('Đăng xuất thành công')).toBeInTheDocument()
		expect(within(statusToast).getByText('Bạn đã đăng xuất khỏi Agentic Cloud.')).toBeInTheDocument()
		expect(statusToast.parentElement).toHaveClass('top-5', 'left-5')
	})

	test('shows top-left error toast when logout fails', async () => {
		const user = userEvent.setup()
		vi.spyOn(apiClient, 'clearSession').mockImplementation(() => {
			throw new Error('Không thể xóa phiên đăng nhập')
		})

		render(
			<NotificationProvider>
				<AuthProvider>
					<Header />
				</AuthProvider>
			</NotificationProvider>
		)

		await user.click(await screen.findByRole('button', { name: 'Đăng xuất' }))
		const dialog = await screen.findByRole('dialog')
		await user.click(within(dialog).getByRole('button', { name: 'Đăng xuất' }))

		const alertToast = await screen.findByRole('alert')
		expect(within(alertToast).getByText('Đăng xuất thất bại')).toBeInTheDocument()
		expect(within(alertToast).getByText('Không thể xóa phiên đăng nhập')).toBeInTheDocument()
		expect(alertToast.parentElement).toHaveClass('top-5', 'left-5')
	})
})
