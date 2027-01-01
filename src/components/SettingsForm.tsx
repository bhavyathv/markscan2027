"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  Upload,
  Trash2,
  Save,
  CheckCircle2,
  ImageIcon,
  Award,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { TeacherSettings } from "@/types/database";

interface SettingsFormProps {
  userId: string;
  initialSettings: TeacherSettings | null;
  initialLogoUrl: string | null;
}

export function SettingsForm({
  userId,
  initialSettings,
  initialLogoUrl,
}: SettingsFormProps) {
  const router = useRouter();
  const [collegeName, setCollegeName] = useState(
    initialSettings?.college_name ?? ""
  );
  const [defaultMaxMarks, setDefaultMaxMarks] = useState(
    String(initialSettings?.default_max_marks ?? 50)
  );
  const [defaultPassMark, setDefaultPassMark] = useState(
    String(initialSettings?.default_pass_mark ?? 25)
  );
  const [logoPath, setLogoPath] = useState<string | null>(
    initialSettings?.college_logo_path ?? null
  );
  const [logoPreview, setLogoPreview] = useState<string | null>(initialLogoUrl);

  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setError(null);
    setSuccess(null);

    const allowed = ["image/png", "image/jpeg", "image/webp"];
    if (!allowed.includes(file.type)) {
      setError("Please choose a PNG, JPG, or WebP logo image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("Logo file must be smaller than 5 MB.");
      return;
    }

    setUploadingLogo(true);
    try {
      const supabase = createClient();
      const ext = file.name.split(".").pop()?.toLowerCase() || "png";
      const filePath = `${userId}/logo-${Date.now()}.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from("college-assets")
        .upload(filePath, file, { upsert: true });

      if (uploadError) {
        setError(uploadError.message);
        return;
      }

      // Remove old logo file if present
      if (logoPath && logoPath !== filePath) {
        await supabase.storage.from("college-assets").remove([logoPath]);
      }

      const { data: signed } = await supabase.storage
        .from("college-assets")
        .createSignedUrl(filePath, 3600);

      setLogoPath(filePath);
      setLogoPreview(signed?.signedUrl ?? URL.createObjectURL(file));

      await supabase.from("teacher_settings").upsert({
        user_id: userId,
        college_name: collegeName.trim(),
        college_logo_path: filePath,
        default_max_marks: Number(defaultMaxMarks) || 50,
        default_pass_mark: Number(defaultPassMark) || 25,
      });

      setSuccess("College logo uploaded and saved!");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Logo upload failed.");
    } finally {
      setUploadingLogo(false);
    }
  }

  async function handleRemoveLogo() {
    if (!logoPath) return;
    setError(null);
    setSuccess(null);
    setUploadingLogo(true);
    try {
      const supabase = createClient();
      await supabase.storage.from("college-assets").remove([logoPath]);
      await supabase.from("teacher_settings").upsert({
        user_id: userId,
        college_name: collegeName.trim(),
        college_logo_path: null,
        default_max_marks: Number(defaultMaxMarks) || 50,
        default_pass_mark: Number(defaultPassMark) || 25,
      });
      setLogoPath(null);
      setLogoPreview(null);
      setSuccess("Logo removed.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove logo.");
    } finally {
      setUploadingLogo(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const max = Number(defaultMaxMarks);
    const pass = Number(defaultPassMark);

    if (!Number.isFinite(max) || max <= 0) {
      setError("Default maximum marks must be greater than 0.");
      return;
    }
    if (!Number.isFinite(pass) || pass < 0 || pass > max) {
      setError("Default pass mark must be between 0 and maximum marks.");
      return;
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const { error: saveError } = await supabase
        .from("teacher_settings")
        .upsert({
          user_id: userId,
          college_name: collegeName.trim(),
          college_logo_path: logoPath,
          default_max_marks: max,
          default_pass_mark: pass,
        });

      if (saveError) {
        setError(saveError.message);
        return;
      }

      setSuccess("Settings saved! Your college name will appear across the app and Excel exports.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save settings.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-3xl space-y-6 animate-fade-in">
      <div>
        <h1 className="font-serif text-2xl sm:text-3xl font-bold text-burgundy">
          College &amp; Default Settings
        </h1>
        <p className="text-sm text-muted mt-1">
          Set your college name, upload your logo anytime, and customize your
          default CAT maximum and pass marks.
        </p>
      </div>

      {error && (
        <div className="rounded-xl bg-fail-row border border-red-300 px-4 py-3 text-sm text-red-900">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-3 text-sm text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          {success}
        </div>
      )}

      {/* Logo Card */}
      <div className="card p-6 space-y-4">
        <div className="flex items-center gap-2 text-burgundy font-semibold">
          <ImageIcon className="w-5 h-5 text-maroon" />
          College Logo
        </div>
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5">
          <div className="w-24 h-24 rounded-2xl border-2 border-dashed border-[#D9C6CC] bg-cream flex items-center justify-center overflow-hidden shrink-0">
            {logoPreview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={logoPreview}
                alt="College logo preview"
                className="w-full h-full object-contain p-2 bg-white"
              />
            ) : (
              <div className="text-center px-2">
                <Building2 className="w-7 h-7 text-muted mx-auto mb-1" />
                <span className="text-[10px] text-muted font-medium">
                  No logo yet
                </span>
              </div>
            )}
          </div>

          <div className="space-y-2.5 flex-1">
            <p className="text-sm text-muted">
              Optional. Upload a PNG, JPG, or WebP image (up to 5 MB). Until
              you upload one, MarkScan shows a clean placeholder emblem.
            </p>
            <div className="flex flex-wrap gap-2.5">
              <label className="btn-secondary text-sm">
                <Upload className="w-4 h-4" />
                {uploadingLogo ? "Uploading..." : logoPreview ? "Replace Logo" : "Upload Logo"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleLogoUpload}
                  disabled={uploadingLogo}
                  className="hidden"
                />
              </label>
              {logoPreview && (
                <button
                  type="button"
                  onClick={handleRemoveLogo}
                  disabled={uploadingLogo}
                  className="btn-secondary text-sm text-red-800 hover:border-red-300"
                >
                  <Trash2 className="w-4 h-4" />
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Main Form */}
      <form onSubmit={handleSave} className="card p-6 space-y-5">
        <div className="flex items-center gap-2 text-burgundy font-semibold">
          <Building2 className="w-5 h-5 text-maroon" />
          Institution Details
        </div>

        <div>
          <label
            htmlFor="collegeName"
            className="block text-sm font-semibold text-ink mb-1.5"
          >
            College Name
          </label>
          <input
            id="collegeName"
            type="text"
            value={collegeName}
            onChange={(e) => setCollegeName(e.target.value)}
            placeholder="Enter your exact college name"
            className="input-field"
            maxLength={160}
          />
          <p className="text-xs text-muted mt-1.5">
            Shown in the top header and at the top of your exported Excel files.
            Leave blank for now if you want to add it later.
          </p>
        </div>

        <div className="pt-4 border-t border-[#EADFE2] space-y-4">
          <div className="flex items-center gap-2 text-burgundy font-semibold">
            <Award className="w-5 h-5 text-maroon" />
            Default Marks for New Exams
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="defaultMax"
                className="block text-sm font-semibold text-ink mb-1.5"
              >
                Default Maximum Marks
              </label>
              <input
                id="defaultMax"
                type="number"
                min={1}
                max={500}
                step="0.5"
                value={defaultMaxMarks}
                onChange={(e) => setDefaultMaxMarks(e.target.value)}
                className="input-field"
              />
            </div>

            <div>
              <label
                htmlFor="defaultPass"
                className="block text-sm font-semibold text-ink mb-1.5"
              >
                Default Pass Mark
              </label>
              <input
                id="defaultPass"
                type="number"
                min={0}
                max={500}
                step="0.5"
                value={defaultPassMark}
                onChange={(e) => setDefaultPassMark(e.target.value)}
                className="input-field"
              />
            </div>
          </div>
          <p className="text-xs text-muted">
            You can always override both maximum marks and pass mark for any
            individual exam.
          </p>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="btn-primary px-6 py-2.5"
          >
            <Save className="w-4 h-4" />
            {saving ? "Saving..." : "Save Settings"}
          </button>
        </div>
      </form>
    </div>
  );
}
