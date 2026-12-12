import { describe, expect, test } from 'vitest'
import { I18N_NAMESPACES, createAppI18n, i18nResources } from '@/i18n'

const PLURAL_SUFFIX_RE = /_(zero|one|two|few|many|other)$/
const PLACEHOLDER_RE = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g

function collectLeaves(node: unknown, prefix = ''): Map<string, string> {
	const result = new Map<string, string>()
	if (typeof node === 'string') {
		result.set(prefix, node)
		return result
	}
	if (node && typeof node === 'object' && !Array.isArray(node)) {
		for (const [key, value] of Object.entries(node)) {
			const nextPrefix = prefix ? `${prefix}.${key}` : key
			for (const [leafKey, leafValue] of collectLeaves(value, nextPrefix)) {
				result.set(leafKey, leafValue)
			}
		}
	}
	return result
}

function normalizePluralKey(key: string): string {
	return key.replace(PLURAL_SUFFIX_RE, '')
}

function extractPlaceholders(template: string): string[] {
	const matches = new Set<string>()
	for (const match of template.matchAll(PLACEHOLDER_RE)) {
		matches.add(match[1])
	}
	return Array.from(matches).sort()
}

describe('i18n translation resources', () => {
	test.each(I18N_NAMESPACES)(
		'namespace "%s" has matching normalized keys, non-empty strings, and matching placeholders',
		(ns) => {
			const viLeaves = collectLeaves(i18nResources.vi[ns])
			const enLeaves = collectLeaves(i18nResources.en[ns])

			expect(viLeaves.size).toBeGreaterThan(0)
			expect(enLeaves.size).toBeGreaterThan(0)

			for (const [key, value] of viLeaves) {
				expect(value.trim().length, `vi:${ns}.${key} must be non-empty`).toBeGreaterThan(0)
			}
			for (const [key, value] of enLeaves) {
				expect(value.trim().length, `en:${ns}.${key} must be non-empty`).toBeGreaterThan(0)
			}

			const viNormalized = new Map<string, Array<[string, string]>>()
			for (const entry of viLeaves.entries()) {
				const base = normalizePluralKey(entry[0])
				const group = viNormalized.get(base) ?? []
				group.push(entry)
				viNormalized.set(base, group)
			}

			const enNormalized = new Map<string, Array<[string, string]>>()
			for (const entry of enLeaves.entries()) {
				const base = normalizePluralKey(entry[0])
				const group = enNormalized.get(base) ?? []
				group.push(entry)
				enNormalized.set(base, group)
			}

			expect(Array.from(viNormalized.keys()).sort()).toEqual(Array.from(enNormalized.keys()).sort())

			for (const [baseKey, viGroup] of viNormalized) {
				const enGroup = enNormalized.get(baseKey) ?? []
				if (viGroup.some(([k]) => PLURAL_SUFFIX_RE.test(k)) || enGroup.some(([k]) => PLURAL_SUFFIX_RE.test(k))) {
					expect(viLeaves.has(`${baseKey}_other`), `vi:${ns}.${baseKey}_other missing`).toBe(true)
					expect(enLeaves.has(`${baseKey}_other`), `en:${ns}.${baseKey}_other missing`).toBe(true)
				}

				const viVars = Array.from(new Set(viGroup.flatMap(([, text]) => extractPlaceholders(text)))).sort()
				const enVars = Array.from(new Set(enGroup.flatMap(([, text]) => extractPlaceholders(text)))).sort()
				expect(viVars, `placeholder mismatch for ${ns}.${baseKey}`).toEqual(enVars)
			}
		}
	)

	test('creates isolated vi and en i18next instances cleanly', () => {
		const viInstance = createAppI18n('vi')
		const enInstance = createAppI18n('en')

		expect(viInstance.resolvedLanguage).toBe('vi')
		expect(enInstance.resolvedLanguage).toBe('en')
		expect(viInstance.t('common:actions.cancel')).toBe('Hủy')
		expect(enInstance.t('common:actions.cancel')).toBe('Cancel')
	})
})
