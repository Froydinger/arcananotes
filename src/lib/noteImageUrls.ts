import { supabase } from '@/integrations/supabase/client';

// Stored note images use short-lived links; swap each one for a fresh link
// issued only while the viewer can still open the note.
const SIGNED_RE = /https?:\/\/[^"'\s)<>]*\/storage\/v1\/object\/sign\/note-images\/([^"'\s?)<>]+)\?token=[^"'\s)<>&]+/g;

export const NOTE_IMAGE_LINK_SECONDS = 60 * 60;

export function replaceNoteImageUrls(text: string, urls: Record<string, string>): string {
  return text.replace(SIGNED_RE, (match, raw: string) => {
    let path = raw;
    try { path = decodeURIComponent(raw); } catch { /* keep raw */ }
    return urls[path] || match;
  });
}

export async function refreshNoteImageUrls<T extends { id: string; content: string; featured_image?: string }>(notes: T[]): Promise<T[]> {
  const withImages = notes.filter(n => `${n.content} ${n.featured_image || ''}`.includes('note-images/'));
  if (withImages.length === 0) return notes;
  try {
    const { data, error } = await supabase.functions.invoke('note-image-urls', {
      body: { noteIds: withImages.map(n => n.id) },
    });
    if (error || !data?.urls) return notes;
    const urls = data.urls as Record<string, string>;
    return notes.map(n => ({
      ...n,
      content: replaceNoteImageUrls(n.content, urls),
      featured_image: n.featured_image ? replaceNoteImageUrls(n.featured_image, urls) : n.featured_image,
    }));
  } catch (e) {
    console.error('image link refresh failed', e);
    return notes;
  }
}
