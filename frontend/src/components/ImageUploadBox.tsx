import axios from 'axios';
import { useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import { catalogError } from '../lib/catalog';

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const DEFAULT_UNAVAILABLE_MESSAGE = 'Chưa thể tải ảnh lên. Các ảnh này sẽ không được lưu, hãy dùng địa chỉ ảnh.';
const whiteButton = 'inline-flex items-center justify-center whitespace-nowrap rounded-xl border border-zinc-200 bg-white px-3.5 py-1.5 text-sm font-semibold text-zinc-800 transition hover:border-zinc-400 disabled:cursor-not-allowed disabled:opacity-50';
const removeButton = 'inline-flex items-center justify-center whitespace-nowrap rounded-xl border border-zinc-200 bg-white px-2.5 py-1 text-xs font-semibold text-zinc-800 transition hover:border-zinc-400 disabled:cursor-not-allowed disabled:opacity-50';

interface SelectedFileItem {
  id: string;
  file: File;
  previewUrl: string | null;
}

export interface ImageUploadBoxProps {
  disabled?: boolean;
  multiple?: boolean;
  onBusyChange?: (busy: boolean) => void;
  onPendingChange?: (count: number) => void;
  onUpload?: (files: File[]) => Promise<string[]>;
  onUploaded?: (urls: string[]) => void;
}

function getUploadErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    return catalogError(error);
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }
  return 'Không thể tải ảnh lên lúc này. Vui lòng thử lại.';
}

function createPreviewUrl(file: File): string | null {
  try {
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      return URL.createObjectURL(file);
    }
  } catch {
    return null;
  }
  return null;
}

function revokePreviewUrl(url: string | null) {
  if (!url) return;
  try {
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
  } catch {
    // Bỏ qua lỗi thu hồi URL tạm trong môi trường không có trình duyệt.
  }
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1).replace('.', ',')} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

