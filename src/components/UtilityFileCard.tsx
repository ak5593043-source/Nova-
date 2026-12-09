import React, { useState } from 'react';
import {
  Download,
  Check,
  FileText,
  FileCode2,
  Image as ImageIcon,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { UtilityFileOutput } from '../types/chat.ts';
import { downloadUtilityFile, formatBytesExact } from '../utils/mediaUtilityEngine.ts';

interface UtilityFileCardProps {
  file: UtilityFileOutput;
}

function getFormatDownloadLabel(file: UtilityFileOutput): string {
  const ext = file.filename.split('.').pop()?.toUpperCase();
  if (ext && ext.length <= 5) return `Download ${ext}`;
  if (file.kind === 'photo') return 'Download Image';
  if (file.kind === 'html') return 'Download HTML';
  if (file.kind === 'pdf') return 'Download PDF';
  return 'Download File';
}

export const UtilityFileCard: React.FC<UtilityFileCardProps> = ({ file }) => {
  const [downloaded, setDownloaded] = useState(false);

  const handleDownload = async () => {
    try {
      await downloadUtilityFile(file);
      setDownloaded(true);
      setTimeout(() => setDownloaded(false), 3000);
    } catch (err) {
      console.error('Utility download failed:', err);
    }
  };

  const targetText = file.targetSizeKb
    ? file.minTargetSizeKb
      ? `${file.minTargetSizeKb}–${file.targetSizeKb} KB`
      : `≤ ${file.targetSizeKb} KB`
    : null;

  return (
    <div className="nova-settings-card relative z-10 my-3.5 rounded-[24px] p-3.5 sm:p-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {file.kind === 'photo' && file.dataUrl ? (
            <img
              src={file.dataUrl}
              alt={file.filename}
              className="h-14 w-14 shrink-0 rounded-2xl object-cover border border-black/10 dark:border-white/15 bg-black/5 dark:bg-white/5"
            />
          ) : (
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#F0FDFA] dark:bg-[#0F766E]/20 border border-[#99F6E4] dark:border-[#14B8A6]/30 text-[#0F766E] dark:text-[#2DD4BF]">
              {file.kind === 'photo' ? (
                <ImageIcon className="h-6 w-6" />
              ) : file.kind === 'html' ? (
                <FileCode2 className="h-6 w-6" />
              ) : (
                <FileText className="h-6 w-6" />
              )}
            </div>
          )}

          <div className="min-w-0 space-y-0.5">
            <div className="text-sm font-semibold text-[#18181B] dark:text-[#F4F4F5] truncate">
              {file.filename}
            </div>
            <div className="text-xs text-[#52525B] dark:text-[#A1A1AA] flex flex-wrap items-center gap-x-2 gap-y-0.5">
              {file.summary && <span>{file.summary}</span>}
              <span className="font-semibold text-[#18181B] dark:text-white">
                {file.originalSizeBytes
                  ? `${formatBytesExact(file.originalSizeBytes)} → ${formatBytesExact(file.finalSizeBytes)}`
                  : formatBytesExact(file.finalSizeBytes)}
              </span>
            </div>
            {targetText && (
              <div
                className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                  file.targetMet !== false
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {file.targetMet !== false ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>
                  {file.targetMet !== false
                    ? `Target ${targetText} verified`
                    : `Minimum achievable size (target was ${targetText})`}
                </span>
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={handleDownload}
          className={`flex items-center justify-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-all shrink-0 cursor-pointer ${
            downloaded
              ? 'bg-emerald-600 text-white'
              : 'nova-accent-bg shadow-sm hover:opacity-95 active:scale-95'
          }`}
        >
          {downloaded ? (
            <>
              <Check className="h-3.5 w-3.5" />
              <span>Downloaded</span>
            </>
          ) : (
            <>
              <Download className="h-3.5 w-3.5" />
              <span>{getFormatDownloadLabel(file)}</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
