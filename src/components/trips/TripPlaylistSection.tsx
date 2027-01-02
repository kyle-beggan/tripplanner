'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
    Check,
    CheckCircle2,
    Circle,
    Copy,
    ExternalLink,
    Guitar,
    Link2,
    Loader2,
    Mic2,
    Music,
    Pause,
    Play,
    Plus,
    Search,
    Sparkles,
    ThumbsUp,
    Trash2,
    X,
} from 'lucide-react'
import { toast } from 'sonner'
import type { TripPlaylistLinks, TripPlaylistSong } from '@/lib/playlist-types'
import {
    addTripPlaylistSong,
    removeTripPlaylistSong,
    toggleTripPlaylistSongUpvote,
    updateTripPlaylistLinks,
    updateTripPlaylistSong,
} from '@/app/trips/actions'
import ConfirmationModal from '@/components/ui/ConfirmationModal'
import { useModalViewportLock } from '@/hooks/useModalViewportLock'
import { triggerHaptic } from '@/lib/native'

interface MusicSearchResult {
    externalId: string
    title: string
    artist: string
    album?: string | null
    artworkUrl?: string | null
    previewUrl?: string | null
    durationMs?: number | null
    appleMusicUrl?: string | null
    spotifyUrl?: string | null
    source: 'itunes' | 'spotify_link' | 'apple_link'
}

interface TripPlaylistSectionProps {
    tripId: string
    tripName: string
    initialSongs: TripPlaylistSong[]
    initialLinks?: TripPlaylistLinks | null
    canContribute: boolean
    canEditLinks: boolean
    currentUserId?: string
    isAdminOrOwner: boolean
}

function formatDuration(ms?: number | null): string | null {
    if (!ms || ms <= 0) return null
    const totalSeconds = Math.round(ms / 1000)
    const mins = Math.floor(totalSeconds / 60)
    const secs = totalSeconds % 60
    return `${mins}:${secs.toString().padStart(2, '0')}`
}

function getSpotifyUrl(song: TripPlaylistSong): string {
    if (song.spotify_url) return song.spotify_url
    return `https://open.spotify.com/search/${encodeURIComponent(`${song.title} ${song.artist}`)}`
}

function getAppleMusicUrl(song: TripPlaylistSong): string {
    if (song.apple_music_url) return song.apple_music_url
    return `https://music.apple.com/us/search?term=${encodeURIComponent(`${song.title} ${song.artist}`)}`
}

function getChordsLyricsUrl(song: TripPlaylistSong): string {
    return `https://www.google.com/search?q=${encodeURIComponent(`${song.title} ${song.artist} chords lyrics`)}`
}

function SpotifyIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
    return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
            <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.59 14.42a.62.62 0 0 1-.86.2c-2.36-1.44-5.32-1.77-8.82-.97a.62.62 0 0 1-.28-1.22c3.83-.87 7.11-.5 9.76 1.12a.62.62 0 0 1 .2.87zm1.22-2.72a.78.78 0 0 1-1.07.25c-2.7-1.66-6.82-2.14-10.01-1.17a.78.78 0 1 1-.45-1.5c3.65-1.1 8.18-.57 11.28 1.34a.78.78 0 0 1 .25 1.08zm.1-2.83c-3.24-1.92-8.58-2.1-11.67-1.16a.94.94 0 1 1-.54-1.8c3.55-1.08 9.45-.87 13.17 1.34a.94.94 0 0 1-.96 1.62z" />
        </svg>
    )
}

function AppleMusicIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
    return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
            <path d="M19.5 3.2a.75.75 0 0 0-.62-.18l-9 1.8a.75.75 0 0 0-.6.73v10.1a3.25 3.25 0 1 0 1.5 2.74V10.1l7.5-1.5v5.65a3.25 3.25 0 1 0 1.5 2.74V3.75a.75.75 0 0 0-.28-.55z" />
        </svg>
    )
}

