"use client";

import { useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { Camera, Upload, CheckCircle2, AlertCircle, Loader2, ScanLine } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function MobilePairUploadPage() {
  const params = useParams<{ token: string }>();
  const searchParams = useSearchParams();
  const token = params.token;
  const examId = searchParams.get("exam") ?? "";

  const [uploading, setUploading] = useState(false);
  const [sentCount, setSentCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [lastFile, setLastFile] = useState<string | null>(null);

  async function handleSendFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;

    setUploading(true);
    setError(null);

    try {
      const supabase = createClient();
      const channel = supabase.channel(`markscan-pair-${token}`);
      await channel.subscribe();

      for (const file of files) {
        // Compress/convert to base64 data URL so laptop receives & queues immediately
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error("Could not read photo."));
          reader.readAsDataURL(file);
        });

        await channel.send({
          type: "broadcast",
          event: "sheet_photo",
          payload: {
            examId,
            filename: file.name,
            mimeType: file.type || "image/jpeg",
            dataUrl,
            sentAt: new Date().toISOString(),
          },
        });

        setSentCount((c) => c + 1);
        setLastFile(file.name);
      }

      supabase.removeChannel(channel);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not send photo to laptop. Make sure both devices are online."
      );
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="min-h-screen bg-cream flex items-center justify-center p-5">
      <div className="card max-w-md w-full overflow-hidden">
        <div className="bg-burgundy text-white p-6 text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-gold text-burgundy-dark flex items-center justify-center mx-auto">
            <ScanLine className="w-6 h-6" />
          </div>
          <h1 className="font-serif text-2xl font-bold">MarkScan Phone Camera</h1>
          <p className="text-xs text-gold-light">
            Paired to laptop session · photos appear on your laptop live
          </p>
        </div>

        <div className="p-6 space-y-4">
          {error && (
            <div className="rounded-xl bg-fail-row border border-red-300 p-3 text-xs text-red-900 flex gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {sentCount > 0 && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-300 p-3 text-xs text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
              <span>
                Sent <strong>{sentCount}</strong> photo{sentCount === 1 ? "" : "s"}! Last: {lastFile}
              </span>
            </div>
          )}

          <label className="btn-primary w-full py-4 text-base">
            {uploading ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <Camera className="w-5 h-5" />
            )}
            {uploading ? "Sending to Laptop..." : "Take Photo of Answer Sheet"}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleSendFiles}
              disabled={uploading}
              className="hidden"
            />
          </label>

          <label className="btn-secondary w-full py-3.5 text-sm">
            <Upload className="w-4 h-4" />
            Choose Photos from Gallery
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={handleSendFiles}
              disabled={uploading}
              className="hidden"
            />
          </label>

          <p className="text-[11px] text-center text-muted pt-1">
            Keep your laptop&apos;s Answer Sheets tab open while snapping photos.
          </p>
        </div>
      </div>
    </div>
  );
}
