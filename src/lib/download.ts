// Saves something as a file in the browser's download folder.
export function download(name: string, content: Blob) {
  const link = document.createElement("a")
  link.href = URL.createObjectURL(content)
  link.download = name.replace(/[^\w.-]+/g, "_")
  link.click()
  // Firefox still reads it after the click.
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}
