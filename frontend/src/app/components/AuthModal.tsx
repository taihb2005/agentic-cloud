import React, { useState } from 'react'
import { Cloud, Eye, EyeOff, Zap } from 'lucide-react'
import { useAuth } from '../context/AuthContext'

export const AuthModal: React.FC<{ onSkipDemo?: () => void }> = ({ onSkipDemo }) => {
	const { login, register, error } = useAuth()
	const [mode, setMode] = useState<'login' | 'register'>('login')
	const [username, setUsername] = useState('')
	const [email, setEmail] = useState('')
	const [password, setPassword] = useState('')
	const [showPassword, setShowPassword] = useState(false)
	const [isSubmitting, setIsSubmitting] = useState(false)
	const [localError, setLocalError] = useState<string | null>(null)

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault()
		setLocalError(null)
		setIsSubmitting(true)
		try {
			if (mode === 'login') {
				await login(username, password)
			} else {
				await register(username, email, password)
			}
		} catch (err: unknown) {
			setLocalError(err instanceof Error ? err.message : 'Thao tác không thành công')
		} finally {
			setIsSubmitting(false)
		}
	}

	return (
		<div className="flex w-full max-w-md flex-col justify-center rounded-2xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-8 shadow-sm">
			<div className="mb-6 text-center">
				<div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--fb-accent)] text-white">
					<Cloud className="size-6" />
				</div>
				<h1 className="text-2xl font-bold tracking-tight text-[var(--fb-text)]">
					Agentic Cloud Storage
				</h1>
				<p className="mt-1 text-sm text-[var(--fb-muted)]">
					{mode === 'login' ? 'Đăng nhập vào tài khoản lưu trữ đám mây' : 'Tạo tài khoản lưu trữ mới'}
				</p>
			</div>

			<div role="tablist" aria-label="Chế độ xác thực" className="mb-6 flex rounded-xl bg-[var(--fb-surface-2)] p-1">
				<button
					type="button"
					role="tab"
					aria-selected={mode === 'login'}
					onClick={() => {
						setMode('login')
						setLocalError(null)
					}}
					className={`w-1/2 rounded-lg py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] ${
						mode === 'login'
							? 'bg-[var(--fb-surface)] text-[var(--fb-accent)] shadow-2xs'
							: 'text-[var(--fb-muted)] hover:text-[var(--fb-text)]'
					}`}
				>
					Đăng nhập
				</button>
				<button
					type="button"
					role="tab"
					aria-selected={mode === 'register'}
					onClick={() => {
						setMode('register')
						setLocalError(null)
					}}
					className={`w-1/2 rounded-lg py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] ${
						mode === 'register'
							? 'bg-[var(--fb-surface)] text-[var(--fb-accent)] shadow-2xs'
							: 'text-[var(--fb-muted)] hover:text-[var(--fb-text)]'
					}`}
				>
					Đăng ký
				</button>
			</div>

			{(localError || error) && (
				<div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
					{localError || error}
				</div>
			)}

			<form onSubmit={handleSubmit} className="space-y-4">
				<div>
					<label htmlFor="auth-username" className="block text-xs font-semibold text-[var(--fb-text)]">
						Tên đăng nhập
					</label>
					<input
						id="auth-username"
						type="text"
						autoComplete="username"
						value={username}
						onChange={(e) => setUsername(e.target.value)}
						required
						className="mt-1.5 w-full rounded-xl border border-[var(--fb-border-strong)] bg-[var(--fb-surface)] px-3.5 py-2.5 text-base text-[var(--fb-text)] transition-colors focus:border-[var(--fb-accent)] focus:ring-2 focus:ring-[var(--fb-accent-soft)] focus:outline-none sm:text-sm"
						placeholder="Tên đăng nhập"
					/>
				</div>

				{mode === 'register' && (
					<div>
						<label htmlFor="auth-email" className="block text-xs font-semibold text-[var(--fb-text)]">
							Email
						</label>
						<input
							id="auth-email"
							type="email"
							autoComplete="email"
							value={email}
							onChange={(e) => setEmail(e.target.value)}
							required
							className="mt-1.5 w-full rounded-xl border border-[var(--fb-border-strong)] bg-[var(--fb-surface)] px-3.5 py-2.5 text-base text-[var(--fb-text)] transition-colors focus:border-[var(--fb-accent)] focus:ring-2 focus:ring-[var(--fb-accent-soft)] focus:outline-none sm:text-sm"
							placeholder="Địa chỉ email"
						/>
					</div>
				)}

				<div>
					<label htmlFor="auth-password" className="block text-xs font-semibold text-[var(--fb-text)]">
						Mật khẩu
					</label>
					<div className="relative mt-1.5">
						<input
							id="auth-password"
							type={showPassword ? 'text' : 'password'}
							autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
							value={password}
							onChange={(e) => setPassword(e.target.value)}
							required
							minLength={6}
							className="w-full rounded-xl border border-[var(--fb-border-strong)] bg-[var(--fb-surface)] px-3.5 py-2.5 pr-10 text-base text-[var(--fb-text)] transition-colors focus:border-[var(--fb-accent)] focus:ring-2 focus:ring-[var(--fb-accent-soft)] focus:outline-none sm:text-sm"
							placeholder="Mật khẩu"
						/>
						<button
							type="button"
							onClick={() => setShowPassword(!showPassword)}
							className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--fb-muted)] transition-colors hover:text-[var(--fb-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
							title={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
							aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
						>
							{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
						</button>
					</div>
				</div>

				<button
					type="submit"
					disabled={isSubmitting}
					className="w-full rounded-xl bg-[var(--fb-accent)] py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--fb-accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)] disabled:opacity-50"
				>
					{isSubmitting ? 'Đang xử lý...' : mode === 'login' ? 'Đăng nhập' : 'Tạo tài khoản'}
				</button>
			</form>

			{onSkipDemo && (
				<div className="mt-6 border-t border-[var(--fb-border)] pt-4 text-center">
					<button
						type="button"
						onClick={onSkipDemo}
						className="inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-[var(--fb-muted)] transition-colors hover:text-[var(--fb-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]"
					>
						<Zap className="size-3.5" />
						<span>Tiếp tục xem Demo In-Memory (Không kết nối)</span>
					</button>
				</div>
			)}
		</div>
	)
}
