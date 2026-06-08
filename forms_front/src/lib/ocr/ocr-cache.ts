'use client'

import type { InteractiveOcrPage } from './tesseract-interactive'

/**
 * Tiny IndexedDB wrapper for caching OCR results per attachment + page.
 * Key is a hash of (attachmentUrl, pageNumber, engine, preprocessVersion).
 */

const DB_NAME = 'ocr-cache'
const DB_VERSION = 1
const STORE = 'pages'
const MAX_ENTRIES = 200

let dbPromise: Promise<IDBDatabase | null> | null = null

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  if (dbPromise) return dbPromise
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE)) {
          const store = db.createObjectStore(STORE, { keyPath: 'key' })
          store.createIndex('createdAt', 'createdAt', { unique: false })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return dbPromise
}

async function hashKey(parts: Array<string | number>): Promise<string> {
  const text = parts.join('|')
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const enc = new TextEncoder().encode(text)
      const buf = await crypto.subtle.digest('SHA-1', enc)
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
    } catch {
      // fall through
    }
  }
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0
  return String(h >>> 0)
}

export type OcrCacheKey = {
  attachmentUrl: string
  pageNumber: number
  engine: string
  /** Bump when preprocessing pipeline / Tesseract config changes meaningfully. */
  version: number
}

export async function buildOcrCacheKey(k: OcrCacheKey): Promise<string> {
  return await hashKey([k.engine, k.version, k.pageNumber, k.attachmentUrl])
}

type StoredEntry = {
  key: string
  page: InteractiveOcrPage
  createdAt: number
}

export async function readOcrCache(cacheKey: string): Promise<InteractiveOcrPage | null> {
  const db = await openDb()
  if (!db) return null
  return new Promise<InteractiveOcrPage | null>((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readonly')
      const req = tx.objectStore(STORE).get(cacheKey)
      req.onsuccess = () => {
        const entry = req.result as StoredEntry | undefined
        resolve(entry ? entry.page : null)
      }
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

export async function writeOcrCache(cacheKey: string, page: InteractiveOcrPage): Promise<void> {
  const db = await openDb()
  if (!db) return
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put({ key: cacheKey, page, createdAt: Date.now() } satisfies StoredEntry)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    } catch {
      resolve()
    }
  })
  void trimCache().catch(() => {})
}

async function trimCache(): Promise<void> {
  const db = await openDb()
  if (!db) return
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      const countReq = store.count()
      countReq.onsuccess = () => {
        const excess = countReq.result - MAX_ENTRIES
        if (excess <= 0) {
          resolve()
          return
        }
        const cursorReq = store.index('createdAt').openCursor()
        let removed = 0
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result
          if (!cursor || removed >= excess) {
            resolve()
            return
          }
          cursor.delete()
          removed++
          cursor.continue()
        }
        cursorReq.onerror = () => resolve()
      }
      countReq.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

export async function clearOcrCache(): Promise<void> {
  const db = await openDb()
  if (!db) return
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).clear()
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    } catch {
      resolve()
    }
  })
}
