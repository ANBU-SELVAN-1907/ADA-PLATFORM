import { useState, useEffect } from 'react'

export interface NetworkStatus {
  isOnline: boolean
  isBackendReachable: boolean
  isSlowConnection: boolean
}

export function useNetworkStatus(): NetworkStatus {
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine)
  const [isBackendReachable, setIsBackendReachable] = useState<boolean>(true)
  const [isSlowConnection, setIsSlowConnection] = useState<boolean>(false)

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true)
      checkBackendHealth()
    }
    const handleOffline = () => {
      setIsOnline(false)
      setIsBackendReachable(false)
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    const checkBackendHealth = async () => {
      if (!navigator.onLine) {
        setIsBackendReachable(false)
        return
      }
      const startTime = Date.now()
      try {
        const res = await fetch('/api/v1/health', { method: 'GET', cache: 'no-store' })
        const latency = Date.now() - startTime
        if (res.ok) {
          setIsBackendReachable(true)
          setIsSlowConnection(latency > 3000)
        } else {
          setIsBackendReachable(false)
        }
      } catch (e) {
        setIsBackendReachable(false)
      }
    }

    checkBackendHealth()
    const interval = setInterval(checkBackendHealth, 10000)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      clearInterval(interval)
    }
  }, [])

  return {
    isOnline: isOnline && isBackendReachable,
    isBackendReachable,
    isSlowConnection,
  }
}
