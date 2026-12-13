import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { InMemoryFileBrowserAdapter } from '@/adapters/in-memory'
import { FileBrowser } from '@/components/file-browser'
import { i18n } from '@/i18n'
import { FileBrowserProvider } from '@/transfers/file-browser-provider'

async function createSeededAdapter() {
	const adapter = new InMemoryFileBrowserAdapter()
	await adapter.createFolder?.('/docs')
	await adapter.upload('/docs/spec.txt', new File(['spec'], 'spec.txt', { type: 'text/plain' }))
	await adapter.upload('/notes.txt', new File(['hello world'], 'notes.txt', { type: 'text/plain' }))
	await adapter.upload('/readme.md', new File(['# readme'], 'readme.md', { type: 'text/markdown' }))
	return adapter
}

describe('FileBrowser menu and immediate download UX', () => {
	beforeEach(async () => {
		await i18n.changeLanguage('vi')
	})

	afterEach(() => {
		vi.restoreAllMocks()
	})

	test('clicking ... opens menu without ticking/selecting the node and allows deleting it directly', async () => {
		const user = userEvent.setup()
		const adapter = await createSeededAdapter()

		render(
			<FileBrowserProvider>
				<FileBrowser adapter={adapter} />
			</FileBrowserProvider>
		)

		await screen.findByText('notes.txt')

		const checkbox = screen.getByRole('checkbox', { name: 'Chọn notes.txt' })
		expect(checkbox).toHaveAttribute('aria-checked', 'false')

		await user.click(screen.getByRole('button', { name: 'Thêm thao tác cho notes.txt' }))

		// Menu opens without ticking the checkbox
		expect(screen.getByRole('menu')).toBeInTheDocument()
		expect(checkbox).toHaveAttribute('aria-checked', 'false')

		// Deleting from the menu targets the unticked node directly
		await user.click(screen.getByRole('menuitem', { name: 'Xóa' }))
		const dialog = await screen.findByRole('dialog', { name: 'Xóa các mục đã chọn' })
		expect(dialog).toHaveTextContent('notes.txt')

		await user.click(screen.getByRole('button', { name: 'Xóa đã chọn' }))
		await waitFor(() => {
			expect(screen.queryByText('notes.txt')).not.toBeInTheDocument()
		})
	})

	test('clicking Tải xuống immediately downloads a single file without extra clicks', async () => {
		const user = userEvent.setup()
		const adapter = await createSeededAdapter()
		const signedUrlSpy = vi.spyOn(adapter, 'signedUrl').mockResolvedValue('https://cdn.example.com/notes.txt')

		const clickedDownloads: Array<{ href: string; download: string }> = []
		vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
			clickedDownloads.push({
				href: this.getAttribute('href') ?? '',
				download: this.download
			})
		})

		render(
			<FileBrowserProvider>
				<FileBrowser adapter={adapter} />
			</FileBrowserProvider>
		)

		await screen.findByText('notes.txt')

		await user.click(screen.getByRole('button', { name: 'Thêm thao tác cho notes.txt' }))
		expect(screen.getByRole('checkbox', { name: 'Chọn notes.txt' })).toHaveAttribute('aria-checked', 'false')

		await user.click(screen.getByRole('menuitem', { name: 'Tải xuống' }))

		await waitFor(() => {
			expect(signedUrlSpy).toHaveBeenCalledWith('/notes.txt')
			expect(clickedDownloads).toHaveLength(1)
		})
		expect(clickedDownloads[0]).toEqual({
			href: 'https://cdn.example.com/notes.txt',
			download: 'notes.txt'
		})
		expect(screen.queryByLabelText('Mở tệp tải xuống đã chuẩn bị')).not.toBeInTheDocument()
	})

	test('clicking Tải xuống on an unticked folder immediately downloads a zip archive', async () => {
		const user = userEvent.setup()
		const adapter = await createSeededAdapter()

		const clickedDownloads: Array<{ href: string; download: string }> = []
		vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
			clickedDownloads.push({
				href: this.getAttribute('href') ?? '',
				download: this.download
			})
		})

		render(
			<FileBrowserProvider>
				<FileBrowser adapter={adapter} />
			</FileBrowserProvider>
		)

		await screen.findByText('docs')

		await user.click(screen.getByRole('button', { name: 'Thêm thao tác cho docs' }))
		expect(screen.getByRole('checkbox', { name: 'Chọn docs' })).toHaveAttribute('aria-checked', 'false')

		await user.click(screen.getByRole('menuitem', { name: 'Tải xuống' }))

		await waitFor(() => {
			expect(clickedDownloads).toHaveLength(1)
		})
		expect(clickedDownloads[0].download).toBe('docs.zip')
		expect(clickedDownloads[0].href).not.toBe('')
	})

	test('in list view, clicking item name or row never ticks the node; only clicking the checkbox ticks/unticks it', async () => {
		const user = userEvent.setup()
		const adapter = await createSeededAdapter()

		render(
			<FileBrowserProvider>
				<FileBrowser adapter={adapter} />
			</FileBrowserProvider>
		)

		await screen.findByText('notes.txt')

		const notesCheckbox = screen.getByRole('checkbox', { name: 'Chọn notes.txt' })
		const readmeCheckbox = screen.getByRole('checkbox', { name: 'Chọn readme.md' })

		// Tick readme.md explicitly via its checkbox
		await user.click(readmeCheckbox)
		expect(readmeCheckbox).toHaveAttribute('aria-checked', 'true')
		expect(notesCheckbox).toHaveAttribute('aria-checked', 'false')

		// Click notes.txt name button -> should NOT tick notes.txt and should NOT clear readme.md
		await user.click(screen.getByRole('button', { name: 'notes.txt' }))
		expect(notesCheckbox).toHaveAttribute('aria-checked', 'false')
		expect(readmeCheckbox).toHaveAttribute('aria-checked', 'true')

		// Click the table row itself -> still should NOT tick notes.txt
		const notesRow = screen.getByRole('button', { name: 'notes.txt' }).closest('tr')
		if (!notesRow) throw new Error('Expected notes.txt row')
		await user.click(notesRow)
		expect(notesCheckbox).toHaveAttribute('aria-checked', 'false')
		expect(readmeCheckbox).toHaveAttribute('aria-checked', 'true')

		// Double-click opens preview without ticking notes.txt
		await user.dblClick(notesRow)
		const backBtn = await screen.findByRole('button', { name: 'Quay lại thư mục' })
		expect(backBtn).toBeInTheDocument()

		// Return from preview and verify notes.txt remained unticked, then toggle via checkbox
		await user.click(backBtn)
		const refreshedNotesCheckbox = await screen.findByRole('checkbox', { name: 'Chọn notes.txt' })
		expect(refreshedNotesCheckbox).toHaveAttribute('aria-checked', 'false')
		await user.click(refreshedNotesCheckbox)
		expect(refreshedNotesCheckbox).toHaveAttribute('aria-checked', 'true')
		await user.click(refreshedNotesCheckbox)
		expect(refreshedNotesCheckbox).toHaveAttribute('aria-checked', 'false')
	})

	test('in grid view, clicking card body or name never ticks the node; only clicking its checkbox ticks/unticks it', async () => {
		const user = userEvent.setup()
		const adapter = await createSeededAdapter()

		render(
			<FileBrowserProvider>
				<FileBrowser adapter={adapter} initialView="grid" />
			</FileBrowserProvider>
		)

		await screen.findByText('notes.txt')

		const notesCheckbox = screen.getByRole('checkbox', { name: 'Chọn notes.txt' })
		expect(notesCheckbox).toHaveAttribute('aria-checked', 'false')

		// Click card name & card container -> should NOT tick
		await user.click(screen.getByRole('button', { name: 'notes.txt' }))
		expect(notesCheckbox).toHaveAttribute('aria-checked', 'false')

		const card = screen.getByRole('button', { name: 'notes.txt' }).closest('[role="gridcell"]')
		if (!card) throw new Error('Expected notes.txt gridcell')
		await user.click(card)
		expect(notesCheckbox).toHaveAttribute('aria-checked', 'false')

		// Click card checkbox -> ticks and unticks cleanly
		await user.click(notesCheckbox)
		expect(notesCheckbox).toHaveAttribute('aria-checked', 'true')
		await user.click(notesCheckbox)
		expect(notesCheckbox).toHaveAttribute('aria-checked', 'false')
	})
})
