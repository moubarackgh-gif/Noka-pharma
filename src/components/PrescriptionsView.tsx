import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FileText,
  Lock,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  compressImageToDataUrl,
  getAuthorizedPrescriptionUrl,
  isStorageUnavailableError,
  readSmallPdfAsDataUrl,
} from '../lib/storage';
import type { Pharmacy, PrescriptionPrefill, PrescriptionRecord, UserProfile } from '../types';
import { formatDateTime } from '../lib/format';

interface PrescriptionsViewProps {
  prescriptions: PrescriptionRecord[];
  pharmacies: Pharmacy[];
  user: UserProfile | null;
  onUploadPrescription: (payload: {
    pharmacy: Pharmacy;
    medicationNames: string;
    notes: string;
    fileName: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
    file?: File;
    filePreviewDataUrl?: string;
  }) => Promise<void>;
  onReviewPrescription?: (id: string, decision: 'approved' | 'rejected', note: string) => Promise<void>;
  onGoToDiscover: () => void;
  onSignIn: () => void;
  prefill?: PrescriptionPrefill | null;
  onConsumePrefill?: () => void;
}

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;

export function PrescriptionsView({
  prescriptions,
  pharmacies,
  user,
  onUploadPrescription,
  onReviewPrescription,
  onGoToDiscover,
  onSignIn,
  prefill = null,
  onConsumePrefill,
}: PrescriptionsViewProps) {
  const [selectedPharmacyId, setSelectedPharmacyId] = useState(
    prefill?.pharmacyId || pharmacies[0]?.id || ''
  );
  const [medicationNames, setMedicationNames] = useState(prefill?.medicationNames || '');
  const [prefillBannerPharmacy, setPrefillBannerPharmacy] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState('');
  const [mimeType, setMimeType] = useState<'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf'>('image/jpeg');
  const [previewDataUrl, setPreviewDataUrl] = useState<string | undefined>(undefined);
  const [preparingFile, setPreparingFile] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [tempUrls, setTempUrls] = useState<Record<string, string>>({});
  const [loadingDocId, setLoadingDocId] = useState<string | null>(null);

  useEffect(() => {
    if (!prefill) return;
    if (prefill.pharmacyId) {
      setSelectedPharmacyId(prefill.pharmacyId);
    }
    if (prefill.medicationNames) {
      setMedicationNames(prefill.medicationNames);
    }
    const targetPh = pharmacies.find((p) => p.id === prefill.pharmacyId);
    setPrefillBannerPharmacy(targetPh?.name || 'Pharmacie sélectionnée');
    setFeedback(null);
    onConsumePrefill?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill?.nonce]);

  const isPharmacist = user?.role === 'pharmacist';
  const effectivePharmacyId = pharmacies.some((p) => p.id === selectedPharmacyId)
    ? selectedPharmacyId
    : pharmacies[0]?.id ?? '';

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    if (!ALLOWED_TYPES.includes(file.type as (typeof ALLOWED_TYPES)[number])) {
      setFeedback({ type: 'err', text: 'Formats acceptés : JPG, PNG, WebP ou PDF.' });
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setFeedback({ type: 'err', text: 'Fichier trop volumineux (max 10 Mo).' });
      return;
    }

    setSelectedFile(file);
    setFileName(file.name);
    setMimeType(file.type as (typeof ALLOWED_TYPES)[number]);
    setPreviewDataUrl(undefined);

    setPreparingFile(true);
    try {
      if (file.type.startsWith('image/')) {
        const compressed = await compressImageToDataUrl(file);
        setMimeType(compressed.mimeType);
        setPreviewDataUrl(compressed.dataUrl);
      } else {
        const pdfUrl = await readSmallPdfAsDataUrl(file);
        setPreviewDataUrl(pdfUrl);
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de préparer ce fichier.',
      });
    } finally {
      setPreparingFile(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const pharmacy = pharmacies.find((p) => p.id === effectivePharmacyId) ?? pharmacies[0];
    if (!pharmacy) {
      setFeedback({ type: 'err', text: 'Sélectionnez une pharmacie destinataire.' });
      return;
    }
    if (medicationNames.trim().length < 2) {
      setFeedback({ type: 'err', text: 'Indiquez au moins un médicament prescrit.' });
      return;
    }
    if (!fileName) {
      setFeedback({ type: 'err', text: 'Ajoutez le fichier photo ou PDF de votre ordonnance.' });
      return;
    }

    setUploading(true);
    try {
      let finalPreview = previewDataUrl;
      let finalMime = mimeType;

      // Guarantee compression finishes even if user submits immediately on mobile
      if (!finalPreview && selectedFile) {
        if (selectedFile.type.startsWith('image/')) {
          const compressed = await compressImageToDataUrl(selectedFile);
          finalPreview = compressed.dataUrl;
          finalMime = compressed.mimeType;
          setPreviewDataUrl(compressed.dataUrl);
          setMimeType(compressed.mimeType);
        } else {
          finalPreview = await readSmallPdfAsDataUrl(selectedFile);
        }
      }

      await onUploadPrescription({
        pharmacy,
        medicationNames: medicationNames.trim(),
        notes: notes.trim(),
        fileName,
        mimeType: finalMime,
        file: selectedFile || undefined,
        filePreviewDataUrl: finalPreview,
      });
      setMedicationNames('');
      setPrefillBannerPharmacy(null);
      setNotes('');
      setSelectedFile(null);
      setFileName('');
      setPreviewDataUrl(undefined);
      setFeedback({
        type: 'ok',
        text: `Ordonnance transmise en privé à ${pharmacy.name}. Vous serez notifié dès validation.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Échec de l’envoi sécurisé de l’ordonnance.',
      });
    } finally {
      setUploading(false);
    }
  };

  const handleLoadAuthorizedDoc = async (rx: PrescriptionRecord) => {
    if (rx.filePreviewDataUrl) {
      setTempUrls((prev) => ({ ...prev, [rx.id]: rx.filePreviewDataUrl! }));
      return;
    }
    if (!rx.storagePath) return;
    setLoadingDocId(rx.id);
    try {
      const url = await getAuthorizedPrescriptionUrl(rx.storagePath);
      setTempUrls((prev) => ({ ...prev, [rx.id]: url }));
    } catch (err) {
      setFeedback({
        type: 'err',
        text: isStorageUnavailableError(err)
          ? 'Ce document distant n’est plus accessible sur le stockage. Veuillez renvoyer une photo de l’ordonnance.'
          : 'Accès au document privé refusé.',
      });
    } finally {
      setLoadingDocId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Privacy banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#CBE0DA] bg-[#EAF5F2] px-4 py-3 sm:px-5 sm:py-3.5 dark:border-[#1E4742] dark:bg-[#0F2724]">
        <div className="flex min-w-0 items-start gap-2.5">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#052E2B] dark:text-[#D9F976]" />
          <p className="text-xs leading-relaxed text-[#1A3D38] dark:text-[#C5E0DA]">
            <strong>Accès strictement isolé :</strong> chaque ordonnance est consultable uniquement par vous, la pharmacie destinataire sélectionnée et l’administrateur habilité. Les médicaments soumis à ordonnance restent bloqués à la commande tant qu’elle n’est pas validée.
          </p>
        </div>
        {!user && (
          <button
            type="button"
            onClick={onSignIn}
            className="w-full shrink-0 rounded-full bg-[#052E2B] px-4 py-2 text-xs font-bold text-[#D9F976] sm:w-auto sm:py-1.5"
          >
            Connexion requise
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Upload Form */}
        <form
          onSubmit={handleSubmit}
          className="min-w-0 space-y-4 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 lg:col-span-5 dark:border-[#1B3431] dark:bg-[#0D1E1C]"
        >
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#052E2B] text-[#D9F976]">
              <Upload className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                Envoyer une ordonnance
              </h2>
              <p className="text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                Prenez une photo ou choisissez un fichier PDF
              </p>
            </div>
          </div>

          {prefillBannerPharmacy && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-200">
              <strong>Pré-rempli depuis votre panier :</strong> pharmacie{' '}
              <strong>{prefillBannerPharmacy}</strong> et médicament(s) sélectionnés. Il vous reste uniquement à ajouter la photo/PDF de votre ordonnance puis envoyer.
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#0E2421] dark:text-[#ECF4F2]">
              Choisir la pharmacie
            </label>
            <select
              value={effectivePharmacyId}
              onChange={(e) => setSelectedPharmacyId(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-2.5 text-sm text-[#0E2421] outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514] dark:text-[#ECF4F2]"
            >
              {pharmacies.map((ph) => (
                <option key={ph.id} value={ph.id}>
                  {ph.name} — {ph.city}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#0E2421] dark:text-[#ECF4F2]">
              Nom des médicaments demandés
            </label>
            <input
              type="text"
              value={medicationNames}
              onChange={(e) => setMedicationNames(e.target.value)}
              placeholder="Ex. Amoxicilline 500 mg, Paracétamol"
              className="min-h-[44px] w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-2.5 text-sm text-[#0E2421] outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514] dark:text-[#ECF4F2]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#0E2421] dark:text-[#ECF4F2]">
              Photo de votre ordonnance
            </label>
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#CFE0D9] bg-[#F6F9F7] px-4 py-6 text-center transition hover:border-[#052E2B] dark:border-[#254944] dark:bg-[#091514]">
              <FileText className="h-7 w-7 text-[#052E2B] dark:text-[#D9F976]" />
              <span className="mt-2 text-sm font-semibold text-[#0E2421] dark:text-[#ECF4F2]">
                {fileName || 'Toucher ici pour ajouter la photo'}
              </span>
              <span className="mt-0.5 text-xs text-[#6B827D]">
                Photo (JPG, PNG, WebP) ou PDF — lisible et confidentiel
              </span>
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.webp,.pdf"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>
            {preparingFile && (
              <p className="mt-2 text-center text-[11px] font-semibold text-[#052E2B] dark:text-[#D9F976]">
                Compression sécurisée du document…
              </p>
            )}
            {previewDataUrl && mimeType !== 'application/pdf' && (
              <img
                src={previewDataUrl}
                alt="Aperçu ordonnance"
                className="mt-3 max-h-40 w-full rounded-xl border border-[#E3EAE6] object-contain dark:border-[#1E3B37]"
              />
            )}
            {previewDataUrl && mimeType === 'application/pdf' && (
              <p className="mt-2 flex items-center justify-center gap-1.5 rounded-xl bg-[#EAF5F2] px-3 py-2 text-[11px] font-semibold text-[#052E2B] dark:bg-[#0F2724] dark:text-[#D9F976]">
                <FileText className="h-3.5 w-3.5" />
                PDF prêt pour transmission privée
              </p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#0E2421] dark:text-[#ECF4F2]">
              Note au pharmacien (optionnel)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Allergies connues, préférence de générique…"
              className="w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-2 text-sm text-[#0E2421] outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514] dark:text-[#ECF4F2]"
            />
          </div>

          {feedback && (
            <p
              className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold ${
                feedback.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
              }`}
            >
              {feedback.text}
            </p>
          )}

          <button
            type="submit"
            disabled={uploading || preparingFile}
            className="w-full rounded-full bg-[#D9F976] py-3 text-sm font-bold text-[#052E2B] transition hover:bg-[#CCF25A] disabled:opacity-60"
          >
            {preparingFile
              ? 'Préparation du fichier…'
              : uploading
              ? 'Transmission sécurisée…'
              : 'Envoyer à la pharmacie'}
          </button>
        </form>

        {/* Prescriptions History */}
        <div className="min-w-0 space-y-4 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 lg:col-span-7 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                Historique des ordonnances ({prescriptions.length})
              </h2>
              <p className="text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                Suivi des validations et motifs de refus
              </p>
            </div>
            <button
              type="button"
              onClick={onGoToDiscover}
              className="rounded-full border border-[#DCE5E1] px-3.5 py-1.5 text-xs font-semibold text-[#0E2421] dark:border-[#21403C] dark:text-[#ECF4F2]"
            >
              Catalogue
            </button>
          </div>

          {prescriptions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#DCE5E1] py-8 text-center text-sm text-[#5E7470] sm:py-12 dark:border-[#21403C] dark:text-[#8FB0AA]">
              Aucune ordonnance enregistrée pour le moment.
            </div>
          ) : (
            <div className="space-y-3">
              {prescriptions.map((rx) => (
                <article
                  key={rx.id}
                  className="min-w-0 rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] p-3.5 sm:p-4 dark:border-[#1E3B37] dark:bg-[#091514]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="break-words font-mono text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                        {rx.reference} · {formatDateTime(rx.createdAtIso)}
                      </p>
                      <h3 className="mt-0.5 break-words text-sm font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                        {rx.medicationNames}
                      </h3>
                      <p className="break-words text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                        {rx.pharmacyName} · Patient : {rx.patientName} · Fichier : {rx.fileName}
                      </p>
                    </div>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-bold ${
                        rx.status === 'approved'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : rx.status === 'rejected'
                          ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/60 dark:text-rose-300'
                          : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/60 dark:text-amber-300'
                      }`}
                    >
                      {rx.status === 'approved' && <CheckCircle2 className="h-3.5 w-3.5" />}
                      {rx.status === 'rejected' && <XCircle className="h-3.5 w-3.5" />}
                      {rx.status === 'pending' && <Clock className="h-3.5 w-3.5" />}
                      {rx.status === 'approved'
                        ? 'Validée'
                        : rx.status === 'rejected'
                        ? 'Refusée'
                        : 'En attente'}
                    </span>
                  </div>

                  {rx.storagePath ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {tempUrls[rx.id] ? (
                        rx.mimeType === 'application/pdf' ? (
                          <a
                            href={tempUrls[rx.id]}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#052E2B] px-3.5 py-1.5 text-xs font-bold text-[#D9F976]"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            Ouvrir le PDF sécurisé
                          </a>
                        ) : (
                          <img
                            src={tempUrls[rx.id]}
                            alt={`Ordonnance ${rx.reference}`}
                            className="max-h-48 rounded-xl border border-[#E3EAE6] object-contain dark:border-[#1E3B37]"
                          />
                        )
                      ) : (
                        <button
                          type="button"
                          disabled={loadingDocId === rx.id}
                          onClick={() => handleLoadAuthorizedDoc(rx)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#052E2B] px-3.5 py-1.5 text-xs font-bold text-[#052E2B] dark:border-[#D9F976] dark:text-[#D9F976]"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          {loadingDocId === rx.id
                            ? 'Vérification des droits…'
                            : 'Afficher le document privé'}
                        </button>
                      )}
                    </div>
                  ) : (
                    rx.filePreviewDataUrl && (
                      rx.mimeType === 'application/pdf' ? (
                        <a
                          href={rx.filePreviewDataUrl}
                          download={rx.fileName || `${rx.reference}.pdf`}
                          className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#052E2B] px-3.5 py-1.5 text-xs font-bold text-[#D9F976]"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          Télécharger le PDF privé
                        </a>
                      ) : (
                        <img
                          src={rx.filePreviewDataUrl}
                          alt={`Ordonnance ${rx.reference}`}
                          className="mt-3 max-h-44 rounded-xl border border-[#E3EAE6] object-contain dark:border-[#1E3B37]"
                        />
                      )
                    )
                  )}

                  {rx.reviewNote && (
                    <div className="mt-3 flex items-start gap-2 rounded-xl bg-white px-3 py-2 text-xs text-[#2E4843] dark:bg-[#0E201D] dark:text-[#C5DDD8]">
                      <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#052E2B] dark:text-[#D9F976]" />
                      <p>
                        <strong>{rx.reviewedBy || 'Pharmacien'} :</strong> {rx.reviewNote}
                      </p>
                    </div>
                  )}

                  {isPharmacist && rx.status === 'pending' && onReviewPrescription && (
                    <div className="mt-3 flex flex-col gap-2 border-t border-[#E3EAE6] pt-3 sm:flex-row dark:border-[#1E3B37]">
                      <input
                        type="text"
                        value={reviewNotes[rx.id] ?? ''}
                        onChange={(e) =>
                          setReviewNotes((prev) => ({ ...prev, [rx.id]: e.target.value }))
                        }
                        placeholder="Motif de validation ou refus…"
                        className="min-w-0 flex-1 rounded-xl border border-[#DCE5E1] bg-white px-3 py-2 text-xs outline-none sm:py-1.5 dark:border-[#21403C] dark:bg-[#0E201D]"
                      />
                      <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            onReviewPrescription(
                              rx.id,
                              'approved',
                              reviewNotes[rx.id] || 'Ordonnance conforme et validée.'
                            )
                          }
                          className="rounded-full bg-[#052E2B] px-3.5 py-2 text-xs font-bold text-[#D9F976] sm:py-1.5"
                        >
                          Valider
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onReviewPrescription(
                              rx.id,
                              'rejected',
                              reviewNotes[rx.id] || 'Document illisible ou expiré.'
                            )
                          }
                          className="rounded-full bg-rose-600 px-3.5 py-2 text-xs font-bold text-white sm:py-1.5"
                        >
                          Refuser
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
