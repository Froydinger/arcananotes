# Architecture rules

- Keep installed app icon artwork separate from transparent in-app mascots; Apple renders transparent icon pixels with an unwanted background.
- Version replaced installed icons and social share images with new filenames so existing browser and social caches can distinguish them.
- Note-writing functions call OpenAI directly with the server-held OPENAI_API_KEY and no gateway fallback, so a missing key cannot silently bill workspace credits; image generation remains independent.
- Floating editor tools measure their rendered width and visible navigation bounds for placement and dragging, and observe size changes so sidebar transitions cannot cover their controls.
- Menu creation waits for its blur exit before navigation; page arrivals animate opacity only to preserve fixed tool coordinates, with reduced-motion overrides.
- Practical note suggestions use shared deterministic blank templates, not model-generated articles, so choosing a template is instant and preserves fill-in fields.
- PIN notes use client-side AES-GCM with PBKDF2-derived non-exportable keys held only in the mounted private editor; atomic owner-only RPCs replace plaintext and clear note-linked history. After the PIN gate, reuse the normal editor UI with an in-memory adapter that writes only through the encrypted save RPC. Never pass decrypted content to shared note state, ordinary autosave, checklist tables, sharing, media, or AI persistence.
- Dialog and confirmation surfaces are opaque semantic popover colors above navigation, overriding legacy glass backgrounds to keep both themes readable.
- Tile actions use a full-width bottom sheet with large targets on mobile and an anchored dropdown on desktop; PIN setup is a full-screen two-step dial pad so navigation and keyboards cannot obscure it.
- Shared mobile dialog, sheet, dropdown, and popover primitives use bottom-drawer geometry and semantic opaque surfaces; PIN screens are exempt and remain full-screen, while desktop anchoring remains unchanged.
- Note refreshes reject results started before a local mutation, and creation inserts initial content atomically, so delayed list reads cannot overwrite a new template note.
