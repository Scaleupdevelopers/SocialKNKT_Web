import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

async function loadPdfLibrary() {
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorker
  return pdfjs
}

export async function loadPdfDocument(url) {
  const pdfjs = await loadPdfLibrary()
  return pdfjs.getDocument({ url, isEvalSupported: false })
}

export async function createPdfThumbnail(file) {
  const [pdfjs, bytes] = await Promise.all([loadPdfLibrary(), file.arrayBuffer()])
  const pdf = await pdfjs.getDocument({ data: bytes, isEvalSupported: false }).promise
  const page = await pdf.getPage(1)
  const viewport = page.getViewport({ scale: 1.4 })
  const canvas = document.createElement('canvas')
  canvas.width = viewport.width
  canvas.height = viewport.height
  await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Unable to create document preview.'))), 'image/png')
  })
}
