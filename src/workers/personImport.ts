import { checkWorkbookArchive, parsePersonWorkbook } from '@/utils/personImport'

globalThis.onmessage = async (event: MessageEvent<ArrayBuffer>) => {
  try {
    await checkWorkbookArchive(event.data)
    globalThis.postMessage({ people: parsePersonWorkbook(event.data) })
  }
  catch (error) {
    const known = error instanceof Error && ['importLimit', 'importUnsupported'].includes(error.message)
      ? error.message
      : 'importInvalid'
    globalThis.postMessage({ error: known })
  }
}
