"use client";

import { useMemo, useState } from "react";
import {
  Upload,
  Download,
  UserPlus,
  Sparkles,
  Search,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
  ClipboardCheck,
  Check,
  Pencil,
  ArrowRight,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { DEMO_STUDENTS } from "@/lib/demo-data";
import {
  applyColumnMapping,
  type ClassListAnalysis,
  type ColumnMapping,
  type StudentFieldKey,
} from "@/lib/class-list-extractor";
import {
  isMissingSerialNoColumnError,
  normalizeRegisterNumber,
  studentSchema,
} from "@/lib/validation";
import type { Student } from "@/types/database";

interface ClassListManagerProps {
  examId: string;
  teacherId: string;
  initialStudents: Student[];
  missingSerialNoColumn?: boolean;
  onStudentsChange?: (students: Student[]) => void;
  onNextStep?: () => void;
}

function sortStudentsOriginalOrder(list: Student[]): Student[] {
  return [...list].sort((a, b) => {
    const sa =
      typeof a.serial_no === "number" ? a.serial_no : Number.MAX_SAFE_INTEGER;
    const sb =
      typeof b.serial_no === "number" ? b.serial_no : Number.MAX_SAFE_INTEGER;
    if (sa !== sb) return sa - sb;
    const ca = a.created_at ?? "";
    const cb = b.created_at ?? "";
    if (ca !== cb) return ca.localeCompare(cb);
    return a.register_number.localeCompare(b.register_number);
  });
}

function formatRollNo(value: string | null | undefined): string {
  const trimmed = (value ?? "").trim();
  return trimmed.length > 0 ? trimmed : "-";
}

function mappingFieldKey(field: StudentFieldKey): keyof ColumnMapping {
  if (field === "register_number") return "registerIndex";
  if (field === "roll_no") return "rollIndex";
  return "nameIndex";
}

const FIELD_LABELS: Record<StudentFieldKey, string> = {
  register_number: "Register Number",
  roll_no: "Roll Number",
  name: "Student Name",
};

export function ClassListManager({
  examId,
  teacherId,
  initialStudents,
  missingSerialNoColumn = false,
  onStudentsChange,
  onNextStep,
}: ClassListManagerProps) {
  const [students, setStudents] = useState<Student[]>(initialStudents);
  const [search, setSearch] = useState("");
  const [manageMode, setManageMode] = useState(false);
  const [showSchemaWarning, setShowSchemaWarning] = useState(
    missingSerialNoColumn
  );
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [justImported, setJustImported] = useState(false);

  // Manual add form
  const [regNo, setRegNo] = useState("");
  const [rollNo, setRollNo] = useState("");
  const [studentName, setStudentName] = useState("");
  const [adding, setAdding] = useState(false);

  // One-time representative student column mapping state
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [analysis, setAnalysis] = useState<ClassListAnalysis | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({
    registerIndex: -1,
    rollIndex: -1,
    nameIndex: -1,
  });
  const [repRowIdx, setRepRowIdx] = useState(0);
  const [confirmedMap, setConfirmedMap] = useState<
    Record<StudentFieldKey, boolean>
  >({
    register_number: false,
    roll_no: false,
    name: false,
  });
  const [changingField, setChangingField] = useState<StudentFieldKey | null>(
    null
  );
  const [excludedSourceRows, setExcludedSourceRows] = useState<Set<number>>(
    new Set()
  );

  // Demo loader
  const [loadingDemo, setLoadingDemo] = useState(false);

  const existingRegSet = useMemo(
    () =>
      new Set(students.map((s) => normalizeRegisterNumber(s.register_number))),
    [students]
  );

  function updateStudentsList(next: Student[]) {
    setStudents(next);
    onStudentsChange?.(next);
  }

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    const ordered = sortStudentsOriginalOrder(students);
    if (!q) return ordered;
    return ordered.filter(
      (s) =>
        String(s.serial_no ?? "").includes(q) ||
        s.register_number.toLowerCase().includes(q) ||
        (s.roll_no ?? "").toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q)
    );
  }, [students, search]);

  const allThreeConfirmed =
    confirmedMap.register_number &&
    confirmedMap.roll_no &&
    confirmedMap.name;

  // Apply confirmed column mapping across ALL rows instantaneously
  const mappedRows = useMemo(() => {
    if (!analysis || !allThreeConfirmed) return [];
    const activeRawRows = analysis.rawRows.filter(
      (_, idx) => !excludedSourceRows.has(idx)
    );
    return applyColumnMapping(activeRawRows, mapping, existingRegSet).map(
      (row, i) => {
        // Keep exact original source row index reference for removal
        const originalIndices = analysis.rawRows
          .map((_, idx) => idx)
          .filter((idx) => !excludedSourceRows.has(idx));
        return {
          ...row,
          sourceRowIndex: originalIndices[i] ?? row.sourceRowIndex,
        };
      }
    );
  }, [analysis, allThreeConfirmed, mapping, existingRegSet, excludedSourceRows]);

  const overviewStats = useMemo(() => {
    const total = mappedRows.length;
    const importable = mappedRows.filter((r) => r.importable).length;
    const flaggedErrors = mappedRows.filter((r) => r.errors.length > 0).length;
    const missingRoll = mappedRows.filter((r) => !r.roll_no).length;
    return { total, importable, flaggedErrors, missingRoll };
  }, [mappedRows]);

  const ignoredHeadersList = useMemo(() => {
    if (!analysis) return [];
    const used = new Set(
      [mapping.registerIndex, mapping.rollIndex, mapping.nameIndex].filter(
        (i) => i >= 0
      )
    );
    return analysis.headers.filter(
      (h, idx) => h.trim().length > 0 && !used.has(idx)
    );
  }, [analysis, mapping]);

  async function refreshStudents() {
    const supabase = createClient();
    const orderedRes = await supabase
      .from("students")
      .select("*")
      .eq("exam_id", examId)
      .order("serial_no", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true })
      .order("register_number", { ascending: true });

    if (orderedRes.error && isMissingSerialNoColumnError(orderedRes.error)) {
      setShowSchemaWarning(true);
      const fallbackRes = await supabase
        .from("students")
        .select("*")
        .eq("exam_id", examId)
        .order("created_at", { ascending: true })
        .order("register_number", { ascending: true });

      if (!fallbackRes.error && fallbackRes.data) {
        updateStudentsList(fallbackRes.data as Student[]);
      }
      return;
    }

    if (!orderedRes.error && orderedRes.data) {
      setShowSchemaWarning(false);
      updateStudentsList(orderedRes.data as Student[]);
    }
  }

  async function insertOrUpsertStudentsStrict(
    rows: Array<{
      serial_no: number;
      register_number: string;
      roll_no: string | null;
      name: string;
    }>,
    mode: "insert" | "upsert"
  ) {
    const supabase = createClient();
    const payloadWithSerial = rows.map((r) => ({
      exam_id: examId,
      teacher_id: teacherId,
      serial_no: r.serial_no,
      register_number: r.register_number,
      roll_no: r.roll_no && r.roll_no.trim() ? r.roll_no.trim() : null,
      name: r.name.trim(),
    }));

    const query =
      mode === "insert"
        ? supabase.from("students").insert(payloadWithSerial)
        : supabase
            .from("students")
            .upsert(payloadWithSerial, { onConflict: "exam_id,register_number" });

    const res = await query;

    if (res.error && isMissingSerialNoColumnError(res.error)) {
      setShowSchemaWarning(true);
      return {
        error: {
          ...res.error,
          message:
            "Supabase is missing the 'serial_no' column on 'students'. Run supabase/migrations/002_student_serial_no.sql in Supabase SQL Editor and try again.",
        },
      };
    }

    if (
      res.error &&
      res.error.code === "23502" &&
      res.error.message?.includes("roll_no")
    ) {
      const payloadEmptyRoll = payloadWithSerial.map((r) => ({
        ...r,
        roll_no: r.roll_no ?? "",
      }));
      return mode === "insert"
        ? supabase.from("students").insert(payloadEmptyRoll)
        : supabase
            .from("students")
            .upsert(payloadEmptyRoll, { onConflict: "exam_id,register_number" });
    }

    return res;
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setError(null);
    setSuccess(null);
    setJustImported(false);
    setParsing(true);
    setAnalysis(null);
    setChangingField(null);
    setExcludedSourceRows(new Set());

    try {
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch("/api/class-list/parse", {
        method: "POST",
        body: formData,
      });

      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Could not parse the uploaded file.");
        return;
      }

      const data = json as ClassListAnalysis;
      if (!data.rawRows || data.rawRows.length === 0) {
        setError("No student rows were found in the uploaded file.");
        return;
      }

      setAnalysis(data);
      setMapping(data.suggestedMapping);
      setRepRowIdx(data.representativeRowIndex ?? 0);
      setConfirmedMap({
        register_number: false,
        roll_no: false,
        name: false,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to read uploaded file."
      );
    } finally {
      setParsing(false);
    }
  }

  function handleConfirmMappingField(field: StudentFieldKey) {
    const key = mappingFieldKey(field);
    // Register Number and Student Name must point to a real column
    if (field !== "roll_no" && mapping[key] < 0) {
      setChangingField(field);
      return;
    }
    setConfirmedMap((prev) => ({ ...prev, [field]: true }));
    setChangingField(null);
  }

  function handleSelectColumn(field: StudentFieldKey, colIndex: number) {
    const key = mappingFieldKey(field);
    setMapping((prev) => ({ ...prev, [key]: colIndex }));
    setConfirmedMap((prev) => ({ ...prev, [field]: true }));
    setChangingField(null);
  }

  function handleResetAnalysis() {
    setAnalysis(null);
    setChangingField(null);
    setExcludedSourceRows(new Set());
    setConfirmedMap({
      register_number: false,
      roll_no: false,
      name: false,
    });
  }

  async function handleImportAll() {
    const toImport = mappedRows.filter((r) => r.importable);
    if (toImport.length === 0) {
      setError("There are no valid students ready to import.");
      return;
    }

    setImporting(true);
    setError(null);
    setSuccess(null);

    try {
      const startSerial = students.reduce(
        (max, s) =>
          typeof s.serial_no === "number" && s.serial_no > max
            ? s.serial_no
            : max,
        students.length
      );

      const { error: saveError } = await insertOrUpsertStudentsStrict(
        toImport.map((r, idx) => ({
          serial_no: startSerial + idx + 1,
          register_number: normalizeRegisterNumber(r.register_number),
          roll_no: r.roll_no.trim() ? r.roll_no.trim() : null,
          name: r.name.trim(),
        })),
        "insert"
      );

      if (saveError) {
        setError(saveError.message);
        return;
      }

      await refreshStudents();
      handleResetAnalysis();
      setJustImported(true);
      const skipped = mappedRows.length - toImport.length;
      setSuccess(
        `Imported ${toImport.length} student${toImport.length === 1 ? "" : "s"} with sequential S.No!${
          skipped > 0 ? ` (${skipped} flagged row(s) skipped.)` : ""
        }`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed.");
    } finally {
      setImporting(false);
    }
  }

  async function handleAddStudent(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const normalized = normalizeRegisterNumber(regNo);
    const cleanedRoll = rollNo.trim() === "-" ? "" : rollNo.trim();
    const nextSerial =
      students.reduce(
        (max, s) =>
          typeof s.serial_no === "number" && s.serial_no > max
            ? s.serial_no
            : max,
        students.length
      ) + 1;

    const parsed = studentSchema.safeParse({
      serial_no: nextSerial,
      register_number: normalized,
      roll_no: cleanedRoll,
      name: studentName,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || "Invalid student details.");
      return;
    }

    setAdding(true);
    try {
      const { error: insertError } = await insertOrUpsertStudentsStrict(
        [
          {
            serial_no: nextSerial,
            register_number: parsed.data.register_number,
            roll_no: parsed.data.roll_no || null,
            name: parsed.data.name,
          },
        ],
        "insert"
      );

      if (insertError) {
        setError(
          insertError.code === "23505"
            ? "A student with this 12-digit register number already exists in this exam."
            : insertError.message
        );
        return;
      }

      setRegNo("");
      setRollNo("");
      setStudentName("");
      await refreshStudents();
      setSuccess(`Added ${parsed.data.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add student.");
    } finally {
      setAdding(false);
    }
  }

  async function handleLoadDemo() {
    setError(null);
    setSuccess(null);
    setLoadingDemo(true);
    try {
      const { error: upsertError } = await insertOrUpsertStudentsStrict(
        DEMO_STUDENTS.map((s, idx) => ({
          serial_no: idx + 1,
          register_number: s.register_number,
          roll_no: s.roll_no,
          name: s.name,
        })),
        "upsert"
      );

      if (upsertError) {
        setError(upsertError.message);
        return;
      }

      await refreshStudents();
      setSuccess(
        "Loaded 10 demo students (sequential S.No 1–10 and leading zeros preserved)."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load demo list.");
    } finally {
      setLoadingDemo(false);
    }
  }

  async function handleToggleAbsent(student: Student) {
    const supabase = createClient();
    const { error: updateError } = await supabase
      .from("students")
      .update({ is_absent: !student.is_absent })
      .eq("id", student.id);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    updateStudentsList(
      students.map((s) =>
        s.id === student.id ? { ...s, is_absent: !s.is_absent } : s
      )
    );
  }

  async function handleDeleteStudent(student: Student) {
    const confirmed = window.confirm(
      `Remove ${student.name} (${student.register_number}) from this class list?`
    );
    if (!confirmed) return;

    const supabase = createClient();
    const { error: deleteError } = await supabase
      .from("students")
      .delete()
      .eq("id", student.id);

    if (deleteError) {
      setError(deleteError.message);
      return;
    }

    updateStudentsList(students.filter((s) => s.id !== student.id));
    setSuccess(`Removed ${student.name}.`);
  }

  const representativeRow = analysis?.rawRows[repRowIdx] ?? [];

  return (
    <div className="space-y-6">
      {showSchemaWarning && (
        <div className="rounded-xl bg-pass-edge-row border border-amber-400 px-4 py-3 text-sm text-amber-950 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-800" />
          <div className="space-y-1">
            <div className="font-semibold">
              Database migration required for sequential S.No (<code>serial_no</code>)
            </div>
            <p className="text-xs leading-relaxed">
              Run <code>supabase/migrations/002_student_serial_no.sql</code> in{" "}
              <strong>Supabase → SQL Editor → New query → Run</strong>, then
              refresh this page.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-fail-row border border-red-300 px-4 py-3 text-sm text-red-900 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-700" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-3 text-sm text-emerald-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-700" />
            <span>{success}</span>
          </div>
          {(justImported || students.length > 0) && onNextStep && (
            <button
              type="button"
              onClick={onNextStep}
              className="btn-primary text-xs px-4 py-2 whitespace-nowrap shrink-0"
            >
              NEXT STEP: Upload Exam Marks
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* Upload & Quick Actions Card */}
      <div className="card p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="font-serif text-xl font-bold text-burgundy">
              Upload Class List (Excel / CSV / PDF / Image)
            </h2>
            <p className="text-sm text-muted mt-1">
              Extracts <strong>only</strong> Register No, Roll No (optional),
              and Student Name. Confirm the column mapping{" "}
              <strong>once using 1 student</strong> — it applies to the entire
              list automatically.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <label className="btn-primary text-sm">
              {parsing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Upload className="w-4 h-4" />
              )}
              {parsing ? "Analyzing..." : "Upload Class File"}
              <input
                type="file"
                accept=".xlsx,.csv,.pdf,image/png,image/jpeg,image/webp"
                onChange={handleFileSelect}
                disabled={parsing}
                className="hidden"
              />
            </label>

            <a
              href="/api/class-list/template"
              className="btn-secondary text-sm"
            >
              <Download className="w-4 h-4" />
              Sample Template
            </a>

            <button
              type="button"
              onClick={handleLoadDemo}
              disabled={loadingDemo}
              className="btn-gold text-sm"
            >
              {loadingDemo ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              Load 10 Demo Students
            </button>
          </div>
        </div>

        {/* STEP 1: ONE-TIME COLUMN MAPPING VERIFICATION (1 Representative Student ONLY) */}
        {analysis && (
          <div className="rounded-2xl border-2 border-gold bg-cream p-5 space-y-4 animate-fade-in">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div>
                <h3 className="font-serif text-lg font-bold text-burgundy">
                  Confirm Column Mapping — 1 Representative Student
                </h3>
                <p className="text-xs text-muted mt-0.5">
                  File: <strong>{analysis.filename}</strong> (
                  {analysis.rawRows.length} students detected · sample row{" "}
                  {repRowIdx + 1}). Confirm each field once — MarkScan applies
                  it to <strong>all {analysis.rawRows.length} students</strong>.
                </p>
                {ignoredHeadersList.length > 0 && (
                  <p className="text-[11px] text-burgundy/80 mt-1">
                    Ignored extra columns:{" "}
                    <strong>{ignoredHeadersList.join(", ")}</strong>
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {analysis.rawRows.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setRepRowIdx((i) => (i + 1) % analysis.rawRows.length)
                    }
                    className="btn-secondary text-xs px-3 py-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Next sample row
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleResetAnalysis}
                  className="btn-secondary text-xs px-3 py-1.5"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancel
                </button>
              </div>
            </div>

            {/* Only the 3 student fields of ONE representative student */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {(["register_number", "roll_no", "name"] as StudentFieldKey[]).map(
                (field) => {
                  const colIdx = mapping[mappingFieldKey(field)];
                  const isMissingCol = colIdx < 0;
                  const sampleVal = isMissingCol
                    ? ""
                    : (representativeRow[colIdx] ?? "").trim();
                  const colHeader = isMissingCol
                    ? field === "roll_no"
                      ? "Not present (leave empty)"
                      : "Not detected — click Change"
                    : analysis.headers[colIdx] || `Column ${colIdx + 1}`;
                  const isConfirmed = confirmedMap[field];
                  const isChanging = changingField === field;
                  const isUnsetRequired = field !== "roll_no" && isMissingCol;

                  return (
                    <div
                      key={field}
                      className={`rounded-xl border p-4 bg-white space-y-2.5 transition-all ${
                        isConfirmed
                          ? "border-emerald-400 bg-emerald-50/40"
                          : isUnsetRequired
                            ? "border-red-300 bg-fail-row/40"
                            : "border-[#DECED4]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold uppercase tracking-wide text-burgundy">
                          {FIELD_LABELS[field]}
                        </span>
                        {isConfirmed && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-900 px-2 py-0.5 text-[10px] font-bold">
                            <CheckCircle2 className="w-3 h-3" />
                            Confirmed
                          </span>
                        )}
                      </div>

                      <div
                        className={`text-base font-bold break-words ${
                          field === "register_number" ? "font-mono" : ""
                        } ${
                          !sampleVal && field === "roll_no"
                            ? "text-amber-800 italic"
                            : "text-ink"
                        }`}
                      >
                        {isMissingCol
                          ? field === "roll_no"
                            ? "- (Missing)"
                            : "Not detected"
                          : sampleVal || (field === "roll_no" ? "- (Empty)" : "(Blank)")}
                      </div>

                      <div className="text-[11px] text-muted truncate">
                        Source column: <strong>{colHeader}</strong>
                      </div>

                      {isChanging ? (
                        <div className="space-y-2 pt-1">
                          <label className="block text-[11px] font-semibold text-ink">
                            Select the correct column for {FIELD_LABELS[field]}:
                          </label>
                          <select
                            defaultValue={String(colIdx)}
                            onChange={(e) =>
                              handleSelectColumn(field, Number(e.target.value))
                            }
                            className="input-field py-1.5 px-2 text-xs"
                          >
                            {field === "roll_no" && (
                              <option value="-1">
                                None / Missing (keep empty as -)
                              </option>
                            )}
                            {field !== "roll_no" && colIdx < 0 && (
                              <option value="-1" disabled>
                                — Pick a column —
                              </option>
                            )}
                            {analysis.headers.map((h, i) => {
                              const preview = (
                                representativeRow[i] ?? ""
                              ).trim();
                              return (
                                <option key={`${h}-${i}`} value={String(i)}>
                                  Col {i + 1}: {h}{" "}
                                  {preview ? `("${preview}")` : "(blank)"}
                                </option>
                              );
                            })}
                          </select>
                          <button
                            type="button"
                            onClick={() => setChangingField(null)}
                            className="text-[11px] font-semibold text-muted hover:text-burgundy cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => handleConfirmMappingField(field)}
                            disabled={isUnsetRequired}
                            className={`flex-1 inline-flex items-center justify-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                              isConfirmed
                                ? "bg-emerald-700 text-white border-emerald-700"
                                : "bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-50"
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                            {isConfirmed ? "Correct" : "Correct"}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setChangingField(field);
                              setConfirmedMap((prev) => ({
                                ...prev,
                                [field]: false,
                              }));
                            }}
                            className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold border border-[#D9C6CC] bg-cream text-burgundy hover:border-maroon cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Change
                          </button>
                        </div>
                      )}
                    </div>
                  );
                }
              )}
            </div>

            {!allThreeConfirmed && (
              <div className="text-xs text-burgundy/85 font-medium">
                Confirm all 3 column mappings above (<strong>Register Number</strong>,{" "}
                <strong>Roll Number</strong>, and <strong>Student Name</strong>)
                to preview and import all {analysis.rawRows.length} students at
                once.
              </div>
            )}

            {/* STEP 2: FULL EXTRACTED TABLE OVERVIEW (Shown automatically once the 3 mappings are confirmed) */}
            {allThreeConfirmed && (
              <div className="space-y-3 pt-3 border-t border-gold/50 animate-fade-in">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <h4 className="font-serif text-base font-bold text-burgundy">
                      Complete Extracted Student Table (Overview)
                    </h4>
                    <p className="text-xs text-muted">
                      <strong className="text-emerald-800">
                        {overviewStats.importable} ready to import
                      </strong>{" "}
                      of {overviewStats.total}
                      {overviewStats.missingRoll > 0 && (
                        <>
                          {" "}
                          ·{" "}
                          <span className="text-amber-800 font-semibold">
                            {overviewStats.missingRoll} missing roll no (-)
                          </span>
                        </>
                      )}
                      {overviewStats.flaggedErrors > 0 && (
                        <>
                          {" "}
                          ·{" "}
                          <span className="text-red-800 font-semibold">
                            {overviewStats.flaggedErrors} flagged (skipped on
                            import)
                          </span>
                        </>
                      )}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleImportAll}
                    disabled={importing || overviewStats.importable === 0}
                    className="btn-primary text-sm px-5 py-2.5 whitespace-nowrap"
                  >
                    {importing ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4" />
                    )}
                    {importing
                      ? "Importing..."
                      : `IMPORT ${overviewStats.importable} STUDENTS`}
                  </button>
                </div>

                <div className="max-h-[460px] overflow-auto rounded-xl border border-[#DECED4] bg-white">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead className="bg-burgundy text-white text-xs uppercase tracking-wider sticky top-0 z-10">
                      <tr>
                        <th className="px-4 py-2.5 w-16">S.No</th>
                        <th className="px-4 py-2.5 whitespace-nowrap">
                          Register Number
                        </th>
                        <th className="px-4 py-2.5 whitespace-nowrap">
                          Roll Number
                        </th>
                        <th className="px-4 py-2.5 min-w-[180px]">
                          Student Name
                        </th>
                        <th className="px-4 py-2.5 w-16 text-right"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EADFE2]">
                      {mappedRows.map((row) => (
                        <tr
                          key={row.rowKey}
                          className={
                            row.errors.length > 0
                              ? "bg-fail-row"
                              : row.warnings.length > 0
                                ? "bg-pass-edge-row/40"
                                : "bg-white hover:bg-[#FCF7F8]"
                          }
                        >
                          <td className="px-4 py-2.5 text-xs font-semibold text-burgundy">
                            {row.serial_no}
                          </td>
                          <td className="px-4 py-2.5 font-mono font-semibold text-ink whitespace-nowrap">
                            {row.register_number || "-"}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            {row.roll_no || "-"}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-ink">
                              {row.name || "-"}
                            </div>
                            {row.errors.length > 0 && (
                              <div className="text-[11px] font-semibold text-red-900 mt-0.5">
                                {row.errors.join(" · ")}
                              </div>
                            )}
                            {row.errors.length === 0 &&
                              row.warnings.some((w) => !w.includes("Missing Roll No")) && (
                                <div className="text-[11px] font-medium text-amber-900 mt-0.5">
                                  {row.warnings
                                    .filter((w) => !w.includes("Missing Roll No"))
                                    .join(" · ")}
                                </div>
                              )}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setExcludedSourceRows((prev) => {
                                  const next = new Set(prev);
                                  next.add(row.sourceRowIndex);
                                  return next;
                                })
                              }
                              className="p-1 rounded text-muted hover:text-red-800 hover:bg-white cursor-pointer"
                              aria-label={`Remove row ${row.serial_no}`}
                              title="Remove row"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Manual Add Form */}
      <form onSubmit={handleAddStudent} className="card p-6 space-y-4">
        <h3 className="font-semibold text-burgundy flex items-center gap-2">
          <UserPlus className="w-4 h-4 text-maroon" />
          Add a Single Student Manually
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-4">
            <label
              htmlFor="regNo"
              className="block text-xs font-semibold text-muted mb-1"
            >
              12-Digit Register Number
            </label>
            <input
              id="regNo"
              type="text"
              inputMode="numeric"
              maxLength={12}
              value={regNo}
              onChange={(e) => setRegNo(e.target.value.replace(/[^0-9]/g, ""))}
              placeholder="e.g., 821125104001"
              className="input-field font-mono"
            />
          </div>
          <div className="sm:col-span-2">
            <label
              htmlFor="rollNo"
              className="block text-xs font-semibold text-muted mb-1"
            >
              Roll No (optional)
            </label>
            <input
              id="rollNo"
              type="text"
              value={rollNo}
              onChange={(e) => setRollNo(e.target.value)}
              placeholder="Blank for -"
              className="input-field"
            />
          </div>
          <div className="sm:col-span-4">
            <label
              htmlFor="studentName"
              className="block text-xs font-semibold text-muted mb-1"
            >
              Student Name
            </label>
            <input
              id="studentName"
              type="text"
              value={studentName}
              onChange={(e) => setStudentName(e.target.value)}
              placeholder="Full name"
              className="input-field"
            />
          </div>
          <div className="sm:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={adding}
              className="btn-primary w-full py-2.5 text-sm"
            >
              {adding ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <UserPlus className="w-4 h-4" />
              )}
              Add
            </button>
          </div>
        </div>
      </form>

      {/* Saved Class List Table — STRICTLY 4 COLUMNS */}
      <div className="card overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[#EADFE2] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="font-serif text-lg font-bold text-burgundy">
              Saved Class List ({students.length})
            </h3>
            <p className="text-xs text-muted">
              Sequential S.No order preserved · missing roll numbers shown as{" "}
              <strong>-</strong>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative sm:w-64">
              <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search S.No, reg, roll, or name..."
                className="input-field pl-9 py-2 text-sm"
              />
            </div>
            {students.length > 0 && (
              <button
                type="button"
                onClick={() => setManageMode((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold border transition-colors cursor-pointer ${
                  manageMode
                    ? "bg-burgundy text-white border-burgundy"
                    : "bg-cream text-burgundy border-[#DECED4] hover:border-maroon"
                }`}
              >
                <ClipboardCheck className="w-4 h-4" />
                {manageMode ? "Done Managing" : "Manage Attendance"}
              </button>
            )}
          </div>
        </div>

        {students.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted">
            No students yet. Upload an Excel/CSV/PDF/image class file, add one
            manually, or click <strong>Load 10 Demo Students</strong> above.
          </div>
        ) : !manageMode ? (
          <div className="overflow-x-auto max-h-[480px]">
            <table className="w-full text-sm text-left border-collapse">
              <thead className="bg-maroon text-white text-xs uppercase tracking-wider sticky top-0 z-10">
                <tr>
                  <th className="px-4 py-3 w-16 whitespace-nowrap">S.No</th>
                  <th className="px-4 py-3 whitespace-nowrap">Register No</th>
                  <th className="px-4 py-3 whitespace-nowrap">Roll No</th>
                  <th className="px-4 py-3 min-w-[200px]">Name</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EADFE2]">
                {filteredStudents.map((s, idx) => (
                  <tr
                    key={s.id}
                    className={`transition-colors ${
                      s.is_absent
                        ? "bg-cream-dark text-muted"
                        : "bg-white hover:bg-[#FCF7F8]"
                    }`}
                  >
                    <td className="px-4 py-3 text-xs text-muted whitespace-nowrap">
                      {typeof s.serial_no === "number" ? s.serial_no : idx + 1}
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-ink whitespace-nowrap">
                      {s.register_number}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {formatRollNo(s.roll_no)}
                    </td>
                    <td className="px-4 py-3 font-medium text-ink">
                      {s.name}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="divide-y divide-[#EADFE2] max-h-[480px] overflow-y-auto">
            {filteredStudents.map((s, idx) => (
              <div
                key={s.id}
                className={`px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
                  s.is_absent ? "bg-cream-dark" : "bg-white"
                }`}
              >
                <div className="min-w-0 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                  <span className="text-xs font-semibold text-muted w-8">
                    {typeof s.serial_no === "number" ? s.serial_no : idx + 1}
                  </span>
                  <span className="font-mono font-semibold text-ink">
                    {s.register_number}
                  </span>
                  <span className="text-muted">{formatRollNo(s.roll_no)}</span>
                  <span className="font-medium text-ink">{s.name}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleAbsent(s)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                      s.is_absent
                        ? "bg-amber-100 text-amber-900 border border-amber-300"
                        : "bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-amber-50"
                    }`}
                  >
                    {s.is_absent ? "Absent" : "Present"}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteStudent(s)}
                    className="p-1.5 rounded-lg text-muted hover:text-red-800 hover:bg-fail-row transition-colors cursor-pointer"
                    aria-label={`Remove ${s.name}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Prominent NEXT STEP bar */}
        {students.length > 0 && onNextStep && (
          <div className="p-4 sm:p-5 bg-cream border-t border-[#EADFE2] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-sm text-burgundy">
              <strong>{students.length} students</strong> ready in class list.
              Proceed to upload the examination marksheet and verify marks.
            </div>
            <button
              type="button"
              onClick={onNextStep}
              className="btn-primary whitespace-nowrap"
            >
              NEXT STEP: Upload Exam Marks
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
