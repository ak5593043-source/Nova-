import React, { useState } from 'react';
import { FileDown, Check, Loader2, FileText, AlertCircle } from 'lucide-react';
import { PdfPayload, downloadRealPdf } from '../utils/pdfParser.ts';

interface PdfActionCardProps {
  pdf: PdfPayload;
}

export const PdfActionCard: React.FC<PdfActionCardProps> = ({ pdf }) => {
  const [status, setStatus] = useState<'idle' | 'generating' | 'done' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [downloadedKb, setDownloadedKb] = useState<string | null>(null);

  const handleDownload = async () => {
    if (status === 'generating') return;
    setStatus('generating');
    setErrorMsg(null);
    try {
      const res = await downloadRealPdf(pdf);
      if (res?.bytes) {
        setDownloadedKb(`${(res.bytes / 1024).toFixed(1)} KB`);
      }
      setStatus('done');
      setTimeout(() => setStatus('idle'), 3500);
    } catch (err: any) {
      setStatus('error');
      setErrorMsg(err?.message || 'PDF generation failed');
    }
  };

  return (
    <div className="nova-settings-card relative z-10 my-3.5 rounded-[24px] p-3.5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F0FDFA] dark:bg-[#0F766E]/20 border border-[#99F6E4] dark:border-[#14B8A6]/30 text-[#0F766E] dark:text-[#2DD4BF]">
            <FileText className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-[#18181B] dark:text-[#F4F4F5] truncate">
              {pdf.title}
            </div>
            <div className="text-xs text-[#71717A] dark:text-[#9CA3AF] truncate">
              {pdf.filename}
              {downloadedKb
                ? ` · ${downloadedKb} verified`
                : pdf.maxSizeKb
                ? ` · Target ≤ ${pdf.maxSizeKb} KB`
                : ' · Ready for PDF download'}
            </div>
          </div>
        </div>

        <button
          onClick={handleDownload}
          disabled={status === 'generating'}
          className={`flex items-center justify-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-all shrink-0 cursor-pointer ${
            status === 'done'
              ? 'bg-emerald-600 text-white'
              : status === 'error'
              ? 'bg-red-600 text-white hover:bg-red-500'
              : 'bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#2DD4BF] text-white dark:text-[#042F2E]'
          }`}
        >
          {status === 'generating' ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Building PDF...</span>
            </>
          ) : status === 'done' ? (
            <>
              <Check className="h-3.5 w-3.5" />
              <span>Downloaded</span>
            </>
          ) : (
            <>
              <FileDown className="h-3.5 w-3.5" />
              <span>Download PDF</span>
            </>
          )}
        </button>
      </div>

      {errorMsg && (
        <div className="mt-2.5 flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
    </div>
  );
};
