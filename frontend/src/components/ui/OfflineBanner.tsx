import React from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { WifiOff, RefreshCw, AlertTriangle } from 'lucide-react'

interface OfflineBannerProps {
  isOffline: boolean
  isSlow?: boolean
  onManualRetry?: () => void
}

export const OfflineBanner: React.FC<OfflineBannerProps> = ({
  isOffline,
  isSlow = false,
  onManualRetry,
}) => {
  return (
    <AnimatePresence>
      {isOffline && (
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -20 }}
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] max-w-lg w-[92%] sm:w-auto"
        >
          <div className="bg-slate-900/90 backdrop-blur-xl border border-rose-500/40 shadow-2xl rounded-2xl p-4 flex items-center gap-4 text-white">
            <div className="relative flex items-center justify-center w-10 h-10 rounded-xl bg-rose-500/20 text-rose-400 shrink-0">
              <WifiOff className="animate-pulse" size={20} />
              <span className="absolute -top-1 -right-1 w-3 h-3 bg-rose-500 rounded-full animate-ping" />
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-rose-400">
                  Network Connection Interrupted
                </h4>
              </div>
              <p className="text-xs text-slate-300 mt-0.5 leading-snug">
                Discovery is safely running in background. Automatically resuming connection when online...
              </p>
            </div>

            {onManualRetry && (
              <button
                onClick={onManualRetry}
                className="shrink-0 px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-xs font-semibold text-rose-300 transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw size={12} className="animate-spin" />
                <span>Retry</span>
              </button>
            )}
          </div>
        </motion.div>
      )}

      {!isOffline && isSlow && (
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -20 }}
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[90] max-w-md w-[90%]"
        >
          <div className="bg-slate-900/80 backdrop-blur-md border border-amber-500/30 shadow-xl rounded-xl px-4 py-2.5 flex items-center gap-3 text-amber-300 text-xs">
            <AlertTriangle size={16} className="shrink-0 text-amber-400" />
            <span className="truncate">Slow network connection detected — streaming may take longer...</span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
