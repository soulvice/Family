import { useEffect, useRef, useState } from 'react'
import { BrowserMultiFormatReader } from '@zxing/browser'
import { NotFoundException } from '@zxing/library'
import { CameraIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle, DialogDescription } from '@/components/ui/dialog'

interface BarcodeScannerProps {
  open: boolean
  onClose: () => void
  onDetected: (barcode: string) => void
}

const reader = new BrowserMultiFormatReader()

export function BarcodeScanner({ open, onClose, onDetected }: BarcodeScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const rafRef = useRef<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)
  const onDetectedRef = useRef(onDetected)
  onDetectedRef.current = onDetected

  useEffect(() => {
    if (!open) return

    let stopped = false

    function decode() {
      if (stopped || !videoRef.current) return
      try {
        const result = reader.decode(videoRef.current)
        onDetectedRef.current(result.getText())
        stop()
        return
      } catch (e) {
        if (!(e instanceof NotFoundException)) {
          // real error, stop trying
          return
        }
      }
      rafRef.current = requestAnimationFrame(decode)
    }

    async function start() {
      setError(null)
      setScanning(false)
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
        })
        if (stopped) { stream.getTracks().forEach(t => t.stop()); return }
        streamRef.current = stream

        const video = videoRef.current!
        video.srcObject = stream
        video.onloadedmetadata = async () => {
          if (stopped) return
          await video.play()
          setScanning(true)
          decode()
        }
      } catch {
        if (!stopped) setError('Camera access denied. Check your browser permissions and try again.')
      }
    }

    function stop() {
      stopped = true
      if (rafRef.current != null) { cancelAnimationFrame(rafRef.current); rafRef.current = null }
      streamRef.current?.getTracks().forEach(t => t.stop())
      streamRef.current = null
    }

    start()
    return () => { stop(); setScanning(false) }
  }, [open])

  function handleClose() {
    if (rafRef.current != null) { cancelAnimationFrame(rafRef.current); rafRef.current = null }
    streamRef.current?.getTracks().forEach(t => t.stop())
    streamRef.current = null
    onClose()
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) handleClose() }}>
      <DialogPopup className="w-full max-w-sm" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Scan barcode</DialogTitle>
          <DialogDescription className="sr-only">Point the camera at a barcode</DialogDescription>
        </DialogHeader>

        {error ? (
          <DialogPanel>
            <div className="flex flex-col items-center gap-3 text-center">
              <CameraIcon className="size-10 text-muted-foreground" />
              <p className="text-sm text-destructive">{error}</p>
            </div>
          </DialogPanel>
        ) : (
          <div className="relative bg-black aspect-square overflow-hidden">
            <video ref={videoRef} className="w-full h-full object-cover" playsInline muted autoPlay />
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="w-48 h-32 relative">
                <div className="absolute top-0 left-0 w-6 h-6 border-t-2 border-l-2 border-white" />
                <div className="absolute top-0 right-0 w-6 h-6 border-t-2 border-r-2 border-white" />
                <div className="absolute bottom-0 left-0 w-6 h-6 border-b-2 border-l-2 border-white" />
                <div className="absolute bottom-0 right-0 w-6 h-6 border-b-2 border-r-2 border-white" />
                {scanning && (
                  <div className="absolute inset-x-0 top-0 h-0.5 bg-primary/80 animate-[scanline_2s_linear_infinite]" />
                )}
              </div>
            </div>
            {!scanning && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/40">
                <p className="text-white text-sm">Starting camera…</p>
              </div>
            )}
          </div>
        )}

        <DialogFooter variant="bare">
          {!error && (
            <p className="text-xs text-muted-foreground flex-1">Point the camera at a barcode or QR code</p>
          )}
          <DialogClose render={<Button variant="outline" type="button" />}>Close</DialogClose>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}
