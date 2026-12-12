import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ChatMessageBubble } from '@/app/components/agent/ChatMessageBubble'
import { AgentChatProvider } from '@/app/context/AgentChatContext'
import { AuthProvider } from '@/app/context/AuthContext'
import { NotificationProvider } from '@/app/context/NotificationContext'
import { i18n } from '@/i18n'

function renderBubble(
	content: string,
	role: 'ASSISTANT' | 'USER' = 'ASSISTANT',
	onNavigateToNode = vi.fn()
) {
	return {
		onNavigateToNode,
		...render(
			<NotificationProvider>
				<AuthProvider>
					<AgentChatProvider currentPath="/" onNavigateToNode={onNavigateToNode}>
						<ChatMessageBubble
							message={{
								id: 'msg-1',
								role,
								content
							}}
							turnAuditActions={[]}
							proposalStatuses={{}}
							undoingIds={new Set()}
							isSending={false}
							onApproveProposal={vi.fn()}
							onRejectProposal={vi.fn()}
							onUndoTurn={vi.fn()}
						/>
					</AgentChatProvider>
				</AuthProvider>
			</NotificationProvider>
		)
	}
}

describe('Agent chat content rendering (Markdown, TXT, Code)', () => {
	beforeEach(async () => {
		await i18n.changeLanguage('vi')
	})

	afterEach(() => {
		vi.restoreAllMocks()
	})

	test('renders GFM Markdown: headings, bold, inline code, tables, task lists, strikethrough, and internal node links', async () => {
		const user = userEvent.setup()
		const md = [
			'## Kết quả kiểm tra',
			'',
			'- [x] Đã tìm thấy **báo cáo**: `report.pdf`',
			'- [ ] ~~Bản nháp cũ~~',
			'',
			'| Tên tệp | Loại |',
			'| :--- | ---: |',
			'| [TaiLieu.pdf](/n/42) | PDF |'
		].join('\n')

		const { onNavigateToNode } = renderBubble(md)

		expect(screen.getByRole('heading', { level: 2, name: 'Kết quả kiểm tra' })).toBeInTheDocument()
		expect(screen.getByText('báo cáo', { selector: 'strong' })).toBeInTheDocument()
		expect(screen.getByText('report.pdf', { selector: 'code' })).toBeInTheDocument()
		expect(screen.getByText('Bản nháp cũ', { selector: 'del' })).toBeInTheDocument()

		const checkboxes = screen.getAllByRole('checkbox')
		expect(checkboxes).toHaveLength(2)
		expect(checkboxes[0]).toBeChecked()
		expect(checkboxes[1]).not.toBeChecked()

		const table = screen.getByRole('table')
		expect(table).toBeInTheDocument()

		const nodeLink = screen.getByRole('link', { name: 'TaiLieu.pdf' })
		await user.click(nodeLink)
		expect(onNavigateToNode).toHaveBeenCalledWith('42')
	})

	test('renders fenced code blocks with Prism syntax highlighting, language badge, and per-block copy button', async () => {
		const user = userEvent.setup()
		const writeText = vi.fn().mockResolvedValue(undefined)
		Object.defineProperty(navigator, 'clipboard', {
			value: { writeText },
			configurable: true
		})

		const codeMsg = [
			'Đoạn mã mẫu:',
			'```ts',
			'const total: number = 42',
			'```'
		].join('\n')

		const { container } = renderBubble(codeMsg)

		expect(screen.getByText('TS')).toBeInTheDocument()
		expect(container.querySelector('code.language-typescript')).toBeInTheDocument()
		expect(container.querySelector('.token.keyword')).toBeInTheDocument()

		await user.click(screen.getByTitle('Sao chép đoạn mã'))
		expect(writeText).toHaveBeenCalledWith('const total: number = 42')
		expect(await screen.findByText('Đã chép')).toBeInTheDocument()
	})

	test('renders plain text (txt/log) fenced blocks and multiline plain text preserving line breaks', () => {
		const txtMsg = [
			'Nội dung tệp ghi chú:',
			'```txt',
			'Dòng 1: Khởi tạo dịch vụ',
			'  Dòng 2: Đã thụt lề',
			'```'
		].join('\n')

		renderBubble(txtMsg)

		expect(screen.getByText('TXT')).toBeInTheDocument()
		expect(screen.getByText(/Dòng 1: Khởi tạo dịch vụ/)).toBeInTheDocument()
		expect(screen.getByText(/Dòng 2: Đã thụt lề/)).toBeInTheDocument()
	})

	test('renders standalone JSON payloads as formatted JSON code block and renders code inside USER messages', () => {
		renderBubble('{"status":"ok","count":3}', 'ASSISTANT')
		expect(screen.getByText('JSON')).toBeInTheDocument()
		expect(screen.getByText(/"status"/)).toBeInTheDocument()

		renderBubble('Kiểm tra hàm `resolveName()`:\n```py\nprint("hi")\n```', 'USER')
		expect(screen.getByText('PY')).toBeInTheDocument()
		expect(screen.getByText('resolveName()', { selector: 'code' })).toBeInTheDocument()
	})
})
