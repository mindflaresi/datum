import type { MeshData } from './extrude.ts'
import type { Project } from './domain.ts'

const DB = 'datum'
const VERSION = 1

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects')
      if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos')
      if (!db.objectStoreNames.contains('meshes')) db.createObjectStore('meshes')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('Could not open saved parts.'))
  })
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function txDone(tx: IDBTransaction) {
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error ?? new Error('Save was aborted.'))
  })
}

export async function listProjects(): Promise<Project[]> {
  const db = await openDb()
  const rows = await request(db.transaction('projects').objectStore('projects').getAll())
  db.close()
  return (rows as Project[]).sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function saveProject(project: Project): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('projects', 'readwrite')
  tx.objectStore('projects').put(project, project.id)
  await txDone(tx)
  db.close()
}

export async function deleteProjectStore(id: string): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(['projects', 'photos', 'meshes'], 'readwrite')
  tx.objectStore('projects').delete(id)
  tx.objectStore('meshes').delete(id)
  const photos = tx.objectStore('photos')
  const keys = await request(photos.getAllKeys())
  for (const key of keys) {
    if (String(key).startsWith(`${id}:`)) photos.delete(key)
  }
  await txDone(tx)
  db.close()
}

export async function savePhotoBlob(projectId: string, photoId: string, blob: Blob): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('photos', 'readwrite')
  tx.objectStore('photos').put(blob, `${projectId}:${photoId}`)
  await txDone(tx)
  db.close()
}

export async function loadPhotoBlob(projectId: string, photoId: string): Promise<Blob | null> {
  const db = await openDb()
  const blob = await request(db.transaction('photos').objectStore('photos').get(`${projectId}:${photoId}`))
  db.close()
  return (blob as Blob | undefined) ?? null
}

export async function deletePhotoBlob(projectId: string, photoId: string): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('photos', 'readwrite')
  tx.objectStore('photos').delete(`${projectId}:${photoId}`)
  await txDone(tx)
  db.close()
}

export async function saveMesh(projectId: string, mesh: MeshData | null): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('meshes', 'readwrite')
  if (mesh) tx.objectStore('meshes').put(mesh, projectId)
  else tx.objectStore('meshes').delete(projectId)
  await txDone(tx)
  db.close()
}

export async function loadMesh(projectId: string): Promise<MeshData | null> {
  const db = await openDb()
  const mesh = await request(db.transaction('meshes').objectStore('meshes').get(projectId))
  db.close()
  return (mesh as MeshData | undefined) ?? null
}
