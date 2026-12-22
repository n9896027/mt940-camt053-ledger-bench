import fs from 'node:fs'
import { requireThat } from './values.mjs'

export function readInput(path) {
  const limit = 1024 * 1024
  requireThat(fs.lstatSync(path).isFile(), 'INPUT_TYPE')
  const fd = fs.openSync(path, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK)
  try {
    const info = fs.fstatSync(fd)
    requireThat(info.isFile() && info.size <= limit, 'SIZE')
    const bytes = Buffer.alloc(info.size + 1)
    let count = 0
    while (count < bytes.length) {
      const n = fs.readSync(fd, bytes, count, bytes.length - count, null)
      if (!n) break
      count += n
    }
    requireThat(count === info.size, 'INPUT_CHANGED')
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, count))
  } finally {
    fs.closeSync(fd)
  }
}
