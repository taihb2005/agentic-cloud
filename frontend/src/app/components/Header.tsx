import React from 'react'
import { Bot, Cloud, Loader2, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useOptionalAgentChat } from '../context/AgentChatContext'

export const Header: React.FC<{
	onOpenDemoSettings?: () => void
	isSidebarOpen?: boolean
	onToggleSidebar?: () => void
}> = ({ isSidebarOpen = true, onToggleSidebar }) => {
	const { user, logout } = useAuth()
	const agentChat = useOptionalAgentChat()

	return (
		<header className="flex h-14 items-center justify-between border-b border-[var(--fb-border)] bg-[var(--fb-surface)] px-4 sm:px-6">
			<div className="flex items-center gap-3">
				{onToggleSidebar && (
					<button
						type="button"
						onClick={onToggleSidebar}
						aria-label={isSidebarOpen ? 'Đóng thanh bên' : 'Mở thanh bên'}
						aria-expanded={isSidebarOpen}
						title={isSidebarOpen ? 'Đóng thanh bên' : 'Mở thanh bên'}
						className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--fb-border)] bg-[var(--fb-surface)] text-[var(--fb-muted)] transition-colors hover:bg-[var(--fb-surface-2)] hover:text-[var(--fb-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
					>
						{isSidebarOpen ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />}
					</button>
				)}
				<div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--fb-accent)] text-white">
					<Cloud className="size-5" />
				</div>
				<h1 className="text-base font-bold tracking-tight text-[var(--fb-text)]">
					Agentic Cloud
				</h1>
			</div>

			<div className="flex items-center gap-2.5 sm:gap-3">
				{agentChat && (
					<button
						type="button"
						onClick={agentChat.toggleDrawer}
						aria-pressed={agentChat.isDrawerOpen}
						title="Mở Trợ lý AI (Ctrl+K)"
						className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] ${
							agentChat.isDrawerOpen
								? 'border-[var(--fb-accent)] bg-[var(--fb-accent)] text-white hover:bg-[var(--fb-accent-hover)]'
								: 'border-[var(--fb-border)] bg-[var(--fb-surface)] text-[var(--fb-text)] hover:border-[var(--fb-accent)] hover:bg-[var(--fb-accent-soft)] hover:text-[var(--fb-accent)]'
						}`}
					>
						{agentChat.isSending ? (
							<Loader2 className="size-4 animate-spin" />
						) : (
							<Bot className="size-4" />
						)}
						<span>Trợ lý</span>
						<kbd
							className={`hidden rounded px-1.5 py-0.5 font-mono text-[10px] md:inline-block ${
								agentChat.isDrawerOpen
									? 'bg-white/20 text-white'
									: 'bg-[var(--fb-surface-2)] text-[var(--fb-muted)] ring-1 ring-[var(--fb-border)]'
							}`}
						>
							Ctrl+K
						</kbd>
					</button>
				)}

				{user && (
					<div className="flex items-center gap-2.5 sm:gap-3">
						<div className="hidden text-right sm:block">
							<div className="text-sm font-semibold leading-tight text-[var(--fb-text)]">
								{user.username}
							</div>
							<div className="text-xs text-[var(--fb-muted)]">
								{user.email}
							</div>
						</div>
						<div
							aria-hidden="true"
							className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--fb-accent-soft)] text-xs font-semibold text-[var(--fb-accent)]"
						>
							{user.username.charAt(0).toUpperCase()}
						</div>
						<button
							type="button"
							onClick={logout}
							title="Đăng xuất"
							className="inline-flex h-8 items-center rounded-lg border border-[var(--fb-border)] bg-[var(--fb-surface)] px-3 text-xs font-semibold text-[var(--fb-muted)] transition-colors hover:bg-[var(--fb-surface-2)] hover:text-[var(--fb-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
						>
							Đăng xuất
						</button>
					</div>
				)}
			</div>
		</header>
	)
}
