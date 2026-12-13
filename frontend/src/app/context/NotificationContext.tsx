import React, { createContext, useContext, useState, useCallback, useRef, useEffect, useId } from 'react'
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { i18n } from '../../i18n'

export interface ToastItem {
	id: string
	type: 'success' | 'error' | 'warning' | 'info'
	message: string
	title?: string
	duration: number
}

export interface ConfirmOptions {
	title?: string
	message: string
	confirmText?: string
	cancelText?: string
	type?: 'danger' | 'warning' | 'info'
	icon?: React.ReactNode
}

interface NotificationContextType {
	showToast: (options: {
		type?: 'success' | 'error' | 'warning' | 'info'
		message: string
		title?: string
		duration?: number
	}) => void
	confirm: (options: ConfirmOptions) => Promise<boolean>
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined)

const ToastCard: React.FC<{
	toast: ToastItem
	onDismiss: (id: string) => void
}> = ({ toast, onDismiss }) => {
	const { t } = useTranslation('app', { i18n })
	const [progress, setProgress] = React.useState(100)

	React.useEffect(() => {
		const startTime = Date.now()
		const interval = setInterval(() => {
			const elapsed = Date.now() - startTime
			const remaining = Math.max(0, 100 - (elapsed / toast.duration) * 100)
			setProgress(remaining)
			if (remaining <= 0) {
				clearInterval(interval)
				onDismiss(toast.id)
			}
		}, 25)

		return () => clearInterval(interval)
	}, [toast.duration, toast.id, onDismiss])

	const config = {
		success: {
			border: 'border-emerald-200 dark:border-emerald-800/60',
			bg: 'bg-emerald-50/95 dark:bg-emerald-950/90',
			text: 'text-emerald-900 dark:text-emerald-100',
			subtext: 'text-emerald-700 dark:text-emerald-300',
			bar: 'bg-emerald-500',
			icon: <CheckCircle2 className="size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
		},
		error: {
			border: 'border-rose-200 dark:border-rose-800/60',
			bg: 'bg-rose-50/95 dark:bg-rose-950/90',
			text: 'text-rose-900 dark:text-rose-100',
			subtext: 'text-rose-700 dark:text-rose-300',
			bar: 'bg-rose-500',
			icon: <AlertCircle className="size-5 shrink-0 text-rose-600 dark:text-rose-400" />
		},
		warning: {
			border: 'border-amber-200 dark:border-amber-800/60',
			bg: 'bg-amber-50/95 dark:bg-amber-950/90',
			text: 'text-amber-900 dark:text-amber-100',
			subtext: 'text-amber-700 dark:text-amber-300',
			bar: 'bg-amber-500',
			icon: <AlertTriangle className="size-5 shrink-0 text-amber-600 dark:text-amber-400" />
		},
		info: {
			border: 'border-[var(--fb-border)]',
			bg: 'bg-[var(--fb-surface)]',
			text: 'text-[var(--fb-text)]',
			subtext: 'text-[var(--fb-muted)]',
			bar: 'bg-[var(--fb-accent)]',
			icon: <Info className="size-5 shrink-0 text-[var(--fb-accent)]" />
		}
	}[toast.type]

	return (
		<div
			role={toast.type === 'error' ? 'alert' : 'status'}
			aria-live={toast.type === 'error' ? 'assertive' : 'polite'}
			className={`fb-toast-animate pointer-events-auto relative flex w-80 max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border shadow-xl backdrop-blur-md transition-[transform,opacity] duration-200 ${config.bg} ${config.border}`}
			style={{
				animation: 'slideInFromLeft 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards'
			}}
		>
			<div className="flex items-start gap-3 p-3.5">
				{config.icon}
				<div className="flex-1 min-w-0">
					{toast.title && <div className={`text-xs font-bold ${config.text}`}>{toast.title}</div>}
					<div className={`text-xs font-medium leading-relaxed ${config.subtext}`}>{toast.message}</div>
				</div>
				<button
					type="button"
					onClick={() => onDismiss(toast.id)}
					aria-label={t('notifications.closeToast')}
					title={t('notifications.closeToast')}
					className="rounded-lg p-1 text-[var(--fb-muted)] transition-colors hover:bg-black/5 hover:text-[var(--fb-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] dark:hover:bg-white/10"
				>
					<X className="size-3.5" />
				</button>
			</div>

			{/* Thanh chạy đếm ngược (Progress countdown bar) */}
			<div className="h-1 w-full bg-black/5 dark:bg-white/10">
				<div
					className={`h-full transition-[width] duration-[25ms] ease-linear ${config.bar}`}
					style={{ width: `${progress}%` }}
				/>
			</div>
		</div>
	)
}

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
	const { t } = useTranslation('common', { i18n })
	const [toasts, setToasts] = useState<ToastItem[]>([])
	const [confirmState, setConfirmState] = useState<{
		isOpen: boolean
		options: ConfirmOptions
		resolve: (val: boolean) => void
	} | null>(null)

	const toastIdSeq = useRef(0)
	const dialogRef = useRef<HTMLDialogElement>(null)
	const confirmTitleId = useId()
	const confirmDescId = useId()

	const showToast = useCallback(
		({
			type = 'info',
			message,
			title,
			duration = 4000
		}: {
			type?: 'success' | 'error' | 'warning' | 'info'
			message: string
			title?: string
			duration?: number
		}) => {
			const id = `toast-${Date.now()}-${++toastIdSeq.current}`
			const newToast: ToastItem = {
				id,
				type,
				message,
				title,
				duration
			}
			setToasts((prev) => [newToast, ...prev].slice(0, 5))
		},
		[]
	)

	const dismissToast = useCallback((id: string) => {
		setToasts((prev) => prev.filter((t) => t.id !== id))
	}, [])

	const confirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
		return new Promise((resolve) => {
			setConfirmState((prev) => {
				if (prev) {
					prev.resolve(false)
				}
				return {
					isOpen: true,
					options,
					resolve
				}
			})
		})
	}, [])

	const handleConfirmAction = useCallback((accepted: boolean) => {
		setConfirmState((prev) => {
			if (prev) {
				prev.resolve(accepted)
			}
			return null
		})
	}, [])

	useEffect(() => {
		const dialog = dialogRef.current
		if (!dialog) return

		if (confirmState?.isOpen) {
			if (typeof dialog.showModal === 'function') {
				if (!dialog.open) {
					dialog.showModal()
				}
			} else {
				dialog.setAttribute('open', '')
			}

			const handleKeyDown = (e: KeyboardEvent) => {
				if (e.key === 'Escape') {
					e.preventDefault()
					handleConfirmAction(false)
				}
			}
			window.addEventListener('keydown', handleKeyDown)
			return () => window.removeEventListener('keydown', handleKeyDown)
		} else if (typeof dialog.close === 'function' && dialog.open) {
			dialog.close()
		} else {
			dialog.removeAttribute('open')
		}
	}, [confirmState?.isOpen, handleConfirmAction])

	return (
		<NotificationContext.Provider value={{ showToast, confirm }}>
			{children}

			{/* CSS Keyframes for Animations */}
			<style>{`
				@keyframes slideInFromLeft {
					from {
						opacity: 0;
						transform: translateX(-30px) scale(0.95);
					}
					to {
						opacity: 1;
						transform: translateX(0) scale(1);
					}
				}
				@keyframes fadeInModal {
					from {
						opacity: 0;
						transform: scale(0.96);
					}
					to {
						opacity: 1;
						transform: scale(1);
					}
				}
				@media (prefers-reduced-motion: reduce) {
					.fb-toast-animate,
					.fb-modal-animate {
						animation: none !important;
					}
				}
			`}</style>

			{/* Top-Left Snackbar Container */}
			<div className="fixed top-5 left-5 z-[9999] flex flex-col gap-2.5 pointer-events-none">
				{toasts.map((toast) => (
					<ToastCard key={toast.id} toast={toast} onDismiss={dismissToast} />
				))}
			</div>

			{/* Confirm Popup Modal */}
			{confirmState?.isOpen && (
				<dialog
					ref={dialogRef}
					aria-modal="true"
					aria-labelledby={confirmTitleId}
					aria-describedby={confirmDescId}
					onCancel={(e) => {
						e.preventDefault()
						handleConfirmAction(false)
					}}
					onClick={(e) => {
						if (e.target === e.currentTarget) {
							handleConfirmAction(false)
						}
					}}
					className="fb-modal-animate fixed inset-0 z-[10000] m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-0 text-[var(--fb-text)] shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-xs"
					style={{ animation: 'fadeInModal 0.2s cubic-bezier(0.16, 1, 0.3, 1) forwards' }}
				>
					<div className="p-6">
						<div className="flex items-start gap-4">
							<div
								aria-hidden="true"
								className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${
									confirmState.options.type === 'danger'
										? 'bg-[var(--fb-danger-soft)] text-[var(--fb-danger)]'
										: confirmState.options.type === 'warning'
											? 'bg-[var(--fb-warn-soft)] text-[var(--fb-warn)]'
											: 'bg-[var(--fb-accent-soft)] text-[var(--fb-accent)]'
								}`}
							>
								{confirmState.options.icon ??
									(confirmState.options.type === 'danger' ? (
										<AlertCircle className="size-6" />
									) : confirmState.options.type === 'warning' ? (
										<AlertTriangle className="size-6" />
									) : (
										<Info className="size-6" />
									))}
							</div>

							<div className="min-w-0 flex-1">
								<h3 id={confirmTitleId} className="text-base font-bold text-[var(--fb-text)]">
									{confirmState.options.title || t('actions.confirmAction')}
								</h3>
								<p id={confirmDescId} className="mt-1.5 text-sm leading-relaxed text-[var(--fb-muted)]">
									{confirmState.options.message}
								</p>
							</div>
						</div>

						<div className="mt-6 flex justify-end gap-2.5">
							<button
								type="button"
								onClick={() => handleConfirmAction(false)}
								className="rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] px-4 py-2 text-sm font-semibold text-[var(--fb-text)] transition-colors hover:bg-[var(--fb-surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
							>
								{confirmState.options.cancelText || t('actions.cancelAction')}
							</button>
							<button
								type="button"
								autoFocus
								onClick={() => handleConfirmAction(true)}
								className={`rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${
									confirmState.options.type === 'danger'
										? 'bg-rose-600 hover:bg-rose-700 focus-visible:outline-rose-600'
										: confirmState.options.type === 'warning'
											? 'bg-amber-600 hover:bg-amber-700 focus-visible:outline-amber-600'
											: 'bg-[var(--fb-accent)] hover:bg-[var(--fb-accent-hover)] focus-visible:outline-[var(--fb-accent)]'
								}`}
							>
								{confirmState.options.confirmText || t('actions.confirm')}
							</button>
						</div>
					</div>
				</dialog>
			)}
		</NotificationContext.Provider>
	)
}

export const useNotification = () => {
	const ctx = useContext(NotificationContext)
	if (!ctx) {
		throw new Error('useNotification must be used within a NotificationProvider')
	}
	return ctx
}
