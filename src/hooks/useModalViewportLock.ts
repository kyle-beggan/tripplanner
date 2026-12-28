'use client'

import { useEffect, useState } from 'react'

let activeModalLocks = 0
let savedBodyOverflow = ''
let savedMainOverflow = ''
let savedMainTouchAction = ''
let savedMainInert = false

export interface ModalViewportBox {
    top: number
    height: number | null
    isKeyboardOpen: boolean
}

/**
 * Locks background page scroll/interaction, hides the mobile BottomTabBar so it
 * can never overlap modal composers on iOS WebKit, and tracks `visualViewport`
 * so bottom sheets stay cleanly above the iOS home indicator and keyboard.
 */
export function useModalViewportLock(isOpen: boolean): ModalViewportBox {
    const [viewport, setViewport] = useState<ModalViewportBox>({
        top: 0,
        height: null,
        isKeyboardOpen: false,
    })

    useEffect(() => {
        if (!isOpen || typeof document === 'undefined' || typeof window === 'undefined') return

        const main = document.querySelector('main') as (HTMLElement & { inert?: boolean }) | null

        if (activeModalLocks === 0) {
            savedBodyOverflow = document.body.style.overflow
            savedMainOverflow = main?.style.overflow ?? ''
            savedMainTouchAction = main?.style.touchAction ?? ''
            savedMainInert = main?.inert ?? false

            document.body.style.overflow = 'hidden'
            document.body.dataset.modalOpen = 'true'
            if (main) {
                main.style.overflow = 'hidden'
                main.style.touchAction = 'none'
                main.inert = true
            }
        }
        activeModalLocks += 1

        const updateViewport = () => {
            const vv = window.visualViewport
            if (!vv) {
                setViewport({ top: 0, height: window.innerHeight, isKeyboardOpen: false })
                return
            }
            const keyboardOpen = window.innerHeight - vv.height > 120
            setViewport({
                top: Math.max(0, Math.round(vv.offsetTop)),
                height: Math.round(vv.height),
                isKeyboardOpen: keyboardOpen,
            })
        }

        updateViewport()

        const vv = window.visualViewport
        vv?.addEventListener('resize', updateViewport)
        vv?.addEventListener('scroll', updateViewport)
        window.addEventListener('resize', updateViewport)

        return () => {
            vv?.removeEventListener('resize', updateViewport)
            vv?.removeEventListener('scroll', updateViewport)
            window.removeEventListener('resize', updateViewport)

            activeModalLocks = Math.max(0, activeModalLocks - 1)
            if (activeModalLocks === 0) {
                document.body.style.overflow = savedBodyOverflow
                delete document.body.dataset.modalOpen
                const currentMain = document.querySelector('main') as (HTMLElement & { inert?: boolean }) | null
                if (currentMain) {
                    currentMain.style.overflow = savedMainOverflow
                    currentMain.style.touchAction = savedMainTouchAction
                    currentMain.inert = savedMainInert
                }
            }
        }
    }, [isOpen])

    return viewport
}
