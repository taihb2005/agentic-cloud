import React, { useMemo, useState } from 'react'
import { marked, type Token, type Tokens } from 'marked'
import Prism from 'prismjs'
import 'prismjs/components/prism-markdown'
import 'prismjs/components/prism-json'
import 'prismjs/components/prism-yaml'
import 'prismjs/components/prism-toml'
import 'prismjs/components/prism-typescript'
import 'prismjs/components/prism-jsx'
import 'prismjs/components/prism-tsx'
import 'prismjs/components/prism-python'
import 'prismjs/components/prism-bash'
import 'prismjs/components/prism-sql'
import 'prismjs/components/prism-go'
import 'prismjs/components/prism-rust'
import 'prismjs/components/prism-java'
import { Check, Copy, FileText, Terminal } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { i18n } from '../../../i18n'

const LANGUAGE_ALIASES: Record<string, string> = {
	js: 'javascript',
	mjs: 'javascript',
	cjs: 'javascript',
	ts: 'typescript',
	py: 'python',
	sh: 'bash',
	shell: 'bash',
	zsh: 'bash',
	yml: 'yaml',
	md: 'markdown',
	mdx: 'markdown',
	rs: 'rust',
	jsonl: 'json',
	html: 'markup',
	htm: 'markup',
	xml: 'markup',
	svg: 'markup'
}

const PLAIN_TEXT_LANGUAGES = new Set(['txt', 'text', 'plaintext', 'plain', 'log'])

const PRISM_TOKEN_CLASSES = [
	'[&_.token.comment]:text-slate-400 [&_.token.comment]:italic',
	'[&_.token.prolog]:text-slate-400 [&_.token.doctype]:text-slate-400',
	'[&_.token.keyword]:text-sky-300 [&_.token.atrule]:text-sky-300',
	'[&_.token.important]:text-amber-300 [&_.token.title]:font-bold [&_.token.title]:text-sky-300',
	'[&_.token.string]:text-emerald-300 [&_.token.attr-value]:text-emerald-300',
	'[&_.token.number]:text-amber-300 [&_.token.boolean]:text-amber-300',
	'[&_.token.tag]:text-rose-300 [&_.token.property]:text-rose-300',
	'[&_.token.function]:text-violet-300 [&_.token.attr-name]:text-amber-200',
	'[&_.token.operator]:text-cyan-300 [&_.token.punctuation]:text-slate-400',
	'[&_.token.bold]:font-bold [&_.token.italic]:italic'
].join(' ')

