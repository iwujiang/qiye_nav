// Read and parse away from the UI thread. Only the original JSON text is uploaded.
self.onmessage = (event: MessageEvent<File>) => {
  const reader = new FileReader()
  reader.onprogress = e => { if (e.lengthComputable) self.postMessage({ stage: 'reading', progress: Math.round(e.loaded / e.total * 100) }) }
  reader.onerror = () => self.postMessage({ error: '文件读取失败，请重新选择' })
  reader.onload = () => {
    try {
      self.postMessage({ stage: 'parsing', progress: 100 })
      const text = String(reader.result), value = JSON.parse(text)
      if (value?.format !== 'qiye-backup-v1' || !value.tables) throw Error('不是有效的栖页备份文件')
      self.postMessage({ text })
    } catch (e) { self.postMessage({ error: e instanceof SyntaxError ? '备份不是有效的 JSON 文件' : (e as Error).message }) }
  }
  reader.readAsText(event.data)
}