export default function TripPlaylistSection({
    tripId,
    tripName,
    initialSongs,
    initialLinks,
    canContribute,
    canEditLinks,
    currentUserId,
    isAdminOrOwner,
}: TripPlaylistSectionProps) {
    const router = useRouter()
    const [songs, setSongs] = useState<TripPlaylistSong[]>(initialSongs)
    const [links, setLinks] = useState<TripPlaylistLinks>(initialLinks || {})
    const [activeTab, setActiveTab] = useState<'all' | 'music_night'>('all')
    const [sortBy, setSortBy] = useState<'votes' | 'recent'>('votes')
    const [copied, setCopied] = useState(false)

    // Audio preview playback state (shared across list & add modal)
    const audioRef = useRef<HTMLAudioElement | null>(null)
    const [playingPreviewUrl, setPlayingPreviewUrl] = useState<string | null>(null)
    const [audioProgress, setAudioProgress] = useState(0)

    // Add Song dialog state
    const addDialogRef = useRef<HTMLDialogElement | null>(null)
    const addTitleId = useId()
    const [isAddOpen, setIsAddOpen] = useState(false)
    const [searchQuery, setSearchQuery] = useState('')
    const [isSearching, setIsSearching] = useState(false)
    const [searchResults, setSearchResults] = useState<MusicSearchResult[]>([])
    const [detectedLinkType, setDetectedLinkType] = useState<'spotify' | 'apple_music' | null>(null)
    const [selectedTrack, setSelectedTrack] = useState<MusicSearchResult | null>(null)
    const [manualMode, setManualMode] = useState(false)
    const [manualTitle, setManualTitle] = useState('')
    const [manualArtist, setManualArtist] = useState('')
    const [isMusicNight, setIsMusicNight] = useState(false)
    const [songNote, setSongNote] = useState('')
    const [isSubmittingSong, setIsSubmittingSong] = useState(false)

    // Edit Playlist Links dialog state
    const linksDialogRef = useRef<HTMLDialogElement | null>(null)
    const linksTitleId = useId()
    const [isLinksOpen, setIsLinksOpen] = useState(false)
    const [spotifyLinkInput, setSpotifyLinkInput] = useState(initialLinks?.spotify_url || '')
    const [appleLinkInput, setAppleLinkInput] = useState(initialLinks?.apple_music_url || '')
    const [isSavingLinks, setIsSavingLinks] = useState(false)

    // Delete confirmation state
    const [pendingDeleteSong, setPendingDeleteSong] = useState<TripPlaylistSong | null>(null)
    const [isDeleting, setIsDeleting] = useState(false)

    // Sync props when server revalidates
    useEffect(() => {
        setSongs(initialSongs)
    }, [initialSongs])

    useEffect(() => {
        setLinks(initialLinks || {})
    }, [initialLinks])

    // Hide BottomTabBar on mobile when either dialog is open
    useModalViewportLock(isAddOpen || isLinksOpen)

    // Stop preview audio on unmount
    const stopPreview = useCallback(() => {
        if (audioRef.current) {
            audioRef.current.pause()
            audioRef.current.currentTime = 0
        }
        setPlayingPreviewUrl(null)
        setAudioProgress(0)
    }, [])

    useEffect(() => {
        return () => {
            if (audioRef.current) {
                audioRef.current.pause()
                audioRef.current = null
            }
        }
    }, [])

    const togglePreview = useCallback(
        (previewUrl?: string | null) => {
            if (!previewUrl) return
            void triggerHaptic('light')

            if (playingPreviewUrl === previewUrl) {
                stopPreview()
                return
            }

            if (audioRef.current) {
                audioRef.current.pause()
            }

            const audio = new Audio(previewUrl)
            audioRef.current = audio
            setPlayingPreviewUrl(previewUrl)
            setAudioProgress(0)

            audio.ontimeupdate = () => {
                if (audio.duration > 0) {
                    setAudioProgress((audio.currentTime / audio.duration) * 100)
                }
            }
            audio.onended = () => {
                setPlayingPreviewUrl(null)
                setAudioProgress(0)
            }
            audio.onerror = () => {
                setPlayingPreviewUrl(null)
                setAudioProgress(0)
                toast.error('Audio preview unavailable for this track.')
            }

            void audio.play().catch(() => {
                setPlayingPreviewUrl(null)
                toast.error('Could not play audio preview.')
            })
        },
        [playingPreviewUrl, stopPreview]
    )

    // Sync native <dialog> showModal() / close() + Safari light-dismiss fallback
    useEffect(() => {
        const dialog = addDialogRef.current
        if (!dialog) return

        if (isAddOpen && !dialog.open) {
            dialog.showModal()
        } else if (!isAddOpen && dialog.open) {
            dialog.close()
        }
    }, [isAddOpen])

    useEffect(() => {
        const dialog = linksDialogRef.current
        if (!dialog) return

        if (isLinksOpen && !dialog.open) {
            dialog.showModal()
        } else if (!isLinksOpen && dialog.open) {
            dialog.close()
        }
    }, [isLinksOpen])

    // Attach pointer-based light-dismiss fallback for browsers without <dialog closedby="any"> (e.g. Safari)
    useEffect(() => {
        const attachLightDismiss = (
            dialog: HTMLDialogElement | null,
            onDismiss: () => void
        ) => {
            if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return () => {}
            let pressedOutside = false
            const isOutside = (e: PointerEvent) => {
                const r = dialog.getBoundingClientRect()
                return (
                    e.clientX < r.left ||
                    e.clientX > r.right ||
                    e.clientY < r.top ||
                    e.clientY > r.bottom
                )
            }
            const onPointerDown = (e: PointerEvent) => {
                pressedOutside = isOutside(e)
            }
            const onPointerUp = (e: PointerEvent) => {
                if (pressedOutside && isOutside(e)) {
                    onDismiss()
                }
                pressedOutside = false
            }
            dialog.addEventListener('pointerdown', onPointerDown)
            dialog.addEventListener('pointerup', onPointerUp)
            return () => {
                dialog.removeEventListener('pointerdown', onPointerDown)
                dialog.removeEventListener('pointerup', onPointerUp)
            }
        }

        const cleanupAdd = attachLightDismiss(addDialogRef.current, () => setIsAddOpen(false))
        const cleanupLinks = attachLightDismiss(linksDialogRef.current, () => setIsLinksOpen(false))
        return () => {
            cleanupAdd()
            cleanupLinks()
        }
    }, [])

    // Debounced song / link search
    useEffect(() => {
        if (!isAddOpen) return
        const trimmed = searchQuery.trim()
        if (trimmed.length < 2) {
            setSearchResults([])
            setDetectedLinkType(null)
            setIsSearching(false)
            return
        }

        let cancelled = false
        const isUrl = /^https?:\/\//i.test(trimmed)
        const timer = setTimeout(async () => {
            setIsSearching(true)
            try {
                const res = await fetch(`/api/music/search?q=${encodeURIComponent(trimmed)}`, {
                    cache: 'no-store',
                })
                if (!res.ok) throw new Error('Search failed')
                const data = (await res.json()) as {
                    results?: MusicSearchResult[]
                    detectedLink?: 'spotify' | 'apple_music'
                }
                if (cancelled) return
                const list = data.results || []
                setSearchResults(list)
                setDetectedLinkType(data.detectedLink || null)
                // If user pasted a single direct Spotify/Apple Music link and we found a match, auto-select it
                if (data.detectedLink && list.length === 1) {
                    setSelectedTrack(list[0])
                }
            } catch {
                if (!cancelled) {
                    setSearchResults([])
                }
            } finally {
                if (!cancelled) {
                    setIsSearching(false)
                }
            }
        }, isUrl ? 50 : 300)

        return () => {
            cancelled = true
            clearTimeout(timer)
        }
    }, [searchQuery, isAddOpen])

    const musicNightCount = useMemo(
        () => songs.filter((s) => s.is_music_night).length,
        [songs]
    )

    const musicNightPlayedCount = useMemo(
        () => songs.filter((s) => s.is_music_night && s.is_played).length,
        [songs]
    )

    const visibleSongs = useMemo(() => {
        const filtered = activeTab === 'music_night' ? songs.filter((s) => s.is_music_night) : songs
        return [...filtered].sort((a, b) => {
            // In Music Night view, keep unplayed songs above already-played songs
            if (activeTab === 'music_night' && Boolean(a.is_played) !== Boolean(b.is_played)) {
                return a.is_played ? 1 : -1
            }
            if (sortBy === 'votes') {
                const diff = (b.upvotes?.length || 0) - (a.upvotes?.length || 0)
                if (diff !== 0) return diff
            }
            return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        })
    }, [songs, activeTab, sortBy])

    const openAddDialog = () => {
        void triggerHaptic('light')
        setSearchQuery('')
        setSearchResults([])
        setDetectedLinkType(null)
        setSelectedTrack(null)
        setManualMode(false)
        setManualTitle('')
        setManualArtist('')
        setIsMusicNight(activeTab === 'music_night')
        setSongNote('')
        setIsAddOpen(true)
    }

    const closeAddDialog = () => {
        stopPreview()
        setIsAddOpen(false)
    }

    const handleSubmitSong = async (e: React.FormEvent) => {
        e.preventDefault()
        if (isSubmittingSong) return

        const title = manualMode ? manualTitle.trim() : selectedTrack?.title?.trim() || ''
        const artist = manualMode ? manualArtist.trim() : selectedTrack?.artist?.trim() || ''
        if (!title || !artist) {
            toast.error('Please select a song or enter a title and artist.')
            return
        }

        setIsSubmittingSong(true)
        try {
            const res = await addTripPlaylistSong(tripId, {
                title,
                artist,
                album: manualMode ? null : selectedTrack?.album || null,
                artwork_url: manualMode ? null : selectedTrack?.artworkUrl || null,
                preview_url: manualMode ? null : selectedTrack?.previewUrl || null,
                duration_ms: manualMode ? null : selectedTrack?.durationMs || null,
                apple_music_url: manualMode ? null : selectedTrack?.appleMusicUrl || null,
                spotify_url: manualMode ? null : selectedTrack?.spotifyUrl || null,
                is_music_night: isMusicNight,
                note: songNote.trim() || null,
            })

            if (!res.success || !res.song) {
                toast.error(res.message || 'Failed to add song')
                return
            }

            setSongs((prev) => [res.song!, ...prev])
            void triggerHaptic('success')
            toast.success(
                isMusicNight
                    ? `Added "${res.song.title}" to Music Night Playlist`
                    : `Added "${res.song.title}" to Trip Playlist`
            )
            closeAddDialog()
            router.refresh()
        } catch {
            toast.error('Failed to add song')
        } finally {
            setIsSubmittingSong(false)
        }
    }

    const handleToggleUpvote = async (song: TripPlaylistSong) => {
        if (!canContribute || !currentUserId) return
        void triggerHaptic('light')

        const prevSongs = songs
        const alreadyUpvoted = song.upvotes?.includes(currentUserId)
        const nextUpvotes = alreadyUpvoted
            ? song.upvotes.filter((id) => id !== currentUserId)
            : [...(song.upvotes || []), currentUserId]

        setSongs((prev) =>
            prev.map((s) => (s.id === song.id ? { ...s, upvotes: nextUpvotes } : s))
        )

        const res = await toggleTripPlaylistSongUpvote(tripId, song.id)
        if (!res.success) {
            setSongs(prevSongs)
            toast.error(res.message || 'Failed to update vote')
        } else if (res.upvotes) {
            setSongs((prev) =>
                prev.map((s) => (s.id === song.id ? { ...s, upvotes: res.upvotes! } : s))
            )
        }
    }

    const handleToggleMusicNight = async (song: TripPlaylistSong) => {
        if (!canContribute) return
        void triggerHaptic('light')

        const prevSongs = songs
        const nextVal = !song.is_music_night

        setSongs((prev) =>
            prev.map((s) => (s.id === song.id ? { ...s, is_music_night: nextVal } : s))
        )

        const res = await updateTripPlaylistSong(tripId, song.id, { is_music_night: nextVal })
        if (!res.success) {
            setSongs(prevSongs)
            toast.error(res.message || 'Failed to update song')
        } else {
            toast.success(
                nextVal
                    ? `Added "${song.title}" to Music Night`
                    : `Removed "${song.title}" from Music Night`
            )
        }
    }

    const handleTogglePlayed = async (song: TripPlaylistSong) => {
        if (!canContribute) return
        void triggerHaptic('light')

        const prevSongs = songs
        const nextVal = !song.is_played

        setSongs((prev) =>
            prev.map((s) => (s.id === song.id ? { ...s, is_played: nextVal } : s))
        )

        const res = await updateTripPlaylistSong(tripId, song.id, { is_played: nextVal })
        if (!res.success) {
            setSongs(prevSongs)
            toast.error(res.message || 'Failed to update song status')
        }
    }

    const handleConfirmDelete = async () => {
        if (!pendingDeleteSong || isDeleting) return
        setIsDeleting(true)
        const target = pendingDeleteSong
        try {
            const res = await removeTripPlaylistSong(tripId, target.id)
            if (!res.success) {
                toast.error(res.message || 'Failed to remove song')
                return
            }
            if (target.preview_url && playingPreviewUrl === target.preview_url) {
                stopPreview()
            }
            setSongs((prev) => prev.filter((s) => s.id !== target.id))
            setPendingDeleteSong(null)
            toast.success(`Removed "${target.title}"`)
            router.refresh()
        } catch {
            toast.error('Failed to remove song')
        } finally {
            setIsDeleting(false)
        }
    }

    const handleSaveLinks = async (e: React.FormEvent) => {
        e.preventDefault()
        if (isSavingLinks) return
        setIsSavingLinks(true)
        try {
            const res = await updateTripPlaylistLinks(tripId, {
                spotify_url: spotifyLinkInput.trim() || null,
                apple_music_url: appleLinkInput.trim() || null,
            })
            if (!res.success) {
                toast.error(res.message || 'Failed to save links')
                return
            }
            setLinks(res.links || {})
            setIsLinksOpen(false)
            void triggerHaptic('success')
            toast.success('Playlist links updated')
            router.refresh()
        } catch {
            toast.error('Failed to save links')
        } finally {
            setIsSavingLinks(false)
        }
    }

    const handleCopyTracklist = async () => {
        if (visibleSongs.length === 0) return
        void triggerHaptic('light')
        const header =
            activeTab === 'music_night'
                ? `${tripName} — Music Night Playlist`
                : `${tripName} — Trip Playlist`
        const lines = visibleSongs.map(
            (s, idx) =>
                `${idx + 1}. ${s.title} - ${s.artist}${s.is_music_night && activeTab === 'all' ? ' [Music Night]' : ''}`
        )
        const text = `${header}\n${lines.join('\n')}`
        try {
            await navigator.clipboard.writeText(text)
            setCopied(true)
            toast.success(`Copied ${visibleSongs.length} song${visibleSongs.length === 1 ? '' : 's'} to clipboard`)
            setTimeout(() => setCopied(false), 2000)
        } catch {
            toast.error('Unable to copy to clipboard')
        }
    }

    const hasExternalLinks = Boolean(links.spotify_url || links.apple_music_url)

    return (
        <div className="space-y-4">
            {/* Top Controls: Tabs + Actions */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                {/* Segmented Filter Tabs */}
                <div
                    role="tablist"
                    aria-label="Playlist view"
                    className="inline-flex items-center rounded-xl bg-gray-100 p-1 self-start w-full sm:w-auto"
                >
                    <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === 'all'}
                        onClick={() => setActiveTab('all')}
                        className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs sm:text-sm font-semibold transition-all ${
                            activeTab === 'all'
                                ? 'bg-white text-indigo-700 shadow-sm'
                                : 'text-gray-600 hover:text-gray-900'
                        }`}
                    >
                        <Music className="w-3.5 h-3.5" />
                        <span>All Songs</span>
                        <span
                            className={`rounded-full px-1.5 py-0.2 text-[11px] font-bold ${
                                activeTab === 'all'
                                    ? 'bg-indigo-50 text-indigo-700'
                                    : 'bg-gray-200/80 text-gray-600'
                            }`}
                        >
                            {songs.length}
                        </span>
                    </button>

                    <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === 'music_night'}
                        onClick={() => setActiveTab('music_night')}
                        className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs sm:text-sm font-semibold transition-all ${
                            activeTab === 'music_night'
                                ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-sm'
                                : 'text-gray-600 hover:text-gray-900'
                        }`}
                    >
                        <Mic2 className="w-3.5 h-3.5" />
                        <span>Music Night</span>
                        <span
                            className={`rounded-full px-1.5 py-0.2 text-[11px] font-bold ${
                                activeTab === 'music_night'
                                    ? 'bg-white/25 text-white'
                                    : 'bg-amber-100 text-amber-800'
                            }`}
                        >
                            {musicNightCount}
                        </span>
                    </button>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-2">
                    {songs.length > 1 && (
                        <div className="inline-flex items-center rounded-lg border border-gray-200 bg-white p-0.5 text-xs">
                            <button
                                type="button"
                                onClick={() => setSortBy('votes')}
                                className={`rounded-md px-2 py-1 font-semibold transition-colors ${
                                    sortBy === 'votes'
                                        ? 'bg-indigo-50 text-indigo-700'
                                        : 'text-gray-500 hover:text-gray-800'
                                }`}
                            >
                                Top Voted
                            </button>
                            <button
                                type="button"
                                onClick={() => setSortBy('recent')}
                                className={`rounded-md px-2 py-1 font-semibold transition-colors ${
                                    sortBy === 'recent'
                                        ? 'bg-indigo-50 text-indigo-700'
                                        : 'text-gray-500 hover:text-gray-800'
                                }`}
                            >
                                Newest
                            </button>
                        </div>
                    )}

                    {visibleSongs.length > 0 && (
                        <button
                            type="button"
                            onClick={() => void handleCopyTracklist()}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors"
                            title="Copy tracklist to paste into Spotify or Apple Music playlist converters"
                        >
                            {copied ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                                <Copy className="w-3.5 h-3.5 text-gray-500" />
                            )}
                            <span>{copied ? 'Copied' : 'Copy List'}</span>
                        </button>
                    )}

                    {canEditLinks && (
                        <button
                            type="button"
                            onClick={() => {
                                setSpotifyLinkInput(links.spotify_url || '')
                                setAppleLinkInput(links.apple_music_url || '')
                                setIsLinksOpen(true)
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors"
                            title="Link shared Spotify or Apple Music playlist"
                        >
                            <Link2 className="w-3.5 h-3.5 text-gray-500" />
                            <span>{hasExternalLinks ? 'Edit Links' : 'Link Playlist'}</span>
                        </button>
                    )}

                    {canContribute && (
                        <button
                            type="button"
                            onClick={openAddDialog}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs sm:text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 active:scale-[0.98] transition-all ml-auto sm:ml-0"
                        >
                            <Plus className="w-4 h-4" />
                            <span>Add Song</span>
                        </button>
                    )}
                </div>
            </div>

            {/* External Linked Playlists Strip (Spotify / Apple Music) */}
            {hasExternalLinks && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-gray-50/90 border border-gray-200/80 px-3 py-2.5">
                    <span className="text-xs font-semibold text-gray-500 mr-1">
                        Listen on:
                    </span>
                    {links.spotify_url && (
                        <a
                            href={links.spotify_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#1DB954] px-3 py-1 text-xs font-bold text-white shadow-xs hover:brightness-95 transition-all"
                        >
                            <SpotifyIcon className="w-3.5 h-3.5" />
                            <span>Open in Spotify</span>
                            <ExternalLink className="w-3 h-3 opacity-80" />
                        </a>
                    )}
                    {links.apple_music_url && (
                        <a
                            href={links.apple_music_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#FA243C] px-3 py-1 text-xs font-bold text-white shadow-xs hover:brightness-95 transition-all"
                        >
                            <AppleMusicIcon className="w-3.5 h-3.5" />
                            <span>Open in Apple Music</span>
                            <ExternalLink className="w-3 h-3 opacity-80" />
                        </a>
                    )}
                </div>
            )}

            {/* Music Night Singalong Banner */}
            {activeTab === 'music_night' && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-gradient-to-r from-amber-50 via-orange-50 to-rose-50 border border-amber-200/80 px-3.5 py-2.5">
                    <div className="flex items-center gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-700">
                            <Guitar className="w-4 h-4" />
                        </div>
                        <div>
                            <p className="text-xs sm:text-sm font-bold text-amber-950">
                                Music Night Live Singalong Setlist
                            </p>
                            <p className="text-[11px] sm:text-xs text-amber-800/90">
                                Songs flagged for live performance. Check them off as you play!
                            </p>
                        </div>
                    </div>
                    {musicNightCount > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-xs font-bold text-amber-800 ring-1 ring-amber-200">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            {musicNightPlayedCount} / {musicNightCount} played
                        </span>
                    )}
                </div>
            )}

            {/* Song List or Empty State */}
            {visibleSongs.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-gray-300 bg-gray-50/70 py-10 px-4 text-center">
                    <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                        {activeTab === 'music_night' ? (
                            <Mic2 className="w-6 h-6 text-amber-600" />
                        ) : (
                            <Music className="w-6 h-6" />
                        )}
                    </div>
                    <p className="text-sm sm:text-base font-bold text-gray-900">
                        {activeTab === 'music_night'
                            ? 'No Music Night songs requested yet'
                            : 'No songs on the trip playlist yet'}
                    </p>
                    <p className="mt-1 text-xs sm:text-sm text-gray-500 max-w-md mx-auto">
                        {activeTab === 'music_night'
                            ? 'Toggle "Music Night" on any playlist track or add a song specifically for the live singalong.'
                            : 'Search by title or artist—or paste any Spotify or Apple Music link—to build the squad soundtrack.'}
                    </p>
                    {canContribute && (
                        <button
                            type="button"
                            onClick={openAddDialog}
                            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 transition-colors"
                        >
                            <Plus className="w-4 h-4" />
                            <span>
                                {activeTab === 'music_night'
                                    ? 'Request a Music Night Song'
                                    : 'Nominate the First Song'}
                            </span>
                        </button>
                    )}
                </div>
            ) : (
                <ul className="space-y-2.5" role="list">
                    {visibleSongs.map((song) => {
                        const isPlaying = Boolean(song.preview_url && playingPreviewUrl === song.preview_url)
                        const upvoteCount = song.upvotes?.length || 0
                        const hasUpvoted = Boolean(currentUserId && song.upvotes?.includes(currentUserId))
                        const canDelete = Boolean(
                            isAdminOrOwner || (currentUserId && song.added_by === currentUserId)
                        )
                        const durationLabel = formatDuration(song.duration_ms)

                        return (
                            <li
                                key={song.id}
                                className={`group rounded-xl border transition-all p-3 ${
                                    song.is_played && activeTab === 'music_night'
                                        ? 'border-emerald-200/80 bg-emerald-50/40 opacity-80'
                                        : song.is_music_night
                                            ? 'border-amber-200/80 bg-gradient-to-r from-white to-amber-50/30 hover:border-amber-300 hover:shadow-xs'
                                            : 'border-gray-200/80 bg-white hover:border-indigo-200 hover:shadow-xs'
                                }`}
                            >
                                <div className="flex items-start gap-3">
                                    {/* Artwork + 30s Preview Play Button */}
                                    <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-indigo-100 to-purple-100 ring-1 ring-black/5">
                                        {song.artwork_url ? (
                                            /* eslint-disable-next-line @next/next/no-img-element */
                                            <img
                                                src={song.artwork_url}
                                                alt={`${song.title} cover art`}
                                                width={56}
                                                height={56}
                                                loading="lazy"
                                                decoding="async"
                                                className="h-full w-full object-cover"
                                            />
                                        ) : (
                                            <div className="flex h-full w-full items-center justify-center text-indigo-500">
                                                <Music className="w-6 h-6" />
                                            </div>
                                        )}

                                        {song.preview_url && (
                                            <button
                                                type="button"
                                                onClick={() => togglePreview(song.preview_url)}
                                                aria-label={
                                                    isPlaying
                                                        ? `Pause preview of ${song.title}`
                                                        : `Play 30-second preview of ${song.title}`
                                                }
                                                className={`absolute inset-0 flex items-center justify-center transition-all ${
                                                    isPlaying
                                                        ? 'bg-black/55 text-white'
                                                        : 'bg-black/30 sm:bg-black/0 sm:group-hover:bg-black/45 text-white sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100'
                                                }`}
                                            >
                                                {isPlaying ? (
                                                    <Pause className="w-5 h-5 fill-current" />
                                                ) : (
                                                    <Play className="w-5 h-5 fill-current ml-0.5" />
                                                )}
                                            </button>
                                        )}

                                        {isPlaying && (
                                            <div
                                                className="absolute bottom-0 left-0 right-0 h-1 bg-black/40"
                                                aria-hidden="true"
                                            >
                                                <div
                                                    className="h-full bg-indigo-400 transition-all duration-150"
                                                    style={{ width: `${Math.min(100, audioProgress)}%` }}
                                                />
                                            </div>
                                        )}
                                    </div>

                                    {/* Main Song Details */}
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <p
                                                        className={`text-sm font-bold text-gray-900 truncate ${
                                                            song.is_played && activeTab === 'music_night'
                                                                ? 'line-through text-gray-500'
                                                                : ''
                                                        }`}
                                                    >
                                                        {song.title}
                                                    </p>
                                                    {song.is_music_night && (
                                                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 shrink-0">
                                                            <Mic2 className="w-2.5 h-2.5" />
                                                            Music Night
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-xs text-gray-600 truncate mt-0.5">
                                                    {song.artist}
                                                    {durationLabel ? ` • ${durationLabel}` : ''}
                                                </p>
                                            </div>

                                            {/* Upvote Button */}
                                            <button
                                                type="button"
                                                onClick={() => void handleToggleUpvote(song)}
                                                disabled={!canContribute}
                                                aria-pressed={hasUpvoted}
                                                aria-label={`Upvote ${song.title} (${upvoteCount})`}
                                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold shrink-0 transition-all ${
                                                    hasUpvoted
                                                        ? 'bg-indigo-600 text-white shadow-xs'
                                                        : 'bg-gray-100 text-gray-700 hover:bg-indigo-50 hover:text-indigo-700'
                                                } disabled:opacity-60`}
                                            >
                                                <ThumbsUp className="w-3.5 h-3.5" />
                                                <span>{upvoteCount}</span>
                                            </button>
                                        </div>

                                        {/* Optional Singalong Note */}
                                        {song.note && (
                                            <p className="mt-1.5 text-xs text-amber-900 bg-amber-50/90 border border-amber-200/70 rounded-lg px-2 py-1 inline-block max-w-full">
                                                &ldquo;{song.note}&rdquo;
                                            </p>
                                        )}

                                        {/* Metadata + Controls Footer */}
                                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                                            <span className="text-[11px] text-gray-400">
                                                Added by{' '}
                                                <span className="font-medium text-gray-600">
                                                    {song.added_by_name}
                                                </span>
                                            </span>

                                            <div className="flex flex-wrap items-center gap-1.5">
                                                {/* Music Night Toggle Switch */}
                                                {canContribute && (
                                                    <button
                                                        type="button"
                                                        role="switch"
                                                        aria-checked={song.is_music_night}
                                                        onClick={() => void handleToggleMusicNight(song)}
                                                        title={
                                                            song.is_music_night
                                                                ? 'Remove from Music Night Playlist'
                                                                : 'Add to Music Night Playlist'
                                                        }
                                                        className={`inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-semibold transition-colors border ${
                                                            song.is_music_night
                                                                ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                                                : 'border-gray-200 bg-white text-gray-600 hover:border-amber-300 hover:text-amber-700'
                                                        }`}
                                                    >
                                                        <span
                                                            aria-hidden="true"
                                                            className={`relative inline-flex h-3.5 w-6 items-center rounded-full transition-colors ${
                                                                song.is_music_night
                                                                    ? 'bg-amber-500'
                                                                    : 'bg-gray-300'
                                                            }`}
                                                        >
                                                            <span
                                                                className={`inline-block h-2.5 w-2.5 transform rounded-full bg-white shadow-xs transition-transform ${
                                                                    song.is_music_night
                                                                        ? 'translate-x-3'
                                                                        : 'translate-x-0.5'
                                                                }`}
                                                            />
                                                        </span>
                                                        <span>Music Night</span>
                                                    </button>
                                                )}

                                                {/* Played Checkmark for Music Night Songs */}
                                                {song.is_music_night && canContribute && (
                                                    <button
                                                        type="button"
                                                        onClick={() => void handleTogglePlayed(song)}
                                                        aria-pressed={Boolean(song.is_played)}
                                                        className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold border transition-colors ${
                                                            song.is_played
                                                                ? 'border-emerald-300 bg-emerald-100 text-emerald-800'
                                                                : 'border-gray-200 bg-white text-gray-600 hover:border-emerald-300 hover:text-emerald-700'
                                                        }`}
                                                    >
                                                        {song.is_played ? (
                                                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                                        ) : (
                                                            <Circle className="w-3.5 h-3.5 text-gray-400" />
                                                        )}
                                                        <span>{song.is_played ? 'Played' : 'Mark Played'}</span>
                                                    </button>
                                                )}

                                                {/* External Open Links */}
                                                <a
                                                    href={getSpotifyUrl(song)}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    aria-label={`Open ${song.title} in Spotify`}
                                                    title="Open in Spotify"
                                                    className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#1DB954]/10 text-[#169c46] hover:bg-[#1DB954] hover:text-white transition-colors"
                                                >
                                                    <SpotifyIcon className="w-3.5 h-3.5" />
                                                </a>

                                                <a
                                                    href={getAppleMusicUrl(song)}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    aria-label={`Open ${song.title} in Apple Music`}
                                                    title="Open in Apple Music"
                                                    className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#FA243C]/10 text-[#d91c32] hover:bg-[#FA243C] hover:text-white transition-colors"
                                                >
                                                    <AppleMusicIcon className="w-3.5 h-3.5" />
                                                </a>

                                                {song.is_music_night && (
                                                    <a
                                                        href={getChordsLyricsUrl(song)}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        aria-label={`Find chords and lyrics for ${song.title}`}
                                                        title="Chords & Lyrics"
                                                        className="inline-flex items-center gap-1 rounded-full bg-amber-100/80 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-200 transition-colors"
                                                    >
                                                        <Guitar className="w-3 h-3" />
                                                        <span className="hidden xs:inline">Chords</span>
                                                    </a>
                                                )}

                                                {canDelete && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setPendingDeleteSong(song)}
                                                        aria-label={`Remove ${song.title}`}
                                                        title="Remove song"
                                                        className="inline-flex h-7 w-7 items-center justify-center rounded-full text-gray-400 hover:bg-red-50 hover:text-red-600 transition-colors"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </li>
                        )
                    })}
                </ul>
            )}

            {/* Add Song Native Modal Dialog */}
            <dialog
                ref={addDialogRef}
                aria-labelledby={addTitleId}
                {...({ closedby: 'any' } as Record<string, string>)}
                onClose={() => {
                    stopPreview()
                    setIsAddOpen(false)
                }}
                className="m-auto w-[calc(100%-1.5rem)] max-w-lg rounded-2xl bg-white p-0 shadow-2xl ring-1 ring-black/10 backdrop:bg-gray-900/60 max-h-[88dvh] overflow-hidden open:flex open:flex-col"
            >
                {/* Header */}
                <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3.5 sm:px-5 shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                            <Music className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                            <h1 id={addTitleId} className="text-base font-bold text-gray-900 truncate">
                                Nominate a Song
                            </h1>
                            <p className="text-xs text-gray-500 truncate">
                                Search by song/artist or paste a Spotify or Apple Music link
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={closeAddDialog}
                        aria-label="Close dialog"
                        className="rounded-full p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition-colors"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                {/* Body */}
                <form
                    onSubmit={handleSubmitSong}
                    className="flex flex-col flex-1 min-h-0 overflow-hidden"
                >
                    <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5 space-y-4">
                        {!manualMode && !selectedTrack && (
                            <>
                                <div className="relative">
                                    <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                                    <input
                                        type="search"
                                        autoFocus
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        placeholder="Song title, artist, or Spotify / Apple Music URL..."
                                        className="w-full rounded-xl border border-gray-300 bg-gray-50/60 py-2.5 !pl-9 !pr-9 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                    />
                                    {isSearching && (
                                        <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 animate-spin text-indigo-600" />
                                    )}
                                </div>

                                {detectedLinkType && (
                                    <div className="flex items-center gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800">
                                        <Sparkles className="w-3.5 h-3.5 shrink-0" />
                                        <span>
                                            {detectedLinkType === 'spotify'
                                                ? 'Spotify link detected!'
                                                : 'Apple Music link detected!'}
                                        </span>
                                    </div>
                                )}

                                {/* Search Results */}
                                {searchResults.length > 0 ? (
                                    <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 overflow-hidden">
                                        {searchResults.map((track) => {
                                            const isPlaying = Boolean(
                                                track.previewUrl && playingPreviewUrl === track.previewUrl
                                            )
                                            return (
                                                <li
                                                    key={track.externalId}
                                                    className="flex items-center gap-3 p-2.5 bg-white hover:bg-indigo-50/40 transition-colors"
                                                >
                                                    <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-gray-100">
                                                        {track.artworkUrl ? (
                                                            /* eslint-disable-next-line @next/next/no-img-element */
                                                            <img
                                                                src={track.artworkUrl}
                                                                alt=""
                                                                width={44}
                                                                height={44}
                                                                className="h-full w-full object-cover"
                                                            />
                                                        ) : (
                                                            <div className="flex h-full w-full items-center justify-center text-gray-400">
                                                                <Music className="w-5 h-5" />
                                                            </div>
                                                        )}
                                                        {track.previewUrl && (
                                                            <button
                                                                type="button"
                                                                onClick={() => togglePreview(track.previewUrl)}
                                                                aria-label={
                                                                    isPlaying
                                                                        ? `Pause ${track.title}`
                                                                        : `Preview ${track.title}`
                                                                }
                                                                className={`absolute inset-0 flex items-center justify-center text-white transition-colors ${
                                                                    isPlaying
                                                                        ? 'bg-black/55'
                                                                        : 'bg-black/30 hover:bg-black/50'
                                                                }`}
                                                            >
                                                                {isPlaying ? (
                                                                    <Pause className="w-4 h-4 fill-current" />
                                                                ) : (
                                                                    <Play className="w-4 h-4 fill-current ml-0.5" />
                                                                )}
                                                            </button>
                                                        )}
                                                    </div>

                                                    <div className="min-w-0 flex-1">
                                                        <p className="text-sm font-semibold text-gray-900 truncate">
                                                            {track.title}
                                                        </p>
                                                        <p className="text-xs text-gray-500 truncate">
                                                            {track.artist}
                                                            {track.album ? ` • ${track.album}` : ''}
                                                        </p>
                                                    </div>

                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            stopPreview()
                                                            setSelectedTrack(track)
                                                        }}
                                                        className="shrink-0 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-600 hover:text-white transition-colors"
                                                    >
                                                        Select
                                                    </button>
                                                </li>
                                            )
                                        })}
                                    </ul>
                                ) : searchQuery.trim().length >= 2 && !isSearching ? (
                                    <div className="rounded-xl border border-dashed border-gray-200 py-6 px-4 text-center">
                                        <p className="text-sm font-medium text-gray-700">
                                            No matching tracks found
                                        </p>
                                        <p className="text-xs text-gray-500 mt-1">
                                            Try another search or enter the song manually below.
                                        </p>
                                    </div>
                                ) : (
                                    <div className="rounded-xl bg-gray-50/80 border border-gray-100 p-4 text-center text-xs text-gray-500">
                                        Tip: Tap any album cover in results to hear a 30-second preview before nominating.
                                    </div>
                                )}

                                <div className="text-center pt-1">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            stopPreview()
                                            setManualMode(true)
                                            if (searchQuery.trim() && !/^https?:\/\//i.test(searchQuery.trim())) {
                                                setManualTitle(searchQuery.trim())
                                            }
                                        }}
                                        className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 underline underline-offset-2"
                                    >
                                        Can&apos;t find it? Enter song title &amp; artist manually
                                    </button>
                                </div>
                            </>
                        )}

                        {/* Selected Track Preview Card */}
                        {selectedTrack && !manualMode && (
                            <div className="flex items-center gap-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-3">
                                <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-indigo-100 ring-1 ring-black/5">
                                    {selectedTrack.artworkUrl ? (
                                        /* eslint-disable-next-line @next/next/no-img-element */
                                        <img
                                            src={selectedTrack.artworkUrl}
                                            alt=""
                                            width={56}
                                            height={56}
                                            className="h-full w-full object-cover"
                                        />
                                    ) : (
                                        <div className="flex h-full w-full items-center justify-center text-indigo-500">
                                            <Music className="w-6 h-6" />
                                        </div>
                                    )}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm font-bold text-gray-900 truncate">
                                        {selectedTrack.title}
                                    </p>
                                    <p className="text-xs text-gray-600 truncate">
                                        {selectedTrack.artist}
                                    </p>
                                    {selectedTrack.album && (
                                        <p className="text-[11px] text-gray-400 truncate">
                                            {selectedTrack.album}
                                        </p>
                                    )}
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setSelectedTrack(null)}
                                    className="shrink-0 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-50"
                                >
                                    Change
                                </button>
                            </div>
                        )}

                        {/* Manual Entry Inputs */}
                        {manualMode && (
                            <div className="space-y-3">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
                                        Manual Song Entry
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setManualMode(false)}
                                        className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                                    >
                                        Back to Search
                                    </button>
                                </div>
                                <div>
                                    <label
                                        htmlFor="manual-song-title"
                                        className="block text-xs font-semibold text-gray-700 mb-1"
                                    >
                                        Song Title *
                                    </label>
                                    <input
                                        id="manual-song-title"
                                        type="text"
                                        required
                                        value={manualTitle}
                                        onChange={(e) => setManualTitle(e.target.value)}
                                        placeholder="e.g. Wagon Wheel"
                                        className="w-full rounded-xl border border-gray-300 py-2 !px-3 text-sm text-gray-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                    />
                                </div>
                                <div>
                                    <label
                                        htmlFor="manual-song-artist"
                                        className="block text-xs font-semibold text-gray-700 mb-1"
                                    >
                                        Artist *
                                    </label>
                                    <input
                                        id="manual-song-artist"
                                        type="text"
                                        required
                                        value={manualArtist}
                                        onChange={(e) => setManualArtist(e.target.value)}
                                        placeholder="e.g. Darius Rucker / Old Crow Medicine Show"
                                        className="w-full rounded-xl border border-gray-300 py-2 !px-3 text-sm text-gray-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                    />
                                </div>
                            </div>
                        )}

                        {/* Music Night Playlist Toggle + Optional Note (shown when ready to submit) */}
                        {(selectedTrack || manualMode) && (
                            <div className="space-y-3 pt-1">
                                <div
                                    className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
                                        isMusicNight
                                            ? 'border-amber-300 bg-amber-50/70'
                                            : 'border-gray-200 bg-gray-50/60'
                                    }`}
                                >
                                    <div className="flex items-start gap-2.5 min-w-0">
                                        <div
                                            className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                                                isMusicNight
                                                    ? 'bg-amber-500 text-white'
                                                    : 'bg-gray-200/80 text-gray-500'
                                            }`}
                                        >
                                            <Mic2 className="w-4 h-4" />
                                        </div>
                                        <div className="min-w-0">
                                            <p className="text-sm font-bold text-gray-900">
                                                Music Night Playlist
                                            </p>
                                            <p className="text-xs text-gray-600">
                                                Request this song to be played live during the singalong
                                            </p>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        role="switch"
                                        aria-checked={isMusicNight}
                                        aria-label="Toggle Music Night Playlist"
                                        onClick={() => {
                                            void triggerHaptic('light')
                                            setIsMusicNight((prev) => !prev)
                                        }}
                                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-2 ${
                                            isMusicNight ? 'bg-amber-500' : 'bg-gray-300'
                                        }`}
                                    >
                                        <span
                                            aria-hidden="true"
                                            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                                                isMusicNight ? 'translate-x-5.5' : 'translate-x-0.5'
                                            }`}
                                        />
                                    </button>
                                </div>

                                <div>
                                    <label
                                        htmlFor="playlist-song-note"
                                        className="block text-xs font-semibold text-gray-700 mb-1"
                                    >
                                        Note (optional)
                                    </label>
                                    <input
                                        id="playlist-song-note"
                                        type="text"
                                        maxLength={240}
                                        value={songNote}
                                        onChange={(e) => setSongNote(e.target.value)}
                                        placeholder={
                                            isMusicNight
                                                ? 'e.g. Acoustic guitar, capo 2, duet with Sarah...'
                                                : 'e.g. Beach day vibes, road trip classic...'
                                        }
                                        className="w-full rounded-xl border border-gray-300 py-2 !px-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                    />
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Footer */}
                    <div className="flex items-center justify-end gap-2 border-t border-gray-100 bg-gray-50/70 px-4 py-3 sm:px-5 shrink-0">
                        <button
                            type="button"
                            onClick={closeAddDialog}
                            className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 transition-colors"
                        >
                            Cancel
                        </button>
                        {(selectedTrack || manualMode) && (
                            <button
                                type="submit"
                                disabled={isSubmittingSong}
                                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors disabled:opacity-50 ${
                                    isMusicNight
                                        ? 'bg-amber-600 hover:bg-amber-700'
                                        : 'bg-indigo-600 hover:bg-indigo-700'
                                }`}
                            >
                                {isSubmittingSong ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                    <Plus className="w-4 h-4" />
                                )}
                                <span>
                                    {isMusicNight
                                        ? 'Add to Music Night'
                                        : 'Add to Playlist'}
                                </span>
                            </button>
                        )}
                    </div>
                </form>
            </dialog>

            {/* Host Links Native Modal Dialog */}
            <dialog
                ref={linksDialogRef}
                aria-labelledby={linksTitleId}
                {...({ closedby: 'any' } as Record<string, string>)}
                onClose={() => setIsLinksOpen(false)}
                className="m-auto w-[calc(100%-1.5rem)] max-w-md rounded-2xl bg-white p-0 shadow-2xl ring-1 ring-black/10 backdrop:bg-gray-900/60 overflow-hidden"
            >
                <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3.5 sm:px-5">
                    <div className="flex items-center gap-2.5">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                            <Link2 className="w-5 h-5" />
                        </div>
                        <div>
                            <h1 id={linksTitleId} className="text-base font-bold text-gray-900">
                                Link External Playlists
                            </h1>
                            <p className="text-xs text-gray-500">
                                Add your shared Spotify or Apple Music playlist URLs
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => setIsLinksOpen(false)}
                        aria-label="Close dialog"
                        className="rounded-full p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                <form onSubmit={handleSaveLinks} className="p-4 sm:p-5 space-y-4">
                    <div>
                        <label
                            htmlFor="spotify-playlist-url"
                            className="flex items-center gap-1.5 text-xs font-semibold text-gray-700 mb-1"
                        >
                            <SpotifyIcon className="w-3.5 h-3.5 text-[#1DB954]" />
                            Spotify Playlist URL
                        </label>
                        <input
                            id="spotify-playlist-url"
                            type="url"
                            autoFocus
                            value={spotifyLinkInput}
                            onChange={(e) => setSpotifyLinkInput(e.target.value)}
                            placeholder="https://open.spotify.com/playlist/..."
                            className="w-full rounded-xl border border-gray-300 py-2 !px-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                        />
                    </div>

                    <div>
                        <label
                            htmlFor="apple-music-playlist-url"
                            className="flex items-center gap-1.5 text-xs font-semibold text-gray-700 mb-1"
                        >
                            <AppleMusicIcon className="w-3.5 h-3.5 text-[#FA243C]" />
                            Apple Music Playlist URL
                        </label>
                        <input
                            id="apple-music-playlist-url"
                            type="url"
                            value={appleLinkInput}
                            onChange={(e) => setAppleLinkInput(e.target.value)}
                            placeholder="https://music.apple.com/us/playlist/..."
                            className="w-full rounded-xl border border-gray-300 py-2 !px-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                        />
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2">
                        <button
                            type="button"
                            onClick={() => setIsLinksOpen(false)}
                            className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={isSavingLinks}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
                        >
                            {isSavingLinks && <Loader2 className="w-4 h-4 animate-spin" />}
                            Save Links
                        </button>
                    </div>
                </form>
            </dialog>

            {/* Delete Song Confirmation Modal */}
            <ConfirmationModal
                isOpen={Boolean(pendingDeleteSong)}
                onClose={() => setPendingDeleteSong(null)}
                onConfirm={() => void handleConfirmDelete()}
                title="Remove song from playlist?"
                message={
                    pendingDeleteSong
                        ? `Remove "${pendingDeleteSong.title}" by ${pendingDeleteSong.artist} from the trip playlist?`
                        : ''
                }
                confirmLabel="Remove Song"
                isLoading={isDeleting}
                isDestructive
            />
        </div>
    )
}
