import React, { useEffect, useRef, useState } from 'react'
import { FileSearch, FolderOpen, FolderPlus, FolderSearch, Loader2, SendHorizontal, Square, Star, X } from 'lucide-react'
import type { SendMessageOptions } from '../../context/AgentChatContext'

const QUICK_PROMPTS = [
	{
		label: 'Liệt kê các tệp trong thư mục hiện tại',
		icon: FolderSearch
	},
	{
		label: 'Tạo thư mục mới tên là Dự án 2026',
		icon: FolderPlus
	},
	{
		label: 'Tìm các tài liệu quan trọng của tôi',
		icon: FileSearch
	},
	{
		label: 'Xem danh sách tệp đã gắn sao',
		icon: Star
	}
] as const

export const ChatComposer: React.FC<{
	currentPath: string
	isSending: boolean
	isCancelling?: boolean
	showSuggestions: boolean
	onSend: (text: string, options?: SendMessageOptions) => Promise<void>
	onCancel?: () => void | Promise<void>
}> = ({ currentPath, isSending, isCancelling = false, showSuggestions, onSend, onCancel }) => {
	const [input, setInput] = useState('')
	const [attachPath, setAttachPath] = useState(true)
	const textareaRef = useRef<HTMLTextAreaElement | null>(null)

	useEffect(() => {
		const el = textareaRef.current
		if (!el) return
		el.style.height = 'auto'
		el.style.height = `${Math.min(el.scrollHeight, 140)}px`
	}, [input])

	const submitMessage = async (textToSend?: string) => {
		const value = (textToSend ?? input).trim()
		if (!value || isSending) return
		if (!textToSend) {
			setInput('')
		}
		await onSend(value, {
			includeCurrentPath: attachPath && currentPath !== '/'
		})
	}

	const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
		if (event.key === 'Enter' && !event.shiftKey) {
			event.preventDefault()
			void submitMessage()
		}
	}

	return (
		<div className="border-t border-[var(--fb-border)] bg-[var(--fb-surface)] p-3">
			{showSuggestions && (
				<div className="mb-2.5 flex flex-wrap gap-1.5">
					{QUICK_PROMPTS.map((item) => {
						const Icon = item.icon
						return (
							<button
								key={item.label}
								type="button"
								disabled={isSending}
								onClick={() => void submitMessage(item.label)}
								className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--fb-border)] bg-[var(--fb-surface-2)] px-2.5 py-1.5 text-left text-[11px] font-medium text-[var(--fb-text)] transition-colors hover:border-[var(--fb-accent)] hover:bg-[var(--fb-accent-soft)] hover:text-[var(--fb-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] disabled:opacity-50"
							>
								<Icon className="size-3.5 shrink-0 text-[var(--fb-accent)]" />
								<span>{item.label}</span>
							</button>
						)
					})}
				</div>
			)}

			{currentPath !== '/' && (
				<div className="mb-2 flex items-center justify-between gap-2">
					<button
						type="button"
						onClick={() => setAttachPath((prev) => !prev)}
						className={`inline-flex max-w-full items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] ${
							attachPath
								? 'bg-[var(--fb-accent-soft)] text-[var(--fb-accent)] ring-1 ring-[var(--fb-accent)]/30'
								: 'bg-[var(--fb-surface-2)] text-[var(--fb-muted)] hover:text-[var(--fb-text)]'
						}`}
						title={attachPath ? 'Nhấn để tắt đính kèm thư mục hiện tại' : 'Nhấn để đính kèm thư mục hiện tại'}
					>
						<FolderOpen className="size-3.5 shrink-0" />
						<span className="truncate">Ngữ cảnh: {currentPath}</span>
						{attachPath && <X className="size-3 shrink-0 opacity-70" />}
					</button>
				</div>
			)}

			<div className="flex items-end gap-2 rounded-xl border border-[var(--fb-border-strong)] bg-[var(--fb-bg)] p-2 transition-colors focus-within:border-[var(--fb-accent)] focus-within:bg-[var(--fb-surface)] focus-within:ring-2 focus-within:ring-[var(--fb-accent-soft)]">
				<textarea
					ref={textareaRef}
					rows={1}
					value={input}
					onChange={(e) => setInput(e.target.value)}
					onKeyDown={handleKeyDown}
					aria-label="Nhập yêu cầu cho trợ lý AI"
					placeholder="Nhập yêu cầu cho AI Agent..."
					disabled={isSending}
					className="max-h-36 min-h-[24px] flex-1 resize-none bg-transparent px-1.5 py-1 text-base text-[var(--fb-text)] placeholder:text-[var(--fb-muted)] focus:outline-none disabled:opacity-60 sm:text-xs"
				/>
				{isSending ? (
					<button
						type="button"
						disabled={isCancelling}
						onClick={() => void onCancel?.()}
						aria-label={isCancelling ? 'Đang hủy thực thi' : 'Hủy thực thi'}
						title={isCancelling ? 'Đang hủy và hoàn tác...' : 'Hủy thực thi (Esc)'}
						className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-600 text-white transition-colors hover:bg-rose-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] disabled:cursor-not-allowed disabled:opacity-60"
					>
						{isCancelling ? <Loader2 className="size-4 animate-spin" /> : <Square className="size-3.5 fill-current" />}
					</button>
				) : (
					<button
						type="button"
						disabled={!input.trim()}
						onClick={() => void submitMessage()}
						aria-label="Gửi tin nhắn"
						title="Gửi (Enter)"
						className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fb-accent)] text-white transition-colors hover:bg-[var(--fb-accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] disabled:cursor-not-allowed disabled:bg-[var(--fb-border-strong)] disabled:text-[var(--fb-muted)]"
					>
						<SendHorizontal className="size-4" />
					</button>
				)}
			</div>
			<p className="mt-1.5 text-[10px] text-[var(--fb-muted)]">
				{isSending
					? isCancelling
						? 'Đang dừng Agent và hoàn tác các thao tác đã chạy...'
						: 'Nhấn nút dừng hoặc Esc để hủy thực thi'
					: 'Enter để gửi, Shift+Enter để xuống dòng'}
			</p>
		</div>
	)
}
