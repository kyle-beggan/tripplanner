export interface TripPlaylistSong {
    id: string
    title: string
    artist: string
    album?: string | null
    artwork_url?: string | null
    preview_url?: string | null
    duration_ms?: number | null
    apple_music_url?: string | null
    spotify_url?: string | null
    is_music_night: boolean
    is_played?: boolean
    note?: string | null
    added_by: string
    added_by_name: string
    added_by_avatar?: string | null
    upvotes: string[]
    created_at: string
}

export interface TripPlaylistLinks {
    spotify_url?: string | null
    apple_music_url?: string | null
}
