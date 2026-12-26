import { createContext } from 'react'
import { schemaClient } from '@/lib/supabase'

// Captions typed in the photo upload form, keyed by the photo's storage URL.
export const PhotoDescriptions = createContext<ReadonlyMap<string, string>>(new Map())

// Report payloads may carry signed URLs; the upload table stores them unsigned.
export const photoStorageUrl = (url: string) => url.split(/[?#]/, 1)[0]

export async function loadPhotoDescriptions(schemaName: string, photoUrls: string[], signal: AbortSignal) {
  const urls = [...new Set(photoUrls.map(photoStorageUrl).filter(url => /^https?:\/\//i.test(url)))]
  const descriptions = new Map<string, string>()
  if (!urls.length) return descriptions
  const { data } = await schemaClient(schemaName).from('p6forms_photoupload')
    .select('imageurl, description').in('imageurl', urls)
    .returns<{ imageurl: string; description: string | null }[]>().abortSignal(signal)
  for (const photo of data ?? []) {
    if (photo.imageurl && photo.description?.trim()) descriptions.set(photo.imageurl, photo.description.trim())
  }
  return descriptions
}
