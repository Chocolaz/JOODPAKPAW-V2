'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import { assetPath } from '@/lib/utils'
import { X, Plus, ImagePlus } from 'lucide-react'
import { toast } from 'sonner'
import { PropertyImage } from '@/types'
import { CropModal } from '@/app/_components/CropModal'

const DEFAULT_maxFiles = 10
const MAX_TOTAL_MB = 20
const CROP_ASPECT = 4 / 3
const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/heic', 'image/heif']

interface ImageManagerProps {
  existingImages: PropertyImage[]
  newFiles: File[]
  onExistingImagesChange: (images: PropertyImage[]) => void
  onNewFilesChange: (files: File[]) => void
  renderAsGridAddButton?: boolean
  layout?: 'scroll' | 'grid'
  maxFiles?: number
}

interface FileEntry { file: File; id: string; url: string }
interface CropSession { file: File; src: string }

export function ImageManager({
  existingImages = [],
  newFiles = [],
  onExistingImagesChange,
  onNewFilesChange,
  renderAsGridAddButton = false,
  layout = 'scroll',
  maxFiles = DEFAULT_maxFiles,
}: ImageManagerProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [cropQueue, setCropQueue] = useState<CropSession[]>([])
  const [pendingCropped, setPendingCropped] = useState<File[]>([])

  const fileEntries = useMemo<FileEntry[]>(
    () =>
      newFiles.map((file, idx) => ({
        file,
        id: `${file.name}-${file.size}-${file.lastModified}-${idx}`,
        url: URL.createObjectURL(file),
      })),
    [newFiles]
  )

  // Revoke generated blob URLs whenever the list changes or unmounts
  useEffect(() => {
    return () => {
      for (const e of fileEntries) {
        URL.revokeObjectURL(e.url)
      }
    }
  }, [fileEntries])

  const handleCropConfirm = (file: File) => {
    const [current, ...rest] = cropQueue
    if (current) URL.revokeObjectURL(current.src)
    const nextPending = [...pendingCropped, file]
    setCropQueue(rest)
    if (rest.length === 0) {
      if (nextPending.length > 0) {
        onNewFilesChange([...newFiles, ...nextPending])
      }
      setPendingCropped([])
    } else {
      setPendingCropped(nextPending)
    }
  }

  const handleCancelAll = () => {
    cropQueue.forEach((s) => URL.revokeObjectURL(s.src))
    setCropQueue([])
    setPendingCropped([])
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return
    const incomingFiles = Array.from(e.target.files)
    e.target.value = ''

    const total = existingImages.length + newFiles.length
    if (total + incomingFiles.length > maxFiles) {
      toast.error(`You can upload a maximum of ${maxFiles} photos.`)
      return
    }

    const valid = incomingFiles.filter((f) => {
      if (!ALLOWED_TYPES.includes(f.type)) { toast.error(`Unsupported file: ${f.name}`); return false }
      return true
    })
    if (valid.length === 0) return

    const existingSize = existingImages.reduce((a, img) => a + (img.fileSize || 0), 0)
    const currentSize = newFiles.reduce((a, f) => a + f.size, 0)
    const incomingSize = valid.reduce((a, f) => a + f.size, 0)
    if ((existingSize + currentSize + incomingSize) / (1024 * 1024) > MAX_TOTAL_MB) {
      toast.error(`Total size cannot exceed ${MAX_TOTAL_MB}MB.`)
      return
    }

    setPendingCropped([])
    setCropQueue(valid.map((file) => ({ file, src: URL.createObjectURL(file) })))
  }

  const removeNewFile = (file: File) => onNewFilesChange(newFiles.filter((f) => f !== file))
  const removeExistingImage = (id: number) => onExistingImagesChange(existingImages.filter((img) => img.id !== id))

  const totalImages = existingImages.length + newFiles.length
  const showEmptyZone = !renderAsGridAddButton

  const currentSession = cropQueue[0]
  const queueIndex = pendingCropped.length + 1
  const queueTotal = pendingCropped.length + cropQueue.length

  const triggerUpload = () => fileInputRef.current?.click()

  const renderThumbnail = (
    src: string,
    key: string | number,
    onRemove: () => void,
    isCover: boolean,
    unoptimized = false,
    gridMode = false,
  ) => (
    <div key={key} className={`relative ${gridMode ? 'w-full' : 'flex-none w-32'} aspect-[4/3] rounded-xl overflow-hidden shadow-sm border border-gray-100`}>
      <Image src={src} alt="" fill unoptimized={unoptimized} className="object-cover" />
      {isCover && (
        <span className="absolute bottom-1.5 left-1.5 text-[10px] font-semibold bg-black/50 text-white px-1.5 py-0.5 rounded-md">
          Cover
        </span>
      )}
      <button
        type="button"
        onClick={onRemove}
        className="absolute top-1.5 right-1.5 w-6 h-6 flex items-center justify-center rounded-full bg-black/50 hover:bg-black/70 transition-colors"
      >
        <X className="w-3.5 h-3.5 text-white" />
      </button>
    </div>
  )

  return (
    <>
      <CropModal
        src={currentSession?.src}
        aspect={CROP_ASPECT}
        fileName={currentSession?.file.name}
        counter={queueTotal > 1 ? { current: queueIndex, total: queueTotal } : undefined}
        onConfirm={handleCropConfirm}
        onCancel={handleCancelAll}
      />

      <div className="w-full">
        <input ref={fileInputRef} type="file" multiple accept="image/*" onChange={handleFileChange} className="hidden" />

        {showEmptyZone && (
          <div
            onClick={triggerUpload}
            className="flex flex-col items-center justify-center w-full aspect-[4/3] max-w-sm mx-auto border-2 border-dashed border-gray-200 rounded-2xl cursor-pointer hover:border-deep-teal/40 hover:bg-teal-50/30 transition-colors bg-white"
          >
            <Image
              src={assetPath('/graphics/steps/add-photo.svg')}
              alt=""
              width={190}
              height={190}
              className="mb-4"
            />
            <span className="text-sm font-medium text-deep-teal">Click to upload photos</span>
            <span className="text-xs text-neutral-gray mt-1">Up to {maxFiles} photos · {MAX_TOTAL_MB}MB total</span>
          </div>
        )}

        {totalImages > 0 && (
          <div className={layout === 'grid'
            ? 'grid grid-cols-2 gap-2 mt-3'
            : 'flex gap-3 pb-2 overflow-x-auto hide-scrollbar mt-6'
          }>
            {existingImages.map((image, i) =>
              renderThumbnail(
                image.filePath,
                `existing-${image.id}`,
                () => removeExistingImage(image.id),
                i === 0,
                false,
                layout === 'grid',
              ),
            )}
            {fileEntries.map((entry, i) => {
              const isCover = existingImages.length === 0 && i === 0
              return renderThumbnail(entry.url, entry.id, () => removeNewFile(entry.file), isCover, true, layout === 'grid')
            })}

            {totalImages < maxFiles && (
              <div
                onClick={triggerUpload}
                className={`${layout === 'grid' ? 'w-full' : 'flex-none w-32'} aspect-[4/3] flex flex-col items-center justify-center gap-1 border-2 border-dashed border-gray-200 rounded-xl cursor-pointer hover:border-deep-teal/40 hover:bg-teal-50/30 transition-colors bg-white`}
              >
                <ImagePlus className="w-6 h-6 text-gray-400" />
                <span className="text-xs text-gray-400">Add more</span>
              </div>
            )}
          </div>
        )}

        {renderAsGridAddButton && totalImages === 0 && (
          <div
            onClick={triggerUpload}
            className="flex-none w-32 aspect-[4/3] flex flex-col items-center justify-center gap-1 border-2 border-dashed border-gray-200 rounded-xl cursor-pointer hover:border-deep-teal/40 hover:bg-teal-50/30 transition-colors bg-white"
          >
            <Plus className="w-6 h-6 text-gray-400" />
            <span className="text-xs text-gray-400">Add photos</span>
          </div>
        )}

        {totalImages > 0 && (
          <div className="mt-3">
            <div className="w-full bg-gray-100 rounded-full h-0.5">
              <div
                className="bg-deep-teal h-0.5 rounded-full transition-transform duration-300"
                style={{ width: `${(totalImages / maxFiles) * 100}%` }}
              />
            </div>
            <p className="text-xs text-neutral-gray mt-1.5 text-right">
              {totalImages} / {maxFiles} photos
            </p>
          </div>
        )}
      </div>
    </>
  )
}