export function ImageUploadBox({
  disabled = false,
  multiple = true,
  onBusyChange,
  onPendingChange,
  onUpload,
  onUploaded,
}: ImageUploadBoxProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const seqRef = useRef(0);
  const urlsRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);
  const uploadingRef = useRef(false);
  const lastPendingRef = useRef(0);
  const onBusyChangeRef = useRef(onBusyChange);
  const onPendingChangeRef = useRef(onPendingChange);
  const onUploadedRef = useRef(onUploaded);
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    onBusyChangeRef.current = onBusyChange;
  }, [onBusyChange]);

  useEffect(() => {
    onPendingChangeRef.current = onPendingChange;
  }, [onPendingChange]);

  useEffect(() => {
    onUploadedRef.current = onUploaded;
  }, [onUploaded]);

  useEffect(() => {
    const count = selectedFiles.length;
    if (count !== lastPendingRef.current) {
      lastPendingRef.current = count;
      onPendingChangeRef.current?.(count);
    }
  }, [selectedFiles.length]);

  useEffect(() => {
    mountedRef.current = true;
    const urls = urlsRef.current;
    return () => {
      mountedRef.current = false;
      if (uploadingRef.current) {
        uploadingRef.current = false;
        onBusyChangeRef.current?.(false);
      }
      if (lastPendingRef.current !== 0) {
        lastPendingRef.current = 0;
        onPendingChangeRef.current?.(0);
      }
      urls.forEach(url => revokePreviewUrl(url));
      urls.clear();
    };
  }, []);

  const addFiles = (fileList: FileList | File[]) => {
    if (disabled || uploading) return;
    const incoming = Array.from(fileList);
    if (!incoming.length) return;

    const nextErrors: string[] = [];
    const nextValid: SelectedFileItem[] = [];

    for (const file of incoming) {
      if (!ALLOWED_TYPES.has(file.type)) {
        nextErrors.push(`${file.name}: định dạng chưa hỗ trợ, chỉ nhận JPG, PNG, WebP.`);
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        nextErrors.push(`${file.name}: vượt quá giới hạn 5 MB.`);
        continue;
      }
      seqRef.current += 1;
      const previewUrl = createPreviewUrl(file);
      if (previewUrl) urlsRef.current.add(previewUrl);
      nextValid.push({
        id: `local-${seqRef.current}`,
        file,
        previewUrl,
      });
      if (!multiple) break;
    }

    setErrors(nextErrors);
    if (nextValid.length) {
      if (!multiple) {
        setSelectedFiles(prev => {
          prev.forEach(item => {
            if (item.previewUrl && urlsRef.current.has(item.previewUrl)) {
              revokePreviewUrl(item.previewUrl);
              urlsRef.current.delete(item.previewUrl);
            }
          });
          return nextValid;
        });
      } else {
        setSelectedFiles(prev => [...prev, ...nextValid]);
      }
    }
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (disabled || uploading) {
      event.target.value = '';
      return;
    }
    if (event.target.files) {
      addFiles(event.target.files);
    }
    event.target.value = '';
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (disabled || uploading) {
      if (dragging) setDragging(false);
      return;
    }
    if (!dragging) setDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setDragging(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (disabled || uploading) return;
    if (event.dataTransfer?.files?.length) {
      addFiles(event.dataTransfer.files);
    }
  };

  const removeFile = (id: string) => {
    setSelectedFiles(prev => {
      const target = prev.find(item => item.id === id);
      if (target?.previewUrl && urlsRef.current.has(target.previewUrl)) {
        revokePreviewUrl(target.previewUrl);
        urlsRef.current.delete(target.previewUrl);
      }
      return prev.filter(item => item.id !== id);
    });
  };

  const handleUpload = async () => {
    if (!onUpload || !selectedFiles.length || disabled || uploadingRef.current) return;
    uploadingRef.current = true;
    setUploading(true);
    onBusyChangeRef.current?.(true);
    setDragging(false);
    setErrors([]);
    try {
      const urls = await onUpload(selectedFiles.map(item => item.file));
      if (!mountedRef.current) return;
      selectedFiles.forEach(item => {
        if (item.previewUrl && urlsRef.current.has(item.previewUrl)) {
          revokePreviewUrl(item.previewUrl);
          urlsRef.current.delete(item.previewUrl);
        }
      });
      setSelectedFiles([]);
      onUploadedRef.current?.(urls);
    } catch (error) {
      if (!mountedRef.current) return;
      setErrors([getUploadErrorMessage(error)]);
    } finally {
      if (uploadingRef.current) {
        uploadingRef.current = false;
        onBusyChangeRef.current?.(false);
      }
      if (mountedRef.current) {
        setUploading(false);
      }
    }
  };

  return (
    <div className="space-y-3">
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed p-4 text-center transition focus-within:border-zinc-900 ${
          dragging && !disabled && !uploading ? 'border-zinc-900 bg-zinc-50' : 'border-zinc-300 bg-white'
        }`}
      >
        <input
          id={inputId}
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple={multiple}
          disabled={disabled || uploading}
          aria-label="Chọn ảnh từ máy"
          className="sr-only"
          onChange={handleInputChange}
        />
        <button
          type="button"
          className={whiteButton}
          disabled={disabled || uploading}
          onClick={() => inputRef.current?.click()}
        >
          Chọn ảnh từ máy
        </button>
        <p className="text-xs text-zinc-500">Kéo thả ảnh vào đây · JPG, PNG, WebP, tối đa 5 MB</p>
      </div>

      {errors.length > 0 && (
        <div role="alert" className="space-y-1 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
          {errors.map((message, index) => (
            <p key={index} className="break-words">{message}</p>
          ))}
        </div>
      )}

      {selectedFiles.length > 0 && (
        <div className="space-y-2.5">
          {!onUpload && (
            <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-900">
              {DEFAULT_UNAVAILABLE_MESSAGE}
            </p>
          )}
          <ul className="space-y-2">
            {selectedFiles.map(item => (
              <li
                key={item.id}
                className="flex min-w-0 items-center justify-between gap-3 rounded-2xl border border-zinc-200/80 bg-white p-2.5"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100">
                    {item.previewUrl ? (
                      <img src={item.previewUrl} alt="" className="h-full w-full object-contain" />
                    ) : (
                      <span className="text-[11px] text-zinc-400">Ảnh</span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="break-all text-sm font-medium text-zinc-900">{item.file.name}</p>
                    <p className="text-xs tabular-nums text-zinc-500">{formatFileSize(item.file.size)}</p>
                  </div>
                </div>
                <button
                  type="button"
                  className={removeButton}
                  disabled={disabled || uploading}
                  onClick={() => removeFile(item.id)}
                >
                  Bỏ
                </button>
              </li>
            ))}
          </ul>
          {onUpload && (
            <button
              type="button"
              className={whiteButton}
              disabled={disabled || uploading}
              onClick={() => { void handleUpload(); }}
            >
              {uploading ? 'Đang tải ảnh lên...' : 'Tải ảnh lên'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
