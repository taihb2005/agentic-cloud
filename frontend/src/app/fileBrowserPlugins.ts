import { defaultFileBrowserEditors, defaultFileBrowserPreviewers } from '../index'
import { codeEditor, codePreviewer, jsonEditor, markupEditor } from '../plugins/code'
import { csvEditor, csvPreviewer } from '../plugins/csv'
import { docxPreviewer } from '../plugins/docx'
import { markdownEditor, markdownPreviewer } from '../plugins/markdown'
import { xlsxEditor, xlsxPreviewer } from '../plugins/xlsx'

export const AGENTIC_FILE_BROWSER_PREVIEWERS = [
	codePreviewer,
	markdownPreviewer,
	csvPreviewer,
	xlsxPreviewer,
	docxPreviewer,
	...defaultFileBrowserPreviewers
]

export const AGENTIC_FILE_BROWSER_EDITORS = [
	codeEditor,
	jsonEditor,
	markupEditor,
	markdownEditor,
	csvEditor,
	xlsxEditor,
	...defaultFileBrowserEditors
]
