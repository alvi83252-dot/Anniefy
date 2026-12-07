/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_BASE?: string;
  readonly VITE_SPOTIFY_CLIENT_ID?: string;
  /** Optional MQTT-over-WebSocket broker used by jam sessions. */
  readonly VITE_JAM_RELAY_URL?: string;
  readonly VITE_SUPABASE_URL?: string;
  /** New-style publishable key (`sb_publishable_…`). */
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  /** Legacy anon key, still accepted when the publishable key is absent. */
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_ADMIN_EMAILS?: string;
  /** Where the DJ's voice function lives (default `/api/voice`). */
  readonly VITE_VOICE_PROXY_URL?: string;
  /** Where the voice-clone function lives (default `/api/clone`). */
  readonly VITE_CLONE_PROXY_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