export function extractNodeIdFromHref(href?: string): string | null {
	if (!href) return null
	try {
		const base = typeof window !== 'undefined' ? window.location.origin : 'http://localhost'
		const parsed = new URL(href, base)
		if (typeof window !== 'undefined' && parsed.origin !== window.location.origin) {
			return null
		}
		const pathMatch = /^\/(?:n|nodes)\/([^/?#]+)\/?$/.exec(parsed.pathname)
		if (pathMatch?.[1]) {
			return decodeURIComponent(pathMatch[1])
		}
		const queryNode = parsed.searchParams.get('node')
		if (queryNode) {
			return queryNode
		}
	} catch {
		const directMatch = /^\/?(?:n|nodes)\/([^/?#]+)\/?$/.exec(href.trim())
		if (directMatch?.[1]) {
			return decodeURIComponent(directMatch[1])
		}
	}
	return null
}

function normalizeLanguage(rawLang?: string): {
	displayLabel: string
	prismLang?: string
	isPlainText: boolean
} {
	const cleaned = (rawLang ?? '').trim().toLowerCase().split(/\s+/)[0] || ''
	if (!cleaned) {
		return { displayLabel: 'CODE', isPlainText: false }
	}
	if (PLAIN_TEXT_LANGUAGES.has(cleaned)) {
		return { displayLabel: cleaned === 'log' ? 'LOG' : 'TXT', isPlainText: true }
	}
	const mapped = LANGUAGE_ALIASES[cleaned] ?? cleaned
	const prismLang = Prism.languages[mapped] ? mapped : undefined
	return {
		displayLabel: cleaned.toUpperCase(),
		prismLang,
		isPlainText: false
	}
}

function tryDetectStandaloneJson(content: string): string | null {
	const trimmed = content.trim()
	if (trimmed.length < 2) return null
	const isObject = trimmed.startsWith('{') && trimmed.endsWith('}')
	const isArray = trimmed.startsWith('[') && trimmed.endsWith(']')
	if (!isObject && !isArray) return null
	try {
		const parsed = JSON.parse(trimmed)
		if (typeof parsed === 'object' && parsed !== null) {
			return JSON.stringify(parsed, null, 2)
		}
	} catch {
		return null
	}
	return null
}

const AGENT_COMMON_NS = ['agent', 'common'] as const

const ChatCodeBlock: React.FC<{
	code: string
	lang?: string
}> = ({ code, lang }) => {
	const { t } = useTranslation(AGENT_COMMON_NS, { i18n })
	const [copied, setCopied] = useState(false)
	const { displayLabel, prismLang, isPlainText } = useMemo(() => normalizeLanguage(lang), [lang])

	const highlightedHtml = useMemo(() => {
		if (!prismLang || isPlainText) return null
		try {
			return Prism.highlight(code, Prism.languages[prismLang], prismLang)
		} catch {
			return null
		}
	}, [code, prismLang, isPlainText])

	const handleCopyBlock = () => {
		if (!code) return
		void navigator.clipboard?.writeText(code).then(() => {
			setCopied(true)
			setTimeout(() => setCopied(false), 1800)
		})
	}

	return (
		<div className="my-2 overflow-hidden rounded-lg border border-slate-700/80 bg-slate-900 text-slate-100 shadow-2xs">
			<div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/70 px-3 py-1.5 text-[10px] font-semibold tracking-wide text-slate-300">
				<span className="inline-flex items-center gap-1.5">
					{isPlainText ? (
						<FileText className="size-3 text-slate-400" aria-hidden="true" />
					) : (
						<Terminal className="size-3 text-sky-400" aria-hidden="true" />
					)}
					<span>{displayLabel}</span>
				</span>
				<button
					type="button"
					onClick={handleCopyBlock}
					className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
					title={t('agent:message.copyCodeTitle')}
				>
					{copied ? (
						<>
							<Check className="size-3 text-emerald-400" />
							<span className="text-emerald-400">{t('common:actions.copied')}</span>
						</>
					) : (
						<>
							<Copy className="size-3" />
							<span>{t('common:actions.copy')}</span>
						</>
					)}
				</button>
			</div>
			{highlightedHtml !== null ? (
				<pre
					className={`m-0 max-h-80 overflow-auto p-2.5 font-mono text-[11px] leading-relaxed text-slate-100 [tab-size:2] ${PRISM_TOKEN_CLASSES}`}
				>
					<code
						className={`language-${prismLang}`}
						// Prism escapes raw source text before inserting token spans.
						dangerouslySetInnerHTML={{ __html: highlightedHtml }}
					/>
				</pre>
			) : (
				<pre
					className={`m-0 max-h-80 overflow-auto p-2.5 font-mono text-[11px] leading-relaxed text-slate-100 [tab-size:2] ${
						isPlainText ? 'whitespace-pre-wrap [overflow-wrap:anywhere]' : ''
					}`}
				>
					<code>{code}</code>
				</pre>
			)}
		</div>
	)
}

type RenderContext = {
	variant: 'assistant' | 'user'
	onNavigateToNode?: (nodeId: string) => void
}

function renderInlineTokens(tokens: Token[] | undefined, ctx: RenderContext, keyPrefix: string): React.ReactNode {
	if (!tokens || tokens.length === 0) return null

	return tokens.map((token, idx) => {
		const key = `${keyPrefix}-${idx}`
		switch (token.type) {
			case 'text': {
				const t = token as Tokens.Text
				return t.tokens ? (
					<React.Fragment key={key}>{renderInlineTokens(t.tokens, ctx, key)}</React.Fragment>
				) : (
					<React.Fragment key={key}>{t.text}</React.Fragment>
				)
			}
			case 'escape':
				return <React.Fragment key={key}>{(token as Tokens.Escape).text}</React.Fragment>
			case 'strong':
				return (
					<strong key={key} className="font-semibold">
						{renderInlineTokens((token as Tokens.Strong).tokens, ctx, key)}
					</strong>
				)
			case 'em':
				return (
					<em key={key} className="italic">
						{renderInlineTokens((token as Tokens.Em).tokens, ctx, key)}
					</em>
				)
			case 'del':
				return (
					<del key={key} className="line-through opacity-80">
						{renderInlineTokens((token as Tokens.Del).tokens, ctx, key)}
					</del>
				)
			case 'codespan':
				return (
					<code
						key={key}
						className={
							ctx.variant === 'user'
								? 'rounded bg-white/20 px-1 py-0.5 font-mono text-[11px] text-white'
								: 'rounded bg-gray-100 px-1 py-0.5 font-mono text-[11px] text-gray-800 dark:bg-neutral-800 dark:text-neutral-200'
						}
					>
						{(token as Tokens.Codespan).text}
					</code>
				)
			case 'br':
				return <br key={key} />
			case 'link': {
				const linkToken = token as Tokens.Link
				const nodeId = extractNodeIdFromHref(linkToken.href)
				if (nodeId && ctx.onNavigateToNode) {
					return (
						<a
							key={key}
							href={`/n/${encodeURIComponent(nodeId)}`}
							title={linkToken.title || undefined}
							onClick={(e) => {
								e.preventDefault()
								ctx.onNavigateToNode?.(nodeId)
							}}
							className={
								ctx.variant === 'user'
									? 'font-medium text-white underline underline-offset-2 hover:opacity-85'
									: 'font-medium text-[var(--fb-accent)] underline underline-offset-2 hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fb-accent)]'
							}
						>
							{renderInlineTokens(linkToken.tokens, ctx, key)}
						</a>
					)
				}
				return (
					<a
						key={key}
						href={linkToken.href}
						title={linkToken.title || undefined}
						target="_blank"
						rel="noopener noreferrer"
						className={
							ctx.variant === 'user'
								? 'underline underline-offset-2 hover:opacity-85'
								: 'text-[var(--fb-accent)] underline underline-offset-2 hover:opacity-80'
						}
					>
						{renderInlineTokens(linkToken.tokens, ctx, key)}
					</a>
				)
			}
			case 'image': {
				const imgToken = token as Tokens.Image
				return (
					<img
						key={key}
						src={imgToken.href}
						alt={imgToken.text || ''}
						title={imgToken.title || undefined}
						loading="lazy"
						className="my-1.5 max-h-64 max-w-full rounded-lg border border-[var(--fb-border)] object-contain"
					/>
				)
			}
			case 'html':
				return <React.Fragment key={key}>{(token as Tokens.HTML).raw}</React.Fragment>
			default:
				return <React.Fragment key={key}>{token.raw}</React.Fragment>
		}
	})
}

function renderBlockTokens(tokens: Token[], ctx: RenderContext, keyPrefix: string): React.ReactNode {
	return tokens.map((token, idx) => {
		const key = `${keyPrefix}-${idx}`
		switch (token.type) {
			case 'space':
				return null
			case 'heading': {
				const h = token as Tokens.Heading
				const children = renderInlineTokens(h.tokens, ctx, key)
				const headingClass =
					h.depth === 1
						? 'text-sm font-bold'
						: h.depth === 2
							? 'text-[13px] font-bold'
							: 'text-xs font-bold'
				if (h.depth === 1) return <h1 key={key} className={headingClass}>{children}</h1>
				if (h.depth === 2) return <h2 key={key} className={headingClass}>{children}</h2>
				if (h.depth === 3) return <h3 key={key} className={headingClass}>{children}</h3>
				if (h.depth === 4) return <h4 key={key} className={headingClass}>{children}</h4>
				if (h.depth === 5) return <h5 key={key} className={headingClass}>{children}</h5>
				return <h6 key={key} className={headingClass}>{children}</h6>
			}
			case 'paragraph': {
				const p = token as Tokens.Paragraph
				return (
					<p key={key} className="whitespace-pre-wrap [overflow-wrap:anywhere]">
						{renderInlineTokens(p.tokens, ctx, key)}
					</p>
				)
			}
			case 'text': {
				const t = token as Tokens.Text
				return t.tokens ? (
					<p key={key} className="whitespace-pre-wrap [overflow-wrap:anywhere]">
						{renderInlineTokens(t.tokens, ctx, key)}
					</p>
				) : (
					<p key={key} className="whitespace-pre-wrap [overflow-wrap:anywhere]">
						{t.text}
					</p>
				)
			}
			case 'code': {
				const c = token as Tokens.Code
				return <ChatCodeBlock key={key} code={c.text} lang={c.lang} />
			}
			case 'blockquote': {
				const bq = token as Tokens.Blockquote
				return (
					<blockquote
						key={key}
						className={
							ctx.variant === 'user'
								? 'border-l-2 border-white/50 pl-2.5 text-white/90'
								: 'border-l-2 border-gray-300 pl-2.5 text-gray-600 dark:border-neutral-700 dark:text-neutral-400'
						}
					>
						{renderBlockTokens(bq.tokens, ctx, key)}
					</blockquote>
				)
			}
			case 'list': {
				const list = token as Tokens.List
				const ListTag = list.ordered ? 'ol' : 'ul'
				const listClass = list.ordered ? 'list-decimal pl-4 space-y-0.5' : 'list-disc pl-4 space-y-0.5'
				return (
					<ListTag key={key} start={list.ordered && list.start !== 1 ? Number(list.start) : undefined} className={listClass}>
						{list.items.map((item, itemIdx) => {
							const itemKey = `${key}-item-${itemIdx}`
							return (
								<li key={itemKey} className={item.task ? 'list-none -ml-4 flex items-start gap-1.5' : 'my-0.5'}>
									{item.task && (
										<input
											type="checkbox"
											checked={Boolean(item.checked)}
											readOnly
											aria-label={item.checked ? i18n.t('agent:message.taskDone') : i18n.t('agent:message.taskPending')}
											className="mt-1 size-3 shrink-0 rounded accent-[var(--fb-accent)]"
										/>
									)}
									<div className="min-w-0 flex-1 [&>*+*]:mt-1">
										{renderBlockTokens(item.tokens, ctx, itemKey)}
									</div>
								</li>
							)
						})}
					</ListTag>
				)
			}
			case 'table': {
				const table = token as Tokens.Table
				return (
					<div key={key} className="my-2 overflow-x-auto rounded-lg border border-[var(--fb-border)]">
						<table className="w-full border-collapse text-left text-[11px]">
							<thead className="bg-[var(--fb-surface-2)] font-semibold">
								<tr>
									{table.header.map((cell, cellIdx) => (
										<th
											key={`${key}-h-${cellIdx}`}
											style={{ textAlign: table.align[cellIdx] ?? undefined }}
											className="border-b border-[var(--fb-border)] px-2.5 py-1.5"
										>
											{renderInlineTokens(cell.tokens, ctx, `${key}-h-${cellIdx}`)}
										</th>
									))}
								</tr>
							</thead>
							<tbody className="divide-y divide-[var(--fb-border)]">
								{table.rows.map((row, rowIdx) => (
									<tr key={`${key}-r-${rowIdx}`} className="hover:bg-[var(--fb-surface-2)]/50">
										{row.map((cell, cellIdx) => (
											<td
												key={`${key}-r-${rowIdx}-c-${cellIdx}`}
												style={{ textAlign: table.align[cellIdx] ?? undefined }}
												className="px-2.5 py-1.5"
											>
												{renderInlineTokens(cell.tokens, ctx, `${key}-r-${rowIdx}-c-${cellIdx}`)}
											</td>
										))}
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)
			}
			case 'hr':
				return <hr key={key} className="my-2 border-0 border-t border-[var(--fb-border)]" />
			case 'html':
				return (
					<p key={key} className="whitespace-pre-wrap [overflow-wrap:anywhere]">
						{(token as Tokens.HTML).raw}
					</p>
				)
			default:
				return (
					<p key={key} className="whitespace-pre-wrap [overflow-wrap:anywhere]">
						{token.raw}
					</p>
				)
		}
	})
}

export const ChatContentRenderer: React.FC<{
	content: string
	variant?: 'assistant' | 'user'
	onNavigateToNode?: (nodeId: string) => void
}> = ({ content, variant = 'assistant', onNavigateToNode }) => {
	const standaloneJson = useMemo(() => tryDetectStandaloneJson(content), [content])

	const tokens = useMemo(() => {
		if (standaloneJson !== null) return null
		return marked.lexer(content || '', { gfm: true, breaks: true })
	}, [content, standaloneJson])

	if (standaloneJson !== null) {
		return <ChatCodeBlock code={standaloneJson} lang="json" />
	}

	return (
		<div
			className={
				variant === 'user'
					? 'text-xs leading-relaxed text-white [overflow-wrap:anywhere] [&>*+*]:mt-2'
					: 'text-xs leading-relaxed text-gray-800 dark:text-neutral-200 [overflow-wrap:anywhere] [&>*+*]:mt-2'
			}
		>
			{tokens ? renderBlockTokens(tokens, { variant, onNavigateToNode }, 'msg') : null}
		</div>
	)
}
