import 'i18next'
import type { DEFAULT_NS, i18nResources } from './index'

declare module 'i18next' {
	interface CustomTypeOptions {
		defaultNS: typeof DEFAULT_NS
		resources: (typeof i18nResources)['vi']
	}
}
