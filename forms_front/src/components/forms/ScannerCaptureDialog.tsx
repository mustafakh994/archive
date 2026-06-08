'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Camera, Check, Loader2, ScanSearch, X, Wifi, Usb } from 'lucide-react'
import {
  blobToScanFile,
  fetchEsclCapabilities,
  loadSavedScannerHost,
  saveScannerHost,
  scanFromEscl,
  type EsclCapabilities,
} from '@/lib/scanner/escl-client'

interface ScannerCaptureDialogProps {
  onSave: (file: File) => Promise<void> | void
  disabled?: boolean
  buttonText?: string
  title?: string
}

type ScanMode = 'escl' | 'camera'

interface CameraDeviceOption {
  id: string
  label: string
}

export default function ScannerCaptureDialog({
  onSave,
  disabled = false,
  buttonText = 'المسح من الماسح',
  title = 'المسح من الماسح الضوئي',
}: ScannerCaptureDialogProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [mode, setMode] = useState<ScanMode>('escl')
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  // eSCL hardware scanner
  const [scannerHost, setScannerHost] = useState('')
  const [capabilities, setCapabilities] = useState<EsclCapabilities | null>(null)
  const [isConnecting, setIsConnecting] = useState(false)
  const [isScanning, setIsScanning] = useState(false)
  const [scanProgress, setScanProgress] = useState('')
  const [inputSource, setInputSource] = useState<'Platen' | 'Feeder'>('Platen')
  const [resolution, setResolution] = useState(300)
  const [esclPreviewUrl, setEsclPreviewUrl] = useState('')

  // Camera fallback
  const [isInitializingCamera, setIsInitializingCamera] = useState(false)
  const [devices, setDevices] = useState<CameraDeviceOption[]>([])
  const [selectedDeviceId, setSelectedDeviceId] = useState('')
  const [capturedDataUrl, setCapturedDataUrl] = useState('')

  const streamRef = useRef<MediaStream | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)

  const previewUrl = mode === 'escl' ? esclPreviewUrl : capturedDataUrl
  const hasPreview = Boolean(previewUrl)
  const isBusy = isConnecting || isScanning || isSaving || isInitializingCamera

  const selectedCameraLabel = useMemo(() => {
    return devices.find((d) => d.id === selectedDeviceId)?.label
  }, [devices, selectedDeviceId])

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
  }

  const resetState = () => {
    setError('')
    setCapabilities(null)
    setIsConnecting(false)
    setIsScanning(false)
    setScanProgress('')
    setEsclPreviewUrl('')
    setCapturedDataUrl('')
    setDevices([])
    setSelectedDeviceId('')
    setIsInitializingCamera(false)
    setIsSaving(false)
    stopStream()
  }

  const openDialog = () => {
    setIsOpen(true)
    resetState()
    setMode('escl')
    setScannerHost(loadSavedScannerHost())
  }

  const closeDialog = () => {
    setIsOpen(false)
    resetState()
  }

  const connectEsclScanner = async () => {
    setIsConnecting(true)
    setError('')
    setCapabilities(null)
    setEsclPreviewUrl('')
    try {
      const caps = await fetchEsclCapabilities(scannerHost)
      setCapabilities(caps)
      saveScannerHost(scannerHost)
      if (caps.adf && !caps.platen) setInputSource('Feeder')
      else if (caps.platen) setInputSource('Platen')
      const resList = caps.resolutions.length ? caps.resolutions : [300]
      if (!resList.includes(resolution)) {
        setResolution(resList.includes(300) ? 300 : resList[resList.length - 1])
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر الاتصال بالماسح. تأكد من عنوان IP وأن الماسح يدعم eSCL/AirScan ومتصل بالشبكة.'
      )
    } finally {
      setIsConnecting(false)
    }
  }

  const runEsclScan = async () => {
    if (!scannerHost.trim()) {
      setError('أدخل عنوان الماسح (IP) أولاً.')
      return
    }
    setIsScanning(true)
    setError('')
    setEsclPreviewUrl('')
    try {
      if (!capabilities) {
        const caps = await fetchEsclCapabilities(scannerHost)
        setCapabilities(caps)
        saveScannerHost(scannerHost)
      }
      const blob = await scanFromEscl(
        {
          host: scannerHost,
          inputSource,
          resolution,
          colorMode: 'RGB24',
          documentFormat: 'image/jpeg',
        },
        setScanProgress
      )
      const url = URL.createObjectURL(blob)
      setEsclPreviewUrl(url)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل المسح من الماسح.')
    } finally {
      setIsScanning(false)
      setScanProgress('')
    }
  }

  const initCameraDevices = async () => {
    setIsInitializingCamera(true)
    setError('')
    setCapturedDataUrl('')
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('المتصفح لا يدعم الكاميرا.')
      }
      const warmup = await navigator.mediaDevices.getUserMedia({ video: true })
      warmup.getTracks().forEach((t) => t.stop())
      const mediaDevices = await navigator.mediaDevices.enumerateDevices()
      const videoInputs = mediaDevices
        .filter((d) => d.kind === 'videoinput')
        .map((d, i) => ({
          id: d.deviceId,
          label: d.label?.trim() || `كاميرا ${i + 1}`,
        }))
      setDevices(videoInputs)
      if (!videoInputs.length) throw new Error('لم يُعثر على كاميرا.')
      setSelectedDeviceId(videoInputs[0].id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تهيئة الكاميرا.')
    } finally {
      setIsInitializingCamera(false)
    }
  }

  useEffect(() => {
    if (!isOpen || mode !== 'camera' || !selectedDeviceId || capturedDataUrl) return
    let cancelled = false
    const start = async () => {
      try {
        stopStream()
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { deviceId: { exact: selectedDeviceId } },
        })
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play().catch(() => undefined)
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذّر تشغيل الكاميرا.')
      }
    }
    void start()
    return () => {
      cancelled = true
    }
  }, [isOpen, mode, selectedDeviceId, capturedDataUrl])

  useEffect(() => {
    if (isOpen && mode === 'camera' && devices.length === 0 && !isInitializingCamera) {
      void initCameraDevices()
    }
  }, [isOpen, mode])

  useEffect(() => {
    return () => {
      stopStream()
      if (esclPreviewUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(esclPreviewUrl)
        } catch {
          // ignore
        }
      }
    }
  }, [esclPreviewUrl])

  const handleCameraCapture = () => {
    if (!videoRef.current) return
    const video = videoRef.current
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth || 1280
    canvas.height = video.videoHeight || 720
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    setCapturedDataUrl(canvas.toDataURL('image/jpeg', 0.92))
    stopStream()
  }

  const handleRetake = () => {
    if (mode === 'escl') {
      if (esclPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(esclPreviewUrl)
      setEsclPreviewUrl('')
    } else {
      setCapturedDataUrl('')
    }
    setError('')
  }

  const handleSave = async () => {
    if (!previewUrl) return
    setIsSaving(true)
    setError('')
    try {
      let file: File
      if (mode === 'escl' && esclPreviewUrl) {
        const res = await fetch(esclPreviewUrl)
        const blob = await res.blob()
        file = blobToScanFile(blob, 'escl-scan')
      } else {
        const res = await fetch(capturedDataUrl)
        const blob = await res.blob()
        file = blobToScanFile(blob, 'camera-scan')
      }
      await onSave(file)
      closeDialog()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل حفظ الملف.')
    } finally {
      setIsSaving(false)
    }
  }

  const switchMode = (next: ScanMode) => {
    if (isBusy) return
    setMode(next)
    setError('')
    if (next === 'camera') {
      setEsclPreviewUrl('')
      void initCameraDevices()
    } else {
      setCapturedDataUrl('')
      stopStream()
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={openDialog}
        disabled={disabled}
        className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg border transition-colors ${
          disabled
            ? 'opacity-50 cursor-not-allowed border-gray-200 text-gray-400'
            : 'border-blue-300 text-blue-700 hover:bg-blue-50'
        }`}
      >
        <ScanSearch size={18} />
        <span>{buttonText}</span>
      </button>

      {isOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-3xl bg-white rounded-2xl shadow-2xl border border-gray-200 max-h-[92vh] flex flex-col">
            <div className="px-5 py-4 border-b border-gray-200 flex items-center justify-between shrink-0">
              <h3 className="text-lg font-semibold text-gray-900" dir="rtl">{title}</h3>
              <button
                type="button"
                onClick={closeDialog}
                className="p-2 rounded-md text-gray-500 hover:bg-gray-100"
                aria-label="إغلاق"
              >
                <X size={18} />
              </button>
            </div>

            <div className="px-5 pt-4 flex gap-2 shrink-0" dir="rtl">
              <button
                type="button"
                onClick={() => switchMode('escl')}
                className={`flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm font-bold border ${
                  mode === 'escl'
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                }`}
              >
                <Wifi size={16} />
                ماسح شبكي (Epson / Canon / Fujitsu)
              </button>
              <button
                type="button"
                onClick={() => switchMode('camera')}
                className={`flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm font-bold border ${
                  mode === 'camera'
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                }`}
              >
                <Camera size={16} />
                كاميرا / ويب كام
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              {mode === 'escl' ? (
                <>
                  <p className="text-xs text-slate-600 leading-relaxed" dir="rtl">
                    يعمل مع معظم الماسحات الشبكية الحديثة (Epson WorkForce, Canon imageRUNNER, Fujitsu fi الشبكية, Brother, HP...)
                    عبر بروتوكول <strong>eSCL / AirScan</strong>. أدخل عنوان IP للماسح كما يظهر في إعدادات الشبكة أو برنامج الماسح.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={scannerHost}
                      onChange={(e) => setScannerHost(e.target.value)}
                      placeholder="مثال: 192.168.1.50"
                      disabled={isBusy || hasPreview}
                      className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-gray-900"
                      dir="ltr"
                    />
                    <button
                      type="button"
                      onClick={() => { void connectEsclScanner() }}
                      disabled={isBusy || hasPreview || !scannerHost.trim()}
                      className="px-4 py-2 rounded-lg border border-indigo-300 text-indigo-700 font-bold hover:bg-indigo-50 disabled:opacity-50 whitespace-nowrap"
                    >
                      {isConnecting ? <Loader2 size={16} className="animate-spin inline" /> : 'اتصال'}
                    </button>
                  </div>

                  {capabilities && (
                    <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-sm text-emerald-900" dir="rtl">
                      <p className="font-bold">
                        متصل: {capabilities.makeAndModel || capabilities.manufacturer || 'ماسح eSCL'}
                      </p>
                      <p className="text-xs mt-1 text-emerald-800">
                        {capabilities.platen && 'سطح زجاجي • '}
                        {capabilities.adf && 'مغذي أوراق (ADF) • '}
                        دقة متاحة: {(capabilities.resolutions.length ? capabilities.resolutions : [300]).join(', ')} DPI
                      </p>
                    </div>
                  )}

                  {capabilities && !hasPreview && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-gray-700 mb-1" dir="rtl">مصدر الورق</label>
                        <select
                          value={inputSource}
                          onChange={(e) => setInputSource(e.target.value as 'Platen' | 'Feeder')}
                          disabled={isBusy}
                          className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                        >
                          {capabilities.platen && <option value="Platen">السطح الزجاجي</option>}
                          {capabilities.adf && <option value="Feeder">مغذي الأوراق (ADF)</option>}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-700 mb-1" dir="rtl">الدقة (DPI)</label>
                        <select
                          value={resolution}
                          onChange={(e) => setResolution(Number(e.target.value))}
                          disabled={isBusy}
                          className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                        >
                          {(capabilities.resolutions.length ? capabilities.resolutions : [150, 200, 300, 600]).map((r) => (
                            <option key={r} value={r}>{r}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  <div className="rounded-xl border border-dashed border-indigo-200 bg-indigo-50/40 p-3 text-xs text-indigo-900" dir="rtl">
                    <p className="font-semibold flex items-center gap-1">
                      <Usb size={14} />
                      ماسح USB (TWAIN) بدون شبكة؟
                    </p>
                    <p className="mt-1 text-indigo-800">
                      المتصفح لا يصل مباشرة إلى TWAIN. استخدم برنامج Epson Scan / Canon ScanGear / Fujitsu PaperStream لحفظ PDF أو صورة، ثم ارفعها من «إرفاق ملف».
                      أو فعّل «Scan to Network Folder / eSCL» من إعدادات الماسح إن وُجد.
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-xs text-slate-600" dir="rtl">
                    وضع احتياطي عند عدم توفر ماسح شبكي eSCL — يستخدم كاميرا الجهاز أو كاميرا الويب.
                  </p>
                  <select
                    value={selectedDeviceId}
                    onChange={(e) => setSelectedDeviceId(e.target.value)}
                    disabled={!devices.length || hasPreview || isInitializingCamera}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-gray-900"
                  >
                    {devices.map((d) => (
                      <option key={d.id} value={d.id}>{d.label}</option>
                    ))}
                  </select>
                  {selectedCameraLabel && (
                    <p className="text-xs text-gray-500" dir="rtl">الجهاز: {selectedCameraLabel}</p>
                  )}
                </>
              )}

              <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 min-h-[240px] flex items-center justify-center">
                {isInitializingCamera || isConnecting ? (
                  <div className="flex items-center gap-2 text-gray-600">
                    <Loader2 className="animate-spin" size={20} />
                    {isConnecting ? 'جاري الاتصال بالماسح...' : 'جاري تهيئة الكاميرا...'}
                  </div>
                ) : isScanning ? (
                  <div className="flex flex-col items-center gap-2 text-indigo-700">
                    <Loader2 className="animate-spin" size={24} />
                    <p className="text-sm font-bold">{scanProgress || 'جاري المسح...'}</p>
                    <p className="text-xs text-gray-500">ضع الورقة في الماسح إن لم تكن موجودة</p>
                  </div>
                ) : hasPreview ? (
                  <img
                    src={previewUrl}
                    alt="معاينة المسح"
                    className="max-h-[420px] w-full object-contain rounded-lg bg-white"
                  />
                ) : mode === 'camera' ? (
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="max-h-[420px] w-full object-contain rounded-lg bg-white"
                  />
                ) : (
                  <p className="text-sm text-gray-500 text-center px-4" dir="rtl">
                    أدخل عنوان IP واضغط «اتصال» ثم «مسح الآن»
                  </p>
                )}
              </div>

              {error && <p className="text-sm text-red-600 font-medium" dir="rtl">{error}</p>}
            </div>

            <div className="px-5 py-4 border-t border-gray-200 flex flex-wrap gap-2 justify-end shrink-0">
              {!hasPreview ? (
                mode === 'escl' ? (
                  <button
                    type="button"
                    onClick={() => { void runEsclScan() }}
                    disabled={isBusy || !scannerHost.trim()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 font-bold"
                  >
                    {isScanning ? <Loader2 size={17} className="animate-spin" /> : <ScanSearch size={17} />}
                    مسح الآن
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleCameraCapture}
                    disabled={isBusy || !devices.length}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Camera size={17} />
                    التقاط
                  </button>
                )
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleRetake}
                    disabled={isSaving}
                    className="px-4 py-2 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-100 disabled:opacity-50"
                  >
                    إعادة المسح
                  </button>
                  <button
                    type="button"
                    onClick={() => { void handleSave() }}
                    disabled={isSaving}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {isSaving ? <Loader2 size={17} className="animate-spin" /> : <Check size={17} />}
                    حفظ المرفق
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
